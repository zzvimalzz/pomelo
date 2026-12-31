// SPDX-License-Identifier: AGPL-3.0-or-later
// The list of the stack on files of its own: what it takes, what it keeps after a restart, and which files it may delete.
//   node test/unit/stack/stack.test.js
const fs = require('fs');
const path = require('path');
const { Stack, MOST } = require('../../../src/features/stack/stack');
const { readPart, readStart } = require('../../../src/features/stack/look-file');
const { uniquePath } = require('../../../src/features/conversion/engine-kit/outputs');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const until = require('../../support/until');
const { dir: tmpDir } = require('../../support/tmp');

(async () => {
  const root = tmpDir('stack');
  const [mine, temp] = ['mine', 'temp'].map((name) => { const d = path.join(root, name); fs.mkdirSync(d); return d; });
  const own = path.join(root, 'own'), file = path.join(root, 'stack.json');
  const make = (dir, name) => { const p = path.join(dir, name); fs.writeFileSync(p, name); return p; };
  const open = () => { const s = new Stack({ file, dir: own, temp, uniquePath }); s.said = []; for (const name of ['change', 'full']) s.on(name, () => s.said.push(name)); return s; };
  const names = (s) => s.items.map((item) => path.basename(item.path)).join();

  const stack = open();
  expect('nothing is on it at first', stack.items.length === 0);
  const [a, b] = [make(mine, 'a.txt'), make(mine, 'b.txt')];
  await stack.add([a, b, a.toUpperCase()]);
  await stack.add([b]);
  expect('the same file is on it once', names(stack) === 'a.txt,b.txt', names(stack));
  await stack.add([mine]);
  expect('a folder can be on it', names(stack) === 'a.txt,b.txt,mine');
  await stack.add(['notes.txt', '', null, 7, {}, 'C:\\']);
  expect('what is not the full path of a file or folder is not taken', stack.items.length === 3);

  console.log('after a restart');
  const again = open();
  expect('the files are there again, in their order', names(again) === 'a.txt,b.txt,mine');
  fs.renameSync(b, `${b}.away`);
  await again.check();
  expect('a file that is gone is marked, and it is said', again.items.map((i) => i.gone).join() === 'false,true,false' && again.said.join() === 'change');
  await again.check();
  expect('but not twice', again.said.length === 1);
  fs.renameSync(`${b}.away`, b);
  await again.check();
  expect('and it is no longer when it is back', !again.items.some((i) => i.gone));
  fs.writeFileSync(file, '{"items": ["C:\\\\a');
  expect('a damaged list gives an empty stack', open().items.length === 0 && fs.existsSync(`${file}.damaged`));
  fs.writeFileSync(file, JSON.stringify({ items: [{ path: a, own: true }, { path: 'b.txt' }, null, b] }));
  expect('and one changed by hand keeps what is a path', names(open()) === 'a.txt');

  console.log('files of its own');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);
  const third = open();
  const when = new Date(2026, 11, 9, 9, 5, 3);
  await third.addPicture(png, undefined, when);
  await third.addPicture(png, 'Snip', when);
  await third.addPicture(png, 'Snip', when);
  expect('a pasted picture and a snip become files with the date in their names, a second one of the same second too', names(third) === 'a.txt,Picture 09-12-2026 09.05.03.png,Snip 09-12-2026 09.05.03.png,Snip 09-12-2026 09.05.03 (1).png', names(third));
  for (const bad of [Buffer.from('MZ not a picture'), 'text', null, Buffer.alloc(0)]) await third.addPicture(bad);
  expect('anything but a PNG is refused', third.items.length === 4 && fs.readdirSync(own).length === 3);
  const result = make(own, 'result.pdf');
  await third.add([result]);
  third.remove(third.items.at(-1).id);
  expect('a file in its folder that it did not make is not deleted', third.isInside(result) && !third.isInside(a) && fs.existsSync(result));
  fs.rmSync(result);
  const passing = make(temp, 'mail.pdf');
  await third.add([passing]);
  const kept = third.items.at(-1).path;
  expect('a file from the temp folder is copied, because it does not last', path.dirname(kept) === own && fs.readFileSync(kept, 'utf8') === 'mail.pdf');
  third.remove(third.items.at(-1).id);
  expect('taken off, a file of its own is deleted', await until('the file to go', () => !fs.existsSync(kept)) && fs.existsSync(passing));
  third.remove(third.items[0].id);
  third.remove(999);
  expect('a file of the user never is', third.items.length === 3 && fs.existsSync(a));
  await third.add([a, path.join(own, '..', 'mine', 'b.txt')]);
  third.clear();
  expect('Clear takes all of them off, and deletes only its own', await until('its folder to be empty', () => fs.readdirSync(own).length === 0) && third.items.length === 0 && [a, b, mine].every((p) => fs.existsSync(p)));

  console.log('a full stack');
  const full = open();
  await full.add(Array.from({ length: MOST - 1 }, (_, i) => path.join(mine, `${i}.txt`)));
  expect('a hundred fit', full.said.join() === 'change');
  const stuck = new Stack({ file: path.join(root, 'stuck.json'), dir: a, temp, uniquePath });
  await stuck.add([make(temp, 'one.txt'), b]);
  expect('when it cannot be copied it is taken as it is, and so are the others', names(stuck) === 'one.txt,b.txt', names(stuck));

  const extra = make(temp, 'extra.txt');
  await full.add([a, b, extra]);
  expect('the next one is refused, and it is said', full.items.length === MOST && names(full).endsWith('98.txt,a.txt') && full.said.join() === 'change,full,change');
  expect('nothing is left of a copy that did not fit', await until('its folder to be empty', () => fs.readdirSync(own).length === 0));

  console.log('what the large view reads');
  const write = (name, bytes) => { const p = path.join(mine, name); fs.writeFileSync(p, bytes); return p; };
  const words = write('words.txt', 'héllo €');
  expect('a part of a file, no further than its end', (await readPart(words, 1, 3)).equals(Buffer.from('é')) && (await readPart(words, 0, 99)).length === 10);
  for (const [begin, end] of [[-1, 4], [4, 4], [0, 2 ** 23], ['0', 4], [0.5, 4]]) expect(`not ${begin} to ${end}`, await readPart(words, begin, end).then(() => false, (e) => e.message === 'bad range'));
  expect('a text', await readStart(words) === 'héllo €');
  expect('also in UTF-16', await readStart(write('wide.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('héllo', 'utf16le')]))) === 'héllo');
  expect('the start of a long one, cut in the middle of a letter', /^aé+$/.test(await readStart(write('long.txt', `a${'é'.repeat(200000)}`))));
  expect('nothing of a file that is no text', await readStart(write('data.bin', Buffer.from([80, 75, 3, 4, 0, 0]))) === null);
  finish();
})().catch((e) => { console.error(e); finish(2); });
