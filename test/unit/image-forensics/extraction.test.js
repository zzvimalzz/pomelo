// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Forensic window makes of the files it takes out of a picture: the limits, the same file twice, what a passphrase opens and in which
// order, and what the cards say.   node test/unit/image-forensics/extraction.test.js
const path = require('path');
const JSZip = require('jszip');
const locked = require('../../support/locked-zip');
const { identify } = require('../../../src/features/image-forensics/scan');
const { loadPageScriptsWith, pageWorker } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src'), ui = path.join(src, 'features', 'image-forensics', 'ui');
const MB = 1048576;
let slow = false;
// The page's Worker, on a thread of Node.
class PageWorker {
  constructor() {
    this.thread = pageWorker(path.join(ui, 'aes.js'), path.join(ui, 'unzip.js'));
    this.thread.on('message', (data) => { if (!slow) this.onmessage({ data }); });
  }
  postMessage(...sent) { this.thread.postMessage(...sent); }
  terminate() { this.thread.terminate(); }
}
const { forensicsFindings: { list, checks }, forensicsExtraction } = loadPageScriptsWith({ Worker: PageWorker, setTimeout: (run, ms) => setTimeout(run, slow ? 50 : ms), clearTimeout }, path.join(src, 'ui-shared', 'dom.js'), ...['strings.js', 'findings.js', 'extraction.js'].map((name) => path.join(ui, name)));

const zipOf = (files) => { const zip = new JSZip(); for (const [name, data] of files) zip.file(name, data); return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }); };
const encoded = (words) => new TextEncoder().encode(words);
const never = new AbortController().signal;

// A JPG with `zip` after it. hidden: what steghide finds with the passphrase 'pier'.
function pictureWith({ zip, isLocked, kind = 'jpg', hidden, answer }) {
  const found = zip ? [{ kind: 'zip', size: zip.length, names: ['a.txt'], more: 0, locked: !!isLocked }] : [], order = [];
  const t = { ext: kind, size: 90000, complete: true, details: { kind, rows: [], fields: { when: '', place: null } }, carried: { found, followed: true, unknown: [], stored: [], rows: 0, palettes: 1 } };
  const made = forensicsExtraction.create({
    api: { identify, took: () => {} }, isOpen: () => !t.closed, changed: () => {},
    bytesOf: async (_t, what) => (what.bytes ?? Uint8Array.from(zip)).slice(),
    extract: async (_t, words) => answer ?? { output: hidden && Buffer.from(words).toString() === 'pier' ? Uint8Array.from(hidden) : undefined },
  });
  const zipAt = () => list(t).find(({ id }) => id === 'after'), press = (finding = zipAt()) => made.open(t, finding.opens[0]);
  return { t, made, order, zipAt, press, run: (words, method = 'Automatic', signal = never) => made.run(t, method, encoded(words), signal, (name) => order.push(name)), cards: () => list(t).filter(({ file }) => file).map(({ text, method }) => `${text} (${method})`).join(' | '), checked: () => checks(t).slice(0, 2).filter(({ name }) => /ZIP|Steghide/.test(name)).map(({ name, state, result }) => `${name} ${state} ${result}`).join(' | ') };
}

