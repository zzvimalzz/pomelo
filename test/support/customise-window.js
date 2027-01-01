// SPDX-License-Identifier: AGPL-3.0-or-later
// The real settings window with the real store, for a suite that works on the pages of Customise.
const { app, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const settingsWindow = require('../../src/features/settings/settings.window');
const { registerSettingsIpc } = require('../../src/features/settings/settings.ipc');
const { createStore } = require('../../src/features/settings/store');
const { allTargets, fileTypes } = require('../../src/features/conversion/catalog/formats');
const { shownQualities } = require('../../src/features/conversion/catalog/compress-levels');
const { FILE_TOOLS } = require('../../src/app/drop-flow');
const { DESKTOP_TOOLS } = require('../../src/app/desktop-wheel');
const { wheelsForPage } = require('../../src/app/wheels');
const until = require('./until');
const tmp = require('./tmp');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.join(__dirname, '..', 'shots');
const qualities = shownQualities();
const KEYS = { images: 'compressImageLevel', pdf: 'compressPdfLevel', audio: 'compressAudioLevel', video: 'compressVideoLevel' };

let store, win;
let slowStore = 0;
const changes = [];
registerSettingsIpc({
  store: { get: () => (slowStore ? sleep(slowStore).then(store.get) : store.get()), set: (patch) => store.set(patch) },
  getState: () => ({ compressQualities: qualities, fileTypes: fileTypes(), engines: {}, pending: [], version: '0.1.0', os: 'Windows' }),
  getWheels: () => wheelsForPage({ ...allTargets(), tools: FILE_TOOLS, desktop: DESKTOP_TOOLS }, store.get().wheels),
  onChange: (patch) => changes.push(patch),
  logPath: () => path.join(out, 'debug.log'),
  describe: (name) => ({ ext: name.split('.').pop(), group: 'doc', targets: [] }),
  history: () => [],
  allowed: (sender) => sender === settingsWindow.getWindow()?.webContents,
});

const js = (code) => win.webContents.executeJavaScript(code);
const motion = (value) => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
const shot = async (name) => { await settled(); fs.writeFileSync(path.join(out, `customise-${name}.png`), (await win.webContents.capturePage()).toPNG()); };
const calm = () => until('the page to come to rest', () => js('!document.getAnimations().some((a) => a.playState === "running" || a.pending)'));

async function fresh(theme, page, reduced = 'reduce') {
  nativeTheme.themeSource = theme;
  store = createStore(path.join(tmp.dir('pomelo-customise-'), 'settings.json'));
  settingsWindow.open((n) => path.join(__dirname, '..', '..', 'assets', n), page && { page });
  win = settingsWindow.getWindow();
  await until('the window to show', () => win.isVisible() && js('!!document.querySelector(".page:not([hidden])")'));
  win.webContents.debugger.attach('1.3');
  await motion(reduced);
  await settled();
}

async function shut() {
  const mine = win;
  mine.close();
  await until('the window to close', () => mine.isDestroyed());
}

const mouse = (type, [x, y], more = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...more });
async function press(at) {
  mouse('mouseMove', at);
  mouse('mouseDown', at, { button: 'left', clickCount: 1 });
  mouse('mouseUp', at, { button: 'left', clickCount: 1 });
}
const middle = (selector) => js(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const click = async (selector) => press(await middle(selector));
const AWAY = [440, 22];
// The page answers a move or a new focus in its next frame.
async function settled() {
  await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  await calm();
}
const point = (at) => { mouse('mouseMove', at); return settled(); };
async function reach(id, at) {
  mouse('mouseMove', at);
  await until(`the card ${id} to wake and follow`, () => js(`(async () => { const d = document.querySelector('${door(id)}'), was = d.style.cssText;
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r)); return d.matches('.awake') && d.style.cssText === was; })()`));
  return settled();
}
function key(keyCode, modifiers = []) {
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
}
const nav = (id) => `.nav[data-v="${id}"]`;
const door = (id) => `.page:not([hidden]) .door[data-part="${id}"]`;
const title = () => js('(document.querySelector(".page:not([hidden]) .up:not([hidden])")?.textContent ?? "") + ">" + document.querySelector(".page:not([hidden]) h1").textContent');
const titled = (want) => until(`the title ${want}`, async () => (await title()) === want);
const shownPages = () => js('[...document.querySelectorAll(".page:not([hidden])")].map((p) => p.id.slice(5)).join()');
const search = async (text) => js(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input')); })()`);
const current = () => js('document.querySelector(".nav[aria-current=page]").dataset.v');

// Tab until the element has the focus, as a user without a mouse does.
async function tabTo(selector) {
  for (let i = 0; i < 25; i++) {
    if (await js(`document.activeElement === document.querySelector('${selector}')`)) return true;
    key('Tab');
    await sleep(30);
  }
  return false;
}

module.exports = {
  AWAY, KEYS, out, qualities, changes, sleep, js, motion, shot, calm, fresh, shut, mouse, press, middle, click, settled, point, reach, key, nav, door, title, titled, shownPages, search, current, tabTo,
  settings: () => store.get(), getWindow: () => win, slowDown: (ms) => { slowStore = ms; },
};
