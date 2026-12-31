// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings kept in a JSON file. No Electron in here: the app hands in the file's path.
const { readJson, writeWhole } = require('#shared/node/fs');
const { TABLE, DEFAULTS } = require('./table');

function createStore(file) {
  let cache = null;       // stays null while the file cannot be read, so that nothing is written over it
  let unsaved = {};       // what was changed in that time

  function read() {
    try { return readJson(file); } catch (e) { console.warn('settings not read:', e.message); return null; }
  }

  function isNew(key) {
    const stored = read();
    return !!stored && !Object.hasOwn(stored, key);
  }

  function get() {
    if (cache) return cache;
    const stored = read();
    const all = { ...DEFAULTS, ...stored, ...unsaved };
    for (const [key, { ok, value }] of Object.entries(TABLE)) if (!ok(all[key])) all[key] = value;
    delete all.advanced;
    if (stored) cache = all;
    return all;
  }

  function set(patch) {
    const all = { ...get(), ...patch };
    if (!cache) { unsaved = { ...unsaved, ...patch }; return all; }
    cache = all;
    try { writeWhole(file, JSON.stringify(cache, null, 2)); } catch (e) { console.warn('settings not saved:', e.message); }
    return cache;
  }

  return { get, set, isNew };
}

module.exports = { createStore };
