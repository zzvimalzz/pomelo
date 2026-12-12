// SPDX-License-Identifier: AGPL-3.0-or-later
// The Settings page's Install buttons, and the same install for the rest of the app (after an update adds an engine).
const { fromWindow } = require('#shared/electron/ipc');
const { PACKS, PACK, installingText } = require('./packs');

// installer: createInstaller(). getEngines(): the engines map. sendToSettings(channel, payload): send to the Settings window if
// it is open. allowed(sender): the message came from the Settings window. log(...).
// -> { getInstalling, getPending, run }. getInstalling(): { keys, note, progress } while installs are working, else null (the
// page asks for it when it opens); with more than one, note names them. progress is { <engine key>: { note, fraction } } for
// each engine of a working pack, fraction 0 to 1 or undefined until the pack reports one. getPending(): the engine keys still
// on an older pack, for which Settings offers Retry. run(key, onNote): install what `key` needs, with Settings following
// along, and give onNote(text, fraction) the progress.
function registerEngineSetupIpc({ installer, getEngines, sendToSettings, allowed, log }) {
  const working = new Map();                            // pack id -> { note, fraction }, the latest the pack said
  function getInstalling() {
    if (!working.size) return null;
    const packs = [...working.keys()].map((id) => PACKS[id]);
    const note = working.size === 1 ? [...working.values()][0].note : `${installingText(packs.map((p) => p.short))}…`;
    const progress = {};
    for (const [id, latest] of working) for (const key of PACKS[id].keys) progress[key] = latest;
    return { keys: packs.flatMap((p) => p.keys), note, progress };
  }
  const tell = () => sendToSettings('engines:progress', getInstalling());
  const getPending = () => installer.pending().flatMap((p) => p.keys);

  async function run(key, onNote = () => {}) {
    const id = PACK[key];
    if (!id) return { ok: false, message: 'Unknown engine' };
    if (working.has(id)) return installer.install(key);   // the installer refuses a second install of the same pack
    working.set(id, { note: 'Starting…' });
    tell();
    const result = await installer.install(key, (note, fraction) => {
      if (working.has(id)) { working.set(id, { note, fraction: Number.isFinite(fraction) ? fraction : working.get(id).fraction }); tell(); }
      onNote(note, fraction);
    });
    working.delete(id);
    // The page may not have asked for this install (an update starts some), so it is also told when the last one ends.
    if (working.size) tell();
    else sendToSettings('engines:progress', { keys: [], engines: getEngines(), pending: getPending() });
    log('engine install', key, result.ok ? 'ok' : `failed: ${result.message}`);
    return { ok: result.ok, message: result.message, engines: getEngines(), pending: getPending() };
  }
  fromWindow(allowed).handle('engines:install', (_e, key) => run(key));
  return { getInstalling, getPending, run };
}

module.exports = { registerEngineSetupIpc };
