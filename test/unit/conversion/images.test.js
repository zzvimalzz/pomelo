// SPDX-License-Identifier: AGPL-3.0-or-later
// Pictures through the built-in converter: a photo that a camera stored turned comes out upright, and each page of a TIFF is a page of the PDF or a picture of its own.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const images = require('../../../src/features/conversion/engines/builtin/images');
const { renderPages } = require('../../../src/features/conversion/lib/pdfjs');
const { withContext } = require('../../../src/features/conversion/engine-kit/context');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const dir = tmp.dir('images');
const f = (name) => path.join(dir, name);
const convert = async (name, to, onProgress) => (await images.run({ src: f(name), from: path.extname(name).slice(1), to, dir, base: `out-${path.parse(name).name}`, onProgress }))[0];
const flat = (width, height, background) => sharp({ create: { width, height, channels: 3, background } });
const NAMES = { red: [220, 30, 30], green: [30, 160, 60], blue: [30, 60, 220] };

// The nearest of the three colours at a place given as parts of the width and the height.
async function colourAt(picture, x, y) {
  const { data, info } = await sharp(picture).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const at = (Math.floor(info.height * y) * info.width + Math.floor(info.width * x)) * info.channels;
  const off = (name) => NAMES[name].reduce((sum, v, i) => sum + Math.abs(v - data[at + i]), 0);
  return Object.keys(NAMES).sort((a, b) => off(a) - off(b))[0];
}

async function pagesOf(pdf) {
  const pages = [];
  await renderPages(pdf, { format: 'png', dpi: 72 }, (page) => pages.push(page));
  return pages;
}

// An uncompressed TIFF of one-colour pages. `kind` is the NewSubfileType tag: 1 is a smaller copy of another page, 2 a page of several, 4 a mask.
function tiffOf(pages, { big = false } = {}) {
  const order = big ? 'BE' : 'LE';
  const parts = [Buffer.from(big ? 'MM\0*' : 'II*\0', 'latin1'), Buffer.alloc(4)];
  let length = 8, link = parts[1], linkAt = 0;
  const add = (part) => { parts.push(part); length += part.length; };
  for (const { width, height, colour, kind = 0 } of pages) {
    const bits = length;
    const depth = Buffer.alloc(6);
    [0, 2, 4].forEach((at) => depth[`writeUInt16${order}`](8, at));
    add(depth);
    const pixels = length;
    add(Buffer.concat(Array(width * height).fill(Buffer.from(NAMES[colour]))));
    if (length % 2) add(Buffer.alloc(1));
    const tags = [[254, 4, 1, kind], [256, 4, 1, width], [257, 4, 1, height], [258, 3, 3, bits], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, pixels], [277, 3, 1, 3], [278, 4, 1, height], [279, 4, 1, width * height * 3]];
    link[`writeUInt32${order}`](length, linkAt);
    const directory = Buffer.alloc(2 + tags.length * 12 + 4);
    directory[`writeUInt16${order}`](tags.length, 0);
    tags.forEach(([tag, type, count, value], i) => {
      const at = 2 + i * 12;
      directory[`writeUInt16${order}`](tag, at);
      directory[`writeUInt16${order}`](type, at + 2);
      directory[`writeUInt32${order}`](count, at + 4);
      directory[type === 3 && count === 1 ? `writeUInt16${order}` : `writeUInt32${order}`](value, at + 8);
    });
    link = directory; linkAt = directory.length - 4;
    add(directory);
  }
  return Buffer.concat(parts);
}

