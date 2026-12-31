// SPDX-License-Identifier: AGPL-3.0-or-later
// The views under More and the difference between two pictures, the values a PNG stores, and mixing the frames of an animation.
//   node test/unit/image-forensics/more.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { loadPageScripts, loadPageScriptsWith, askWorker } = require('../../support/page-script');

const script = (name) => path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui', name);
class ImageData { constructor(width, height) { Object.assign(this, { width, height, data: new Uint8ClampedArray(width * height * 4) }); } }
const { create, stepOf, shiftOf } = loadPageScriptsWith({ ImageData, Float64Array, Uint16Array, Uint8ClampedArray }, script('more-planes.js')).forensicsMorePlanes;

const W = 240, H = 160;
let seed = 7;
const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
// of(x, y): the red, green, blue and, if it is not solid, alpha of a pixel.
const draw = (of, width = W, height = H) => { const pixels = new Uint8Array(width * height * 4); for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) pixels.set([...of(x, y), 255].slice(0, 4), i); return { pixels, width, height }; };
const whole = { x: 0, y: 0, w: W, h: H };
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const at = (data, x, y, width = W) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)].join();

function smaller() {
  console.log('one pixel out of every few');
  const hill = (x, y) => { const v = 90 + 60 * Math.sin(x / 31) * Math.cos(y / 23) + (noise() >> 5); return [v, v * .9, v * .7]; };
  const found = Array.from({ length: 7 }, (_, i) => i + 2).map((k) => stepOf(draw((x, y) => (x % k === k - 1 && y % k === 0 ? [250, 240, 90] : hill(x, y))))).map(({ k, x, y }) => `${k} ${x} ${y}`).join();
  expect('the step and the first pixel are found for every step', found === '2 1 0,3 2 0,4 3 0,5 4 0,6 5 0,7 6 0,8 7 0', found);
  const plain = { noise: () => [noise(), noise(), noise()], hill, lines: (x) => [x % 16 < 8 ? 200 : 40, 90, 90], one: () => [70, 80, 90] };
  const told = Object.entries(plain).filter(([, of]) => { const { k, x, y } = stepOf(draw(of)); return k !== 2 || x || y; }).map(([name]) => name);
  expect('in ordinary pictures no step stands out', told.length === 0, told.join());
  const hidden = draw((x, y) => (x % 4 === 2 && y % 4 === 1 ? [255, x, y] : hill(x, y))), shown = create(hidden, {}).views.smaller(0, 0, W, H);
  expect('the view has those pixels alone, each as large as its square', at(shown, 100, 100) === '255,102,101,255' && at(shown, 103, 103) === '255,102,101,255' && at(shown, 104, 100) === '255,106,101,255', at(shown, 100, 100));
  const tiny = [[1, 1], [3, 1], [1, 5]].every(([w, h]) => { const picture = draw(() => [9, 8, 7], w, h), { views } = create(picture, {}); return ['smaller', 'repeats', 'yellow', 'white', 'black'].every((name) => views[name](0, 0, w, h).length === w * h * 4); });
  expect('a picture of a pixel or a line of them has every view too', tiny);
}

function repeats() {
  console.log('taken away from itself');
  const row = Array.from({ length: H }, () => Array.from({ length: W }, noise)), inside = (x, y) => x >= 120 && x < 180 && y >= 40 && y < 100, value = (x, y) => row[y][inside(x, y) ? 200 + x % 40 : x % 47], picture = draw((x, y) => [value(x, y), value(x, y), value(x, y)]);
  const shift = shiftOf(picture), shown = create(picture, {}).views.repeats(0, 0, W, H);
  const light = (x0, y0, w, h) => { let sum = 0; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) sum += shown[(y * W + x) * 4]; return sum / w / h; };
  expect('the shift is the length of the pattern', shift === 47, String(shift));
  expect('what repeats is black, and the shape in it is not', light(48, 40, 70, 60) === 0 && light(125, 45, 40, 50) > 50, `${light(48, 40, 70, 60)} ${light(125, 45, 40, 50)}`);
}

