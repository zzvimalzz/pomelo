// SPDX-License-Identifier: AGPL-3.0-or-later
// The checks that read a file: its hashes, what it is whatever its name says, what follows the picture, and how a PNG, a WebP and
// a GIF are built.
//   node test/unit/image-forensics/scan.test.js
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const sharp = require('sharp');
const { MAX_HANDED, createScan, identify } = require('../../../src/features/image-forensics/scan');
const { savedName } = require('../../../src/features/image-forensics/saved-name');
const { partsIn } = require('../../../src/features/image-forensics/parts');
const { describe } = require('../../../src/features/image-editor/details');
const { examine } = require('../../../src/features/image-editor/hidden');
const { extOf } = require('../../../src/features/conversion/catalog/formats');
const { PIECE, pieceOf } = require('../../../src/shared/core/pieces');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const root = dir('forensics-scan');
const logged = [];
const scan = createScan({ readDetails: describe, findHidden: examine, log: (...parts) => logged.push(parts.join(' ')) });
const put = (name, data) => { const file = path.join(root, name); fs.writeFileSync(file, data); return { file, ext: extOf(name), size: data.length }; };

function part(name, data) {
  const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([size, body, sum]);
}
// A grey PNG that holds `rows` rows of pixels while its header says `said`.
function png(rows, said, { extra = [], interlaced = 0, width = 40 } = {}) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(said, 4);
  head.set([8, 0, 0, 0, interlaced], 8);
  const pixels = Buffer.alloc(rows * (width + 1), 90);
  for (let row = 0; row < rows; row++) pixels[row * (width + 1)] = 0;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), ...extra, part('IDAT', zlib.deflateSync(pixels)), part('IEND', Buffer.alloc(0))]);
}

