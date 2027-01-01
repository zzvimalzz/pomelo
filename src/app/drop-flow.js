// SPDX-License-Identifier: AGPL-3.0-or-later
// From the gesture to the jobs: the selection the user is dragging becomes a wheel of formats (or an explanation of why there is
// none), and files dropped on a segment become one job each. The key of the tools shows: Open for PDFs (they are opened in the PDF
// workspace), Edit for pictures (they are opened in the image editor), Collage for several pictures (they are put together in one
// there), Forensic for pictures when it is switched on (they are examined), Compress for files that can be made smaller and Stack for
// everything that is not on it. A file that needs a password is held back: the wheel asks for it, and the job starts once it opens.
const crypto = require('crypto');
const path = require('path');
const { middleEllipsis } = require('#shared/core/text');
const { passwordBuffer } = require('#shared/node/secrets');
const { arrange, plain } = require('./wheels');

// What the wheel shows in its centre for a selection: a name short enough to fit, the kind, and how many files.
function describeSelection(files, conversion) {
  const ext = conversion.extOf(files[0]);
  return { name: middleEllipsis(path.basename(files[0]), 15), ext, group: conversion.groupOf(ext), count: files.length };
}

const COMPRESS = { id: 'compress', label: 'Compress', icon: 'shrink', words: 'for most files', takes: (file, app) => app.canCompress(file) };
const FILE_TOOLS = [
  { id: 'open', label: 'Open', icon: 'book', words: 'for PDFs', takes: (file, app) => app.isPdf(file), run: (files, app) => app.openPdfs(files) },
  { id: 'edit', label: 'Edit', icon: 'pencil', words: 'for pictures', takes: (file, app) => app.canEdit(file), run: (files, app) => app.openImages(files) },
  { id: 'collage', label: 'Collage', icon: 'collage', words: 'for 2+ pictures', fits: (files, app) => app.canCollage(files), run: (files, app) => app.openCollage(files) },
  { id: 'forensic', label: 'Forensic', icon: 'fingerprint', words: 'for pictures', optional: true, takes: (file, app) => app.canExamine(file), run: (files, app) => app.examine(files) },
  COMPRESS,
  { id: 'stack', label: 'Stack', icon: 'stack', words: 'for any file', fits: (_files, app) => !app.fromStack(), run: (files, app) => app.putOnStack(files) },
];
const OPEN_VIEW = { wheel: 'open', switchable: true };

