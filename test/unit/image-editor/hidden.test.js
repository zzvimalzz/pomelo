// SPDX-License-Identifier: AGPL-3.0-or-later
// Noticing what a picture file carries besides the picture.   node test/unit/image-editor/hidden.test.js
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const zlib = require('zlib');
const { examine, find, cut } = require('../../../src/features/image-editor/hidden');
const { write } = require('../../../src/features/image-editor/metadata');
const { writeImage } = require('../../../src/features/conversion/engines/builtin/images');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const root = dir('editor-hidden');

function zip(names, flag = 0) {
  const u16 = (...v) => Buffer.from(Uint16Array.from(v).buffer), u32 = (...v) => Buffer.from(Uint32Array.from(v).buffer), parts = [], list = [];
  let at = 0;
  for (const name of names) {
    const body = Buffer.from(/[/\\]$/.test(name) ? '' : 'words'), head = Buffer.concat([u16(20, flag, 0, 0, 0), u32(zlib.crc32(body), body.length, body.length), u16(Buffer.byteLength(name), 0)]);
    const file = Buffer.concat([Buffer.from('PK\x03\x04'), head, Buffer.from(name), body]);
    list.push(Buffer.concat([Buffer.from('PK\x01\x02'), u16(20), head, u16(0, 0, 0), u32(0, at), Buffer.from(name)]));
    parts.push(file);
    at += file.length;
  }
  const directory = Buffer.concat(list);
  return Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06'), u16(0, 0, names.length, names.length), u32(directory.length, at), u16(0)]);
}
// Noise, so that the pixels hold every pair of bytes a walker could trip over.
const noise = (width, height) => sharp(Buffer.from(Uint8Array.from({ length: width * height * 3 }, (_, i) => (i * 7919 + (i >> 3) * 104729) % 251)), { raw: { width, height, channels: 3 } });