function colours() {
  console.log('yellow, and what lies under it');
  const { views } = create(draw((x) => [[255, 255, 255], [255, 255, 230], [40, 40, 40], [230, 235, 255]][x % 4]), {}), yellow = views.yellow(0, 0, W, H);
  expect('a yellow nobody sees is black, and white, grey and blue are white', [0, 1, 2, 3].map((x) => yellow[x * 4]).join() === '255,0,255,255', [0, 1, 2, 3].map((x) => yellow[x * 4]).join());
  const ghost = create(draw((x) => (x < 100 ? [255, 255, 255, 128] : [0, 0, 0, 0])), {}).views, [white, black] = [ghost.white(0, 0, W, H), ghost.black(0, 0, W, H)];
  expect('the picture on white and on black', [at(white, 5, 5), at(black, 5, 5), at(white, 150, 5), at(black, 150, 5)].join(' ') === '255,255,255,255 128,128,128,255 255,255,255,255 0,0,0,255', [at(white, 5, 5), at(black, 5, 5)].join(' '));
  const picture = draw(() => [noise(), noise(), noise(), noise()]), kept = { palette: { data: Uint8Array.from({ length: W * H }, noise), channels: 1 }, lower: { data: Uint8Array.from({ length: W * H * 3 }, noise), channels: 3 }, average: { data: Uint8Array.from({ length: W * H * 3 }, noise), channels: 3 } }, all = create(picture, kept).views;
  const differs = ['white', 'black', 'palette', 'lower', 'average', 'smaller', 'repeats', 'yellow'].filter((name) => { const full = all[name](0, 0, W, H), part = all[name](31, 17, 60, 40); for (let y = 0; y < 40; y++) if (!same(part.subarray(y * 240, y * 240 + 240), full.subarray(((y + 17) * W + 31) * 4, ((y + 17) * W + 91) * 4))) return true; return false; });
  expect('a part of any view is the same as that part of the whole', differs.length === 0, differs.join());
}

function difference() {
  console.log('the difference between two pictures');
  const first = draw((x, y) => [x, y, 90]), other = (change) => { const copy = Uint8Array.from(first.pixels); change(copy); return copy.buffer; }, planes = create(first, {});
  expect('a copy is the same, and its difference is black', planes.compare(other(() => {}), 'first').count === 0 && planes.difference({ ...whole, factor: 1 }).data.every((v, i) => v === (i % 4 === 3 ? 255 : 0)));
  const dot = other((copy) => { copy[(77 * W + 101) * 4 + 1]++; });
  expect('one pixel that is one step apart counts', planes.compare(dot, 'first').count === 1);
  const small = planes.difference({ ...whole, factor: 7 });
  expect('and is white however small it is drawn', small.width === 35 && small.height === 23 && small.data[(11 * 35 + 14) * 4] === 255 && small.data.filter((v, i) => i % 4 === 0 && v).length === 1);
  const clear = other((copy) => { for (let i = 0; i < 1000; i++) copy[i * 4 + 3] = 254; });
  expect('so does what differs in transparency alone', planes.compare(clear, 'first').count === 1000);
  expect('counting another picture leaves the difference that is kept', planes.compare(dot).count === 1 && planes.difference({ ...whole, factor: 1 }).data[0] === 255);
  planes.compare(other((copy) => { copy[0] += 200; copy[8] += 50; }), 'first');
  const { data } = planes.difference({ x: 0, y: 0, w: 3, h: 1, factor: 1 });
  expect('the furthest value is white and the others are as far as they are', [data[0], data[4], data[8]].join() === '255,0,64', [data[0], data[4], data[8]].join());
  const firsts = () => { const { data: found } = planes.difference({ x: 0, y: 0, w: 4, h: 1, factor: 1 }); return [0, 4, 8, 12].map((at) => found[at]).join(); };
  const both = planes.compare(other((copy) => { copy[0] += 2; copy[4]++; }), 'next');
  expect('two pictures together show where one of them differs, a faint one as strong as the other', both.count === 2 && both.any === 3 && firsts() === '255,128,64,0', `${JSON.stringify(both)} ${firsts()}`);
  expect('a copy adds nothing to them', planes.compare(other(() => {}), 'next').any === 3 && firsts() === '255,128,64,0');
  expect('and another first one begins again', planes.compare(other((copy) => { copy[12]++; }), 'first').any === 1 && firsts() === '0,0,0,255', firsts());
}

