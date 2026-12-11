// SPDX-License-Identifier: AGPL-3.0-or-later
// The Settings page's Install buttons, and the same install for the rest of the app (after an update adds an engine).
const { fromWindow } = require('#shared/electron/ipc');
const { PACKS, PACK, installingText } = require('./packs');

// installer: createInstaller(). getEngines(): the engines map. sendToSettings(channel, payload): send to the Settings window if
// it is open. allowed(sender): the message came from the Settings window. log(...).
// -> { getInstalling, run }. getInstalling(): { keys, note } while installs are working, else null (the page asks for it when it
// opens); with more than one, note names them. run(key, onNote): install what `key` needs, with Settings following along, and give
// onNote(text, fraction) the progress.
function registerEngineSetupIpc({ installer, getEngines, sendToSettings, allowed, log }) {
  const working = new Map();                            // pack id -> its latest progress text
  function getInstalling() {
    if (!working.size) return null;
    const packs = [...working.keys()].map((id) => PACKS[id]);
    const note = working.size === 1 ? [...working.values()][0] : `${installingText(packs.map((p) => p.short))}…`;
    return { keys: packs.flatMap((p) => p.keys), note };
  }
  const tell = () => sendToSettings('engines:progress', getInstalling());

  async function run(key, onNote = () => {}) {
    const id = PACK[key];
    if (!id) return { ok: false, message: 'Unknown engine' };
    if (working.has(id)) return installer.install(key);   // the installer refuses a second install of the same pack
    working.set(id, 'Starting…');
    tell();
    const result = await installer.install(key, (note, fraction) => { if (working.has(id)) { working.set(id, note); tell(); } onNote(note, fraction); });
    working.delete(id);
    if (working.size) tell();
    log('engine install', key, result.ok ? 'ok' : `failed: ${result.message}`);
    return { ok: result.ok, message: result.message, engines: getEngines() };
  }
  fromWindow(allowed).handle('engines:install', (_e, key) => run(key));
  return { getInstalling, run };
}

module.exports = { registerEngineSetupIpc };
