// SPDX-License-Identifier: AGPL-3.0-or-later
// The PDF workspace: a window that reads PDFs, one tab for each. The rest of the app uses only this file. The window code is loaded the first time a
// PDF is opened, so a Pomelo that never opens one pays nothing for it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDocuments, sweepSessions, dropSessions, NO_ENGINE_SAVE_LIMIT } = require('./documents');
const { check, pageRanges, splitParts, PICTURE_EXTENSIONS } = require('./ops');
const { createSignatures } = require('./signatures');
const { addRecent, startFolder } = require('./recent');
const { cleanView } = require('./view');
const { keepRecentColour } = require('#shared/core/colours');
const { capitalize } = require('#shared/core/text');
const { linkTarget } = require('#shared/core/links');
const { took, pageTimes } = require('#shared/node/log');
const { registerWorkspaceIpc } = require('./workspace.ipc');

const WINDOWS_11 = 22621;
const DOCKS = ['bottom', 'top', 'left', 'right'];
const MAX_COPIED = 100000;
const MAX_TABS = 10;
const MAX_INSERTED = 50;
const COUNTED_BYTES = 50 * 1048576;
const OPENING_STEPS = ['page', 'scripts', 'pdf.js', 'document', 'thumbnails', 'first page'];

const WHY_NOT_SAVED = {
  locked: ({ name }) => `${name} is open in another program. Close it there, or save a copy.`,
  'read-only': ({ name }) => `${name} is read-only. Save a copy instead.`,
  open: ({ name }) => `${name} is open in another tab with changes. Save it there first, or choose another name.`,
  'no-space': ({ name, drive }) => `There is not enough free space on ${drive} to save ${name}.`,
};

// The window shows these documents, so an engine that cannot read them has found damage pdf.js got past.
const ENGINE_CANNOT_READ = new Set(['This file is damaged or is not a PDF', 'This PDF has no pages']);
const TOO_DAMAGED = 'Pomelo can show this PDF, but it is too damaged to change.';

const REASONS = {
  ENOENT: 'The file is no longer there.', ENOTFILE: 'This is not a file.',
  EACCES: "Windows won't let Pomelo read this file.", EPERM: "Windows won't let Pomelo read this file.", EBUSY: "Windows won't let Pomelo read this file.",
};