// conversion: the conversion feature's public API. getWheel() / getJobs(): the wheel window and the job list, which are created
// after this. openPdfs(paths): show PDFs in the PDF workspace. openImages(paths): show pictures in the image editor.
// canEdit(file): the image editor can open this file. openCollage(paths): make a collage of these pictures. canCollage(files): it
// takes these, and as many. examine(paths): show pictures in the Forensic window. canExamine(file): Forensic
// takes this file. getSettings(): the settings, for what the user moved, hid and turned off. putOnStack(paths): keep them on the stack. fromStack(): the files being dragged come from it. keysSupported(): the input helper reports both keys, so the conversion wheel can name the other one. log(...)
function createDropFlow({ conversion, getWheel, getJobs, getSettings, keysSupported, log, ...tools }) {
  let selection = [];            // the files the wheel on show was opened for
  let session = null;            // the protected files of the last drop that are still waiting for a password: { to, files: Map(token -> { file, kind }) }
  const isPdf = (file) => conversion.extOf(file) === 'pdf';
  const labelOf = (to) => (to === COMPRESS.id ? COMPRESS.label : conversion.labelOf(to));
  // Starts a job for each file that opens as it is and holds back the rest, which the card asks about. Resolves with the files held back.
  async function hold(paths, to) {
    const kinds = await Promise.all(paths.map((file) => (to === COMPRESS.id && !isPdf(file) ? null : conversion.probeLocked(file))));
    const held = new Map();
    paths.forEach((file, i) => {
      if (kinds[i]) held.set(crypto.randomBytes(16).toString('hex'), { file, kind: kinds[i] });
      else getJobs().addConversion(file, to, labelOf(to));
    });
    if (!held.size) return [];
    session = { to, files: held };
    return [...held].map(([token, { file, kind }]) => {
      const ext = conversion.extOf(file);
      return { token, kind, name: middleEllipsis(path.basename(file), 30), ext, group: conversion.groupOf(ext), verb: to === COMPRESS.id ? 'Compress' : 'Convert' };
    });
  }

  const app = { ...tools, isPdf, canCompress: (file) => conversion.canConvert(conversion.extOf(file), 'compress') };
  const fits = ({ takes, fits: together }, files) => (takes ? files.every((file) => takes(file, app)) : together(files, app));
  const toolsFor = (files) => {
    const { wheels, fileTools } = getSettings();
    return fileTools ? arrange(FILE_TOOLS.filter((tool) => fits(tool, files)), wheels.tools).on.map(plain) : [];
  };
  const formatsFor = (files) => arrange(conversion.targetsFor(files), getSettings().wheels[conversion.extOf(files[0])]).on;
  let showing = null;

  const flow = {
    // The gesture, or the right-click menu (pick), opened on these files: offer the formats, or say why there are none. For 'open', offer
    // the tools, and do nothing when there are none.
    async onOpen(files, pick = false, wheel = 'convert') {
      selection = files;
      showing = null;
      const info = describeSelection(files, conversion);
      if (wheel === 'open') {
        const tools = toolsFor(files);
        if (tools.length) { showing = 'open'; await getWheel().openWheel(info, tools, null, { wheel: 'open', switchable: conversion.targetsFor(files).length > 0 }); }
        return;
      }
      const targets = formatsFor(files);
      if (targets.length) { showing = 'convert'; await getWheel().openWheel(info, targets, pick ? files : null, { wheel: 'convert', switchable: !pick && keysSupported() && toolsFor(files).length > 0 }); return; }
      log('nothing to offer for', files.map((f) => path.extname(f)));
      getJobs().addInfo(conversion.explainNoTargets(files));
    },

    // The key of the other wheel was pressed. The wheel stays when that one has nothing to show, so its own key can arrive here too.
    async onSwitch(wheel) {
      if (showing === null) { await flow.onOpen(selection, false, wheel); return; }
      if (showing === wheel) { getWheel().nextPage(); return; }
      if (wheel === 'open') {
        const tools = toolsFor(selection);
        if (tools.length) { showing = 'open'; getWheel().switchWheel(tools, OPEN_VIEW); }
        return;
      }
      const targets = formatsFor(selection);
      if (targets.length) { showing = 'convert'; getWheel().switchWheel(targets, { wheel: 'convert', switchable: true }); }
      else getJobs().addInfo(conversion.explainNoTargets(selection));
    },

    onPage(wheel) { if (showing === wheel) getWheel().nextPage(); },

    // Every file x target is its own job; jobs run in parallel and the toast shows them as a stack. Resolves with the files that need a
    // password ([{ token, kind, name, ext, group }]), which the wheel asks about; the others are converting already.
    async onDrop(paths, to) {
      log('drop', to, paths?.length);
      session = null;
      if (to === COMPRESS.id) {
        // The page is sandboxed but the paths still come from outside: start nothing unless every one is a file Compress takes.
        const valid = showing === 'open' && Array.isArray(paths) && paths.length > 0 && paths.every((p) => typeof p === 'string' && path.isAbsolute(p) && app.canCompress(p));
        if (valid) return hold(paths, COMPRESS.id);
        log('compress drop ignored');
        return [];
      }
      const tool = FILE_TOOLS.find(({ id }) => id === to);
      if (tool) {
        const taken = tool.takes ? paths.filter((file) => tool.takes(file, app)) : paths;
        if (taken.length && fits(tool, taken)) tool.run(taken, app);
        return [];
      }
      const jobs = getJobs();
      if (!conversion.targetsFor(paths).some((t) => t.id === to)) {
        jobs.addInfo({ title: `Can't convert to ${conversion.labelOf(to)}`, detail: 'That format is not available for this selection.' });
        return [];
      }
      return hold(paths, to);
    },

    // The card has been left alone for too long and is closing: say so, and what was left.
    onExpire() {
      const left = [...(session?.files.values() || [])];
      if (!left.length) return;
      const what = left.length === 1 ? path.basename(left[0].file) : `${left.length} files`;
      getJobs().addInfo({ title: 'Password prompt closed', detail: `${what} was left alone.` });
    },

    // The card sent a password for one waiting file (and, with `all`, for the others that it fits). Resolves with what happened:
    // { state: 'ok', done: [tokens], mismatch } when the file opened (its job has started), { state: 'wrong', message? } when it did not
    // fit, { state: 'cannot', token, message } when the file cannot be opened at all, { state: 'closed' } when the card was closed meanwhile.
    async onUnlock({ token, password, all }) {
      const mine = session;
      const entry = mine?.files.get(token);
      if (!entry || entry.kind !== 'needed') return { state: 'closed' };
      let secret;
      try { secret = passwordBuffer(password); } catch { return { state: 'wrong' }; }
      const open = (key, file) => {
        mine.files.delete(key);
        getJobs().addConversion(file, mine.to, labelOf(mine.to), Buffer.from(secret));
      };
      try {
        let right;
        try { right = await conversion.checkPassword(entry.file, secret); } catch (e) {
          if (session !== mine) return { state: 'closed' };
          if (e.kind === 'ascii') return { state: 'wrong', message: e.message };
          mine.files.delete(token);
          return { state: 'cannot', token, message: e.message };
        }
        if (session !== mine) return { state: 'closed' };
        if (!right) return { state: 'wrong' };
        open(token, entry.file);
        const done = [token];
        if (all) {
          for (const [other, { file, kind }] of [...mine.files]) {
            if (kind !== 'needed' || !(await conversion.checkPassword(file, secret).catch(() => false)) || session !== mine) continue;
            open(other, file);
            done.push(other);
          }
        }
        return { state: 'ok', done, mismatch: !!all && [...mine.files.values()].some((e) => e.kind === 'needed') };
      } finally { secret.fill(0); }
    },

    // The card was closed (or the wheel with it): nothing is waiting for a password any more.
    onUnlockEnd() { session = null; },
  };
  return flow;
}

module.exports = { createDropFlow, FILE_TOOLS };
