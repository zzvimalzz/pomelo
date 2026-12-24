// SPDX-License-Identifier: AGPL-3.0-or-later
// One-click install of the optional engines, and removal of exactly what Pomelo installed.
//
//   PDF engine + OCR + HEIC     a private Python environment built from the pack Pomelo publishes (python-env.js), which
//                               carries its own Python and the OCR models
//   LibreOffice                 the pack Pomelo publishes from its official MSI, unpacked into Pomelo's own folder (libreoffice.js)
//   Pandoc                      its official release archive, unpacked into Pomelo's own folder
//   Background removal          the model Pomelo publishes, unpacked the same way; it runs on the Python of the first
//
// Everything Pomelo adds is written to manifest.json, so uninstalling never touches software the user installed themselves.
// A pack that is already the one this version pins is left as it is; the others are fetched again after an update.
// Progress is reported as note(text, fraction): fraction (0..1, optional) is how far along this engine is.
const fs = require('fs');
const path = require('path');
const { PACKS, PACK } = require('./packs');
const { createManifest } = require('./manifest');
const { installPython } = require('./python-env');
const { installLibreOffice } = require('./libreoffice');
const { fetchZip } = require('./fetch-zip');
const { wasCutOff, recoverFolder, replaceFolder } = require('./replace-folder');
const { removeDirReliably, renameReliably, sleep } = require('#shared/node/fs');
const { download: verifiedDownload } = require('#shared/node/download');
const log = require('#shared/node/log');
const { runStatus } = require('#shared/node/process');
const { enginesRoot } = require('#shared/node/paths');

// %LOCALAPPDATA%\Pomelo is Pomelo's own folder: once the engines are gone it should not be left behind empty.
// A folder with anything else in it stays.
async function removeEmptyPomeloDir(dir) {
  if (!/^pomelo$/i.test(path.basename(dir))) return;
  for (let attempt = 0; attempt < 8; attempt++) {
    try { fs.rmdirSync(dir); return; } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTEMPTY') return; }
    await sleep(500);
  }
}

// For a pack that only has to be unpacked.
async function installZip(deps) {
  const { zip, program, inside = '', short } = deps.pack;
  const unpacked = path.join(await fetchZip(deps, zip, short, 0.9), inside);
  if (!fs.existsSync(path.join(unpacked, program))) throw new Error(`The ${short} download does not hold ${short}`);
  await replaceFolder(deps, () => renameReliably(unpacked, deps.folder));
}

