// SPDX-License-Identifier: AGPL-3.0-or-later
// What is under a redaction cannot be found again: two pictures that differ only there, and in their details, are drawn by the editor's own
// shader with every adjustment turned up and saved through its own Save, and must give the same file, byte for byte, in every format.
//   npx electron test/integration/image-editor/redact.test.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { createImages } = require('../../../src/features/image-editor/images');
const { createSave } = require('../../../src/features/image-editor/save');
const { readImage, writeImage, uniquePath, extOf, detectEngines } = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

app.on('window-all-closed', () => {});
const root = dir('redact');
const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-editor', 'ui');
const W = 480, H = 360;
const REDACT = [
  { kind: 'box', cx: 130, cy: 90, w: 150, h: 40, angle: 0, style: 'solid', colour: '#17171a' },
  // Right under the first, so the places it would take its colours from are covered.
  { kind: 'box', cx: 130, cy: 137, w: 150, h: 44, angle: 0, style: 'frosted', colour: '#17171a' },
  { kind: 'box', cx: 320, cy: 120, w: 160, h: 70, angle: 12, style: 'frosted', colour: '#17171a' },
  { kind: 'brush', points: [[80, 240], [180, 262], [260, 230]], size: 34, style: 'frosted', colour: '#17171a' },
  { kind: 'brush', points: [[380, 280], [420, 300]], size: 20, style: 'solid', colour: '#e84d6f' },
];
const FORMATS = ['png', 'jpg', 'webp', 'avif', 'tiff', 'bmp', 'gif', 'pdf', 'heic'];

