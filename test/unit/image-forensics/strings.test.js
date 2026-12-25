// SPDX-License-Identifier: AGPL-3.0-or-later
// The text in the bytes of a file: what is listed, what kind it is said to be, and what an encoded one says.
//   node test/unit/image-forensics/strings.test.js
const crypto = require('crypto');
const path = require('path');
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const { find, LINK, PATH, CODE, FLAG } = loadPageScripts(path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui', 'strings.js')).forensicsStrings;
const bytes = (...parts) => new Uint8Array(Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : part))));
const utf16 = (text) => Buffer.from(text, 'utf16le');
const swapped = (text) => utf16(text).swap16();
const listed = (...parts) => [...find(bytes(...parts)).list].join(' | ');
const kind = (text) => find(bytes(text)).kinds[0];
const base64 = (text) => Buffer.from(text).toString('base64');

console.log('what is listed');
expect('text of six characters or more, in the order of the file', listed('\x01\x02hello world\x00\xff12345\x00123456\x80') === 'hello world | 123456', listed('\x01\x02hello world\x00\xff12345\x00123456\x80'));
expect('nothing in a file without text, or without bytes', listed('\x00\x01\xff\x80abc') === '' && listed('') === '');
expect('text up to the last byte', listed('\x00the end') === 'the end');
expect('UTF-16 with the low byte first', listed('\xff\xfe', utf16('hidden words'), '\x00\x00') === 'hidden words', listed('\xff\xfe', utf16('hidden words'), '\x00\x00'));
expect('and with the high byte first, to its last letter', listed('\xfe\xff', swapped('hidden words'), '\xff') === 'hidden words' && listed('\x01', swapped('hidden words')) === 'hidden words');
expect('five characters are too few in either', listed('\x01', utf16('hello'), '\x00\x00') === '' && listed('\x01', swapped('hello'), '\xff') === '');
expect('ASCII and UTF-16 side by side stay apart', listed('first one\x00\x01', utf16('second one'), '\x01third one') === 'first one | second one | third one', listed('first one\x00\x01', utf16('second one'), '\x01third one'));
expect('blanks are not text', listed(' '.repeat(2000), '\x00  ab   \x00\x01', '  padded out  ') === 'padded out');

console.log('the kinds');
expect('links', ['http://example.com/x', 'see www.example.com', 'mail me@example.com now'].every((text) => kind(text) === LINK));
expect('paths and file names', ['C:\\Users\\sample\\poster', '\\\\server\\share', '/home/sample/x', 'PK notes.txt'].every((text) => kind(text) === PATH), ['C:\\Users\\sample\\poster', '\\\\server\\share', '/home/sample/x', 'PK notes.txt'].map(kind).join());
expect('flags', kind('xx flag{not_a_real_one}') === FLAG && kind('flag{}{{{') === 0);
expect('ordinary text is of no kind', ['Adobe Photoshop 27.1 (Windows)', 'IHDR and so on', '1.5e10, a:b, c/d'].every((text) => kind(text) === 0));
expect('one text can be of two', kind('C:\\pictures\\a.png from http://example.com') === (LINK | PATH));

console.log('encoded text');
const told = (text) => find(bytes('\x01', text)).words.get(0);
expect('base64 is read', told(base64('meet at the old pier')) === 'meet at the old pier' && kind(base64('meet at the old pier')) === CODE);
expect('and hexadecimal', told(Buffer.from('meet at the old pier').toString('hex')) === 'meet at the old pier');
expect('also inside a longer text', told(`<note>${base64('meet at the old pier')}</note>`) === 'meet at the old pier');
expect('a flag that was encoded is a flag as well', kind(base64('flag{not_a_real_one}')) === (CODE | FLAG));
const looks = ['AbCdEfGhIjKlMnOpQrStUvWx', 'Photographers/Pictures/Holidays', 'd41d8cd98f00b204e9800998ecf8427e', crypto.createHash('sha256').update('x').digest('base64')];
expect('text that only looks encoded stays as it is', looks.every((text) => told(text) === undefined && !(kind(text) & CODE)), looks.map(told).join());

console.log('large and hostile files');
const many = find(bytes('abcdef\n'.repeat(500001)));
expect('the list ends at half a million, and says so', many.list.length === 500000 && many.more && many.kinds.length === 500000);
expect('one that fits is whole', !find(bytes('abcdef\n'.repeat(1000))).more);
const long = find(bytes('a\\'.repeat(1500000)));
expect('a text of 3 MB comes in pieces, none of it lost', long.list.length === 3 && long.list.join('').length === 3000000 && !long.more, `${long.list.length}`);
const letter = 'All of this was hidden. '.repeat(100000), pieces = find(bytes(base64(letter)));
expect('long base64 can still be read', pieces.words.size === pieces.list.length && [...pieces.words.values()].join('') === letter);
for (const [name, data] of Object.entries({ random: crypto.randomBytes(8e6), 'one letter': Buffer.alloc(8e6, 'a'), '@ signs': Buffer.alloc(8e6, 'a@'), brackets: Buffer.alloc(8e6, 'aa{'), backslashes: Buffer.alloc(8e6, '\\'), 'UTF-16': Buffer.alloc(8e6, utf16('hello world ')) })) {
  const started = performance.now();
  find(new Uint8Array(data));
  const ms = performance.now() - started;
  expect(`8 MB of ${name} is no trap`, ms < 5000, `${Math.round(ms)} ms`);
}
finish();
