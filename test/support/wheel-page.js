// SPDX-License-Identifier: AGPL-3.0-or-later
// The real wheel page in a window like the app's, for a suite that plays the main process to it.
const { app, BrowserWindow, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

app.on('window-all-closed', () => {});
// Without this, a window that another app covers on screen cannot be captured ("display surface not available").
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const ui = path.join(__dirname, '..', '..', 'src', 'features', 'gesture', 'ui');
const BAND = 64;
const PILL_TEXT = `[...document.querySelectorAll('#tips:not(.off) .tip:not(.off)')].map((t) => t.querySelector('kbd').textContent + ' ' + t.querySelector(t.matches('.next') ? '.turns' : '.opens').textContent).join(', ')`;

async function wheelPage(options) {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 400, height: 400 + 2 * BAND, x: 200, y: 200, frame: false, transparent: true, skipTaskbar: true, alwaysOnTop: true, ...options,
    webPreferences: { preload: path.join(ui, 'preload.js'), contextIsolation: true, sandbox: true } });
  await win.loadFile(path.join(ui, 'wheel.html'));
  const page = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => fs.writeFileSync(path.join(out, name), await sharp((await win.webContents.capturePage()).toPNG()).flatten({ background: nativeTheme.shouldUseDarkColors ? '#1b1b1d' : '#d9d6d0' }).toBuffer());
  return { win, page, shot };
}

module.exports = { wheelPage, BAND, PILL_TEXT };
