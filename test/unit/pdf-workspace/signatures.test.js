// SPDX-License-Identifier: AGPL-3.0-or-later
// The signatures kept for next time: what is stored, how many, what a damaged file gives back, and what is refused.
//   node test/unit/pdf-workspace/signatures.test.js
const fs = require('fs');
const path = require('path');

const { createSignatures } = require('../../../src/features/pdf-workspace/signatures');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const dir = tmp.dir('signatures');
const file = (name) => path.join(dir, name);
const png = (n) => `iVBORw0KGgo${Buffer.from(`ink ${n}`).toString('base64')}`;
const refused = (run) => { try { run(); return false; } catch { return true; } };

console.log('what is kept');
const store = createSignatures(file('a.json'));
expect('nothing is kept before the first one, and no file is made', JSON.stringify(store.list()) === '[]' && !fs.existsSync(file('a.json')));
const one = store.add(png(1));
expect('a signature is kept with an id of 16 hex digits', one.length === 1 && /^[0-9a-f]{16}$/.test(one[0].id) && one[0].png === png(1));
expect('and is found again by a new store reading the same file', JSON.stringify(createSignatures(file('a.json')).list()) === JSON.stringify(one));
expect('the same picture is kept once', store.add(png(1)).length === 1);
store.add(png(2));
expect('the newest is last', store.list().map((s) => s.png).join() === [png(1), png(2)].join());
expect('one can be let go by its id, and the others stay', store.remove(store.list()[0].id).map((s) => s.png).join() === png(2));
expect('an id that is not kept changes nothing', store.remove('0'.repeat(16)).length === 1);

console.log('how many');
const many = createSignatures(file('b.json'));
for (let i = 0; i < 12; i++) many.add(png(i));
expect('ten are kept and the oldest go first', many.list().length === 10 && many.list()[0].png === png(2) && many.list()[9].png === png(11));

console.log('what is refused');
for (const [what, value] of Object.entries({ 'text that is not a picture': 'hello', 'a JPEG': '/9j/4AAQSkZJRg==', 'nothing': undefined, 'a list': [png(1)], 'a PNG of 700 000 characters': `iVBORw0KGgo${'A'.repeat(700000)}` })) {
  expect(`${what} is not kept`, refused(() => store.add(value)));
}

console.log('a file that is damaged');
fs.writeFileSync(file('c.json'), '{ not json');
expect('gives an empty list, and a new one can be kept over it', createSignatures(file('c.json')).list().length === 0 && createSignatures(file('c.json')).add(png(3)).length === 1);
fs.writeFileSync(file('d.json'), JSON.stringify({ signatures: [{ id: 'abc', png: png(1) }, { id: 'a'.repeat(16), png: 'nope' }, null, { id: 'b'.repeat(16), png: png(4) }] }));
expect('keeps only the entries that are good', createSignatures(file('d.json')).list().map((s) => s.png).join() === png(4));
fs.writeFileSync(file('e.json'), JSON.stringify({ signatures: 'x' }));
expect('a list that is not a list is empty', createSignatures(file('e.json')).list().length === 0);

finish();
