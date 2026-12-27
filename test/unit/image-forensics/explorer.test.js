// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of the file explorer that need no page: what a file is taken for, what the card of a ZIP says, and the bars of the strip.
//   node test/unit/image-forensics/explorer.test.js
const path = require('path');
const { kindOf } = require('../../../src/shared/core/file-kind');
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src'), ui = path.join(src, 'features', 'image-forensics', 'ui');
const { forensicsFindings: { zipSays, zipText, shownName }, forensicsDescribe: { describe, groupByName, signOf }, forensicsStrip: { barsOf } } = loadPageScripts(path.join(src, 'ui-shared', 'dom.js'), ...['strings.js', 'findings.js', 'describe.js', 'explorer-strip.js'].map((name) => path.join(ui, name)));

console.log('what a file is');
const of = (data) => { const bytes = Uint8Array.from(Buffer.from(data, typeof data === 'string' ? 'latin1' : undefined)), { kind, group, words } = describe(bytes, kindOf(bytes)); return `${kind} ${group}: ${words}`; };
expect('a text, also one without a letter', of('meet at nine') === 'text text: Plain text' && of('') === 'text text: Plain text');
expect('a web page, whatever comes before it and however it is written', [' \n<!DOCTYPE  HTML><p>', '<html lang="en">', '<HTML>'].every((page) => of(page) === 'web web: Web page'));
expect('and not a text that only speaks of one', of('see <html>') === 'text text: Plain text' && of('<htmlish>') === 'text text: Plain text');
expect('a picture, a sound and a program by their first bytes', of('\x89PNG\r\n\x1a\n') === 'png picture: PNG picture' && of('RIFF....WAVEfmt \0') === 'wav sound: WAV sound' && of('MZ\x90\0') === 'program program: Program');
expect('an AVIF picture, and not a text that has the word there', of('\0\0\0\x20ftypavif') === 'avif picture: AVIF picture' && of('my holidavif') === 'text text: Plain text');
expect('a PDF is one even when all of it is letters', of('%PDF-1.4\n') === 'pdf pdf: PDF document');
expect('bytes that are nothing known', of([0, 1, 2, 255]) === 'data data: Data');
expect('a text that is cut in the middle of a letter is still a text', describe(new TextEncoder().encode(`${'a'.repeat(999999)}é and more`), null).text.length === 999999);
expect('the name tells the sign until then', ['a.JPG', 'a.txt', 'x.tar.zip', 'noending', 'folder.zip/readme', '.html'].map((name) => signOf(groupByName(name))).join() === 'image,file,box,bits,bits,globe', ['a.JPG', 'a.txt', 'x.tar.zip', 'noending', 'folder.zip/readme', '.html'].map((name) => signOf(groupByName(name))).join());

console.log('where the time of a sound is in its bytes');
const { forensicsWave } = loadPageScripts(path.join(src, 'ui-shared', 'dom.js'), path.join(ui, 'sound-wave.js')), tagged = Uint8Array.from({ length: 5000 }, (_, i) => i & 63);
const parts = (head) => forensicsWave.partsOf(head, 1e6, 'mp3');
tagged.set(Buffer.from('ID3\x04\0\0\0\0\x02\0', 'latin1'));
expect('an MP3 begins after its tag', parts(tagged).from === 266 && parts(tagged).size === 1e6 - 266 && parts(tagged).table === null);
tagged.set(Buffer.from('Xing\0\0\0\x07', 'latin1'), 300);
expect('one whose quality varies has a table, behind how long it is', parts(tagged).table.length === 101 && parts(tagged).table[0] === (316 & 63) && parts(tagged).table[100] === 256);
expect('a claim that leads out of it is not believed', parts(Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 127, 127, 127, 127, 0])).from === 0);

console.log('what the card says');
const file = (more) => ({ path: 'a.txt', size: 12, lock: '', ...more });
expect('one file is named, several are counted', zipText({ count: 1, files: [file()] }) === 'a.txt, 12 B' && zipText({ count: 65000, files: [file(), file({ lock: 'AES-256' })] }) === '65,000 files, needs a passphrase');
expect('a name cannot turn its letters round', zipText({ count: 1, files: [file({ path: 'x\u202egpj.exe' })] }) === 'x\ufffdgpj.exe, 12 B' && shownName('') === 'hidden file');
expect('a ZIP that cannot be opened says why', zipSays({ why: 'part' }) === 'This is only one part of a ZIP.' && zipSays({ why: 'slow' }) === 'ZIP did not finish in time.' && zipSays({ count: 0, files: [] }) === 'This ZIP is empty.');
expect('one of which nothing can be opened as well, and one with a single good file is opened', zipSays({ count: 2, files: [file({ why: 'kind' }), file({ why: 'kind' })] }) === "Pomelo can't open this kind of ZIP." && zipSays({ count: 2, files: [file({ why: 'damaged' }), file()] }) === null);

console.log('the strip');
const packed = (n, size = () => 100) => Array.from({ length: n }, (_, i) => ({ place: (n - i) * 1000, packed: size(i), mixed: .5 }));
const two = barsOf(packed(2, (i) => (i ? 1e9 : 1)));
expect('every file has a bar in the order of the ZIP, also one that is nothing beside the others', two.length > 100 && two[0].files[0].packed === 1e9 && two.at(-1).files[0].packed === 1);
const crowd = packed(10000), shared = barsOf(crowd);
expect('of more files than bars several share one, and none is left out', shared.length === 170 && new Set(shared.flatMap(({ files }) => files)).size === 10000);
expect('empty files are no trouble', barsOf(packed(3, () => 0)).length === 3 && barsOf(packed(170)).length === 170);
finish();
