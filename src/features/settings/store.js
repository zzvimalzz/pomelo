// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings kept in a JSON file. No Electron in here: the app hands in the file's path.
const fs = require('fs');
const path = require('path');

// outputDir is the folder conversions are saved to, or '' for next to the original file. compressImageLevel, compressPdfLevel, compressAudioLevel and compressVideoLevel (1 to 5) are how far Compress goes for pictures, for documents, for audio and for video: 1 the smallest files, 5 the best quality. autoUpdate is off by default: Pomelo goes online only when asked. lastUpdateCheck / updateNotified belong to the update checker
// (features/updates/auto-check.js). pdfView belongs to the PDF window (features/pdf-workspace): where it was last, as { x, y, width, height, maximised, savedAt }, which the window forgets after 24 hours, dock, the side of the document area the dock stands at, and the view the window was left in: zoom, layout, sidebar and pageColours (features/pdf-workspace/view.js says what each may hold). pdfRecent is the PDFs opened lately, newest first, up to ten full paths. imageView belongs to the image editor (features/image-editor): where its window was last, which Adjust sections are open, which panels are shown, the unit of a crop's size, the user's values for its presets and the user's own presets (features/image-editor/view.js). forensics puts Forensic on the wheel of tools; forensicsView is where its window was last (features/image-forensics).
const DEFAULTS = { enabled: true, outputDir: '', openAtLogin: true, advanced: false, theme: 'system', autoUpdate: false, compressImageLevel: 3, compressPdfLevel: 3, compressAudioLevel: 3, compressVideoLevel: 3, lastUpdateCheck: 0, updateNotified: '', pdfView: { window: null, dock: 'bottom' }, pdfRecent: [], imageView: { window: null, sections: ['light', 'colour'], panel: true }, forensics: false, forensicsView: { window: null } };

const isLevel = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const LEVEL_KEYS = ['compressImageLevel', 'compressPdfLevel', 'compressAudioLevel', 'compressVideoLevel'];

function createStore(file) {
  let cache = null;

  function get() {
    if (!cache) {
      try { cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { cache = { ...DEFAULTS }; }
      for (const key of LEVEL_KEYS) if (!isLevel(cache[key])) cache[key] = DEFAULTS[key];
    }
    return cache;
  }

  function set(patch) {
    cache = { ...get(), ...patch };
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(cache, null, 2)); } catch (e) { console.warn('settings not saved:', e.message); }
    return cache;
  }

  return { get, set };
}

module.exports = { createStore, isLevel };
