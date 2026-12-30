// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings kept in a JSON file. No Electron in here: the app hands in the file's path.
const { readJson, writeWhole } = require('#shared/node/fs');

// outputDir is the folder conversions are saved to, or '' for next to the original file. compressImageLevel, compressPdfLevel, compressAudioLevel and compressVideoLevel (1 to 5) are how far Compress goes for pictures, for documents, for audio and for video: 1 the smallest files, 5 the best quality. desktopKey is the key that opens the wheel without a file when it is pressed twice: both (Ctrl or Shift), ctrl, shift or off. stackLook is how the pile of the stack looks: caption (the number of files under it) or photo (an instant photo). stack is whether the stack is on the screen, where its pile was left and whether it is pinned to the desktop (features/stack/places.js). player is whether the player is on, the side of a screen it hangs from and the point there (features/player/dock.js). autoUpdate is off by default: Pomelo goes online only when asked. lastUpdateCheck / updateNotified belong to the update checker
// (features/updates/auto-check.js). pdfView belongs to the PDF window (features/pdf-workspace): where it was last, as { x, y, width, height, maximised, savedAt }, which the window forgets after 24 hours, dock, the side of the document area the dock stands at, and the view the window was left in: zoom, layout, sidebar and pageColours (features/pdf-workspace/view.js says what each may hold). pdfRecent is the PDFs opened lately, newest first, up to ten full paths. imageView belongs to the image editor (features/image-editor): where its window was last, which Adjust sections are open, which panels are shown, the unit of a crop's size, the user's values for its presets and the user's own presets (features/image-editor/view.js). forensics puts Forensic on the wheel of tools; forensicsView is where its window was last (features/image-forensics). recentColours is the colours chosen lately in any window, newest first (shared/core/colours.js).
const DEFAULTS = { enabled: true, outputDir: '', openAtLogin: true, theme: 'system', desktopKey: 'both', stackLook: 'caption', stack: { shown: false }, player: { shown: false }, autoUpdate: false, compressImageLevel: 3, compressPdfLevel: 3, compressAudioLevel: 3, compressVideoLevel: 3, lastUpdateCheck: 0, updateNotified: '', pdfView: { window: null, dock: 'bottom' }, pdfRecent: [], imageView: { window: null, sections: ['light', 'colour'], panel: true }, forensics: false, forensicsView: { window: null }, recentColours: [] };

const isLevel = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const isDesktopKey = (value) => ['both', 'ctrl', 'shift', 'off'].includes(value);
const isStackLook = (value) => ['caption', 'photo'].includes(value);
const LEVEL_KEYS = ['compressImageLevel', 'compressPdfLevel', 'compressAudioLevel', 'compressVideoLevel'];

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
    for (const key of LEVEL_KEYS) if (!isLevel(all[key])) all[key] = DEFAULTS[key];
    if (!isDesktopKey(all.desktopKey)) all.desktopKey = DEFAULTS.desktopKey;
    if (!isStackLook(all.stackLook)) all.stackLook = DEFAULTS.stackLook;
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

module.exports = { createStore, isLevel, isDesktopKey, isStackLook };