// deps are replaceable so the logic can be tested without installing anything.
function createInstaller({ root = enginesRoot(), run = runStatus, redetect = () => ({}), download = verifiedDownload } = {}) {
  const manifest = createManifest(root);
  const busy = new Map();                               // pack id -> its install, while it runs

  const folderOf = (id) => path.join(root, PACKS[id].folder);

  // Whether Pomelo's own copy of a pack is there and came from the zip this version pins.
  function isCurrent(id) {
    const { program, zip } = PACKS[id];
    const folder = folderOf(id);
    return manifest.read().packs?.[id] === zip.sha256 && fs.existsSync(path.join(folder, program)) && !wasCutOff(folder);
  }

  function privatePacks(m) {
    return Object.keys(PACKS).filter((id) => m[PACKS[id].flag] || fs.existsSync(folderOf(id)));
  }

  // Install what `key` (pdf | ocr | heic | unlock | soffice | pandoc | cutout) needs. from: the folder Setup carries the zips in,
  // otherwise they are downloaded. Resolves { ok, message, engines }.
  async function install(key, note = () => {}, from) {
    const packId = PACK[key];
    if (!packId) return { ok: false, message: 'Unknown engine' };
    if (busy.has(packId)) return { ok: false, message: `Still installing ${PACKS[packId].busy}. Wait for it to finish` };
    const job = installPack(packId, key, note, from);
    busy.set(packId, job);
    try { return await job; } finally { busy.delete(packId); }
  }

  // The part of a pack's progress bar that the engine it needs has taken, and what is left of it for the pack itself.
  async function installNeeded({ needs, weight }, note, from) {
    if (!needs || redetect()[needs]) return note;
    const first = PACKS[PACK[needs]].weight, share = first / (first + weight);
    const { ok, message } = await (busy.get(PACK[needs]) ?? install(needs, (text, fraction) => note(text, fraction === undefined ? undefined : fraction * share), from));
    if (!ok) throw new Error(message);
    return (text, fraction) => note(text, fraction === undefined ? undefined : share + fraction * (1 - share));
  }

  async function installPack(packId, key, note, from) {
    const started = Date.now();
    const pack = PACKS[packId];
    const work = path.join(root, 'downloads', packId);
    const found = (engines) => engines[key === 'pdf2docx' ? 'pdf' : key];
    try {
      await recoverFolder(folderOf(packId), pack);
      if (isCurrent(packId)) {
        const engines = redetect();
        if (found(engines)) {                             // a copy that is there but does not work is installed again
          log(pack.label, 'already up to date');
          return { ok: true, engines };
        }
      }
      const tell = await installNeeded(pack, note, from);
      await removeDirReliably(work);
      fs.mkdirSync(work, { recursive: true });
      const record = () => manifest.record(packId, pack.zip.sha256, pack.flag);
      const deps = { run, root, work, note: tell, download, from, pack, folder: folderOf(packId), record };
      if (packId === 'python') await installPython(deps);
      else if (packId === 'soffice') await installLibreOffice(deps);
      else await installZip(deps);
      const engines = redetect();
      if (!found(engines)) throw new Error('The install finished but Pomelo still cannot find it. Restart Pomelo and check again');
      log('installed', pack.label, 'in', log.took(started));
      return { ok: true, engines };
    } catch (e) {
      return { ok: false, message: e.message };
    } finally {
      await removeDirReliably(work);
      try { fs.rmdirSync(path.dirname(work)); } catch { /* another download is in there */ }
    }
  }

  // Remove everything Pomelo installed (and only that). Resolves { removed: [names], failed: [names] }.
  // note(text, fraction): fraction is how much of the whole removal is done.
  async function uninstall(note = () => {}) {
    const m = manifest.read();
    const removed = [];
    const failed = [];
    const stuck = new Set();                                                           // ids of what could not be removed, for the manifest
    const packs = privatePacks(m);
    const steps = packs.length + m.winget.length;
    let done = 0;
    for (const id of packs) {
      const { label } = PACKS[id];
      note(`Removing ${label}…`, done / steps);
      if (await removeDirReliably(folderOf(id))) removed.push(label); else { failed.push(label); stuck.add(id); }
      done++;
    }
    for (const w of [...m.winget].reverse()) {                                        // Python last: the environment above depends on it
      note(`Removing ${w.name}…`, done / steps);
      const r = await run('winget', ['uninstall', '--id', w.id, '--exact', '--silent', '--disable-interactivity']);
      if (r.code === 0) removed.push(w.name); else { failed.push(w.name); stuck.add(w.id); }
      done++;
    }
    if (!failed.length) { await removeDirReliably(root); await removeEmptyPomeloDir(path.dirname(root)); }
    else manifest.write({ pyenv: m.pyenv && stuck.has('python'), soffice: m.soffice && stuck.has('soffice'), winget: m.winget.filter((w) => stuck.has(w.id)) });   // keep what is still installed on the list
    return { removed, failed };
  }

  // The packs Pomelo installed that are not the ones this version pins, as [{ key, keys, label }]: after an update the app
  // installs them again. A pack that was never installed, or has since been removed, is not listed.
  function pending() {
    const m = manifest.read();
    const listed = Object.keys(PACKS).filter((id) => {
      const { flag } = PACKS[id];
      const there = fs.existsSync(folderOf(id)) || wasCutOff(folderOf(id));
      return there && (!flag || m[flag]) && !isCurrent(id);
    });
    return listed.map((id) => ({ key: PACKS[id].keys[0], keys: PACKS[id].keys, label: PACKS[id].label }));
  }

  // The names of what Pomelo installed, for the uninstall confirmation.
  function installed() {
    const m = manifest.read();
    return [...privatePacks(m).map((id) => PACKS[id].label), ...m.winget.map((w) => w.name)];
  }

  const current = (key) => !!PACK[key] && isCurrent(PACK[key]);

  return { install, uninstall, installed, pending, current, readManifest: manifest.read };
}

module.exports = { createInstaller };
