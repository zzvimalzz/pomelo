// SPDX-License-Identifier: AGPL-3.0-or-later
// The real image editor window for the suites that drive it: opening it on stored settings, its keys and mouse, and reading its pixels.
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { createEditor } = require('../../src/features/image-editor');
const { readImage, writeImage, uniquePath, QUALITY, extOf } = require('../../src/features/conversion');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const asset = (n) => path.join(__dirname, '..', '..', 'assets', n);
const stored = { settings: { imageView: { window: null } } };
const notices = [];
const channels = ['state', 'pixels', 'pixels-done', 'close', 'drop', 'show', 'view', 'full-screen', 'save-pixels', 'save', 'dirty', 'close-window', 'timings'].map((c) => `imged:${c}`);

// One editor per scenario: the IPC handlers belong to one at a time.
function fresh(chooseSavePath = async () => null, read = readImage) {
  for (const channel of channels) ipcMain.removeHandler(channel);
  notices.length = 0;
  const editor = createEditor({ asset, getSettings: () => stored.settings, setSettings: (patch) => { stored.settings = { ...stored.settings, ...patch }; }, notify: (m) => notices.push(m), log: () => {}, readImage: read, writeImage, uniquePath, qualities: QUALITY, showInFolder: () => {}, extOf, solid: true, chooseSavePath });
  editor.registerIpc();
  return editor;
}
async function closeAll(editor) {
  editor.closeAll();
  for (const w of BrowserWindow.getAllWindows()) w.destroy();
  await sleep(200);
}

const windowOf = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
const js = (win, code) => win.webContents.executeJavaScript(code);
const key = (win, k, ctrl = false, shift = false) => js(win, `window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ctrlKey: ${ctrl}, shiftKey: ${shift}, bubbles: true, cancelable: true }))`);
async function until(what, fn, ms = 20000) {
  for (let waited = 0; waited < ms; waited += 100) { if (await fn()) return true; await sleep(100); }
  console.log(`  (gave up waiting for ${what})`);
  return false;
}
const firstShown = (win) => until('the first picture', () => js(win, `document.getElementById('stage').classList.contains('first') && document.getElementById('zoomval').textContent !== ''`));

// The window's pixels, for reading colours at device pixel positions.
async function pixelsOf(win) {
  const image = await win.webContents.capturePage();
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  return { width, height, at: (x, y) => { const i = (Math.round(y) * width + Math.round(x)) * 4; return [bitmap[i + 2], bitmap[i + 1], bitmap[i]]; } };
}

module.exports = { stored, notices, fresh, closeAll, windowOf, js, key, until, firstShown, pixelsOf, sleep };