(async () => {
  const plain = {};
  for (const ext of ['jpg', 'png', 'webp', 'avif', 'bmp']) {
    const file = path.join(root, `plain.${ext}`);
    if (ext === 'bmp') await writeImage(await noise(300, 200).ensureAlpha().raw().toBuffer(), file, 'bmp', { width: 300, height: 200 });
    else await noise(300, 200).toFormat(ext === 'jpg' ? 'jpeg' : ext).toFile(file);
    plain[ext] = fs.readFileSync(file);
  }
  const look = async (name, data, ext = path.extname(name).slice(1)) => { const file = path.join(root, name); fs.writeFileSync(file, data); return find(file, ext); };

  for (const [ext, data] of Object.entries(plain)) {
    expect(`${ext}: an ordinary picture hides nothing`, (await look(`a.${ext}`, data)).length === 0);
    const [found, ...more] = await look(`b.${ext}`, Buffer.concat([data, zip(['note.txt'])]));
    expect(`${ext}: a ZIP after the picture is noticed, with the name in it`, found?.kind === 'zip' && found.names.join() === 'note.txt' && found.size === zip(['note.txt']).length && !found.locked && !more.length, JSON.stringify(found));
  }
  const after = async (extra) => (await look('c.jpg', Buffer.concat([plain.jpg, extra])))[0];
  const locked = await after(zip(Array.from({ length: 8 }, (_, i) => `${i}.txt`), 1));
  expect('a ZIP with a password says so, and of many names five are told', locked.locked && locked.names.length === 5 && locked.more === 3);
  const nested = await after(zip(['folder/', 'folder\\old\\', 'folder/note.txt']));
  expect('a folder in it is not counted as a file, and the first file has its own size', nested.names.join() === 'folder/note.txt' && nested.first === 5, JSON.stringify(nested));
  expect('a second picture', (await after(plain.jpg)).kind === 'jpg' && (await after(plain.png)).kind === 'png');
  expect('plain words, without control characters', (await after(Buffer.from('meet me\nat noon'))).text === 'meet me at noon');
  expect('bytes that are nothing known', JSON.stringify(await after(Buffer.from([1, 200, 3, 255]))) === '{"kind":"data","size":4}');
  expect('empty bytes at the end are padding', await after(Buffer.alloc(500)) === undefined);
  expect('a ZIP that is cut off is still a ZIP', (await after(zip(['x']).subarray(0, 40))).kind === 'zip');
  const secret = (size) => Buffer.from(Uint8Array.from({ length: size }, (_, i) => (i * 7919 + (i >> 3) * 104729 + 131) % 251)), box = (name, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(name, 4); return Buffer.concat([head, body]); };
  const video = Buffer.concat([box('ftyp', Buffer.from('mp42\0\0\0\0isom')), box('mdat', secret(9000))]);
  // Samsung's block: the parts, then a list of how far back each begins and how long it is.
  const samsung = (...parts) => {
    const list = Buffer.alloc(12 + parts.length * 12 + 8), whole = Buffer.concat(parts);
    list.write('SEFH'); list.writeUInt32LE(107, 4); list.writeUInt32LE(parts.length, 8); list.writeUInt32LE(list.length - 8, list.length - 8); list.write('SEFT', list.length - 4);
    parts.reduce((back, part, i) => { list.writeUInt32LE(back, 16 + i * 12); list.writeUInt32LE(part.length, 20 + i * 12); return back - part.length; }, whole.length);
    return Buffer.concat([whole, list]);
  };
  const told = async (extra) => { const { kind, size, at } = (await after(extra)) ?? {}; return [kind, size, at].join(' '); };
  expect('the video of a moving photo', (await told(video)) === `video ${video.length} 0`, await told(video));
  const labelled = samsung(secret(6000), Buffer.concat([Buffer.from('MotionPhoto_Data'), video]));
  expect('on a Samsung phone too, with where it begins behind the labels', (await told(labelled)) === `video ${labelled.length - 6016} 6016`, await told(labelled));
  expect("Samsung's own labels alone are nothing hidden", (await after(samsung(secret(35), secret(19)))) === undefined);
  expect('bytes that only end like them are', (await told(Buffer.concat([secret(500), Buffer.from('SEFT')]))) === 'data 504 ' && (await told(Buffer.concat([secret(500), samsung(secret(35))]))).startsWith('data'));
  expect('and so are bytes with the word a video begins with', (await told(Buffer.concat([secret(90), Buffer.from('ftyp'), secret(90)]))) === 'data 184 ' && (await told(Buffer.concat([secret(9000), video]))).startsWith('data'));
  expect('a ZIP behind empty bytes is a ZIP, with where it begins', (await told(Buffer.concat([Buffer.alloc(6000), zip(['x'])]))) === `zip ${zip(['x']).length} 6000`, await told(Buffer.concat([Buffer.alloc(6000), zip(['x'])])));

  const segment = (marker, body) => { const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([plain.jpg.subarray(0, 2), head, body, plain.jpg.subarray(2)]); };
  expect('a comment in a JPG', JSON.stringify(await look('d.jpg', segment(0xfe, Buffer.from('the key is blue')))) === '[{"kind":"comment","text":"the key is blue"}]');
  expect('but not the name of the program that saved it', (await look('d.jpg', segment(0xfe, Buffer.from('CREATOR: gd-jpeg v1.0 (using IJG JPEG v80), quality = 90\n')))).length === 0);
  const said = async (body) => (await look('said.jpg', segment(0xfe, body)))[0];
  const drawn = secret(400);
  expect('a comment that is no text is data, with where it is and its size', JSON.stringify(await said(drawn)) === '{"kind":"comment","at":6,"size":400}', JSON.stringify(await said(drawn)));
  expect('one with accents or in another script stays text, as does one from an old program', (await said(Buffer.from('Fiancée à Nîmes, 東京\0\0'))).text === 'Fiancée à Nîmes, 東京' && (await said(Buffer.from('Fiancée à Nîmes', 'latin1'))).text === 'Fiancée à Nîmes');
  const chunk = (type, body) => { const all = Buffer.concat([Buffer.from(type), body]), size = Buffer.alloc(4), crc = Buffer.alloc(4); size.writeUInt32BE(body.length); crc.writeUInt32BE(zlib.crc32(all)); return Buffer.concat([size, all, crc]); };
  const notedPng = Buffer.concat([plain.png.subarray(0, 33), chunk('tEXt', Buffer.from('Comment\0look closer')), plain.png.subarray(33)]);
  expect('a comment in a PNG', (await look('e.png', notedPng))[0]?.text === 'look closer');
  const mpf = Buffer.alloc(4 + 8 + 2 + 12 + 4);
  mpf.write('MPF\0II*\0', 'latin1'); mpf.writeUInt32LE(8, 8); mpf.writeUInt16LE(1, 12); mpf.writeUInt16LE(0xb001, 14); mpf.writeUInt16LE(4, 16); mpf.writeUInt32LE(1, 18); mpf.writeUInt32LE(2, 22);
  const phone = Buffer.concat([segment(0xe2, mpf), plain.jpg]);
  expect('the second picture a phone lists in its photo is not hidden, and what comes after it is', (await look('f.jpg', phone)).length === 0 && (await look('f.jpg', Buffer.concat([phone, zip(['x'])])))[0]?.kind === 'zip');

  console.log('the other pictures a phone lists');
  // The list of a photo with one more picture of this type, and that picture with `mark` in it.
  const listed = async (type, mark = '') => {
    const list = Buffer.alloc(4 + 8 + 2 + 24 + 4 + 32), second = segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${mark}`));
    list.write('MPF\0MM\0*', 'latin1'); list.writeUInt32BE(8, 8); list.writeUInt16BE(2, 12);
    [[0xb001, 4, 1, 2], [0xb002, 7, 32, 38]].forEach(([tag, kind, count, value], i) => { list.writeUInt16BE(tag, 14 + i * 12); list.writeUInt16BE(kind, 16 + i * 12); list.writeUInt32BE(count, 18 + i * 12); list.writeUInt32BE(value, 22 + i * 12); });
    list.writeUInt32BE(0x20030000, 42); list.writeUInt32BE(type, 58);
    const first = segment(0xe2, list), file = path.join(root, 'listed.jpg');
    fs.writeFileSync(file, Buffer.concat([first, second]));
    const { end, found, stored } = await examine(file, 'jpg');
    return end === first.length + second.length && !found.length && JSON.stringify(stored) === (stored.length ? JSON.stringify([{ at: first.length, size: second.length, width: 300, height: 200 }]) : '[]') ? stored.length : `${end} ${JSON.stringify(stored)}`;
  };
  expect('one that is neither a gain map nor a preview is told, with where it is and its size', (await listed(0)) === 1, await listed(0));
  expect("a gain map is not, Android's or Apple's", (await listed(0, 'xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/"')) === 0 && (await listed(0, 'urn:com:apple:photo:2020:aux:hdrgainmap')) === 0);
  expect('nor is a preview', (await listed(0x010001)) === 0 && (await listed(0x40010002)) === 0);

  console.log('before the pixels of a BMP');
  // The room is made after the header, and the header says where the pixels are now.
  const roomy = async (room, name = 'room.bmp') => { const data = Buffer.concat([plain.bmp.subarray(0, 54), room, plain.bmp.subarray(54)]); data.writeUInt32LE(data.length, 2); data.writeUInt32LE(54 + room.length, 10); fs.writeFileSync(path.join(root, name), data); return examine(path.join(root, name), 'bmp'); };
  const packed = zip(['x']), inRoom = await roomy(Buffer.concat([Buffer.alloc(10), packed]));
  expect('a ZIP is found there, with where it begins', plain.bmp.readUInt32LE(10) === 54 && inRoom.before.kind === 'zip' && inRoom.before.from === 54 && inRoom.before.at === 10 && inRoom.before.size === packed.length && !inRoom.found.length, JSON.stringify(inRoom));
  expect('empty bytes there are nothing, and so is no room at all', (await roomy(Buffer.alloc(200))).before === null && (await roomy(Buffer.alloc(0))).before === null);
  const coloured = Buffer.alloc(14 + 40 + 1024 + 16);
  coloured.write('BM'); coloured.writeUInt32LE(coloured.length, 2); coloured.writeUInt32LE(14 + 40 + 1024, 10); coloured.writeUInt32LE(40, 14); coloured.writeUInt16LE(8, 28); coloured.fill(77, 54, 54 + 1024);
  fs.writeFileSync(path.join(root, 'palette.bmp'), coloured);
  expect('and so is a palette', (await examine(path.join(root, 'palette.bmp'), 'bmp')).before === null);

  console.log('GIF and TIFF');
  const put = (name, data) => { const file = path.join(root, name); fs.writeFileSync(file, data); return file; }, tail = zip(['note.txt']);
  const frames = await sharp(await noise(60, 80).raw().toBuffer(), { raw: { width: 60, height: 80, channels: 3, pageHeight: 20 } }).gif().toBuffer();
  const pages = await noise(300, 200).tiff({ compression: 'lzw', tile: true, tileWidth: 64, tileHeight: 64 }).withExif({ IFD0: { Artist: 'Someone with a name' } }).toBuffer();
  const strips = await noise(300, 200).tiff({ compression: 'none' }).toBuffer();
  for (const [name, data] of Object.entries({ 'moving.gif': frames, 'tiles.tiff': pages, 'strips.tiff': strips })) {
    const ext = path.extname(name).slice(1), alone = await examine(put(name, data), ext), more = await examine(put(name, Buffer.concat([data, tail])), ext);
    expect(`${name}: followed to its end, and what comes after it is found`, alone?.end === data.length && !alone.found.length && more.end === data.length && more.found[0]?.kind === 'zip', JSON.stringify([alone, more, data.length]));
    expect(`${name}: cut off anywhere, there is no error`, (await Promise.all([1, 7, 9, 14, 30, 200, data.length - 5].map((n) => examine(put(`cut-${n}-${name}`, data.subarray(0, n)), ext)))).every((one) => !one?.found.length));
  }
  const spoken = Buffer.concat([frames.subarray(0, -1), Buffer.from('\x21\xfe\x05look \x06closer\0;', 'latin1')]);
  expect('a comment in a GIF, in all its pieces', (await examine(put('spoken.gif', spoken), 'gif')).found[0]?.text === 'look closer');
  const mute = Buffer.concat([frames.subarray(0, -1), Buffer.from('\x21\xfe\x04\x01\xc8\x03\xff\x02\x00\x07\0;', 'latin1')]), [bytes] = (await examine(put('mute.gif', mute), 'gif')).found;
  expect('and one that is no text is data there too', JSON.stringify(bytes) === JSON.stringify({ kind: 'comment', at: frames.length - 1, size: 6 }), JSON.stringify(bytes));
  const circle = Buffer.alloc(200);
  circle.write('II*\0', 'latin1'); circle.writeUInt32LE(8, 4); circle.writeUInt16LE(1, 8); circle.writeUInt16LE(330, 10); circle.writeUInt16LE(4, 12); circle.writeUInt32LE(1, 14); circle.writeUInt32LE(8, 18); circle.writeUInt32LE(8, 22);
  expect('a TIFF that points at itself comes to an end', (await examine(put('circle.tiff', circle), 'tiff')).end === 26);
  // Each of 9,000 directories lists the same million places.
  const tangle = Buffer.alloc(8 + 9000 * 18 + 4000000);
  tangle.write('II*\0', 'latin1'); tangle.writeUInt32LE(8, 4);
  for (let i = 0; i < 9000; i++) { const at = 8 + i * 18; tangle.writeUInt16LE(1, at); tangle.writeUInt16LE(273, at + 2); tangle.writeUInt16LE(4, at + 4); tangle.writeUInt32LE(1000000, at + 6); tangle.writeUInt32LE(8 + 9000 * 18, at + 10); tangle.writeUInt32LE(i < 8999 ? at + 18 : 0, at + 14); }
  const tangled = performance.now();
  expect('one made to be read for ever is given up on', (await examine(put('tangle.tiff', tangle), 'tiff')) === null && performance.now() - tangled < 10000, `${Math.round(performance.now() - tangled)} ms`);
  const keeper = put('kept.tiff', Buffer.concat([strips, tail])), kept = fs.readFileSync(keeper);
  expect('the editor says nothing about what follows a TIFF and never cuts one', (await find(keeper, 'tiff')).length === 0 && await cut(keeper, 'tiff').then(() => fs.readFileSync(keeper).equals(kept)));

  const kinds = { 'RIFF\x24\0\0\0WAVEfmt ': 'wav', 'RIFF\x24\0\0\0WEBPVP8 ': 'webp', 'RIFF\x24\0\0\0AVI LIST': 'data', 'ID3\x04': 'mp3', 'OggS\0': 'ogg', 'fLaC\0': 'flac', 'II*\0\x08': 'tiff', '\xfd7zXZ\0\0': 'xz', BZh91AY: 'bzip2', 'SQLite format 3\0': 'sqlite' };
  const named = await Promise.all(Object.keys(kinds).map(async (start, i) => (await look(`kind-${i}.jpg`, Buffer.concat([plain.jpg, Buffer.from(start, 'latin1'), secret(300)])))[0].kind));
  expect('sounds, pictures, archives and databases are called what they are', named.join() === Object.values(kinds).join(), named.join());

  const [crowd, wordy] = [zip(Array.from({ length: 60000 }, () => 'a')), Buffer.alloc(30e6, 'word ')].map((extra, i) => put(`large-${i}.jpg`, Buffer.concat([plain.jpg, extra])));
  const started = performance.now(), [many] = await find(crowd, 'jpg'), [long] = await find(wordy, 'jpg');
  expect('a ZIP of very many files and a very long text take no time to speak of', many.kind === 'zip' && many.names.length === 5 && long.kind === 'data' && performance.now() - started < 10000, `${Math.round(performance.now() - started)} ms`);

  const sizeless = path.join(root, 'sizeless.bmp');
  await writeImage(await noise(30, 20).ensureAlpha().raw().toBuffer(), sizeless, 'bmp', { width: 30, height: 20 });
  const header = fs.readFileSync(sizeless);
  header.writeUInt32LE(0, 2);
  fs.writeFileSync(sizeless, header);
  expect('a BMP that does not say how large it is hides nothing', (await find(sizeless, 'bmp')).length === 0);

  console.log('files that make no sense');
  for (const [ext, data] of Object.entries(plain)) expect(`${ext}: cut off at any point, there is no error and nothing is made up`, (await Promise.all([1, 9, 20, 100, 400, data.length - 3].map(async (n) => { const file = path.join(root, `cut-${n}.${ext}`); fs.writeFileSync(file, data.subarray(0, n)); return find(file, ext); }))).every((found) => found.length === 0));
  expect('an empty file, a file of another kind and a TIFF', (await look('g.jpg', Buffer.alloc(0))).length === 0 && (await look('g.png', Buffer.from('hello, this is not a picture at all'))).length === 0 && (await look('g.tiff', zip(['x']))).length === 0);

  console.log('taking it away');
  const noted = { ...plain, jpg: segment(0xfe, Buffer.from('the key is blue')), png: notedPng };
  for (const ext of ['jpg', 'png', 'webp', 'avif']) {
    const file = path.join(root, `h.${ext}`);
    fs.writeFileSync(file, Buffer.concat([noted[ext], zip(['note.txt'])]));
    const failed = await write(file, { ext, changes: { hidden: true } }).then(() => null, (e) => e);
    expect(`${ext}: nothing is left of it, and the picture is the same`, !failed && (await find(file, ext)).length === 0 && !fs.readFileSync(file).includes('note.txt') && (await sharp(file).raw().toBuffer()).equals(await sharp(plain[ext]).raw().toBuffer()), failed?.message ?? JSON.stringify(await find(file, ext)));
  }
  finish();
})().catch((e) => { console.error(e); finish(2); });
