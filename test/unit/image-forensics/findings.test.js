// SPDX-License-Identifier: AGPL-3.0-or-later
// The words the Forensic window puts to what the checks brought back, and the worker that reads the bytes: where the picture begins, the ribbon
// the quantization tables and the rows of a JPG, and the comparison with the small picture inside.   node test/unit/image-forensics/findings.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sharp = require('sharp');
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src');
const ui = path.join(src, 'features', 'image-forensics', 'ui');
const { forensicsFindings: { list, checks }, forensicsStrings, forensicsJpg, forensicsInside } = loadPageScripts(path.join(src, 'ui-shared', 'dom.js'), ...['strings.js', 'findings.js', 'jpg-rows.js', 'inside.js'].map((name) => path.join(ui, name)));
const { decoded } = forensicsStrings;

const [mixedCode, layoutCode] = ['mixed.js', 'layout.js'].map((name) => fs.readFileSync(path.join(ui, name), 'utf8'));
function layout(bytes, end, kind) {
  const answer = {}, self = { forensicsStrings, forensicsJpg, importScripts: () => {}, postMessage: ({ name, found }) => { answer[name] = found; } };
  vm.runInNewContext(mixedCode + layoutCode, { self, Uint8Array, Uint32Array });
  self.onmessage({ data: { bytes: Uint8Array.from(bytes).buffer, end, kind } });
  return answer;
}

// A grey JPG in which every block is two bits. It holds `held` rows and says `said`, with a restart mark after `every` units, each of which has
// `size` x `size` blocks of the brightness and, when that is more than one, one of either colour.
function flat({ width = 64, said = 64, held = said, every = 0, size = 1 } = {}) {
  const part = (marker, ...body) => [0xff, marker, 0, body.length + 2, ...body], codes = [1, ...Array(15).fill(0), 0], ids = size > 1 ? [1, 2, 3] : [1];
  const units = Math.ceil(width / (8 * size)) * Math.ceil(held / (8 * size)), blocks = size > 1 ? size * size + 2 : 1, runs = [];
  for (let left = units, mark = 0; left > 0; left -= every || units, mark = (mark + 1) % 8) {
    const bits = '00'.repeat(blocks * Math.min(left, every || units)), full = bits.padEnd(Math.ceil(bits.length / 8) * 8, '1');
    runs.push(...full.match(/.{8}/g).map((byte) => parseInt(byte, 2)), ...(left > every && every ? [0xff, 0xd0 + mark] : []));
  }
  return Buffer.from([
    0xff, 0xd8, ...part(0xdb, 0, ...Array(64).fill(1)), ...part(0xc0, 8, said >> 8, said & 255, width >> 8, width & 255, ids.length, ...ids.flatMap((id) => [id, id === 1 ? size * 17 : 17, 0])),
    ...part(0xc4, 0, ...codes), ...part(0xc4, 16, ...codes), ...(every ? part(0xdd, every >> 8, every & 255) : []), ...part(0xda, ids.length, ...ids.flatMap((id) => [id, 0]), 0, 63, 0), ...runs, 0xff, 0xd9,
  ]);
}

