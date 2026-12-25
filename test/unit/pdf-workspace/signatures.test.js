// SPDX-License-Identifier: AGPL-3.0-or-later
// The signatures kept on this PC: names that are never empty or twice the same, the default, their order, editing one, the limit, what a damaged file gives back and what is refused.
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
const names = (state) => state.signatures.map((s) => s.name).join('|');
const ids = (state) => state.signatures.map((s) => s.id);

console.log('adding');
const store = createSignatures(file('a.json'));
expect('nothing is kept before the first one, and no file is made', JSON.stringify(store.state()) === '{"signatures":[],"default":null}' && !fs.existsSync(file('a.json')));
const first = store.save({ png: png(1), kind: 'type', text: 'Ada Lovelace', face: 'Segoe Script' });
expect('a signature is kept with an id of 16 hex digits and the name Signature 1, also a typed one', first.signatures.length === 1 && /^[0-9a-f]{16}$/.test(first.signatures[0].id) && first.signatures[0].name === 'Signature 1');
expect('a typed one keeps its text and handwriting so it can be edited', first.signatures[0].text === 'Ada Lovelace' && first.signatures[0].face === 'Segoe Script' && first.signatures[0].kind === 'type');
expect('the first one kept is the default', first.default === first.signatures[0].id);
expect('a new store reading the same file finds the same state', JSON.stringify(createSignatures(file('a.json')).state()) === JSON.stringify(first));
const second = store.save({ png: png(2), kind: 'draw' });
expect('the next one is Signature 2', names(second) === 'Signature 1|Signature 2' && second.signatures[1].text === undefined);
expect('a second one does not take the default', second.default === first.default);
const named = store.save({ png: png(3), kind: 'picture', name: '  Contracts  ' });
expect('a name is trimmed', names(named) === 'Signature 1|Signature 2|Contracts');
expect('text and handwriting are only kept for a typed one, and the name is the next free one', (() => { const s = store.save({ png: png(4), kind: 'draw', text: 'x', face: 'y' }).signatures[3]; return s.text === undefined && s.name === 'Signature 3'; })());

console.log('renaming and editing');
const [a, b] = ids(store.state());
expect('a signature saved with the id of one that is kept replaces it where it stands', (() => {
  const next = store.save({ id: b, png: png(9), kind: 'draw', name: 'Initials' });
  return next.signatures.length === 4 && next.signatures[1].id === b && next.signatures[1].name === 'Initials' && next.signatures[1].png === png(9);
})());
expect('a replacement with no name keeps the name it had', store.save({ id: b, png: png(10), kind: 'draw' }).signatures[1].name === 'Initials');
expect('a replacement does not change the default or the order', store.state().default === a && ids(store.state())[0] === a && ids(store.state())[1] === b);

console.log('names');
const taker = createSignatures(file('n.json'));
for (const n of [1, 2, 3]) taker.save({ png: png(n) });
const [n1, n2] = ids(taker.state());
expect('a name that another has is refused, whatever its case, with the name in the sentence', refused(() => taker.save({ id: n1, png: png(1), name: 'signature 2' })) && (() => { try { taker.save({ id: n1, png: png(1), name: ' SIGNATURE 3 ' }); } catch (e) { return e.message === 'Another signature is already called "SIGNATURE 3"'; } return false; })() && names(taker.state()) === 'Signature 1|Signature 2|Signature 3');
expect('a new signature cannot take a name that is used either', refused(() => taker.save({ png: png(4), name: 'Signature 1' })) && taker.state().signatures.length === 3);
expect('a signature may keep its own name, or change only its case', taker.save({ id: n2, png: png(2), name: 'Signature 2' }).signatures[1].name === 'Signature 2' && taker.save({ id: n2, png: png(2), name: 'SIGNATURE 2' }).signatures[1].name === 'SIGNATURE 2');
expect('a name of 41 characters, or with a control character, is refused with a sentence', ['x'.repeat(41), 'a\nb', 'a\0b'].every((name) => refused(() => taker.save({ id: n1, png: png(1), name }))) && names(taker.state()) === 'Signature 1|SIGNATURE 2|Signature 3');
expect('a name of 40 characters is kept', taker.save({ id: n1, png: png(1), name: 'x'.repeat(40) }).signatures[0].name === 'x'.repeat(40));
expect('after a delete the next one is the first free number', (() => { const k = createSignatures(file('o.json')); for (const n of [1, 2, 3]) k.save({ png: png(n) }); k.remove(ids(k.state())[1]); return k.save({ png: png(4) }).signatures[2].name; })() === 'Signature 2');
expect('a name that is only spaces is no name: the signature keeps its own, or gets the next', taker.save({ id: n2, png: png(2), name: '   ' }).signatures[1].name === 'SIGNATURE 2' && taker.save({ png: png(6), name: '  ' }).signatures.at(-1).name === 'Signature 1');

console.log('the default');
expect('another can be made the default', store.makeDefault(b).default === b);
expect('one that is not kept cannot', refused(() => store.makeDefault('0'.repeat(16))) && store.state().default === b);
expect('deleting the default makes the first of the rest the default', store.remove(b).default === a && !ids(store.state()).includes(b));
expect('deleting another leaves the default', store.remove(ids(store.state())[2]).default === a);
expect('an id that is not kept changes nothing', store.remove('0'.repeat(16)).signatures.length === 2);
expect('deleting the last leaves none and no default', (() => { const e = createSignatures(file('e.json')); e.save({ png: png(1) }); return JSON.stringify(e.remove(e.state().signatures[0].id)) === '{"signatures":[],"default":null}'; })());
expect('the first one added again after that is the default', (() => { const e = createSignatures(file('e.json')); return e.save({ png: png(5) }).default === e.state().signatures[0].id; })());

