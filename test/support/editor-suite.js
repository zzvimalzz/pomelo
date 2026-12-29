// SPDX-License-Identifier: AGPL-3.0-or-later
// What the two suites of the picture editor's window share: the pictures they open, the mouse and the state of the window.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { js, key, until, hand, sleep } = require('./editor-window');
const { dir: tmpDir } = require('./tmp');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = tmpDir('editor');

const shot = async (win, name) => fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG());
const put = (name, buffer) => { const file = path.join(root, name); fs.writeFileSync(file, buffer); return file; };
const is = (got, want) => JSON.stringify(got) === JSON.stringify(want);
const near = (c, [r, g, b], tolerance = 24) => Math.abs(c[0] - r) <= tolerance && Math.abs(c[1] - g) <= tolerance && Math.abs(c[2] - b) <= tolerance;

async function makePictures() {
  const photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 40, g: 120, b: 220 } } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const glass = Buffer.alloc(800 * 600 * 4);
  for (let y = 0; y < 600; y++) for (let x = 400; x < 800; x++) glass.set([230, 80, 110, 255], (y * 800 + x) * 4);
  const gif = Buffer.concat([
    Buffer.from('GIF89a', 'latin1'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255]),
    ...[0, 1].map(() => Buffer.from([0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0])),
    Buffer.from([0x3b]),
  ]);
  const ramp = Buffer.alloc(200 * 100 * 3);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x++) ramp.set([x, y, 128], (y * 200 + x) * 3);
  const square = Buffer.alloc(512 * 512 * 3);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) square.set([x >> 1, y >> 1, (x + y) >> 2], (y * 512 + x) * 3);
  const dated = await sharp({ create: { width: 100, height: 60, channels: 3, background: { r: 90, g: 90, b: 200 } } }).withExif({ IFD0: { Make: 'Pomelo test camera', DateTime: '2024:05:17 14:03:00' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const small = await sharp({ create: { width: 50, height: 50, channels: 3, background: { r: 200, g: 60, b: 90 } } }).png().toBuffer();
  const halves = Buffer.alloc(200 * 100 * 3);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x++) halves.fill(x < 100 ? 50 : 205, (y * 200 + x) * 3, (y * 200 + x) * 3 + 3);
  const speckled = Buffer.alloc(512 * 512 * 3);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) speckled.fill((x + y) % 2 ? 131 : 125, (y * 512 + x) * 3, (y * 512 + x) * 3 + 3);
  const long = Buffer.alloc(6000 * 100 * 3);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 6000; x++) long.fill(x < 3000 ? 50 : 205, (y * 6000 + x) * 3, (y * 6000 + x) * 3 + 3);
  return {
    long: put('long.png', await sharp(long, { raw: { width: 6000, height: 100, channels: 3 } }).png().toBuffer()),
    speckled: put('speckled.png', await sharp(speckled, { raw: { width: 512, height: 512, channels: 3 } }).png().toBuffer()),
    red: put('red.png', await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer()),
    halves: put('halves.png', await sharp(halves, { raw: { width: 200, height: 100, channels: 3 } }).png().toBuffer()),
    grey: put('grey.png', await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 128, g: 128, b: 128 } } }).png().toBuffer()),
    photo: put('photo.jpg', photo),
    glass: put('glass.png', await sharp(glass, { raw: { width: 800, height: 600, channels: 4 } }).png().toBuffer()),
    still: put('still.gif', await sharp(Buffer.alloc(200 * 100 * 3, 128), { raw: { width: 200, height: 100, channels: 3 } }).gif().toBuffer()),
    moving: put('moving.gif', gif),
    wide: put('wide.png', await sharp({ create: { width: 16400, height: 1, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer()),
    flat: put('flat.jpg', await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 60, g: 140, b: 220 } } }).jpeg().toBuffer()),
    ramp: put('ramp.png', await sharp(ramp, { raw: { width: 200, height: 100, channels: 3 } }).png().toBuffer()),
    square: put('square.png', await sharp(square, { raw: { width: 512, height: 512, channels: 3 } }).png().toBuffer()),
    dated: put('dated.jpg', dated),
    readonly: put('locked.png', small),
    many: Array.from({ length: 11 }, (_, n) => put(`small-${n}.png`, small)),
  };
}

function grips(win) {
  const state = () => js(win(), `({ undo: !document.getElementById('undo').disabled, redo: !document.getElementById('redo').disabled, save: !document.getElementById('savebtn').hidden, dot: !document.getElementById('imgdot').hidden, compare: !document.getElementById('compare').disabled, reset: !document.querySelector('#cropreset').disabled })`);
  const { mouse } = hand(win);
  const rectOf = (selector) => js(win(), `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, dpr: devicePixelRatio }; })()`);
  const press = async (from, to) => {
    mouse('mouseMove', from);
    mouse('mouseDown', from);
    for (let n = 1; n <= 8; n++) { mouse('mouseMove', [from[0] + ((to[0] - from[0]) * n) / 8, from[1] + ((to[1] - from[1]) * n) / 8], true); await sleep(30); }
    await sleep(300);
  };
  const release = async (to) => {
    mouse('mouseUp', to);
    await sleep(600);
  };
  const drag = async (from, to) => {
    await press(from, to);
    await release(to);
  };
  const inFocus = (k, { ctrl = false, shift = false, times = 1 } = {}) => js(win(), `(() => { for (let n = 0; n < ${times}; n++) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', ctrlKey: ${ctrl}, shiftKey: ${shift}, bubbles: true, cancelable: true })); })()`);
  const pngCopy = async (file) => {
    await key(win(), 'S', true, true);
    await sleep(500);
    await js(win(), `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'PNG').click()`);
    await js(win(), `document.querySelector('.card .btn.primary').click()`);
    await until('the copy', () => fs.existsSync(file));
    await sleep(500);
  };
  // Whether anything glides follows a Windows setting, which is off on a build server, so a check that watches a glide says what it wants.
  const motion = async (value) => {
    if (!win().webContents.debugger.isAttached()) win().webContents.debugger.attach('1.3');
    await win().webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    // Turning animations on replays the first picture's entrance, which draws the frame smaller while it runs.
    await sleep(500);
  };
  return { state, rectOf, press, release, drag, inFocus, pngCopy, motion };
}

module.exports = { out, root, shot, is, near, makePictures, grips };