const part = (name, data) => { const body = Buffer.concat([Buffer.from(name), data]), ends = Buffer.alloc(8); ends.writeUInt32BE(data.length); ends.writeUInt32BE(zlib.crc32(body), 4); return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]); };
// rows: the bytes of each row, which gets the filter of its turn, or `filter` for all.
function png({ width, height, depth, type, laced = 0, rows, filter, end = rows.length }) {
  const head = Buffer.alloc(13), channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], step = Math.max(1, channels * depth >> 3), out = [];
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([depth, type, 0, 0, laced], 8);
  rows.slice(0, end).forEach((row, y) => {
    const kind = filter ?? y % 5, over = rows[y - 1] ?? new Uint8Array(row.length);
    out.push(kind, ...row.map((value, i) => {
      const [a, b, c] = [row[i - step] ?? 0, over[i], i < step ? 0 : over[i - step]], p = a + b - c, [pa, pb, pc] = [a, b, c].map((one) => Math.abs(p - one));
      return value - [0, a, b, a + b >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind > 4 ? 0 : kind] & 255;
    }));
  });
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), part('IDAT', zlib.deflateSync(Buffer.from(out)))]);
}
async function rowsOf(bytes, width, height) {
  const { id, answer } = await askWorker([script('png-parts.js'), script('png-rows.js')], [{ bytes: Uint8Array.from(bytes).buffer, width, height }, { id: 3 }]);
  return id === 3 && answer;
}

async function stored() {
  console.log('what a PNG stores');
  const width = 37, height = 23;
  for (const depth of [1, 2, 4, 8]) {
    const numbers = Array.from({ length: height }, () => Array.from({ length: width }, () => noise() & (1 << depth) - 1)), top = Math.max(...numbers.flat());
    const rows = numbers.map((row) => { const bytes = Array(Math.ceil(width * depth / 8)).fill(0); row.forEach((n, x) => { bytes[x * depth >> 3] |= n << 8 - depth - (x * depth & 7); }); return bytes; });
    const found = await rowsOf(png({ width, height, depth, type: 3, rows }), width, height);
    expect(`the numbers of a palette of ${1 << depth}, whatever the filter`, found.channels === 1 && same(found.data, numbers.flat().map((n) => Math.round(n * 255 / top))));
  }
  for (const [type, channels, kept] of [[0, 1, 1], [2, 3, 3], [4, 2, 1], [6, 4, 3]]) {
    const values = Array.from({ length: height }, () => Array.from({ length: width * channels * 2 }, noise)), found = await rowsOf(png({ width, height, depth: 16, type, rows: values }), width, height);
    const lower = values.flatMap((row) => Array.from({ length: width }, (_, x) => Array.from({ length: kept }, (_, c) => row[(x * channels + c) * 2 + 1])).flat());
    expect(`the lower bytes of 16 bits in ${channels} channels, without the transparency`, found.channels === kept && same(found.data, lower));
  }
  const rows = Array.from({ length: height }, () => Array.from({ length: width }, noise)), plain = { width, height, depth: 8, type: 3, rows }, good = png(plain), full = await rowsOf(good, width, height);
  const filled = ({ data }) => { let n = data?.length ?? 0; while (n && !data[n - 1]) n--; return Math.ceil(n / width); };
  const cut = await rowsOf(good.subarray(0, 500), width, height), short = await rowsOf(png({ ...plain, end: 9 }), width, height);
  expect('of one that is cut off come the rows before that', filled(cut) > 3 && filled(cut) < height && filled(short) === 9, `${filled(cut)} ${filled(short)}`);
  const bomb = await rowsOf(png({ ...plain, rows: [...rows, ...Array.from({ length: 400000 }, () => Array(37).fill(0))], filter: 0 }), width, height);
  expect('one that unpacks to more than it says ends where it should', bomb.data.length === width * height && same(bomb.data, full.data));
  expect('a filter that does not exist ends it', filled(await rowsOf(png({ ...plain, filter: 9 }), width, height)) === 0);
  const refused = await Promise.all([rowsOf(png({ ...plain, laced: 1 }), width, height), rowsOf(good, width + 1, height), rowsOf(good, width, height * 1000), rowsOf(png({ ...plain, type: 0 }), width, height), rowsOf(png({ ...plain, depth: 3 }), width, height), rowsOf(good.subarray(0, 20), width, height), rowsOf(Buffer.alloc(3), width, height)]);
  expect('an interlaced one, another size and what is no such PNG have nothing', refused.every((one) => JSON.stringify(one) === '{}'), JSON.stringify(refused.map((one) => Object.keys(one))));
}

