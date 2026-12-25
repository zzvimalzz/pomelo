// SPDX-License-Identifier: AGPL-3.0-or-later
// The exact pixels of a picture, whatever its colours are stored as, also of one of its pages or frames, and the worker that draws one channel or one bit of them, their
// grain and their spectrum.
//   node test/unit/image-forensics/planes.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const sharp = require('sharp');
const { readImage } = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');
const { pagedTiff } = require('../../support/paged-tiff');

const root = dir('forensics-planes');
const [spectrumCode, planesCode] = ['spectrum.js', 'planes.js'].map((name) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui', name), 'utf8'));

function part(name, data) {
  const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([size, body, sum]);
}
// A PNG with exactly these values. type: its colour type, where 0 is grey, 2 RGB, 3 a palette and 6 RGBA.
function png(name, width, type, values, extra = []) {
  const channels = { 0: 1, 2: 3, 3: 1, 6: 4 }[type], height = values.length / width / channels, head = Buffer.alloc(13), rows = [];
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, type, 0, 0, 0], 8);
  for (let y = 0; y < height; y++) rows.push(Buffer.from([0]), Buffer.from(values.slice(y * width * channels, (y + 1) * width * channels)));
  const file = path.join(root, name);
  fs.writeFileSync(file, Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), ...extra, part('IDAT', zlib.deflateSync(Buffer.concat(rows))), part('IEND', Buffer.alloc(0))]));
  return file;
}
const mixed = (count) => Uint8Array.from({ length: count }, (_, i) => (i * 7919 + (i >> 3) * 104729 + (i >> 7) * 31) % 256);
const rgba = (count, of) => Uint8Array.from({ length: count * 4 }, (_, i) => of(i >> 2, i % 4));
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const greysOf = (shown, w, h) => Array.from({ length: w * h }, (_, i) => shown.at(i % w, Math.floor(i / w)));
const exact = (file) => readImage(file, { maxEdge: 16384, exact: true });

// Starts the worker on some pixels. Gives ask(what), which resolves { width, height, at(x, y) } with the shade of each point.
function open(pixels, width, height, factor, bitmapOf = async (image) => image) {
  let answer;
  class ImageData { constructor(...args) { const [w, h] = args.slice(-2); Object.assign(this, { data: args.length === 3 ? args[0] : new Uint8ClampedArray(w * h * 4), width: w, height: h }); } }
  const self = { postMessage: (data) => { answer = data; }, importScripts: () => vm.runInContext(spectrumCode, context) }, context = vm.createContext({ self, ImageData, createImageBitmap: bitmapOf });
  vm.runInContext(planesCode, context);
  self.onmessage({ data: { pixels: Uint8Array.from(pixels).buffer, width, height, factor } });
  return async (what) => {
    await self.onmessage({ data: { id: 1, ...what } });
    if (answer.failed) return answer;
    const { answer: { data, width: w, height: h } } = answer;
    return { width: w, height: h, at: (x, y) => data[(y * w + x) * 4], grey: data.every((v, i) => (i % 4 === 3 ? v === 255 : v === data[i - i % 4])) };
  };
}