(async () => {
  console.log('a photo stored turned');
  const half = await flat(40, 40, 'rgb(30, 60, 220)').png().toBuffer();
  const photo = await flat(80, 40, 'rgb(220, 30, 30)').composite([{ input: half, left: 40, top: 0 }]).png().toBuffer();
  for (const [name, orientation] of [['turned.jpg', 6], ['mirrored.jpg', 2], ['turned.webp', 6]]) await sharp(photo).withMetadata({ orientation }).toFile(f(name));
  for (const to of ['png', 'webp', 'avif', 'tiff', 'bmp', 'gif', 'pdf']) {
    const out = await convert('turned.jpg', to);
    let shown = out;
    if (to === 'pdf') [shown] = await pagesOf(out);
    if (to === 'bmp') { const { data, width, height } = await images.readImage(out, { maxEdge: 1000 }); shown = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer(); }
    const { width, height, orientation = 1 } = await sharp(shown).metadata();
    const ends = [await colourAt(shown, 0.5, 0.2), await colourAt(shown, 0.5, 0.8)];
    expect(`jpg to ${to}: it is upright, red above blue`, height === width * 2 && orientation === 1 && ends.join() === 'red,blue', `${width} x ${height}, orientation ${orientation}, ${ends}`);
  }
  const mirrored = await convert('mirrored.jpg', 'png');
  expect('a mirrored one is put right too', await colourAt(mirrored, 0.2, 0.5) === 'blue' && await colourAt(mirrored, 0.8, 0.5) === 'red');
  const still = await sharp(await convert('turned.webp', 'gif')).metadata();
  expect('a still WEBP to GIF is upright', still.width === 40 && still.height === 80, `${still.width} x ${still.height}`);
  const frames = Buffer.concat([await flat(30, 20, '#d00').raw().toBuffer(), await flat(30, 20, '#00d').raw().toBuffer()]);
  await sharp(frames, { raw: { width: 30, height: 40, channels: 3, pageHeight: 20 } }).withMetadata({ orientation: 6 }).webp().toFile(f('moving.webp'));
  const moving = await sharp(await convert('moving.webp', 'gif'), { animated: true }).metadata();
  expect('an animated WEBP keeps its frames', moving.pages === 2 && moving.pageHeight === 20, `${moving.pages} pages of ${moving.pageHeight}`);

  console.log('a TIFF with several pages to PDF');
  const scan = [{ width: 60, height: 80, colour: 'red' }, { width: 80, height: 60, colour: 'green', kind: 2 }, { width: 60, height: 80, colour: 'blue' }];
  for (const big of [false, true]) {
    const name = big ? 'motorola.tiff' : 'intel.tiff';
    fs.writeFileSync(f(name), tiffOf(scan, { big }));
    const progress = [];
    const pages = await pagesOf(await convert(name, 'pdf', (p) => progress.push(p)));
    const seen = await Promise.all(pages.map((page) => colourAt(page, 0.5, 0.5)));
    const wide = await Promise.all(pages.map(async (page) => { const m = await sharp(page).metadata(); return m.width > m.height; }));
    expect(`${name}: every page is there, in order and in its own shape`, seen.join() === 'red,green,blue' && wide.join() === 'false,true,false', `${seen} ${wide}`);
    expect(`${name}: progress goes from page to page`, progress.length === 3 && progress.every((p, i) => p >= 0 && p < 1 && (!i || p > progress[i - 1])), progress.join());
  }
  const small = { width: 30, height: 40, kind: 1 };
  fs.writeFileSync(f('copies.tiff'), tiffOf([scan[0], { ...small, colour: 'green' }, { ...small, colour: 'green', kind: 4 }, scan[2]]));
  const kept = await Promise.all((await pagesOf(await convert('copies.tiff', 'pdf'))).map((page) => colourAt(page, 0.5, 0.5)));
  expect('a smaller copy and a mask stored in the file are no pages', kept.join() === 'red,blue', kept.join());
  fs.writeFileSync(f('only-copies.tiff'), tiffOf([{ ...small, colour: 'green' }]));
  expect('a TIFF of nothing but a smaller copy still gives its first page', (await pagesOf(await convert('only-copies.tiff', 'pdf'))).length === 1);
  await sharp(photo).resize(1200, 600).tiff({ pyramid: true, tile: true }).toFile(f('pyramid.tiff'));
  expect('a TIFF that holds itself in several sizes is one page', (await pagesOf(await convert('pyramid.tiff', 'pdf'))).length === 1);
  await sharp(photo).withMetadata({ orientation: 6 }).tiff().toFile(f('turned.tiff'));
  const [upright] = await pagesOf(await convert('turned.tiff', 'pdf'));
  expect('a TIFF stored turned is upright', await colourAt(upright, 0.5, 0.2) === 'red' && await colourAt(upright, 0.5, 0.8) === 'blue');
  for (const to of ['png', 'jpg', 'webp', 'avif', 'bmp', 'gif']) {
    const outs = await images.run({ src: f('intel.tiff'), from: 'tiff', to, dir, base: 'three' });
    const seen = await Promise.all(outs.map((out) => (to === 'bmp' ? fs.readFileSync(out).readInt32LE(18) : colourAt(out, 0.5, 0.5))));
    expect(`to ${to.toUpperCase()}: each page is a picture, in a folder of its own`, seen.join() === (to === 'bmp' ? '60,80,60' : 'red,green,blue') && outs.every((out, i) => out === path.join(dir, `three (${to.toUpperCase()})`, `three-${i + 1}.${to}`)), `${seen} ${outs.map((out) => path.relative(dir, out))}`);
  }
  const single = await images.run({ src: f('pyramid.tiff'), from: 'tiff', to: 'png', dir, base: 'single' });
  expect('a TIFF with one page gives one picture beside it', single.join() === f('single.png') && (await sharp(single[0]).metadata()).width === 1200, single.join());
  const cancel = new AbortController();
  const stopped = await withContext({ signal: cancel.signal, outputs: [] }, () => convert('intel.tiff', 'pdf', () => cancel.abort())).then(() => 'finished', (e) => e.name);
  expect('a cancel stops it before the next page', stopped === 'CancelledError', stopped);

  finish();
})();
