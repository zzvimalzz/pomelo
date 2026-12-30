// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Forensic window makes of a file that a passphrase brings out of the pixels: which methods are tried, what is kept, the limit for one
// picture, and what the cards and the checks say.   node test/unit/image-forensics/extraction.test.js
const path = require('path');
const sharp = require('sharp');
const { sleep } = require('../../../src/shared/node/fs');
const { identify } = require('../../../src/features/image-forensics/scan');
const { loadPageScriptsWith, PageWorker } = require('../../support/page-script');
const made = require('../../support/jpg-messages');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src'), ui = path.join(src, 'features', 'image-forensics', 'ui');
const MB = 1048576;
const { forensicsFindings: { list, checks }, forensicsExtraction } = loadPageScriptsWith({ Worker: PageWorker(...['jpg-rows.js', 'outguess.js', 'jsteg.js', 'f5.js', 'jpg-messages.js'].map((name) => path.join(ui, name))), Promise, setTimeout, clearTimeout },
  path.join(src, 'ui-shared', 'dom.js'), ...['strings.js', 'findings.js', 'worker.js', 'describe.js', 'extraction.js'].map((name) => path.join(ui, name)));
const never = new AbortController().signal;

// A JPG that holds what `hidden` has for a passphrase, as steghide gives it, with these bytes.
function pictureWith(hidden, { answer, bytes = null, facts = '\0rijndael-128\0001\0' } = {}) {
  const t = { ext: 'jpg', size: 90000, complete: true, details: { kind: 'jpg', rows: [], fields: { when: '', place: null } }, carried: { found: [], followed: true, unknown: [], stored: [], rows: 0, palettes: 1 } };
  const began = [], took = [], extraction = forensicsExtraction.create({
    api: { identify, took: (...what) => took.push(what) }, isOpen: () => !t.closed, bytesOf: async () => bytes && Uint8Array.from(bytes),
    extract: async (_t, words) => { const output = hidden[Buffer.from(words).toString()]; return answer ?? { output: output && Uint8Array.from(Buffer.concat([Buffer.from(facts), output])) }; },
  });
  const run = (words, { method = 'Automatic', signal = never, typed = new TextEncoder().encode(words), seen = () => {} } = {}) => extraction.run(t, method, typed, signal, (name) => began.push(name), seen);
  return { t, extraction, began, took, run, cards: () => list(t).map(({ title, text, method }) => `${title}: ${text} (${method})`).join(' | '), checked: () => checks(t).filter(({ name }) => /Steghide|OutGuess|Jsteg|F5/.test(name)).map(({ name, state, result }) => `${name} ${state} ${result}`).join(' | ') };
}