(async () => {
  const jpg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#a06040' } }).jpeg({ quality: 80 }).toBuffer();

  console.log('the bytes');
  const plain = put('plain.jpg', jpg), read = await scan.read(plain);
  expect('the file is read whole', read.data.equals(jpg));
  expect('with its MD5, SHA-1 and SHA-256', ['md5', 'sha1', 'sha256'].every((name) => read.hashes[name] === crypto.createHash(name).update(jpg).digest('hex')), JSON.stringify(read.hashes));
  expect('it is read once, until it is let go', scan.read(plain) === scan.read(plain));
  const before = scan.read(plain);
  scan.release(plain);
  expect('and read again after that', scan.read(plain) !== before);
  expect('with only the hash that says whether it is the same', Object.keys((await scan.read(plain)).hashes).join() === 'sha256');
  const gone = await scan.read({ file: path.join(root, 'gone.jpg'), ext: 'jpg', size: 10 });
  expect('a file that is no longer there is a check that failed', gone.failed === true && gone.slow === false);
  const grown = put('grown.jpg', jpg);
  fs.appendFileSync(grown.file, 'more');
  expect('so is one that grew since it was opened', (await scan.read(grown)).failed === true);
  const nothing = put('empty.png', Buffer.alloc(0));
  expect('an empty file is read as no bytes', (await scan.read(nothing)).data.length === 0);

  console.log('what the file is');
  const told = await scan.details(plain);
  expect('a JPG is known as one', told.kind === 'jpg');
  expect('with the quality and the program its tables point to', ['80', /Independent JPEG Group/].every((wanted, i) => { const { value } = told.rows.find((row) => row.name === ['JPEG Quality Estimate', 'JPEG Digest'][i]); return typeof wanted === 'string' ? value === wanted : wanted.test(value); }));
  expect('the name does not decide', (await scan.details(put('liar.png', jpg))).kind === 'jpg');
  const tiff = await sharp(jpg).tiff().toBuffer();
  expect('spellings of a format are one format', (await scan.details(put('scan.tif', tiff))).kind === 'tiff');

  console.log('what it carries');
  const clean = await scan.carried(plain);
  expect('an ordinary picture is followed to its end, with nothing after it', clean.followed && clean.end === jpg.length && clean.found.length === 0 && clean.unknown.length === 0 && clean.rows === 0, JSON.stringify(clean));
  const zip = await scan.carried(put('zip.jpg', Buffer.concat([jpg, Buffer.from('PK\x03\x04 rest of it')])));
  expect('a ZIP behind it is found, with where the picture ends', zip.end === jpg.length && zip.found[0]?.kind === 'zip', JSON.stringify(zip));
  const hiddenInLiar = await scan.carried(put('liar-zip.png', Buffer.concat([jpg, Buffer.from('PK\x03\x04 rest of it')])));
  expect('also when the name says another format', hiddenInLiar.found[0]?.kind === 'zip', JSON.stringify(hiddenInLiar));
  const short = await scan.carried(put('short.jpg', jpg.subarray(0, jpg.length - 40)));
  expect('one that is cut short is not followed', short.followed === false && short.end === null);
  const paged = await scan.carried(put('b.tif', Buffer.concat([tiff, Buffer.from('PK\x03\x04 rest of it')])));
  expect('a TIFF is followed as well', paged.end === tiff.length && paged.found[0]?.kind === 'zip', JSON.stringify(paged));
  expect('an empty file ends in an answer', (await scan.carried(nothing)).followed === false);

  console.log('how a PNG is built');
  const whole = await scan.carried(put('whole.png', png(30, 30)));
  expect('one with as many rows as it says has none left over', whole.rows === 0 && whole.followed, JSON.stringify(whole));
  expect('rows the header leaves out are counted', (await scan.carried(put('rows.png', png(30, 20)))).rows === 10);
  expect('one with fewer rows than it says has none left over', (await partsIn(png(10, 20), 'png')).rows === 0);
  expect('an interlaced picture is not counted', (await partsIn(png(30, 20, { interlaced: 1 }), 'png')).rows === 0);
  const odd = await partsIn(png(8, 8, { extra: [part('noTe', Buffer.alloc(12)), part('noTe', Buffer.alloc(30)), part('tEXt', Buffer.from('Title\0Hello'))] }), 'png');
  expect('a part that no standard knows is named, with the bytes of all of them', JSON.stringify(odd.unknown) === '[{"name":"noTe","size":42}]', JSON.stringify(odd));
  const packed = await partsIn(png(8, 8, { extra: [part('noTe', Buffer.from('PK\x03\x04 and more')), part('maPs', Buffer.from('some PK\x03\x04'))] }), 'png');
  expect('one that begins like a ZIP is known as one', JSON.stringify(packed.unknown) === '[{"name":"noTe","size":13,"kind":"zip"},{"name":"maPs","size":9}]', JSON.stringify(packed.unknown));
  const many = await partsIn(png(8, 8, { extra: Array.from({ length: 60 }, (_, i) => part(`q${String.fromCharCode(97 + (i % 26))}Q${i < 26 ? 'a' : i < 52 ? 'b' : 'c'}`, Buffer.alloc(1))) }), 'png');
  expect('a file full of made-up parts does not fill the list', many.unknown.length === 20, many.unknown.length);
  const palettes = async (...sizes) => (await partsIn(png(8, 8, { extra: sizes.map((size) => part('PLTE', Buffer.alloc(size * 3))) }), 'png')).palettes;
  expect('its palettes are counted', (await palettes()) === 0 && (await palettes(4)) === 1 && (await palettes(4, 2)) === 2);
  const broken = png(30, 30);
  broken.writeUInt32BE(0xfffffff0, 8);
  expect('a part that claims to be larger than the file ends the walk', (await partsIn(broken, 'png')).unknown.length === 0);
  const crumbs = Buffer.concat([png(8, 8).subarray(0, -12), Buffer.concat(Array(1000000).fill(part('IDAT', Buffer.alloc(1)))), part('IEND', Buffer.alloc(0))]), tinyStart = Date.now();
  const refused = await partsIn(crumbs, 'png').then(() => false, (e) => e.code === 'SLOW');
  expect('a file of a million tiny parts is given up on at once', refused && Date.now() - tinyStart < 500, `${Date.now() - tinyStart} ms`);
  const started = Date.now(), bomb = await partsIn(png(120000, 1, { width: 1000 }), 'png');
  expect('compressed zeros stop being counted far past the picture', bomb.rows > 60000 && bomb.rows < 70000 && Date.now() - started < 5000, `${bomb.rows} rows in ${Date.now() - started} ms`);

  console.log('how a WebP and a GIF are built');
  const webp = await sharp(jpg).webp().toBuffer(), riff = (...extra) => { const body = Buffer.concat([webp.subarray(12), ...extra.flatMap(([name, data]) => { const size = Buffer.alloc(4); size.writeUInt32LE(data.length); return [Buffer.from(name), size, data, Buffer.alloc(data.length & 1)]; })]), head = Buffer.from(webp.subarray(0, 12)); head.writeUInt32LE(body.length + 4, 4); return Buffer.concat([head, body]); };
  const secret = crypto.randomBytes(601);
  expect('an ordinary WebP has no unknown part', (await partsIn(webp, 'webp')).unknown.length === 0 && (await partsIn(riff(['EXIF', secret], ['XMP ', secret]), 'webp')).unknown.length === 0);
  const fern = put('fern.webp', riff(['nOTe', secret], ['EXIF', secret]));
  expect('one that nobody knows is named', JSON.stringify((await scan.carried(fern)).unknown) === '[{"name":"nOTe","size":601}]');
  expect('a WebP that is cut off ends in an answer', (await Promise.all([0, 5, 13, 21, 40].map((n) => partsIn(fs.readFileSync(fern.file).subarray(0, n), 'webp')))).every(({ unknown }) => !unknown.length));

  // Three frames of 4 x 4, of which the last begins at `left`, `top` and is `width` x `height`, with an application block of this name.
  const pieces = (data) => Buffer.concat([...Array.from({ length: Math.ceil(data.length / 255) }, (_, i) => { const some = data.subarray(i * 255, i * 255 + 255); return Buffer.concat([Buffer.from([some.length]), some]); }), Buffer.from([0])]);
  const frame = (...place) => { const head = Buffer.alloc(10); head[0] = 0x2c; place.forEach((value, i) => head.writeUInt16LE(value, 1 + i * 2)); return Buffer.concat([head, Buffer.from([2]), pieces(Buffer.from([0x84, 0x51]))]); };
  const gif = ({ name = 'NETSCAPE2.0', data = Buffer.from([1, 0, 0]), first = [0, 0, 4, 4], last = [0, 0, 4, 4] } = {}) => Buffer.concat([Buffer.from('GIF89a\x04\0\x04\0\x80\0\0\0\0\0\xff\xff\xff', 'latin1'), Buffer.from([0x21, 0xff, 11]), Buffer.from(name), pieces(data), frame(...first), frame(0, 0, 4, 4), frame(...last), Buffer.from(';')]);
  const mill = put('mill.gif', gif({ name: 'MILLSTONE10', data: secret })), ground = await scan.carried(mill);
  expect('a block that a GIF gets from no known program is named, and the usual one is not', JSON.stringify(ground.unknown) === '[{"name":"MILLSTONE10","size":601}]' && ground.followed && (await partsIn(gif(), 'gif')).unknown.length === 0, JSON.stringify(ground));
  const past = async (options) => { const { frame: at, rows, columns } = await partsIn(gif(options), 'gif'); return [at, rows, columns].join(); };
  expect('a frame that reaches past the picture is told, by its number', (await past({ last: [0, 1, 4, 9] })) === '3,6,0' && (await past({ last: [3, 0, 4, 4] })) === '3,0,3', await past({ last: [0, 1, 4, 9] }));
  expect('but not one that fits, or the first, which viewers make room for', (await past()) === ',0,' && (await past({ last: [2, 2, 2, 2] })) === ',0,' && (await past({ first: [0, 0, 4, 9] })) === ',0,', await past({ first: [0, 0, 4, 9] }));
  const whale = gif({ last: [0, 0, 4, 9] });
  expect('a GIF that is cut off gives what stands before that', (await partsIn(whale.subarray(0, -4), 'gif')).rows === 5 && (await Promise.all([0, 3, 12, 20, 30].map((n) => partsIn(whale.subarray(0, n), 'gif')))).every(({ rows }) => rows === 0));

  console.log('for how long the frames are shown');
  const timed = (...times) => { const still = gif(), from = still.indexOf(Buffer.from([0x2c, 0, 0])); return Buffer.concat([still.subarray(0, from), ...times.map((time) => Buffer.concat([time === null ? Buffer.alloc(0) : Buffer.from([0x21, 0xf9, 4, 0, time & 255, time >> 8, 0, 0]), frame(0, 0, 4, 4)])), Buffer.from(';')]); };
  const timesIn = async (data, kind) => (await partsIn(data, kind)).times.join();
  expect('those of a GIF', (await timesIn(timed(10, 2, 300), 'gif')) === '100,20,3000', await timesIn(timed(10, 2, 300), 'gif'));
  expect('a frame that says nothing does not get the time of the one before', (await timesIn(timed(10, null, 5), 'gif')) === '100,0,50');
  expect('those before the place where a GIF is cut off', (await timesIn(timed(10, 2, 300).subarray(0, -28), 'gif')) === '100,20', await timesIn(timed(10, 2, 300).subarray(0, -28), 'gif'));
  const moving = await sharp(Buffer.from(Uint8Array.from({ length: 8 * 24 * 3 }, (_, i) => Math.floor(i / 192) * 90)), { raw: { width: 8, height: 24, channels: 3, pageHeight: 8 } }).webp({ delay: [100, 33, 2000] }).toBuffer();
  expect('those of a WebP', (await timesIn(moving, 'webp')) === '100,33,2000', await timesIn(moving, 'webp'));
  const control = (top, bottom) => { const data = Buffer.alloc(26); data.writeUInt16BE(top, 20); data.writeUInt16BE(bottom, 22); return part('fcTL', data); };
  expect('and those of a PNG, whose parts of a second can be left out', (await timesIn(png(8, 8, { extra: [control(1, 10), control(1, 4), control(7, 0), part('fcTL', Buffer.alloc(5))] }), 'png')) === '100,250,70');
  expect('a still picture has none', (await timesIn(png(8, 8), 'png')) === '' && (await timesIn(webp, 'webp')) === '' && (await scan.carried(plain)).times.length === 0);

  console.log('taking something out');
  const offered = async (picture, id) => scan.extract(picture, (await scan.offers(picture)).get(id));
  const tail = Buffer.concat([Buffer.from('PK\x03\x04'), crypto.randomBytes(5000)]), both = put('both.jpg', Buffer.concat([jpg, tail]));
  await scan.read(both);
  await scan.carried(both);
  scan.release(both);
  expect('what follows the picture comes out byte for byte', (await offered(both, 'after')).equals(tail));
  expect('and the file is let go again', both.reading === null);
  const late = put('late.jpg', Buffer.concat([jpg, Buffer.alloc(900), tail]));
  expect('from where it begins, without the empty bytes before it', (await offered(late, 'after')).equals(tail));
  const notes = [crypto.randomBytes(40), crypto.randomBytes(7)], noted = put('noted.png', png(8, 8, { extra: [part('noTe', notes[0]), part('maPs', Buffer.alloc(3)), part('noTe', notes[1])] }));
  await scan.carried(noted);
  expect('so does an unknown part, in all its pieces', (await offered(noted, 'part noTe')).equals(Buffer.concat(notes)));
  expect('and an unknown part of a WebP and of a GIF', (await offered(fern, 'part nOTe')).equals(secret) && (await offered(mill, 'part MILLSTONE10')).equals(secret));
  const spots = [crypto.randomBytes(700), crypto.randomBytes(300)], segment = (body) => { const head = Buffer.from([0xff, 0xfe, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]); };
  const dotted = put('dotted.jpg', Buffer.concat([jpg.subarray(0, 2), segment(spots[0]), segment(Buffer.from('in words')), segment(spots[1]), jpg.subarray(2)]));
  const beaded = put('beaded.gif', Buffer.concat([gif().subarray(0, -1), Buffer.from([0x21, 0xfe]), pieces(spots[0]), Buffer.from(';')]));
  expect('data in the comments comes out too, without the comments in words', (await offered(dotted, 'comment')).equals(Buffer.concat(spots)) && (await offered(beaded, 'comment')).equals(spots[0]));
  const ways = await scan.offers(put('ways.gif', gif({ name: '..\\..\\up ab' })));
  expect('a name from the file can be no path', [...ways.values()].map(({ label }) => label).join() === '______up_ab', [...ways.values()].map(({ label }) => label).join());
  const inside = await sharp(jpg).resize(32).jpeg().toBuffer(), photo = put('photo.jpg', jpg), tool = (name) => path.join(__dirname, '..', '..', '..', 'native', 'bin', 'exiftool', name);
  fs.writeFileSync(path.join(root, 'inside.jpg'), inside);
  execFileSync(tool('perl.exe'), [tool('exiftool.pl'), '-config', '', '-q', '-overwrite_original', `-ThumbnailImage<=${path.join(root, 'inside.jpg')}`, photo.file]);
  photo.size = fs.statSync(photo.file).size;
  expect('and the small picture inside', (await offered(photo, 'thumbnail')).equals(inside));
  expect('nothing else can be asked for', !['before', 'stored 0', 'part noTe', 'comment', null, undefined].some((id) => ways.has(id)));
  const swapped = Buffer.concat([jpg, tail]);
  swapped[swapped.length - 1] ^= 1;
  fs.writeFileSync(both.file, swapped);
  expect('a file that was changed since then is refused, also at the same size', (await offered(both, 'after').catch((e) => e.code)) === 'CHANGED');
  fs.rmSync(both.file);
  expect('and so is one that is gone', (await offered(both, 'after').catch((e) => e.code)) === 'CHANGED');

  console.log('what the page took out');
  const mine = (what) => scan.handed({ size: 1000 }, what), held = Uint8Array.from([1, 2, 3]);
  expect('its bytes or a place in the file can be asked for', mine({ kind: 'data', bytes: held }).bytes() === held && mine({ kind: 'zip', at: 10, size: 5 }).label === 'inside' && mine({ kind: 'data', bytes: new Uint8Array() }) !== null);
  expect('and nothing else', [{ kind: 'exe', bytes: held }, { kind: 'data', bytes: held, name: 5 }, { kind: 'data', bytes: [1] }, { kind: 'data', bytes: new Uint8Array(MAX_HANDED + 1) }, { kind: 'zip', at: 999, size: 5 }, { kind: 'zip', at: -1, size: 5 }, {}].every((what) => mine(what) === null));
  const large = crypto.randomBytes(3 * 1048576 + 5), sums = (data) => Object.fromEntries(['md5', 'sha1', 'sha256'].map((name) => [name, crypto.createHash(name).update(data).digest('hex')]));
  expect('its sums are right, also of one that is empty or read in pieces', (await Promise.all([large, Buffer.alloc(0)].map(async (data) => JSON.stringify((await identify(data)).hashes) === JSON.stringify(sums(data))))).every(Boolean));
  expect('its kind is told from how it begins', (await Promise.all(['PK\x03\x04', '%PDF-1.7', 'MZ\x90', 'words'].map((start) => identify(Buffer.from(start, 'latin1'))))).map(({ kind }) => kind).join() === 'zip,pdf,program,');
  expect('and what is no file or too large is refused', (await Promise.all(['words', null, new Uint8Array(MAX_HANDED + 1)].map((data) => identify(data).then(() => false, () => true)))).every(Boolean));
  const called = (name, kind = 'data') => savedName('beach', { kind, label: 'hidden', name });
  expect('it keeps the last part of its name', called('a/b/map.png') === 'map.png' && called('..\\..\\up.txt') === 'up.txt' && called('C:\\Windows\\x.dll') === 'x.dll' && called('市場.txt') === '市場.txt');
  expect('without what Windows refuses or what turns letters round', called('a:b?.txt') === 'a_b_.txt' && called('x\u202etxt.exe') === 'x_txt.exe.bin' && called('dots.. ') === 'dots');
  expect('a name that will not do is not used', ['', undefined, '..', 'con', 'nul.txt', 'dir/', 'n'.repeat(60000)].every((name) => called(name) === 'beach (hidden).bin') && called('', 'text') === 'beach (hidden).txt');
  expect('and a program gets an ending that does not start it', called('up.exe', 'program') === 'up.exe.bin' && called('run.CMD') === 'run.CMD.bin' && called('photo.png', 'program') === 'photo.png.bin');

  console.log('the video of a photo');
  const box = (name, ...data) => { const body = Buffer.concat(data), head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(name, 4); return Buffer.concat([head, body]); };
  const clip = Buffer.concat([box('ftyp', Buffer.from('mp42')), box('moov', crypto.randomBytes(300))]);
  const phone = put('phone.jpg', Buffer.concat([jpg, clip])), galaxy = put('galaxy.heic', Buffer.concat([box('ftyp', Buffer.from('heic')), box('meta', crypto.randomBytes(40)), box('mpvd', clip), box('sefd', crypto.randomBytes(30))]));
  expect('one after the picture is given, and one in a HEIC, which can be saved too', (await scan.video(phone)).equals(clip) && (await scan.video(galaxy)).equals(clip) && (await offered(galaxy, 'video')).equals(clip));
  expect('a picture without one has none', (await scan.carried(plain)).video === null && (await scan.carried(plain)).live === null && (await scan.video(plain).catch((e) => e.message)) === 'no video');
  const ids = { 'live.heic': ['Apple', 'A1'], 'live.mov': ['Keys', 'A1'], 'other.heic': ['Apple', 'B2'], 'other.mov': ['Keys', 'A1'], 'alone.heic': ['Apple', 'C3'] };
  const apple = createScan({ log: () => {}, findHidden: examine, readDetails: async (file) => { const [group, value] = ids[path.basename(file)] ?? []; if (!value) throw new Error('no file'); return { rows: [{ group, name: 'Content Identifier', value }] }; } });
  const [live, other, alone] = ['live', 'other', 'alone'].map((name) => put(`${name}.heic`, Buffer.concat([box('ftyp', Buffer.from('heic')), box('meta', Buffer.alloc(4))])));
  for (const name of ['live.mov', 'other.mov']) put(name, clip);
  expect('that of a Live Photo is the file beside it with the same identifier', (await apple.carried(live)).live.name === 'live.mov' && (await apple.video(live)).equals(clip));
  expect('and no other one', (await apple.carried(other)).live.name === null && (await apple.carried(alone)).live.name === null && (await apple.video(other).catch((e) => e.message)) === 'no video');
  expect('the page is not told where it is', !JSON.stringify(await apple.carried(live)).includes(path.basename(root)));

  console.log('pieces, and the log');
  const data = Buffer.from([1, 2, 3, 4]), piece = pieceOf(data, 1, 3);
  expect('a piece is a copy of its own size', piece.join() === '2,3' && piece.buffer.byteLength === 2);
  expect('a range outside the data, or larger than a piece, is refused', [[-1, 2], [0, 0], [3, 2], [0, 5], [.5, 2], ['0', 2], [0, PIECE + 1]].every(([a, z]) => { try { pieceOf(data, a, z); return false; } catch { return true; } }));
  expect('and so is a piece of nothing', (() => { try { pieceOf(null, 0, 1); return false; } catch { return true; } })());
  expect('every check logs how long it took', ['file read', 'details read', 'contents followed'].every((name) => logged.some((line) => new RegExp(`${name} in \\d+ ms`).test(line))));
  expect('and no line names a file', !logged.some((line) => /plain|liar|\.jpg|\.png/.test(line)));
  finish();
})();
