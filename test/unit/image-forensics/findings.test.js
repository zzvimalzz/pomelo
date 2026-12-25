// SPDX-License-Identifier: AGPL-3.0-or-later
// The words the Forensic window puts to what the checks brought back, and the worker that reads the bytes: where the picture begins, the ribbon
// and the quantization tables.   node test/unit/image-forensics/findings.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sharp = require('sharp');
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src');
const ui = path.join(src, 'features', 'image-forensics', 'ui');
const { forensicsFindings: { list, checks }, forensicsStrings } = loadPageScripts(path.join(src, 'ui-shared', 'dom.js'), path.join(ui, 'strings.js'), path.join(ui, 'findings.js'));
const { decoded } = forensicsStrings;

const layoutCode = fs.readFileSync(path.join(ui, 'layout.js'), 'utf8');
function layout(bytes, end, kind) {
  let answer = null;
  const self = { forensicsStrings, importScripts: () => {}, postMessage: (data) => { answer = { ...answer, ...data }; } };
  vm.runInNewContext(layoutCode, { self, Uint8Array, Uint32Array });
  self.onmessage({ data: { bytes: Uint8Array.from(bytes).buffer, end, kind } });
  return answer;
}

const row = (group, name, value, own = true) => ({ group, name, value, own });
const details = (patch = {}) => ({ kind: 'jpg', rows: [], fields: { when: '', place: null, ...patch.fields }, ...patch, ...(patch.fields ? { fields: { when: '', place: null, ...patch.fields } } : {}) });
const carried = (patch = {}) => ({ followed: true, end: 100, found: [], unknown: [], rows: 0, ...patch });
const known = (patch = {}) => ({ ext: 'jpg', size: 1000, details: details(), carried: carried(), ...patch });
const titles = (one) => list(one).map(({ level, title }) => `${level}: ${title}`).join(' | ');