(async () => {
  console.log('a file hidden with steghide');
  let p = pictureWith({ pier: Buffer.from('meet at nine'), page: Buffer.from('<!doctype html><script>document.title = 1</script>'), noise: Buffer.from([0, 1, 2, 255]) });
  const typed = new TextEncoder().encode('pier'), { first, say } = await p.run('', { typed });
  expect('has a card with what can be done with it', p.cards() === 'Hidden file recovered: hidden file, 12 B (Steghide)' && list(p.t)[0].opens[0].file === first && list(p.t)[0].opens[0].label === 'Open' && list(p.t)[0].saves[0].what.bytes === first.bytes && !say, p.cards());
  expect('and a line in the checks', p.checked() === 'Steghide ok 1 file', p.checked());
  expect('it keeps how it was encrypted and packed', JSON.stringify(first.facts) === '{"Encryption":"rijndael-128","Packed":"Yes"}' && first.name === '');
  expect('no other method is tried after it', p.began.join() === 'Steghide');
  expect('the passphrase is wiped', typed.every((byte) => !byte));
  await p.run('page');
  await p.run('noise');
  expect('steghide has a checksum, so nothing of it is chance', list(p.t).every(({ level }) => level === 'found'));
  expect('others are kept beside it, a web page as the text it is', p.t.taken.map(({ kind }) => kind).join() === 'text,text,data' && p.checked() === 'Steghide ok 3 files', p.checked());
  const again = await p.run('pier');
  expect('the same file again is the card that is there', again.first === first && p.t.taken.length === 3);
  const wrong = await p.run('nope');
  expect('a wrong passphrase says so', wrong.say === 'Could not extract with this passphrase.' && !wrong.bad && !wrong.first);
  expect('an empty field is not called a passphrase', (await p.run('')).say === 'Nothing found without a passphrase.');
  p = pictureWith({});
  await p.run('nope');
  expect('and leaves nothing in the cards or the checks', p.cards() === '' && p.checked() === '');

  console.log('the limits');
  p = pictureWith({}, { answer: { slow: true } });
  expect('one that never ends is said to be', (await p.run('pier')).say === 'Steghide did not finish in time.' && p.checked() === 'Steghide bad Timed out', p.checked());
  p = pictureWith({}, { answer: { flooded: true } });
  expect('and one that is too large', (await p.run('pier')).say === 'Too large to take out, over 16 MB');
  p = pictureWith({ a: Buffer.alloc(9 * MB, 1), b: Buffer.alloc(9 * MB, 2) });
  await p.run('a');
  const over = await p.run('b');
  expect('16 MB count for all of them together', over.say === 'Too large to take out, over 16 MB' && over.bad && p.t.taken.length === 1, over.say);

  console.log('one that is stopped');
  p = pictureWith({}, { answer: new Promise(() => {}) });
  const stop = new AbortController(), running = p.run('pier', { signal: stop.signal });
  stop.abort();
  expect('says so, and nothing comes out', (await running).say === 'Cancelled.' && p.checked() === 'Steghide off Cancelled' && !p.t.taken, p.checked());
  p = pictureWith({ pier: Buffer.from('meet at nine') });
  p.t.closed = true;
  expect('nothing is kept for a tab that was closed', !(await p.run('pier')).first && !p.t.taken);

  console.log('while the look at the picture is on show');
  for (const [what, words, end] of [['a file', 'pier', ({ first }) => first && p.t.taken.length === 1], ['nothing', 'nope', ({ say }) => say === 'Could not extract with this passphrase.']]) {
    p = pictureWith({ pier: Buffer.from('meet at nine') });
    const { promise, resolve } = Promise.withResolvers();
    let over = false;
    const look = p.run(words, { method: 'Steghide', seen: () => promise }).then((found) => { over = true; return found; });
    await sleep(100);
    expect(`${what} is not told before its end`, !over && p.cards() === '' && p.checked() === '');
    resolve();
    expect('and then it is', end(await look));
  }
  p = pictureWith({ pier: Buffer.from('meet at nine') });
  const halt = new AbortController(), shown = p.run('pier', { signal: halt.signal, seen: () => new Promise(() => {}) });
  await sleep(100);
  halt.abort();
  expect('one that is stopped meanwhile keeps nothing', (await shown).say === 'Cancelled.' && !p.t.taken && p.checked() === 'Steghide off Cancelled', p.checked());

  console.log('the methods');
  const methods = (t) => p.extraction.methods(t).join();
  expect('a JPG has all of them, a BMP steghide, and nothing else has one', methods(p.t) === 'Steghide,OutGuess,Jsteg,F5' && methods({ ext: 'png', details: { kind: 'bmp' } }) === 'Steghide' && methods({ ext: 'png' }) === '' && methods({ ext: 'jpg', file: { failed: true } }) === '');
  p = pictureWith({ named: Buffer.from('x') }, { facts: 'notes/\u202etxt.exe\0\0\0' });
  const named = (await p.run('named')).first;
  expect('a name is shown without signs that turn it round, and no encryption is none', JSON.stringify(named.facts) === '{"Encryption":"None","Packed":"No"}' && p.cards() === 'Hidden file recovered: notes/\ufffdtxt.exe, 1 B (Steghide)', p.cards());
  p = pictureWith({}, { bytes: made.outguess });
  const held = new TextEncoder().encode(made.phrase), copies = [], slice = held.slice;
  held.slice = (...part) => { copies.push(slice.apply(held, part)); return copies.at(-1); };
  const line = (await p.run('', { typed: held })).first;
  expect('no copy of the passphrase is left but the one that steghide was given', copies.length === 1 && held.every((byte) => !byte));
  expect('Automatic goes on until one gives a file', p.began.join() === 'Steghide,OutGuess' && Buffer.from(line.bytes).toString() === made.message && p.cards() === 'Hidden file recovered: hidden file, 32 B (OutGuess)' && p.checked() === 'OutGuess ok 1 file', p.checked());
  expect('nothing says that such a passphrase was right', JSON.stringify(line.facts) === '{"Integrity":"Not known"}');
  expect('the log gets the method, a time and a size', p.took.length === 1 && p.took[0][0] === 'OutGuess' && p.took[0][1] > 0 && p.took[0][2] === 32, JSON.stringify(p.took));
  p = pictureWith({}, { bytes: made.f5 });
  expect('the last one is reached', (await p.run(made.phrase)).first?.method === 'F5' && p.began.join() === 'Steghide,OutGuess,Jsteg,F5');
  expect('one that was chosen is the only one tried', (await pictureWith({}, { bytes: made.f5 }).run(made.phrase, { method: 'OutGuess' })).say === 'Could not extract with this passphrase.');
  p = pictureWith({}, { bytes: made.f5 });
  expect('an empty field finds what F5 hid without a passphrase', (await pictureWith({}, { bytes: made.f5Open }).run('')).first?.method === 'F5');
  expect('a wrong passphrase says so once', (await p.run('nope')).say === 'Could not extract with this passphrase.' && p.cards() === '' && p.checked() === '');

  p = pictureWith({}, { bytes: made.jstegOld });
  expect('Jsteg is found whatever the passphrase', (await p.run('nope')).first?.method === 'Jsteg' && p.cards() === 'Hidden file recovered: hidden file, 32 B (Jsteg)', p.cards());
  expect('so are bytes of no known kind, when the file has its mark', (await pictureWith({}, { bytes: made.jstegData }).run('')).first?.bytes.length === 10);
  expect('two letters without a mark can be chance, so Automatic leaves them', (await pictureWith({}, { bytes: made.jstegShort }).run('')).say === 'Nothing found without a passphrase.');
  p = pictureWith({}, { bytes: made.jstegShort });
  expect('and Jsteg by itself shows them, as what can be chance', Buffer.from((await p.run('', { method: 'Jsteg' })).first.bytes).toString() === 'hi' && list(p.t)[0].level === 'worth' && p.cards() === 'Possible hidden file: hidden file, 2 B (Jsteg)', p.cards());
  p = pictureWith({}, { bytes: made.jstegData });
  await p.run('', { method: 'Jsteg' });
  expect('bytes with a mark are no chance', list(p.t)[0].level === 'found');
  const empty = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#808080' } }).jpeg().toBuffer();
  expect('without a result it does not speak of a passphrase', (await pictureWith({}, { bytes: empty }).run('', { method: 'Jsteg' })).say === 'No hidden content found by this check.');

  const progressive = await sharp(made.f5).jpeg({ progressive: true }).toBuffer();
  p = pictureWith({}, { bytes: progressive });
  expect('a JPG that a method cannot read is named', (await p.run('', { method: 'F5' })).say === 'F5 cannot examine a progressive JPG.');
  expect('Automatic only says that nothing came out', (await p.run('')).say === 'Nothing found without a passphrase.');
  finish();
})();