// frames: the RGBA that each frame has all over, or null for one that cannot be decoded.
async function mix(frames, many = frames.length) {
  let open = 0, most = 0;
  class ImageDecoder {
    tracks = { ready: Promise.resolve(), selectedTrack: {} };
    completed = Promise.resolve();
    async decode({ frameIndex }) {
      const colour = frames[frameIndex];
      if (!colour) throw new Error('cut off');
      most = Math.max(most, ++open);
      return { image: { displayWidth: 2, displayHeight: 1, close() { open--; }, async copyTo(data) { data.set([...colour, ...colour.slice(0, 3).map((v) => v >> 1), 255]); } } };
    }
  }
  const { promise, resolve } = Promise.withResolvers(), self = { postMessage: ({ answer }) => resolve(answer) };
  vm.runInNewContext(fs.readFileSync(script('frame-reader.js'), 'utf8'), { self, ImageDecoder, Uint8Array, Float32Array });
  self.onmessage({ data: { bytes: new ArrayBuffer(1), kind: 'gif' } });
  self.onmessage({ data: { id: 1, mix: many } });
  const { average, brightest } = await promise;
  return average ? { average: [...average.data].join(), brightest: [...brightest.data].join(), most, open } : null;
}

async function frames() {
  console.log('the frames in one');
  const two = await mix([[100, 0, 0, 255], [0, 200, 0, 255]]);
  expect('the mean goes from black to white, and the brightest has the highest of each', two.average === '127,255,0,64,127,0' && two.brightest === '100,200,0,50,100,0', JSON.stringify(two));
  const long = await mix(Array.from({ length: 500 }, (_, i) => [i % 200, 60, 10, 255]));
  expect('of 500 frames one is in memory at a time', long.most === 1 && long.open === 0 && long.brightest.startsWith('199,60,10,'), JSON.stringify(long));
  expect('one frame is itself', (await mix([[10, 20, 250, 255]])).brightest === '10,20,250,5,10,125');
  expect('what is clear is dark', (await mix([[200, 200, 200, 0], [40, 40, 40, 255]])).brightest === '40,40,40,100,100,100');
  expect('the frames before the damage count, and without any there is nothing', (await mix([[9, 9, 9, 255], null, [200, 0, 0, 255]])).brightest === '9,9,9,4,4,4' && (await mix([null])) === null);
}

