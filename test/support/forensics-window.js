// SPDX-License-Identifier: AGPL-3.0-or-later
// The real Forensic window for the suites that drive it: opening it, waiting for its checks, a picture of it and the contrast of its words.
const { ipcMain, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { createForensics } = require('../../src/features/image-forensics');
const { createEditor } = require('../../src/features/image-editor');
const { readImage, extOf } = require('../../src/features/conversion');
const { inApp } = require('../../src/shared/node/paths');
const { contrast, SEEN } = require('./contrast');
const { closeAll, windowOf, js, until, sleep } = require('./editor-window');

const out = path.join(__dirname, '..', 'shots');
const asset = (n) => inApp('assets', n);
const channels = ['state', 'file', 'details', 'carried', 'pixels', 'piece', 'done', 'video', 'tool', 'found', 'codes', 'codes-stop', 'save', 'identify', 'pour', 'pour-piece', 'pour-end', 'close', 'drop', 'open', 'copy', 'timings', 'took'].map((c) => `forensics:${c}`);
const stored = { forensicsView: { window: null } };
const editor = createEditor({ asset, getSettings: () => stored, setSettings: () => {}, notify: () => {}, log: () => {}, readImage, extOf });

let last;
// handed: what createForensics is given besides. Resolves { forensics, win, errors }, errors being what the page reports.
async function openForensics(theme, files, handed, size = [1240, 820]) {
  nativeTheme.themeSource = theme;
  if (last && windowOf()) await closeAll(last);
  for (const channel of channels) ipcMain.removeHandler(channel);
  const errors = [];
  last = createForensics({ asset, getSettings: () => stored, setSettings: () => {}, readImage, extOf, readDetails: editor.readDetails, findHidden: editor.findHidden, hiddenCodes: async () => [], solid: true, ...handed });
  last.registerIpc();
  await last.open(files);
  const win = windowOf();
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  win.setSize(...size);
  return { forensics: last, win, errors };
}

const ready = () => until('the checks', () => js(windowOf(), `(({ ariaBusy }) => ariaBusy === 'false' || (!ariaBusy && !document.getElementById('mid').hidden))(document.querySelector('.ribbon'))`)).then(() => sleep(500));
async function shot(name) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `forensics-${name}.png`), (await windowOf().webContents.capturePage()).toPNG());
}
async function readable(selector) {
  const { text, back } = await js(windowOf(), `(() => { ${SEEN} return ink(document.querySelector(${JSON.stringify(selector)})); })()`);
  return contrast(text, back);
}

module.exports = { openForensics, ready, shot, readable };