(async () => {
  console.log('findings');
  expect('an ordinary picture has none', list(known()).length === 0);
  expect('nothing is said before a check is done', list({ ext: 'jpg', size: 1000 }).length === 0);
  expect('nothing is said for checks that failed', list(known({ details: { failed: true }, carried: { failed: true } })).length === 0);
  expect('a name that does not fit is worth a look', titles(known({ ext: 'png' })) === 'worth: Named PNG, but it is a JPG', titles(known({ ext: 'png' })));
  expect('with the right article', titles(known({ details: details({ kind: 'avif' }) })) === 'worth: Named JPG, but it is an AVIF');
  expect('a file that is no picture says so', titles(known({ details: details({ kind: null }), carried: carried({ followed: false }) })) === 'worth: Not a known kind of picture');
  expect('an empty file is only called empty', titles(known({ size: 0, details: details({ kind: null }) })) === 'worth: The file is empty');
  const zip = list(known({ carried: carried({ found: [{ kind: 'zip', size: 38000, names: ['notes.txt'], more: 0, locked: true }] }) }))[0];
  expect('a ZIP after the picture is found, with its names, size and lock', zip.level === 'found' && zip.title === 'ZIP file after the picture' && zip.text === 'notes.txt, 38 KB, needs a password' && zip.part === 'extra', JSON.stringify(zip));
  expect('unknown data is worth a look, the video of a moving photo a note', titles(known({ carried: carried({ found: [{ kind: 'data', size: 90 }] }) })) === 'worth: Unknown data after the picture' && titles(known({ carried: carried({ found: [{ kind: 'video', size: 90 }] }) })) === 'note: Video after the picture');
  expect('a file that ends too early is worth a look', titles(known({ carried: carried({ followed: false }) })) === 'worth: The picture is cut short or damaged');
  expect('but not a format whose parts are not read', list(known({ ext: 'tiff', details: details({ kind: 'tiff' }), carried: carried({ followed: false }) })).length === 0);
  expect('hidden rows are found', list(known({ carried: carried({ rows: 1 }) }))[0].text === '1 hidden row' && list(known({ carried: carried({ rows: 1200 }) }))[0].text === '1,200 hidden rows');
  expect('unknown parts are named', list(known({ carried: carried({ unknown: [{ name: 'noTe', size: 212 }] }) }))[0].text === '“noTe”, 212 B');
  const saves = (patch) => list(known({ carried: carried(patch) }))[0].saves.map(({ name, label }) => `${name}: ${label}`).join(' | ');
  expect('what follows the picture can be saved, and so can each unknown part that holds anything', saves({ found: [{ kind: 'zip', size: 90 }] }) === 'null: Save as…' && saves({ found: [{ kind: 'video', size: 90 }] }) === 'null: Save as…' && saves({ unknown: [{ name: 'noTe', size: 212 }] }) === 'noTe: Save as…' && saves({ unknown: [{ name: 'noTe', size: 212 }, { name: 'abCd', size: 0 }, { name: 'maPs', size: 9 }] }) === 'noTe: Save “noTe”… | maPs: Save “maPs”…');
  const order = titles(known({ details: details({ fields: { place: { lat: 1, lon: 2, name: 'Town' } } }), carried: carried({ rows: 2, unknown: [{ name: 'noTe', size: 2 }] }) }));
  expect('found comes before worth a look, and notes come last', order === 'found: More picture than is shown | worth: Unknown part in the file | note: Says where it was taken', order);
  expect('no finding says what it proves', !/fake|edited|clean|manipulat|authentic/i.test(fs.readFileSync(path.join(ui, 'findings.js'), 'utf8')));

  console.log('the details');
  const taken = { when: '2026-06-14T19:42:00' };
  const again = (rows) => list(known({ details: details({ rows, fields: taken }) }))[0];
  expect('a later save by an editor names it and the day', again([row('IFD0', 'Software', 'Adobe Photoshop 27.1'), row('IFD0', 'Modify Date', '2026:07:02 10:00:00')])?.text === 'Adobe Photoshop 27.1, 2 July 2026');
  expect('a camera that writes its file a moment later is no finding', again([row('IFD0', 'Software', 'Ver.1.20'), row('IFD0', 'Modify Date', '2026:06:14 19:42:03')]) === undefined);
  const code = list(known({ details: details({ rows: [row('PNG', 'Comment', Buffer.from('meet at the old pier').toString('base64'))] }) }));
  expect('text written as base64 is read', code.length === 1 && code[0].title === 'Encoded text in a detail' && code[0].text === 'Comment: “meet at the old pier”', JSON.stringify(code));
  expect('also in the text of a PNG that Info cannot change', titles(known({ details: details({ rows: [row('PNG', 'Warning', Buffer.from('meet at the old pier').toString('base64'), false)] }) })) === 'worth: Encoded text in a detail');
  expect('and so is hexadecimal', decoded(Buffer.from('meet at the old pier').toString('hex')) === 'meet at the old pier');
  expect('a hash, an id, a word, a number and a broken code are not', ['d41d8cd98f00b204e9800998ecf8427e', '0123456789012345', 'AbCdEfGhIjKlMnOpQrStUvWx', 'Photographers', 'aGVsbG8gd29ybGQgaGVsbG8===', 'aGVsbG8gd29ybGQgaG=', ''].every((value) => decoded(value) === null));
  expect('a long text is worth a look where none is expected', titles(known({ details: details({ rows: [row('ExifIFD', 'Lens Info', 'x '.repeat(900))] }) })) === 'worth: Unusually long text in a detail');
  expect('but not in a caption, or in what cannot be changed', list(known({ details: details({ rows: [row('IFD0', 'Image Description', 'x '.repeat(900)), row('ICC_Profile', 'Lens Info', 'x '.repeat(900), false)] }) })).length === 0);

  console.log('the list of checks');
  const say = (one) => checks({ file: { hashes: {} }, layout: { bars: [] }, strings: { list: Array(1234).fill('') }, ...one }).map(({ state, result }) => `${state} ${result}`.trim()).join(' | ');
  const png = known({ ext: 'png', details: details({ kind: 'png' }) });
  expect('all of them for an ordinary picture', say(png) === 'ok Read | ok 0 | ok Matches | ok Nothing | ok As expected | ok 1,234', say(png));
  expect('only a PNG is looked through for unknown parts, and the others say so', say(known()) === 'ok Read | ok 0 | ok Matches | ok Nothing | off Not for JPG | ok 1,234', say(known()));
  expect('a list that was cut says so', say({ ...known(), strings: { list: ['a'], more: true } }).endsWith('ok First 1'));
  expect('a TIFF says what does not apply to it, not that nothing was found', say(known({ ext: 'tiff', details: details({ kind: 'tiff' }), carried: carried({ followed: false }) })) === 'ok Read | ok 0 | ok Matches | off Not for TIFF | off Not for TIFF | ok 1,234');
  expect('one that took too long is named, and the others are not affected', say(known({ carried: { failed: true, slow: true } })) === 'ok Read | ok 0 | ok Matches | bad Took too long | bad Took too long | ok 1,234');
  expect('those that are still running wait', checks({ ext: 'jpg' }).every(({ state }) => state === 'wait'));

  console.log('the bytes');
  const picture = sharp({ create: { width: 200, height: 160, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 }, background: '#888' } });
  const jpg = await picture.clone().jpeg({ quality: 80, mozjpeg: false }).toBuffer();
  // The start of the brightness table of the JPG standard, Annex K, at quality 80.
  const { tables, bars } = layout(jpg, jpg.length, 'jpg');
  expect('the tables of a JPG are read, in rows', tables.length === 2 && tables[0].name === 'Brightness' && tables[0].values.slice(0, 8).join() === '6,4,4,6,10,16,20,24' && tables[0].values[8] === 5, JSON.stringify(tables[0]));
  expect('and the one for the colours', tables[1].name === 'Colour' && tables[1].values.slice(0, 4).join() === '7,7,10,19', JSON.stringify(tables[1]));
  const best = layout(await picture.clone().jpeg({ quality: 100 }).toBuffer(), null, 'jpg').tables;
  expect('at quality 100 every number is 1', best[0].values.every((value) => value === 1));
  const grey = await picture.clone().greyscale().toColourspace('b-w').jpeg({ quality: 80 }).toBuffer();
  expect('a grey JPG has one table', layout(grey, null, 'jpg').tables.length === 1);
  expect('another format has none', layout(await picture.clone().png().toBuffer(), null, 'png').tables.length === 0);
  const counted = (list, part) => list.filter((bar) => bar.part === part).length;
  expect('the ribbon starts with the details of the file, then the picture', bars.length === 96 && counted(bars, 'details') >= 6 && counted(bars, 'extra') === 0 && bars[0].part === 'details' && bars.at(-1).part === 'picture', JSON.stringify([counted(bars, 'details'), counted(bars, 'picture')]));
  const tail = layout(Buffer.concat([jpg, Buffer.alloc(50)]), jpg.length, 'jpg').bars;
  expect('a few bytes after the picture are still seen', tail.length === 96 && counted(tail, 'extra') === 6 && tail.at(-1).height === 0);
  expect('compressed pixels are more mixed than what comes before them', bars.at(-10).height > .9 && bars.every(({ height }) => height >= 0 && height <= 1));
  for (const ext of ['png', 'webp', 'avif']) {
    const data = await picture.clone().toFormat(ext).withMetadata({ exif: { IFD0: { Artist: 'Pomelo '.repeat(40) } } }).toBuffer();
    expect(`the pixels of a ${ext} are told from its details`, counted(layout(data, data.length, ext).bars, 'details') >= 6);
  }
  const hostile = [[], [0xff], [0xff, 0xd8, 0xff, 0xdb, 0, 0], [0xff, 0xd8, 0xff, 0xdb, 0, 5, 0x10, 1, 2], [0xff, 0xd8, 0xff, 0xff, 0xff], Buffer.from('RIFF\0\0\0\0WEBP\xff\xff\xff\xff\xff\xff\xff\xff', 'latin1')];
  expect('a damaged file ends in an answer', hostile.every((bytes) => ['jpg', 'png', 'webp', 'heic', 'bmp', 'nothing'].every((kind) => { const found = layout(bytes, null, kind); return found.bars.length === (bytes.length ? 96 : 0) && found.tables.length === 0; })));
  finish();
})();