app.whenReady().then(async () => {
  detectEngines();
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('about:blank');
  for (const file of ['geometry', 'backdrop-model', 'model', 'curves', 'backdrop-draw', 'shaders', 'programs', 'burn', 'mask', 'pomelo-emoji', 'shapes', 'marks', 'render']) await win.webContents.executeJavaScript(`${fs.readFileSync(path.join(ui, `${file}.js`), 'utf8')};0`);
  const page = (code) => win.webContents.executeJavaScript(code);

  // Where the redactions are, as the page works it out, so the pictures can differ under every covered pixel and nowhere else.
  const covered = await page(`(() => { const items = ${JSON.stringify(REDACT)}, out = new Uint8Array(${W * H}); for (let y = 0; y < ${H}; y++) for (let x = 0; x < ${W}; x++) out[y * ${W} + x] = items.some((i) => window.editorBurn.covers(i, x, y)) ? 1 : 0; return out; })()`);
  async function original(name, seed) {
    const pixels = Buffer.alloc(W * H * 4);
    let n = seed;
    const next = () => (n = (n * 16807) % 2147483647) % 256;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pixels.set(covered[y * W + x] ? [next(), next(), next(), 255] : [(x * 5) % 256, (y * 7 + x) % 256, (x * y) % 256, 255], (y * W + x) * 4);
    const file = path.join(root, name, 'letter.png');
    fs.mkdirSync(path.dirname(file));
    await sharp(pixels, { raw: { width: W, height: H, channels: 4 } }).withExif({ IFD0: { Copyright: `kept by ${name}`, ImageDescription: name } }).png().toFile(file);
    return file;
  }
  const files = [await original('first', 11), await original('second', 4711)];

  let suggested = null;
  const images = createImages({ readImage, extOf });
  const { save } = createSave({ images, writeImage, uniquePath, chooseSavePath: async (file) => (suggested = file), show: async () => false, notify: () => {}, log: () => {} });

  const drawn = (pixels, edit) => page(`(() => {
    const M = window.editorModel, base = M.neutral(), top = Object.fromEntries(Object.entries(M.RANGES).map(([key, [, high]]) => [key, high]));
    const full = { ...base, ...top, exposure: 0.8, preset: { id: 'dramatic', amount: 100 },
      grading: { shadows: { hue: 200, amount: 100 }, midtones: { hue: 90, amount: 100 }, highlights: { hue: 20, amount: 100 }, balance: 40 },
      curve: { ...base.curve, rgb: [[0, 0.1], [0.4, 0.7], [1, 0.9]], r: [[0, 0], [0.5, 0.3], [1, 1]] },
      mixer: Object.fromEntries(M.BANDS.map((band) => [band, { hue: 60, sat: 80, lum: 40 }])) };
    const { redact, geometry, plain, cutout = null, backdrop } = ${JSON.stringify(edit)};
    const edit = { ...(plain ? base : full), redact, cutout, backdrop: { ...base.backdrop, ...backdrop }, geometry: { ...base.geometry, ...geometry } };
    const pixels = Uint8Array.from(atob('${Buffer.from(pixels).toString('base64')}'), (c) => c.charCodeAt(0));
    // A mask as the model would make it: a soft round subject, and under the redactions what the covered pixels made of it.
    const data = new Uint8Array(${W * H}), hidden = Uint8Array.from(atob('${Buffer.from(covered).toString('base64')}'), (c) => c.charCodeAt(0));
    for (let i = 0; i < data.length; i++) data[i] = hidden[i] ? pixels[i * 4] : Math.max(0, Math.min(255, (190 - Math.hypot(i % ${W} - 200, i / ${W} - 180)) * 12));
    return window.editorRender.exportPixels({ width: ${W}, height: ${H}, pixels, mask: { width: ${W}, height: ${H}, data } }, edit);
  })()`);

  // The bytes of the file each original gives. A PDF holds the time it was made, so the clock stands still.
  async function saved(edit, format, options) {
    const made = [];
    for (const file of files) {
      const { token } = await images.open(file);
      const { width, height, rgba } = await drawn(images.get(token).data, edit);
      const Clock = global.Date;
      if (format === 'pdf') global.Date = class extends Clock { constructor(...args) { super(...(args.length ? args : [0])); } };
      let result;
      try {
        result = await save(token, rgba, { mode: 'copy', format, width, height, redacted: edit.redact.length > 0, ...options });
      } finally { global.Date = Clock; }
      images.close(token);
      if (result.stop === 'engine') return null;
      made.push(result.ok ? fs.readFileSync(suggested) : Buffer.from(JSON.stringify([result, file])));
      if (result.ok) fs.rmSync(suggested);
    }
    return made;
  }
  const same = ([a, b]) => a.length > 200 && a.equals(b);

  console.log('two pictures that differ only under the redactions');
  const open = await saved({ redact: [], geometry: {} }, 'png');
  expect('without redactions they give different files', !open[0].equals(open[1]));
  const turned = { rotate: 90, flipH: true, angle: 7, crop: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } };
  for (const format of FORMATS) {
    const plain = await saved({ redact: REDACT, geometry: {} }, format, format === 'jpg' ? { quality: 100 } : {});
    if (!plain) { console.log(`  skip ${format}: its engine is not installed`); continue; }
    expect(`${format}: the same file with every adjustment turned up`, same(plain), `${plain.map((b) => b.length)}`);
    expect(`${format}: and turned, levelled, cropped and made smaller`, same(await saved({ redact: REDACT, geometry: turned }, format, { longEdge: 150 })));
  }
  const cutout = { edge: 5, strokes: [{ keep: false, size: 40, softness: 80, points: [[60, 90], [200, 250]] }, { keep: true, size: 30, softness: 50, points: [[300, 120], [420, 300]] }] };
  expect('png: the same file with the background removed, brushes and edge included', same(await saved({ redact: REDACT, geometry: {}, cutout }, 'png')) && same(await saved({ redact: REDACT, geometry: turned, cutout }, 'png')));
  for (const kind of ['blur', 'glow']) for (const mask of [null, cutout]) {
    const backdrop = { fill: { kind }, pad: 20, corners: 30, lift: 90, edge: 60, tinted: true, page: '16:9' };
    expect(`png: the same file ${mask ? 'cut out ' : ''}on its own ${kind}, with a shadow of its colour`, same(await saved({ redact: REDACT, geometry: turned, cutout: mask, backdrop }, 'png')));
  }
  const [bare] = await saved({ redact: REDACT, geometry: {}, plain: true }, 'png');
  const meta = await sharp(bare).metadata();
  expect('the copy has none of the original\'s details', !meta.exif && !meta.xmp && !meta.iptc && !bare.includes('kept by'));
  const { data } = await sharp(bare).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)].join();
  expect('a solid box is its colour in the copy, and beside it the picture is as it was', at(130, 90) === '23,23,26,255' && at(10, 10) === '50,80,100,255', `${at(130, 90)} ${at(10, 10)}`);

  finish();
});