(async () => {
  console.log('a ZIP that is not locked');
  const notes = await zipOf([['note.txt', 'meet at nine'], ['page.html', '<script>document.title = 1</script>'], ['noise.bin', Buffer.from([0, 1, 2, 255])]]);
  let p = pictureWith({ zip: notes });
  expect('it can be opened, and nothing was until then', p.zipAt().opens.length === 1 && p.cards() === '');
  const { first } = await p.press();
  expect('each file has a card, before that of the ZIP', p.cards() === 'note.txt, 12 B (ZIP) | page.html, 35 B (ZIP) | noise.bin, 4 B (ZIP)' && list(p.t)[0].id === first.id && list(p.t)[3].id === 'after', p.cards());
  expect('the ZIP says how many came out, and is done', p.zipAt().text === '3 files' && !p.zipAt().opens.length && !p.zipAt().says.length, p.zipAt().text);
  expect('the checks say so', p.checked() === 'ZIP ok 3 files', p.checked());
  expect('a web page is text like any other, and noise is none', p.t.taken.map(({ kind }) => kind).join() === 'text,text,data' && p.t.taken[1].text.startsWith('<script>') && p.t.taken[2].text === null);
  expect('with where it was, and how', JSON.stringify(first.ways) === '[{"method":"ZIP","place":"After the picture","lock":"None","packed":"Yes"}]' && first.hashes.md5.length === 32, JSON.stringify(first.ways));

  console.log('a locked one');
  p = pictureWith({ zip: locked.aes256, isLocked: true });
  const wrong = await p.run('nope');
  expect('a wrong passphrase opens nothing, and leaves nothing in the checks', wrong.say === 'Could not extract with this passphrase.' && !wrong.bad && p.cards() === '' && p.checked() === '' && p.zipAt().opens[0].locked && !p.zipAt().says.length, JSON.stringify(wrong));
  expect('the ZIP was tried first, then steghide', p.order.join() === 'ZIP,Steghide');
  const typed = encoded(locked.phrase), won = await p.made.run(p.t, 'Automatic', typed, never, (name) => p.order.push(name));
  expect('the right one opens it, and nothing after it is tried', won.first && !won.say && p.order.join() === 'ZIP,Steghide,ZIP' && p.zipAt().text === '2 files, opened with the passphrase', p.zipAt().text);
  expect('the passphrase is wiped', typed.every((byte) => !byte));
  expect('a ZIP in it can only be saved', list(p.t).find(({ text }) => text.startsWith('inner.zip')).opens === undefined);
  p = pictureWith({ zip: locked.aes128 });
  const asked = await p.press();
  expect('one whose lock was not known asks after the first try', asked.locked && !asked.first && !asked.say && p.zipAt().opens[0].locked && p.zipAt().text.endsWith(', needs a passphrase'), p.zipAt().text);
  p = pictureWith({ zip: locked.aes128, isLocked: true, kind: 'png' });
  expect('in a PNG only the ZIP is tried', (await p.run('nope')).say && p.order.join() === 'ZIP' && !p.made.fits(p.t) && p.made.locked(p.t).length === 1);

  console.log('a file hidden with steghide');
  p = pictureWith({ hidden: Buffer.from('meet at nine') });
  expect('has no name of its own', (await p.run('pier')).first && p.cards() === 'hidden file, 12 B (Steghide)' && p.checked() === 'Steghide ok 1 file', p.cards());
  p = pictureWith({ hidden: notes, zip: locked.aes128, isLocked: true });
  await p.run('pier', 'Steghide');
  const inner = () => list(p.t).find(({ id }) => id === 'taken 0');
  expect('when it is a ZIP it can be opened', p.order.join() === 'Steghide' && inner().opens.length === 1, p.cards());
  await p.press(inner());
  expect('and says what came out', inner().text === '3 files' && p.t.taken.length === 4 && p.t.taken[1].ways[0].place === 'In the hidden file');
  p = pictureWith({ answer: { slow: true } });
  expect('one that never ends is said to be', (await p.run('pier')).say === 'Steghide did not finish in time.' && p.checked() === 'Steghide bad Timed out', p.checked());
  p = pictureWith({ answer: { flooded: true } });
  expect('and one that is too large', (await p.run('pier')).say === 'Too large to take out, over 16 MB');

  console.log('the same file twice');
  p = pictureWith({ zip: await zipOf([['note.txt', 'meet at nine'], ['copy.txt', 'meet at nine']]), hidden: Buffer.from('meet at nine') });
  await p.run('pier', 'Steghide');
  await p.press();
  expect('is one card with both ways and the name that was learnt', p.cards() === 'note.txt, 12 B (Steghide, ZIP)', p.cards());
  p = pictureWith({ zip: await zipOf([['a/note.txt', 'one'], ['b/note.txt', 'two']]) });
  await p.press();
  expect('two files of one name are two', p.t.taken.length === 2);
  p = pictureWith({ zip: await zipOf([['x\u202egpj.exe', 'one']]) });
  await p.press();
  expect('a name cannot turn its letters round', p.cards() === 'x\ufffdgpj.exe, 3 B (ZIP)', p.cards());

  console.log('the limits');
  p = pictureWith({ zip: await zipOf(Array.from({ length: 16 }, (_, i) => [`${i}`, `${i}`])), hidden: Buffer.from('one more') });
  await p.press();
  const full = await p.run('pier');
  expect('sixteen files come out, and no seventeenth in another way', p.zipAt().text === '16 files' && full.say === 'No more files can be taken out of this picture.' && full.bad && p.t.taken.length === 16, full.say);
  p = pictureWith({ zip: await zipOf(Array.from({ length: 17 }, (_, i) => [`${i}`, `${i}`])) });
  await p.press();
  expect('of seventeen the first sixteen', p.zipAt().text === '16 of 17 files', p.zipAt().text);
  p = pictureWith({ zip: await zipOf([['swell.bin', Buffer.alloc(17 * MB)], ['note.txt', 'small']]) });
  await p.press();
  expect('one that is too large is named, with the reason', p.zipAt().text === '1 of 2 files' && JSON.stringify(p.zipAt().says) === '[["swell.bin","Too large to take out, over 16 MB"]]', JSON.stringify(p.zipAt().says));
  p = pictureWith({ zip: await zipOf([['b.bin', Buffer.alloc(9 * MB, 2)]]), hidden: Buffer.alloc(9 * MB, 1) });
  await p.run('pier');
  const over = await p.press();
  expect('16 MB count for all ways together', over.say === 'Too large to take out, over 16 MB' && p.t.taken.length === 1, over.say);

  console.log('one that does not open');
  for (const [name, zip, words] of [['cut off', notes.subarray(0, -30), "This ZIP is damaged and can't be opened."], ['a part of several', Buffer.concat([Buffer.from('PK\x07\x08', 'latin1'), notes.subarray(0, 60)]), 'This is only one part of a ZIP.'], ['empty', await zipOf([]), 'This ZIP is empty.']]) {
    p = pictureWith({ zip });
    await p.press();
    expect(`${name}: it says why, and can only be saved`, p.zipAt().says.join() === words && !p.zipAt().opens.length && p.zipAt().saves.length === 1, p.zipAt().says.join());
  }
  p = pictureWith({ zip: locked.aes128, isLocked: true });
  const stop = new AbortController();
  slow = true;
  const running = p.run(locked.phrase, 'Automatic', stop.signal), started = performance.now();
  stop.abort();
  expect('stopped: it says so at once, and nothing comes out', (await running).say === 'Cancelled.' && performance.now() - started < 1000 && p.checked() === 'ZIP off Cancelled' && !p.t.taken, p.checked());
  p = pictureWith({ zip: notes });
  expect('one that takes too long is ended, and its card says so', (await p.press()).slow && p.zipAt().says.join() === 'ZIP did not finish in time.' && !p.zipAt().opens.length);
  slow = false;
  p.t.closed = true;
  expect('nothing is kept for a tab that was closed', !(await p.run(locked.phrase)).first && !p.t.taken);
  finish();
})();