console.log('order');
const many = createSignatures(file('b.json'));
for (let i = 0; i < 4; i++) many.save({ png: png(i), name: `n${i}` });
const [p, q, r, s] = ids(many.state());
expect('the order can be changed, and the default stays the one it was', names(many.order([s, p, r, q])) === 'n3|n0|n2|n1' && many.state().default === p);
expect('it must hold every signature once', [[p, q, r], [p, q, r, r], [p, q, r, 'x'], 'abc', undefined, [p, q, r, s, s]].every((list) => refused(() => many.order(list))) && names(many.state()) === 'n3|n0|n2|n1');

console.log('the limit');
const full = createSignatures(file('c.json'));
for (let i = 0; i < 10; i++) full.save({ png: png(i) });
expect('ten can be kept', full.state().signatures.length === 10);
expect('an eleventh is refused with a sentence, and none is lost', refused(() => full.save({ png: png(11) })) && full.state().signatures.length === 10);
expect('but one of the ten can still be replaced', full.save({ id: ids(full.state())[3], png: png(12) }).signatures.length === 10);

console.log('what is refused');
for (const [what, value] of Object.entries({ 'text that is not a picture': { png: 'hello' }, 'a JPEG': { png: '/9j/4AAQSkZJRg==' }, 'nothing': undefined, 'a list': [png(1)], 'a PNG of 700 000 characters': { png: `iVBORw0KGgo${'A'.repeat(700000)}` } })) {
  expect(`${what} is not kept`, refused(() => store.save(value)));
}
expect('a signature is not kept under a name that is refused, and nothing is written for it', (() => {
  const t = createSignatures(file('d.json'));
  return refused(() => t.save({ png: png(1), name: 'x'.repeat(41) })) && refused(() => t.save({ png: png(2), name: 'a\u0000b' })) && t.state().signatures.length === 0 && !fs.existsSync(file('d.json'));
})());
expect('an unknown kind is not kept', createSignatures(file('f.json')).save({ png: png(1), kind: 'stamp' }).signatures[0].kind === undefined);

console.log('a file that cannot be read');
const keeper = createSignatures(file('q.json'));
keeper.save({ png: png(1) });
const before = fs.readFileSync(file('q.json'), 'utf8');
const realRead = fs.readFileSync;
fs.readFileSync = () => { throw Object.assign(new Error('EBUSY: resource busy or locked, open \'C:\\Users\\me\\q.json\''), { code: 'EBUSY' }); };
const said = (() => { try { keeper.save({ png: png(2) }); return ''; } catch (e) { return e.message; } })();
fs.readFileSync = realRead;
expect('is not written over with the new signature alone, and the sentence says so without a path', said === 'Your saved signatures cannot be read right now. Try again' && fs.readFileSync(file('q.json'), 'utf8') === before, said);
expect('and has them all afterwards', keeper.save({ png: png(2) }).signatures.length === 2);

console.log('a file that is damaged');
fs.writeFileSync(file('g.json'), '{ not json');
expect('gives an empty state, and one can be kept over it', createSignatures(file('g.json')).state().signatures.length === 0 && createSignatures(file('g.json')).save({ png: png(3) }).signatures.length === 1);
fs.writeFileSync(file('h.json'), JSON.stringify({ default: 'b'.repeat(16), signatures: [{ id: 'abc', png: png(1) }, { id: 'a'.repeat(16), png: 'nope' }, null, { id: 'b'.repeat(16), png: png(4) }, { id: 'c'.repeat(16), png: png(5), name: 5, kind: 'x' }] }));
const damaged = createSignatures(file('h.json')).state();
expect('keeps only the entries that are good, and the default if it is one of them, and gives a name to one that has none', damaged.signatures.length === 2 && damaged.default === 'b'.repeat(16) && damaged.signatures[0].name === 'Signature 1' && damaged.signatures[1].name === 'Signature 2' && damaged.signatures[1].kind === undefined);
fs.writeFileSync(file('p.json'), JSON.stringify({ signatures: [{ id: 'a'.repeat(16), name: 'Ink', png: png(1) }, { id: 'b'.repeat(16), name: 'ink', png: png(2) }, { id: 'c'.repeat(16), name: 'Signature 1', png: png(3) }, { id: 'd'.repeat(16), name: '', png: png(4) }] }));
expect('a file with a name used twice, or none, is read with names that are all different', names(createSignatures(file('p.json')).state()) === 'Ink|Signature 2|Signature 1|Signature 3');
fs.writeFileSync(file('i.json'), JSON.stringify({ default: 'f'.repeat(16), signatures: [{ id: 'a'.repeat(16), png: png(1) }] }));
expect('a default that is not kept becomes the first', createSignatures(file('i.json')).state().default === 'a'.repeat(16));
fs.writeFileSync(file('j.json'), JSON.stringify({ signatures: 'x' }));
expect('a list that is not a list is empty', createSignatures(file('j.json')).state().signatures.length === 0);
fs.writeFileSync(file('k.json'), JSON.stringify({ signatures: Array.from({ length: 14 }, (_, i) => ({ id: i.toString(16).padStart(16, '0'), png: png(i) })) }));
expect('a file with more than ten keeps the first ten', createSignatures(file('k.json')).state().signatures.length === 10);

finish();