(async () => {
  const W = 40, H = 24, N = W * H;

  console.log('the pixels as they are in the file');
  const colours = mixed(N * 3);
  const wanted = rgba(N, (i, c) => (c === 3 ? 255 : colours[i * 3 + c]));
  expect('RGB', same((await exact(png('rgb.png', W, 2, colours))).data, wanted));
  const clear = mixed(N * 4), through = await exact(png('rgba.png', W, 6, clear));
  expect('RGBA, with the colour under what is fully transparent', same(through.data, clear) && through.hasAlpha && clear.some((v, i) => i % 4 === 3 && v === 0));
  const greys = mixed(N);
  expect('grey, the same in each channel', same((await exact(png('grey.png', W, 0, greys))).data, rgba(N, (i, c) => (c === 3 ? 255 : greys[i]))));
  const table = mixed(768), index = mixed(N);
  expect('a palette, with the colour of each entry', same((await exact(png('palette.png', W, 3, index, [part('PLTE', Buffer.from(table))]))).data, rgba(N, (i, c) => (c === 3 ? 255 : table[index[i] * 3 + c]))));
  const { icc } = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#808080' } }).withIccProfile('p3').png().toBuffer().then((data) => sharp(data).metadata());
  const wide = png('wide.png', W, 2, colours, [part('iCCP', Buffer.concat([Buffer.from('p3\0\0'), zlib.deflateSync(icc)]))]);
  expect('a wide-gamut profile is left out of it', same((await exact(wide)).data, wanted));
  const converted = await readImage(wide, { maxEdge: 16384 }), plain = await readImage(path.join(root, 'rgb.png'), { maxEdge: 16384 });
  expect('while the picture on show is converted by it, and says so', !same(converted.data, wanted) && converted.profile);
  expect('without a profile the picture on show has the values in the file', same(plain.data, wanted) && !plain.profile);
  const paged = path.join(root, 'paged.tif'), second = mixed(30 * 50 * 3);
  fs.writeFileSync(paged, pagedTiff([{ width: W, height: H, data: Buffer.from(colours) }, { width: 30, height: 50, data: Buffer.from(second) }]));
  const pages = await Promise.all([0, 1].map((page) => readImage(paged, { maxEdge: 16384, exact: true, page })));
  expect('each page of a TIFF, in its own size', same(pages[0].data, wanted) && same(pages[1].data, rgba(1500, (i, c) => (c === 3 ? 255 : second[i * 3 + c]))) && pages.map((one) => `${one.width}x${one.height}/${one.pages}`).join() === '40x24/2,30x50/2', JSON.stringify(pages.map(({ width, height, pages: many }) => [width, height, many])));
  const frames = mixed(N * 4 * 3).map((v, i) => v ^ Math.floor(i / (N * 4)) * 85), moving = path.join(root, 'moving.webp');
  await sharp(Buffer.from(frames), { raw: { width: W, height: H * 3, channels: 4, pageHeight: H } }).webp({ lossless: true, exact: true, delay: [100, 100, 100] }).toFile(moving);
  const last = await readImage(moving, { maxEdge: 16384, exact: true, page: 2 }), visible = (data) => data.map((v, i) => (data[i | 3] ? v : 0));
  expect('a frame of a WebP, also where it is partly clear', same(visible(last.data), visible(frames.subarray(N * 8))) && last.pages === 3);
  expect('without a page both are refused, as the picture editor needs', (await Promise.all([paged, moving].map((file) => readImage(file, { maxEdge: 16384 }).catch((e) => e.code)))).join() === 'ANIMATED,ANIMATED');
  expect('and a page that is not there is an error', (await readImage(paged, { maxEdge: 16384, page: 2 }).catch(() => null)) === null);
  const bmp = path.join(root, 'plain.bmp');
  const stored = Buffer.alloc(54 + N * 3);
  stored.write('BM');
  for (const [at, value] of [[2, stored.length], [10, 54], [14, 40], [18, W], [22, H], [34, N * 3]]) stored.writeUInt32LE(value, at);
  stored.writeUInt16LE(1, 26);
  stored.writeUInt16LE(24, 28);
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) stored[54 + ((H - 1 - Math.floor(i / W)) * W + i % W) * 3 + 2 - c] = colours[i * 3 + c];
  fs.writeFileSync(bmp, stored);
  expect('a BMP', same((await exact(bmp)).data, wanted));
  const turned = path.join(root, 'turned.webp');
  await sharp(Buffer.from(colours), { raw: { width: W, height: H, channels: 3 } }).withMetadata({ orientation: 6 }).webp({ lossless: true }).toFile(turned);
  const upright = await exact(turned);
  expect('a turned picture stands upright, each value as it was', upright.width === H && upright.height === W && same(upright.data, rgba(N, (i, c) => { const x = i % H, y = Math.floor(i / H); return c === 3 ? 255 : colours[((H - 1 - x) * W + y) * 3 + c]; })));

  console.log('channels and bits');
  const one = open(clear, W, H, 1);
  for (const channel of [0, 1, 2, 3]) {
    const shown = await one({ view: 'channels', channel, bit: 0 });
    expect(`channel ${channel} shows its own values`, shown.width === W && shown.grey && greysOf(shown, W, H).every((v, i) => v === clear[i * 4 + channel]));
  }
  let right = 0;
  for (let bit = 0; bit < 8; bit++) {
    const shown = await one({ view: 'bits', channel: 1, bit });
    if (shown.grey && greysOf(shown, W, H).every((v, i) => v === (clear[i * 4 + 1] >> bit & 1 ? 255 : 0))) right++;
  }
  expect('each of the eight bits is white where it is set and black where it is not', right === 8, right);

  const letter = (x, y) => x >= 10 && x < 20 && y >= 6 && y < 18;
  const hidden = rgba(N, (i, c) => (c === 3 ? 255 : 128 | (c === 1 && letter(i % W, Math.floor(i / W)) ? 1 : 0)));
  const look = open(hidden, W, H, 1), seen = [];
  for (const channel of [0, 1, 2]) for (let bit = 0; bit < 8; bit++) {
    const shades = greysOf(await look({ view: 'bits', channel, bit }), W, H);
    if (new Set(shades).size > 1) seen.push({ channel, bit, fits: shades.every((v, i) => v === (letter(i % W, Math.floor(i / W)) ? 255 : 0)) });
  }
  expect('a pattern in bit 0 of green shows there and nowhere else', JSON.stringify(seen) === '[{"channel":1,"bit":0,"fits":true}]', JSON.stringify(seen));

  console.log('smaller, and a part');
  const w = 45, h = 31, big = mixed(w * h * 4), factor = 7, small = open(big, w, h, factor);
  // The mean of `of` over the pixels under one of the smaller picture, whose last ones have fewer.
  const mean = (x, y, of) => { let sum = 0, count = 0; for (let b = y * factor; b < Math.min(h, (y + 1) * factor); b++) for (let a = x * factor; a < Math.min(w, (x + 1) * factor); a++) { sum += of(big[(b * w + a) * 4 + 2]); count++; } return Math.round(sum / count); };
  const fits = (shown, of) => shown.width === 7 && shown.height === 5 && greysOf(shown, 7, 5).every((v, i) => v === mean(i % 7, Math.floor(i / 7), of));
  let means = 0;
  for (let bit = 0; bit < 8; bit++) if (fits(await small({ view: 'bits', channel: 2, bit }), (v) => (v >> bit & 1) * 255)) means++;
  expect('a small copy has the mean of what is under it, at the edges too', means === 8 && fits(await small({ view: 'channels', channel: 2 }), (v) => v), means);
  const area = await small({ view: 'bits', channel: 3, bit: 5, area: { x: 11, y: 9, w: 20, h: 12, factor: 1 } });
  expect('an area has each of its pixels', area.width === 20 && area.height === 12 && greysOf(area, 20, 12).every((v, i) => v === (big[((9 + Math.floor(i / 20)) * w + 11 + i % 20) * 4 + 3] >> 5 & 1 ? 255 : 0)));
  const all = open(new Uint8Array(49 * 4).fill(255), 7, 7, 7);
  expect('a full box is white in every bit', (await all({ view: 'bits', channel: 0, bit: 3 })).at(0, 0) === 255 && (await all({ view: 'bits', channel: 0, bit: 7 })).at(0, 0) === 255);
  const full = await open(clear, W, H, 1, async () => { throw new Error('no memory'); })({ view: 'bits', channel: 0, bit: 0 });
  expect('a drawing there is no memory for is said to have failed', full.failed === true);

  console.log('the grain and the spectrum');
  const light = (x, y) => { const i = (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4; return big[i] * 77 + big[i + 1] * 150 + big[i + 2] * 29; };
  const grain = (x, y) => { const near = [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((a) => light(x + a, y + b))).sort((a, b) => a - b); return Math.min(255, Math.abs(light(x, y) - near[4]) * 12 >> 8); };
  const grey1 = open(big, w, h, 1), noisy = await grey1({ view: 'noise' });
  expect('the grain is how far each pixel is from the middle one of the nine round it', noisy.width === w && noisy.grey && greysOf(noisy, w, h).every((v, i) => v === grain(i % w, Math.floor(i / w))));
  const piece = await grey1({ view: 'noise', area: { x: 11, y: 9, w: 20, h: 12, factor: 1 } });
  expect('an area of it is the same as that area of the whole', piece.width === 20 && piece.height === 12 && greysOf(piece, 20, 12).every((v, i) => v === noisy.at(11 + i % 20, 9 + Math.floor(i / 20))));
  const less = await small({ view: 'noise' }), under = (x, y) => { const all = []; for (let b = y * factor; b < Math.min(h, (y + 1) * factor); b++) for (let a = x * factor; a < Math.min(w, (x + 1) * factor); a++) all.push(grain(a, b)); return all.reduce((sum, v) => sum + v) / all.length; };
  expect('and a small copy has its mean', less.width === 7 && less.height === 5 && greysOf(less, 7, 5).every((v, i) => Math.abs(v - under(i % 7, Math.floor(i / 7))) <= .5));
  const flat = await open(rgba(N, (i, c) => (c === 3 ? 255 : 90)), W, H, 1)({ view: 'noise' });
  expect('one colour has no grain', greysOf(flat, W, H).every((v) => v === 0));

  // 1 in 8 pixels across and 1 in 16 down, which is 128 and 64 points from the middle of 1024. The grain comes before the rounding, which makes dots of its own without it.
  let seed = 1;
  const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return (seed >> 8 & 0xffff) / 0x4000; };
  const wave = async (wide1, high) => {
    const waves = rgba(wide1 * high, (i, c) => (c === 3 ? 255 : Math.round(128 + 60 * Math.cos(2 * Math.PI * (i % wide1 / 8 + Math.floor(i / wide1) / 16)) + noise())));
    const shown = await open(waves, wide1, high, 1)({ view: 'spectrum' }), bright = [];
    for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) if (shown.at(x, y) === 255) bright.push([x, y]);
    const near = (x, y) => bright.filter(([a, b]) => Math.hypot(a - x, b - y) < 24).length, dots = [near(640, 576), near(384, 448)];
    return { size: [shown.width, shown.height].join(), dots: dots.every(Boolean) && dots[0] + dots[1] === bright.length, bright: bright.length };
  };
  for (const [wide1, high] of [[1024, 1024], [1500, 1100], [400, 300]]) {
    const found = await wave(wide1, high);
    expect(`a wave in ${wide1} x ${high} pixels is two dots in the right place`, found.size === '1024,1024' && found.dots, JSON.stringify(found));
  }
  const dull = await open(rgba(N, (i, c) => (c === 3 ? 255 : 90)), W, H, 1)({ view: 'spectrum' });
  expect('one colour repeats nothing', dull.width === 1024 && new Set(greysOf(dull, 1024, 1024)).size === 1);

  finish();
})().catch((e) => { console.error(e); finish(1); });
