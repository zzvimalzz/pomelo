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
const channels = ['state', 'pixels', 'pixels-done', 'close', 'drop', 'show', 'view', 'full-screen', 'save-pixels', 'save', 'dirty', 'add-images', 'close-window', 'timings', 'took', 'read-text', 'copy-text', 'open-link', 'cut-out', 'stop-cut-out', 'install-engine', 'details', 'places', 'collage-choose', 'collage-drop', 'collage-read', 'collage-create'].map((c) => `imged:${c}`);

// One editor per scenario: the IPC handlers belong to one at a time. more: what the scenario hands to the editor besides.
function fresh(chooseSavePath = async () => null, read = readImage, chooseImages = undefined, more = {}) {
  for (const channel of channels) ipcMain.removeHandler(channel);
  notices.length = 0;
  const editor = createEditor({ asset, getSettings: () => stored.settings, setSettings: (patch) => { stored.settings = { ...stored.settings, ...patch }; }, notify: (m) => notices.push(m), log: () => {}, readImage: read, writeImage, uniquePath, qualities: QUALITY, showInFolder: () => {}, extOf, solid: true, chooseSavePath, chooseImages, ...more });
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

// The mouse and the keys on the window win() gives, and where things are in it.
function hand(win) {
  // Where a point of a picture of w by h is, at Fit. A tool can hide the panel, so this is asked again after each change of layout. room: the
  // pixels a tool keeps free above and below the picture.
  const place = async (x, y, w = 1200, h = 900, room = [0, 0]) => {
    const [left, top, width, height] = await js(win(), `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
    const scale = await js(win(), 'devicePixelRatio');
    const zoom = Math.min(1 / scale, (width - 64) / w, (height - 64 - room[0] - room[1]) / h);
    return [left + width / 2 + (x - w / 2) * zoom, top + (height + room[0] - room[1]) / 2 + (y - h / 2) * zoom];
  };
  const mouse = (type, [x, y], down = false, more = {}) => win().webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...more, modifiers: [...(more.modifiers ?? []), ...(down ? ['leftbuttondown'] : [])] });
  const drag = async (points, more) => {
    mouse('mouseMove', points[0], false, more);
    mouse('mouseDown', points[0], false, more);
    for (let i = 1; i < points.length; i++) for (let n = 1; n <= 4; n++) { mouse('mouseMove', points[i].map((v, c) => points[i - 1][c] + (v - points[i - 1][c]) * n / 4), true, more); await sleep(20); }
    mouse('mouseUp', points.at(-1), false, more);
    await sleep(150);
  };
  const press = (keyCode, modifiers = []) => { for (const type of ['keyDown', 'keyUp']) win().webContents.sendInputEvent({ type, keyCode, modifiers }); return sleep(120); };
  const click = (selector) => js(win(), `document.querySelector(${JSON.stringify(selector)}).click()`).then(() => sleep(150));
  const colourAt = async (point) => { const scale = await js(win(), 'devicePixelRatio'); return (await pixelsOf(win())).at(point[0] * scale, point[1] * scale); };
  return { place, mouse, drag, press, click, colourAt };
}

module.exports = { hand, stored, notices, fresh, closeAll, windowOf, js, key, until, firstShown, pixelsOf, sleep };