// asset(name): path of a file shipped in assets/. getSettings(), setSettings(patch): the stored settings. notify({ title, detail }): the
// notice in the corner of the screen. log(...). openExternal(url): open an address with the program Windows has for it, as a promise.
// copyText(text): put text on the clipboard. uniquePath(dir, base, ext): a path that does not exist yet. runPdfTool(script, args, { src, signal, secrets }): run a
// PDF editing helper with the PDF engine. showInFolder(file): show a file in Explorer. hasPdfEngine(): is the PDF engine installed. installEngine(key, onNote):
// install an engine as the Engines page does, calling onNote(note, fraction) as it goes, and resolve { ok, message }. probeLocked(file): does a PDF need a
// password to open. checkPassword(file, password): does this Buffer open it. countPages(file): how many pages a PDF has. asPdf(ext): { group, route } for a format, route being 'ready'
// when a file of it can be made into a PDF now, 'soffice' once LibreOffice is installed, or null. pdfSourceExts(): the extensions asPdf
// takes. makePdf(file, folder, signal): make a PDF of it in that folder and resolve [its path]. targetsFor(file): the formats the wheel offers
// for a file, as [{ id, label, sub }]. explainNoTargets(files): the notice for a file with none. convert(file, to): start converting it, as a drop
// on the wheel does. signaturesFile: the file in the user-data folder where the signatures a person keeps are stored. solid: draw an opaque window; by default only before Windows 11.
function createWorkspace({ asset, getSettings, setSettings, notify, log, openExternal, copyText, uniquePath, runPdfTool, showInFolder, hasPdfEngine, installEngine, probeLocked, checkPassword, countPages, asPdf, pdfSourceExts, makePdf, targetsFor, explainNoTargets, convert, signaturesFile, solid = Number(os.release().split('.')[2]) < WINDOWS_11 }) {
  const documents = createDocuments({ runPdfTool, checkPassword, makePdf, log });
  const signatures = createSignatures(signaturesFile);
  let win = null;
  let asked = 0;
  let queue = Promise.resolve();
  let leaving = false;
  let unsaved = false;
  let working = 0;                       // changes and saves still running, so an update waits for them
  const hasChanges = () => unsaved || documents.list().some((d) => d.dirty);

  const setView = (patch) => setSettings({ pdfView: { ...getSettings().pdfView, ...patch } });
  const dock = () => { const side = getSettings().pdfView?.dock; return DOCKS.includes(side) ? side : 'bottom'; };

  // Writes only what is valid and what differs from what is stored, so a page that repeats itself does not rewrite the file.
  function rememberView(patch) {
    const stored = cleanView(getSettings().pdfView);
    const changed = Object.entries(cleanView(patch)).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(stored[key]));
    if (changed.length) setView(Object.fromEntries(changed));
  }

  // Why a file could not be read, for the corner of the screen.
  function cannotOpen(e) {
    log('cannot open PDF:', e.code || e.message);
    return { title: "Can't open this file", detail: REASONS[e.code] || 'The file could not be read.' };
  }

  const focus = () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); };

  // Opens each PDF as a tab, in the open window or in a new one, and brings the window to the front. Calls are served one at a time,
  // so the files of one Explorer selection do not overtake each other. A file that is open already is shown, not opened twice.
  function open(paths) {
    const turn = queue.then(() => add(paths));
    queue = turn.catch(() => {});
    return turn;
  }

  async function add(paths) {
    const shown = [];
    let refusal = null;
    for (const file of paths) {
      const known = documents.find(file);
      if (known) { shown.push(known); continue; }
      if (documents.list().length >= MAX_TABS) { refusal = { title: 'Too many PDFs open', detail: 'Close one to open another.' }; break; }
      try {
        const started = Date.now();
        const doc = await documents.open(file);
        log('PDF read in', took(started), `${(doc.size / 1048576).toFixed(1)} MB`);
        shown.push(doc);
        setSettings({ pdfRecent: addRecent(getSettings().pdfRecent, path.resolve(file)) });
      } catch (e) {
        refusal ??= cannotOpen(e);
      }
    }
    if (refusal) notify(refusal);
    if (win && !win.isDestroyed()) {
      if (shown.length) win.webContents.send('pdfws:opened', shown);
      focus();
    } else if (shown.length) {
      asked = Date.now();
      win = require('./workspace.window').create({
        asset, solid, saved: getSettings().pdfView?.window,
        onBounds: (bounds) => setView({ window: bounds }),
        onGone: () => notify({ title: 'The PDF window closed unexpectedly', detail: hasChanges() ? 'Changes that were not saved are lost.' : 'Open the PDF again to go on.' }),
      });
      // The page asks about each document with changes before it lets the window go.
      win.on('close', (e) => {
        if (leaving || !hasChanges()) return;
        e.preventDefault();
        win.webContents.send('pdfws:closing');
      });
      win.on('closed', () => { win = null; leaving = false; unsaved = false; documents.closeAll(); });
    }
  }

  // Closes the window without asking when nothing in it has changes, and resolves whether the window is gone.
  function closeIfSaved() {
    if (!win || win.isDestroyed()) return Promise.resolve(true);
    if (hasChanges()) return Promise.resolve(false);
    return new Promise((resolve) => { win.once('closed', () => resolve(true)); leaving = true; win.close(); });
  }

  async function openDialog() {
    await open(await require('./workspace.window').choosePdf(win && !win.isDestroyed() ? win : null, startFolder(getSettings().pdfRecent)));
  }

  function openDropped(paths) {
    if (!Array.isArray(paths)) return;
    const pdfs = paths.filter((file) => typeof file === 'string' && path.isAbsolute(file) && path.extname(file).toLowerCase() === '.pdf');
    if (pdfs.length) open(pdfs);
    else notify({ title: 'PDF files only', detail: 'Drop a PDF to open it.' });
  }

  function closeDocument(token) {
    documents.close(token);
    if (!documents.list().length) win?.close();
  }

  // Tells the page a document's new state (`reload`: its pages must be read again; a result can say it itself), and when a save stopped says
  // why, once, in the corner of the screen and gives the page only the reason.
  async function revised(pending, reload) {
    working++;
    let result;
    try { result = await pending; } finally { working--; }
    if (!result) return null;
    if (result.info) { win?.webContents.send('pdfws:changed', { ...result.info, reload: result.reload ?? reload }); return result; }
    const why = WHY_NOT_SAVED[result.stop]?.(result);
    if (why) notify({ title: "Can't save", detail: why });
    return { stop: result.stop, ...(result.rule && { rule: result.rule }) };
  }

  // A helper that failed says why in the corner of the screen, in its own one line; a file system error would name a temp path, so it
  // gets a fixed sentence. A missing engine and a stop are the page's to explain, so it gets only the reason.
  function applyFailed(e, ops = []) {
    if (e.code === 'NO_ENGINE') return { stop: 'no-engine' };
    if (e.name === 'CancelledError') return { stop: 'cancelled' };
    log('PDF change failed:', e.code || e.message);
    const detail = ops.some((op) => op.op === 'repair') ? 'Pomelo could not repair this PDF.' : ENGINE_CANNOT_READ.has(e.message) ? TOO_DAMAGED : capitalize(e.message);
    notify({ title: "Can't make this change", detail: e.code ? 'The new version could not be written.' : detail });
    return { stop: 'failed' };
  }

  const save = (pending) => revised(pending.catch((e) => {
    if (e.name === 'CancelledError') return { stop: 'cancelled' };
    log('PDF save failed:', e.code || e.name);
    notify({ title: "Can't save", detail: 'The file could not be written.' });
    return { stop: 'failed' };
  }), false);

  // A file that cannot be read again leaves the document as it was.
  const reload = (token) => revised(documents.reload(token).catch((e) => { notify(cannotOpen(e)); return { stop: 'failed' }; }), true);

  // What the PDF engine knows about the document, or { stop } with 'no-engine', 'damaged' or 'failed'. A helper that failed is only logged: the panel
  // simply shows less.
  async function properties(token) {
    try {
      return { facts: await documents.facts(token) };
    } catch (e) {
      if (e.code === 'NO_ENGINE') return { stop: 'no-engine' };
      if (ENGINE_CANNOT_READ.has(e.message)) return { stop: 'damaged' };
      log('PDF details failed:', e.code || e.message);
      return { stop: 'failed' };
    }
  }

  // Saves a copy, and with `openCopy` shows it in a tab of its own: `copied` in the answer tells the page to close this document.
  async function saveAs(token, openCopy) {
    const file = documents.fileOf(token);
    const suggested = uniquePath(path.dirname(file), `${path.basename(file, path.extname(file))} (edited)`, 'pdf');
    const target = await require('./workspace.window').chooseSavePath(win, suggested);
    if (!target) return { stop: 'cancelled' };
    const same = path.resolve(target).toLowerCase() === path.resolve(file).toLowerCase();
    const open = documents.find(target);
    if (!same && open?.dirty) return save(Promise.resolve({ stop: 'open', name: open.name }));
    const result = await save(same ? documents.save(token) : documents.saveCopy(token, target));
    if (!openCopy || same || !result?.info) return result;
    if (open) await reload(open.token);
    await add([target]);
    return { ...result, copied: !!documents.find(target), copyToken: documents.find(target)?.token };
  }

  // What the wheel would offer for the document's file. A file with nothing to offer gets the wheel's explanation in the corner of the screen.
  function convertTargets(token) {
    const file = documents.fileOf(token);
    const targets = targetsFor(file).map(({ id, ext, group, label }) => ({ id, ext, group, label }));
    if (!targets.length) notify(explainNoTargets([file]));
    return targets;
  }

  // Converts the file on disk, which is why the page saves changes first. Only a target the wheel offers for it starts a job.
  function convertDocument(token, to) {
    const file = documents.fileOf(token);
    if (targetsFor(file).some((target) => target.id === to)) convert(file, to);
  }

  async function installFor(key) {
    if (key !== 'pdf' && key !== 'soffice') return { ok: false, message: '' };
    const { ok, message } = await installEngine(key, (note, fraction) => win?.webContents.send('pdfws:install-note', { key, note, fraction }));
    return { ok, message };
  }

  // Past this size counting would keep the user waiting, so the count is left out.
  async function pageCount(file) {
    try {
      if ((await fs.promises.stat(file)).size > COUNTED_BYTES) return null;
      return await countPages(file);
    } catch {
      return null;
    }
  }

  // The PDFs, pictures and documents among these paths, each as { id, name, kind, ext, group, locked, pages, needs } for the page, which
  // names a file by its id from then on. A document is made into a PDF when it is inserted; `needs` is 'soffice' until LibreOffice is there.
  async function sourcesOf(paths) {
    const found = [];
    for (const file of Array.isArray(paths) ? paths.slice(0, MAX_INSERTED) : []) {
      if (typeof file !== 'string' || !path.isAbsolute(file)) continue;
      const ext = path.extname(file).slice(1).toLowerCase();
      const { group, route } = ext === 'pdf' ? { group: 'pdf' } : asPdf(ext);
      const kind = ext === 'pdf' ? 'pdf' : PICTURE_EXTENSIONS.includes(ext) ? 'image' : route ? 'document' : null;
      if (!kind) continue;
      const locked = kind === 'pdf' && !!(await probeLocked(file));
      const pages = kind === 'image' ? 1 : kind === 'pdf' && !locked ? await pageCount(file) : null;
      found.push({ id: documents.addSource(file, kind), name: path.basename(file), kind, ext, group, locked, pages, needs: route === 'soffice' ? 'soffice' : null });
    }
    if (!found.length) notify({ title: "Can't add these files", detail: 'Only PDFs, pictures and documents can be added.' });
    return found;
  }

  function chooseSources() {
    return require('./workspace.window').chooseInsert(win, ['pdf', ...PICTURE_EXTENSIONS, ...pdfSourceExts()], startFolder(getSettings().pdfRecent));
  }

  // The pages go to a new file the user names; the document and its changes are as they were. Resolves { done } or { stop }.
  async function extract(token, pages) {
    const [{ pages: wanted }] = check([{ op: 'pages.extract', pages }]);
    const file = documents.fileOf(token);
    const suggested = uniquePath(path.dirname(file), `${path.basename(file, path.extname(file))} (pages ${pageRanges(wanted)})`, 'pdf');
    const target = await require('./workspace.window').chooseSavePath(win, suggested, wanted.length === 1 ? 'Extract a page' : 'Extract pages');
    if (!target) return { stop: 'cancelled' };
    const result = await documents.extract(token, wanted, target).catch(applyFailed);
    if (!result.done) return revised(Promise.resolve(result), false);
    notify({ title: wanted.length === 1 ? 'Page extracted' : 'Pages extracted', detail: path.basename(target) });
    return result;
  }

  // The document's pages go into files next to it, named by their pages, as `request` says (ops.js splitParts). `total` is the page count
  // the page shows. Resolves { done }, { stop: 'invalid', message } for a request that makes no sense, or another { stop }.
  async function split(token, request, total) {
    const made = splitParts(request, total);
    if (!made.parts) return { stop: 'invalid', message: made.error };
    const file = documents.fileOf(token);
    const [folder, name] = [path.dirname(file), path.basename(file, path.extname(file))];
    const result = await documents.split(token, made.parts, (pages) => uniquePath(folder, `${name} (${pageRanges(pages)})`, 'pdf')).catch(applyFailed);
    if (!result.done) return revised(Promise.resolve(result), false);
    notify({ title: `Split into ${result.files.length} ${result.files.length === 1 ? 'file' : 'files'}`, detail: `Saved next to ${path.basename(file)}` });
    return { done: true };
  }

  function openLink(url) {
    const target = linkTarget(url);
    if (target) openExternal(target).catch(() => notify({ title: "Can't open this link", detail: 'Windows has nothing to open it with.' }));
  }

  function copyLink(url) {
    const target = linkTarget(url);
    if (target) copyText(target);
  }

  // Copies the addresses `linkTarget` accepts, each once, one to a line. Answers how many there were.
  function copyLinks(urls) {
    if (!Array.isArray(urls) || urls.length > MAX_COPIED) return 0;
    const targets = [...new Set(urls.map((url) => linkTarget(url)).filter(Boolean))];
    if (targets.length) copyText(targets.join('\n'));
    return targets.length;
  }

  const registerIpc = () => registerWorkspaceIpc({
    documents,
    state: () => ({ documents: documents.list(), dock: dock(), view: cleanView(getSettings().pdfView), saveLimit: NO_ENGINE_SAVE_LIMIT }),
    closeDocument,
    openDropped,
    putRevision: (token, bytes) => revised(documents.putRevision(token, bytes).catch(applyFailed), true),
    apply: (token, ops, accept) => revised(documents.apply(token, ops, accept).catch((e) => applyFailed(e, ops)), true),
    properties,
    chooseSources,
    dropSources: sourcesOf,
    unlockSource: documents.unlockSource,
    extract,
    split,
    splitPlan: (request, total) => { const made = splitParts(request, total); return made.parts ? { spans: made.parts.map((pages) => [pages[0], pages.at(-1)]) } : { error: made.error }; },
    details: documents.details,
    rename: (token, name) => revised(documents.rename(token, name), false),
    showInFolder: (token) => showInFolder(documents.fileOf(token)),
    engine: () => !!hasPdfEngine(),
    installEngine: installFor,
    undo: (token) => revised(documents.undo(token), true),
    redo: (token) => revised(documents.redo(token), true),
    save: (token) => save(documents.save(token)),
    saveAs,
    convertTargets,
    convert: convertDocument,
    reload,
    closeWindow: () => { leaving = true; win?.close(); },
    setUnsaved: (on) => { unsaved = on === true; },
    setFocus: (on) => win?.setFullScreen(on),
    setDock: (side) => { if (DOCKS.includes(side)) setView({ dock: side }); },
    setView: rememberView,
    recentColours: (colour) => keepRecentColour({ getSettings, setSettings }, colour),
    signatures: signatures.state,
    saveSignature: signatures.save,
    forgetSignature: signatures.remove,
    orderSignatures: signatures.order,
    defaultSignature: signatures.makeDefault,
    checkLink: linkTarget,
    openLink,
    copyLink,
    copyLinks,
    timings: (times) => log('PDF window:', pageTimes(times, OPENING_STEPS, asked)),
    tabMoved: (ms, slowest, count) => { if ([ms, slowest, count].every(Number.isFinite)) log(`PDF window: tab dragged for ${Math.round(ms)} ms, longest frame ${Math.round(slowest)} ms, of ${count}`); },
    isWorkspace:(sender) => !!win && !win.isDestroyed() && win.webContents === sender,
  });

  return { open, openDialog, registerIpc, sweepSessions, dropSessions, unsaved: hasChanges, busy: () => working > 0, closeIfSaved, closeAll: documents.closeAll, served: documents.served, getWindow: () => win };
}

module.exports = { createWorkspace };