const row = (group, name, value, own = true) => ({ group, name, value, own });
const details = (patch = {}) => ({ kind: 'jpg', rows: [], fields: { when: '', place: null, ...patch.fields }, ...patch, ...(patch.fields ? { fields: { when: '', place: null, ...patch.fields } } : {}) });
const carried = (patch = {}) => ({ followed: true, end: 100, found: [], before: null, stored: [], unknown: [], rows: 0, ...patch });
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
  const zip = list(known({ carried: carried({ found: [{ kind: 'zip', size: 38000, first: 52000, names: ['notes.txt'], more: 0, locked: true }] }) }))[0];
  expect('a ZIP after the picture is found, with its names, size and lock', zip.level === 'found' && zip.title === 'ZIP file after the picture' && zip.text === 'notes.txt, 51 KB, needs a passphrase' && zip.part === 'extra', JSON.stringify(zip));
  expect('unknown data is worth a look, the video of a moving photo a note', titles(known({ carried: carried({ found: [{ kind: 'data', size: 90 }] }) })) === 'worth: Unknown data after the picture' && titles(known({ carried: carried({ found: [{ kind: 'video', size: 90 }] }) })) === 'note: Video after the picture');
  expect('a file that ends too early is worth a look', titles(known({ carried: carried({ followed: false }) })) === 'worth: The picture is cut short or damaged');
  expect('but not a format whose parts are not read', list(known({ ext: 'tiff', details: details({ kind: 'tiff' }), carried: carried({ followed: false }) })).length === 0);
  const low = list(known({ ext: 'png', details: details({ kind: 'png' }), unseen: { low: { channel: 1, bit: 0 }, clear: { channel: 2 } } }));
  expect('a pattern in the pixels is worth a look, colour under clear parts a note, each with the view that shows it', low.map(({ level, title, text, view }) => [level, title, text, JSON.stringify(view)].join()).join(' | ') === 'worth,A pattern in the lowest bits,Green, bit 0,{"view":"bits","channel":1,"bit":0} | note,Colour under the clear parts,Blue,{"view":"channels","channel":2}', JSON.stringify(low));
  expect('of several pages it says which', list(known({ unseen: { low: { channel: 0, bit: 2 }, clear: null }, picture: { pages: 3 } }))[0].text === 'Red, bit 2, page 1');
  const faint = { frame: 7, more: 0, channel: 1, bit: 0 }, [dim] = list(known({ unseen: { faint } }));
  expect('something too faint to see is worth a look, in the frame that has it', dim.level === 'worth' && dim.text === 'Frame 8, Green, bit 0' && dim.frame === 7 && JSON.stringify(dim.view) === '{"view":"bits","channel":1,"bit":0}' && list(known({ unseen: { faint: { ...faint, more: 2 } } }))[0].text === 'Frame 8, Green, bit 0, and 2 more', JSON.stringify(dim));
  const videoOf = (patch) => list(known({ carried: carried(patch) })).map(({ level, title, text }) => `${level}: ${title}: ${text}`).join(' | ');
  expect('a video inside a HEIC is a note, and told once when it follows the picture', videoOf({ video: { at: 9, size: 2000 } }) === 'note: Video inside the file: 2 KB' && videoOf({ video: { at: 9, size: 2000 }, found: [{ kind: 'video', size: 2000 }] }) === 'note: Video after the picture: 2 KB');
  expect('so is a Live Photo, with or without its video', videoOf({ live: { name: 'IMG_1.mov' } }) === 'note: Taken as a Live Photo: IMG_1.mov' && videoOf({ live: { name: null } }) === 'note: Taken as a Live Photo: The video is not beside it', videoOf({ live: { name: null } }));
  const said = (unseen) => checks(known({ unseen })).filter(({ name }) => name === 'Pixels').map(({ state, result }) => `${state} ${result}`).join();
  expect('and the checks say what they said', [{ low: null, clear: null }, { low: { channel: 0, bit: 0 }, clear: null }, { low: null, clear: { channel: 0 } }, { off: 'Not for JPG' }, { failed: true, slow: true }, undefined].map(said).join() === 'ok As expected,ok Pattern,ok Colour,off Not for JPG,bad Took too long,wait ', said(undefined));
  expect('hidden rows are found', list(known({ carried: carried({ rows: 1 }) }))[0].text === '1 hidden row' && list(known({ carried: carried({ rows: 1200 }) }))[0].text === '1,200 hidden rows');
  expect('unknown parts are named', list(known({ carried: carried({ unknown: [{ name: 'noTe', size: 212 }] }) }))[0].text === '“noTe”, 212 B');
  const first = (patch) => { const { level, title, text } = list(known(patch))[0]; return `${level}: ${title}: ${text}`; };
  const [archive, note, packed, stego] = [{ kind: 'zip', at: 900, size: 192 }, { kind: 'text', where: 'b1,g,lsb,xy', channel: 1, text: 'meet at the old pier', at: 0, first: 'meet' }, { kind: 'data', where: 'b1,rgb,lsb,xy', channel: 0, text: '', at: 3, first: '' }, { kind: 'openstego', where: 'b1,rgb,lsb,xy', channel: 0, text: 'plan.pdf', at: 0, first: '' }];
  expect('a file inside is found, and can be saved from where it is', first({ files: { list: [archive] } }) === 'found: ZIP file inside the file: 192 B' && JSON.stringify(list(known({ files: { list: [archive] } }))[0].saves) === '[{"id":"file 900","label":"Save as…","what":{"kind":"zip","at":900,"size":192}}]');
  expect('several share a card', first({ files: { list: [archive, { kind: 'jpg', at: 2000, size: 5 }] } }) === 'found: 2 files inside the file: ZIP, JPG' && list(known({ files: { list: [archive, { kind: 'jpg', at: 2000, size: 5 }] } }))[0].saves.map(({ label }) => label).join() === 'Save ZIP…,Save JPG…');
  expect('a text in the lowest bits is found, with the view that shows it', first({ bits: { list: [note] } }) === 'found: Text in the lowest bits: “meet at the old pier”' && JSON.stringify(list(known({ bits: { list: [note] } }))[0].view) === '{"view":"bits","channel":1,"bit":0}');
  expect('so is anything else there', first({ bits: { list: [{ ...note, kind: 'zip', text: '' }] } }) === 'found: ZIP file in the lowest bits: ' && first({ bits: { list: [packed] } }) === 'found: Packed data in the lowest bits: ' && first({ bits: { list: [stego] } }) === 'found: Something hidden with OpenStego: plan.pdf' && first({ unseen: { last: { type: 'image/png', size: 4096 } } }) === 'found: A file in the lowest bits: image/png, 4 KB', first({ unseen: { last: { type: 'image/png', size: 4096 } } }));
  const saves = (patch) => list(known({ carried: carried(patch) }))[0].saves.map(({ id, label }) => `${id}: ${label}`).join(' | ');
  expect('what follows the picture can be saved, and so can each unknown part that holds anything', saves({ found: [{ kind: 'zip', size: 90 }] }) === 'after: Save as…' && saves({ found: [{ kind: 'video', size: 90 }] }) === 'after: Save as…' && saves({ unknown: [{ name: 'noTe', size: 212 }] }) === 'part noTe: Save as…' && saves({ unknown: [{ name: 'noTe', size: 212 }, { name: 'abCd', size: 0 }, { name: 'maPs', size: 9 }] }) === 'part noTe: Save “noTe”… | part maPs: Save “maPs”…');
  expect('a sound says which kind it is', first({ carried: carried({ found: [{ kind: 'wav', size: 320000 }] }) }) === 'found: Sound after the picture: WAV, 313 KB', first({ carried: carried({ found: [{ kind: 'wav', size: 320000 }] }) }));
  const many = { kind: 'zip', size: 9000, first: 12, names: ['a.txt', 'b.txt'], more: 8, locked: true };
  expect('a ZIP of several files says how many', first({ carried: carried({ found: [many] }) }) === 'found: ZIP file after the picture: 10 files, needs a passphrase');
  const room = carried({ before: { kind: 'zip', size: 138, first: 12, at: 0, names: ['vault.txt'], more: 0, locked: false, from: 54 } });
  expect('a file before the pixels is found as well, and can be saved', first({ carried: room }) === 'found: ZIP file before the pixels: vault.txt, 12 B' && list(known({ carried: room }))[0].saves[0].id === 'before', first({ carried: room }));
  const second = carried({ stored: [{ at: 1, size: 17011, width: 700, height: 1300 }] });
  expect('so is another picture that a phone lists', first({ carried: second }) === 'worth: Another picture stored with it: 700 × 1,300, 17 KB' && list(known({ carried: second }))[0].saves[0].id === 'stored 0', first({ carried: second }));
  expect('hidden rows of a JPG and of a frame are found, and can be shown', first({ rows: { rows: 160, at: 9 } }) === 'found: More picture than is shown: 160 hidden rows' && list(known({ rows: { rows: 160 } }))[0].whole && first({ carried: carried({ rows: 80, columns: 0, frame: 10 }) }) === 'found: More picture than is shown: Frame 10, 80 hidden rows' && first({ carried: carried({ columns: 1, frame: 2 }) }) === 'found: More picture than is shown: Frame 2, 1 hidden column');
  expect('also when the rest of the contents could not be read', list(known({ carried: { failed: true }, rows: { rows: 8 } })).length === 1);
  expect('a small picture that differs is worth a look, and one that does not is nothing', first({ inside: { differs: true, pair: [] } }) === 'worth: The small picture inside differs: Not the same as the picture on show' && !list(known({ inside: { differs: false } })).length && !list(known({ inside: { off: 'None' }, rows: { off: true } })).length);
  const spoken = (...texts) => carried({ found: texts.map((text) => ({ kind: 'comment', text })) });
  expect('one comment is told in its words', first({ carried: spoken('look closer') }) === 'note: Comment in the file: “look closer”', first({ carried: spoken('look closer') }));
  expect('many are one card with their number', titles(known({ carried: spoken(...Array(48).fill('look closer')) })) === 'note: 48 comments in the file' && first({ carried: spoken('look', 'closer') }) === 'note: 2 comments in the file: “look”, and 1 more');
  const mute = (...sizes) => carried({ found: sizes.map((size) => ({ kind: 'comment', at: 1, size })) });
  expect('one that is no text is data that can be saved', first({ carried: mute(3400) }) === 'worth: Data in a comment: 3 KB' && list(known({ carried: mute(3400) }))[0].saves[0].id === 'comment', first({ carried: mute(3400) }));
  expect('and several of them are one card', first({ carried: mute(3000, 400) }) === 'worth: Data in 2 comments: 3 KB', first({ carried: mute(3000, 400) }));
  const twice = known({ ext: 'png', details: details({ kind: 'png' }), carried: carried({ palettes: 2 }) });
  expect('a PNG with two palettes says so, and one with a single palette does not', first(twice) === 'worth: 2 palettes in the file: A PNG has one at most' && !list({ ...twice, carried: carried({ palettes: 1 }) }).length, titles(twice));
  const order = titles(known({ details: details({ fields: { place: { lat: 1, lon: 2, name: 'Town' } } }), carried: carried({ rows: 2, unknown: [{ name: 'noTe', size: 2 }] }) }));
  expect('found comes before worth a look, and notes come last', order === 'found: More picture than is shown | worth: Unknown part in the file | note: Says where it was taken', order);
  expect('no finding says what it proves', !/fake|edited|clean|manipulat|authentic/i.test(fs.readFileSync(path.join(ui, 'findings.js'), 'utf8')));

  console.log('the frames');
  const shownFor = (times) => list(known({ carried: carried({ times }) })).map(({ title, text }) => `${title}: ${text}`).join(' | ');
  expect('a frame that is over at once is worth a look, by its number and its time', shownFor([2500, 20, 2500]) === 'A frame too short to see: Frame 2, 0.02 s' && list(known({ carried: carried({ times: [2500, 20, 2500] }) }))[0].frame === 1, shownFor([2500, 20, 2500]));
  expect('the first of several is named', shownFor([100, 25, 100, 20, 100, 100, 100]) === 'A frame too short to see: Frame 2, 0.025 s, and 1 more', shownFor([100, 25, 100, 20, 100, 100, 100]));
  expect('but not one that is a little shorter, or one among frames that are all short', shownFor([100, 26, 100]) === '' && shownFor([90, 10, 90]) === '' && shownFor([0, 0, 0]) === '' && shownFor([100]) === '');
  const spelt = (text) => [...text].map((letter) => letter.charCodeAt(0) * 10);
  expect('times that are the codes of letters are read', shownFor(spelt('pond at 6')) === 'Frame times that spell text: “pond at 6”', shownFor(spelt('pond at 6')));
  expect('but not fewer than eight, the same few over and over, or with one that is no letter', [spelt('pond at'), spelt('ababababab'), [...spelt('pond at 6'), 2000], [...spelt('pond at 6'), 310]].every((times) => shownFor(times) === ''));
  expect('two hundred thousand frames end in an answer', shownFor(Array(200000).fill(400)) === '');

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

  const unseen = (value) => titles(known({ details: details({ rows: [row('XMP-dc', 'Description', value, true)] }) }));
  expect('characters that cannot be seen are worth a look when there are eight in a row', unseen(`Sunset${'\u200b\u200c'.repeat(4)}`) === "worth: Characters that can't be seen" && unseen(`Sunset${'\u200b'.repeat(7)}`) === '');
  expect('and are counted', list(known({ details: details({ rows: [row('XMP-dc', 'Description', `a\u200d${'\u200b\u2060'.repeat(8)}`)] }) }))[0].text === 'Description, 17');
  expect('a flag, a family and a word in Persian are not', unseen('\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f} \u{1f468}\u200d\u{1f469}\u200d\u{1f467} \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645') === '');

  console.log('the list of checks');
  const say = (one) => checks({ file: { hashes: {} }, layout: { bars: [] }, rows: { rows: 0 }, unseen: { off: 'Not for JPG' }, inside: { off: 'None' }, files: { list: [] }, bits: { none: true }, strings: { list: Array(1234).fill('') }, ...one }).map(({ state, result }) => `${state} ${result}`.trim()).join(' | ');
  const png = known({ ext: 'png', details: details({ kind: 'png' }) });
  expect('all of them for an ordinary picture', say(png) === 'ok Read | ok 0 | ok Matches | ok Nothing | ok As expected | ok None | off Not for PNG | off Not for JPG | off None | ok 1,234', say(png));
  const built = (patch) => { const { state, result } = checks({ file: { hashes: {} }, ...known(patch) })[4]; return `${state} ${result}`.trim(); }, of = (kind, patch) => ({ ext: kind, details: details({ kind }), carried: carried(patch) });
  expect('how a file is built is said for the formats that are looked through', built(of('gif', { rows: 3 })) === 'ok Hidden rows' && built(of('webp', { unknown: [{ name: 'NOTE', size: 2 }] })) === 'ok 1 unknown' && built(of('bmp', { before: { kind: 'zip', size: 2 } })) === 'ok ZIP' && built(of('avif')) === 'off Not for AVIF' && built(of('png', { palettes: 2 })) === 'ok 2 palettes');
  expect('that of a JPG waits for its rows', built() === 'wait' && built({ rows: { rows: 0 } }) === 'ok As expected' && built({ rows: { rows: 16 } }) === 'ok Hidden rows' && built({ rows: { off: true } }) === 'off Not for this JPG' && built({ rows: { failed: true, slow: true } }) === 'bad Took too long');
  const small = (inside) => checks({ ...known(), inside }).find(({ name }) => name === 'Small picture inside').result;
  expect('and whether the small picture inside fits', small({ differs: true }) === 'Differs' && small({ differs: false }) === 'Matches' && small({ off: 'Not compared' }) === 'Not compared');
  expect('a list that was cut says so', say({ ...known(), strings: { list: ['a'], more: true } }).endsWith('ok First 1'));
  expect('a TIFF says what does not apply to it, not that nothing was found', say(known({ ext: 'tiff', details: details({ kind: 'tiff' }), carried: carried({ followed: false }) })) === 'ok Read | ok 0 | ok Matches | off Not for TIFF | off Not for TIFF | ok None | off Not for TIFF | off Not for JPG | off None | ok 1,234');
  expect('one that took too long is named, and the others are not affected', say(known({ carried: { failed: true, slow: true } })) === 'ok Read | ok 0 | ok Matches | bad Took too long | bad Took too long | ok None | off Not for JPG | off Not for JPG | off None | ok 1,234');
  const tool = (name, found) => { const { state, result } = checks(known({ [name]: found })).find((one) => one.name === { files: 'Files inside', bits: 'Lowest bits' }[name]); return `${state} ${result}`; };
  expect('what was looked for inside is said', tool('files', { list: [{ kind: 'zip', at: 9, size: 9 }] }) === 'ok 1' && tool('bits', { list: [] }) === 'ok Nothing' && tool('bits', { list: [{ kind: 'text' }] }) === 'ok Text' && tool('files', { failed: true, slow: true }) === 'bad Took too long');
  expect('those that are still running wait', checks({ ext: 'jpg' }).every(({ state }) => state === 'wait'));

  console.log('the bytes');
  const picture = sharp({ create: { width: 200, height: 160, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 }, background: '#888' } });
  const jpg = await picture.clone().jpeg({ quality: 80, mozjpeg: false }).toBuffer();
  // The start of the brightness table of the JPG standard, Annex K, at quality 80.
  const { layout: { tables, bars } } = layout(jpg, jpg.length, 'jpg');
  expect('the tables of a JPG are read, in rows', tables.length === 2 && tables[0].name === 'Brightness' && tables[0].values.slice(0, 8).join() === '6,4,4,6,10,16,20,24' && tables[0].values[8] === 5, JSON.stringify(tables[0]));
  expect('and the one for the colours', tables[1].name === 'Colour' && tables[1].values.slice(0, 4).join() === '7,7,10,19', JSON.stringify(tables[1]));
  const best = layout(await picture.clone().jpeg({ quality: 100 }).toBuffer(), null, 'jpg').layout.tables;
  expect('at quality 100 every number is 1', best[0].values.every((value) => value === 1));
  const grey = await picture.clone().greyscale().toColourspace('b-w').jpeg({ quality: 80 }).toBuffer();
  expect('a grey JPG has one table', layout(grey, null, 'jpg').layout.tables.length === 1);
  expect('another format has none', layout(await picture.clone().png().toBuffer(), null, 'png').layout.tables.length === 0);
  const counted = (list, part) => list.filter((bar) => bar.part === part).length;
  expect('the ribbon starts with the details of the file, then the picture', bars.length === 96 && counted(bars, 'details') >= 6 && counted(bars, 'extra') === 0 && bars[0].part === 'details' && bars.at(-1).part === 'picture', JSON.stringify([counted(bars, 'details'), counted(bars, 'picture')]));
  const tail = layout(Buffer.concat([jpg, Buffer.alloc(50)]), jpg.length, 'jpg').layout.bars;
  expect('a few bytes after the picture are still seen', tail.length === 96 && counted(tail, 'extra') === 6 && tail.at(-1).height === 0);
  const mean = (part) => bars.filter((bar) => bar.part === part).reduce((sum, { height }, _i, { length }) => sum + height / length, 0);
  expect('compressed pixels are more mixed than what comes before them', mean('picture') > .9 && mean('picture') > mean('details') && bars.every(({ height }) => height >= 0 && height <= 1));
  for (const ext of ['png', 'webp', 'avif']) {
    const data = await picture.clone().toFormat(ext).withMetadata({ exif: { IFD0: { Artist: 'Pomelo '.repeat(40) } } }).toBuffer();
    expect(`the pixels of a ${ext} are told from its details`, counted(layout(data, data.length, ext).layout.bars, 'details') >= 6);
  }
  const hostile = [[], [0xff], [0xff, 0xd8, 0xff, 0xdb, 0, 0], [0xff, 0xd8, 0xff, 0xdb, 0, 5, 0x10, 1, 2], [0xff, 0xd8, 0xff, 0xff, 0xff], Buffer.from('RIFF\0\0\0\0WEBP\xff\xff\xff\xff\xff\xff\xff\xff', 'latin1')];
  expect('a damaged file ends in an answer', hostile.every((bytes) => ['jpg', 'png', 'webp', 'heic', 'bmp', 'nothing'].every((kind) => { const { layout: found } = layout(bytes, null, kind); return found.bars.length === (bytes.length ? 96 : 0) && found.tables.length === 0; })));

  console.log('the rows of a JPG');
  // Where the height is: after the marker, the size and the bits of a colour.
  const heightAt = (data) => data.indexOf(Buffer.from([0xff, 0xc0])) + 5, rows = (data, said) => { const copy = Buffer.from(data); if (said) copy.writeUInt16BE(said, heightAt(copy)); return layout(copy, null, 'jpg').rows; };
  expect('an ordinary JPG holds as many rows as it says, in colour, in grey, small colours or full', [jpg, grey, await picture.clone().jpeg({ chromaSubsampling: '4:4:4' }).toBuffer(), await picture.clone().resize(201, 163, { fit: 'fill' }).jpeg().toBuffer()].every((data) => rows(data).rows === 0));
  expect('one that says fewer holds the rest, and where it says so is told', rows(jpg, 96).rows === 64 && rows(grey, 96).rows === 64 && rows(jpg, 96).at === heightAt(jpg), JSON.stringify([rows(jpg, 96), heightAt(jpg)]));
  expect('one row of blocks is enough, and less is filling', rows(jpg, 144).rows === 16 && rows(jpg, 145).rows === 0);
  const readable = async (options) => { const { info } = await sharp(flat(options)).raw().toBuffer({ resolveWithObject: true }); return info.height === (options.said ?? 64); };
  expect('restart marks are passed over', await readable({ every: 3 }) && [[1, 3], [1, 8], [2, 3], [2, 1]].every(([size, every]) => layout(flat({ size, every }), null, 'jpg').rows.rows === 0 && layout(flat({ size, every, said: 32, held: 96 }), null, 'jpg').rows.rows === 64));
  expect('a progressive one is not counted', layout(await picture.clone().jpeg({ progressive: true }).toBuffer(), null, 'jpg').rows.off === true && layout(await picture.clone().png().toBuffer(), null, 'png').rows.off === true);
  expect('one that is cut off has none left over', [jpg.subarray(0, jpg.length / 2), jpg.subarray(0, 300)].every((data) => !layout(data, null, 'jpg').rows.rows));
  const odd = flat({ said: 32, held: 64 }), table = odd.indexOf(Buffer.from([0xff, 0xc4]));
  expect('a table with more codes than there can be ends in an answer', [1, 2, 9, 16].every((length) => { const copy = Buffer.from(odd); copy[table + 4 + length] = 255; return typeof layout(copy, null, 'jpg').rows === 'object'; }));

  console.log('the small picture inside');
  const scene = sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#7fb0e0"/><rect y="520" width="1200" height="280" fill="#30502a"/><circle cx="900" cy="180" r="110" fill="#fff4c0"/><rect x="180" y="300" width="260" height="330" fill="#8a3324"/></svg>'));
  const shown = async (one) => { const { data, info: { width, height } } = await one.ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width, height }; };
  const upright = await shown(sharp(await scene.clone().resize(512).png().toBuffer())), like = async (one) => forensicsInside.alike(upright, await shown(sharp(await one.jpeg({ quality: 60 }).toBuffer())));
  const reduced = scene.clone().resize(160, 107, { fit: 'fill' }), turned = await reduced.clone().png().toBuffer();
  expect('the same picture is alike', (await like(reduced)) > .98, await like(reduced));
  expect('also lying down, on its head, flipped, or between black bars', (await Promise.all([sharp(turned).rotate(90), sharp(turned).rotate(180), sharp(turned).rotate(270), sharp(turned).flop(), scene.clone().resize(160, 120, { fit: 'contain', background: '#000' })].map(like))).every((value) => value > .95));
  const crop = await like(scene.clone().extract({ left: 0, top: 200, width: 600, height: 400 }).resize(160, 107, { fit: 'fill' })), shape = await like(scene.clone().resize(160, 120, { fit: 'fill' }));
  expect('another part of it is not, nor another shape', crop < .6 && shape < .6, `${crop} ${shape}`);
  const plainOnes = await Promise.all(['#101010', '#80a0c0'].map((background) => shown(sharp({ create: { width: 96, height: 64, channels: 3, background } }))));
  expect('two that are one colour each are left alone', forensicsInside.alike(plainOnes[0], plainOnes[1]) === 1 && forensicsInside.alike(upright, plainOnes[0]) < .6);
  finish();
})();