function offered() {
  console.log('which views there are');
  const { forensicsMore: { create: more } } = loadPageScripts(script('more.js')), rows = (depth, type, laced = 'Noninterlaced', turned) => [['Bit Depth', depth], ['Color Type', type], ['Interlace', laced], ['Orientation', turned]].map(([name, value]) => ({ name, value }));
  const of = (kind, alpha, times, found) => more({ kindOf: () => kind, timesOf: () => times, pictures: {} }).viewsOf({ picture: { alpha }, details: found && { rows: found } }).map(({ name }) => name).join();
  const every = 'Smaller,Repeats,Faint yellow';
  expect('every picture has three', of('jpg', false, null) === every && of('png', false, null, rows('8', 'RGB')) === every);
  expect('a palette, 16 bits, transparency and frames have their own before those', of('png', true, null, rows('4', 'Palette')) === `Palette,On white,On black,${every}` && of('png', false, null, rows('16', 'Grayscale')) === `Lower 8 bits,${every}` && of('gif', true, [1, 2]) === `On white,On black,Average,Brightest,${every}`);
  expect('an interlaced, a turned and a moving PNG do not have what is read from the rows', [rows('8', 'Palette', 'Adam7 Interlace'), rows('8', 'Palette', 'Noninterlaced', 'Rotate 90 CW')].every((found) => of('png', false, null, found) === every) && of('png', false, [1, 2], rows('8', 'Palette')) === `Average,Brightest,${every}`);
}

function places() {
  console.log('pictures that stand and move together');
  const { fit, relative, placed, grid } = loadPageScripts(script('placing.js')).forensicsPlacing, room = { w: 600, h: 700, d: 1.5, foot: 84 }, large = { width: 4000, height: 3000 }, small = { width: 400, height: 300 }, tall = { width: 300, height: 900 };
  const near = (a, b) => ['scale', 'x', 'y'].every((name) => Math.abs(a[name] - b[name]) < 1e-6), at1 = { scale: 1.25, x: -900, y: -40 };
  expect('one that fits makes the other fit', near(placed(relative(fit(large, room), large, room), tall, room), fit(tall, room)));
  const there = placed(relative(at1, large, room), small, room), point = ({ scale, x }, { width }) => (300 - x) / scale / width;
  expect('the same part of both is in the middle, whatever their sizes', Math.abs(point(at1, large) - point(there, small)) < 1e-6, `${point(at1, large)} ${point(there, small)}`);
  expect('there and back is where it was', near(placed(relative(there, small, room), large, room), at1));
  const columns = (n, w, h, ratio = 1.5) => new Set(grid(Array(n).fill(ratio), w, h).map(({ left }) => Math.round(left))).size, inside = (all, w, h) => all.every(({ left, top, width, height }) => left >= 0 && top >= 0 && left + width <= w + 1e-6 && top + height <= h + 1e-6);
  expect('a grid has the columns that make the pictures largest', columns(4, 900, 700) === 2 && columns(3, 1500, 400) === 3 && columns(3, 700, 400, .4) === 3 && columns(2, 300, 900) === 2, [columns(4, 900, 700), columns(3, 1500, 400), columns(3, 700, 400, .4), columns(2, 300, 900)].join());
  const ten = grid(Array(10).fill(1.5), 860, 600), three = grid([1.5, 1.5, 1.5], 800, 700);
  expect('ten fit, none over another', inside(ten, 860, 600) && ten.every((a, i) => ten.every((b, j) => i === j || a.left + a.width <= b.left + 1e-6 || b.left + b.width <= a.left + 1e-6 || a.top + a.height <= b.top + 1e-6 || b.top + b.height <= a.top + 1e-6)));
  expect('a last row that is not full stands in the middle', Math.abs(three[2].left + three[2].width / 2 - 400) < 1e-6, JSON.stringify(three));
}

(async () => {
  smaller();
  repeats();
  colours();
  difference();
  await stored();
  await frames();
  offered();
  places();
  finish();
})();
