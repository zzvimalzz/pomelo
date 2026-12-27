// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Forensic window makes of a file that a passphrase brings out of the pixels: what is kept, the limit for one picture, and what the
// cards and the checks say.   node test/unit/image-forensics/extraction.test.js
const path = require('path');
const { identify } = require('../../../src/features/image-forensics/scan');
const { loadPageScriptsWith } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src'), ui = path.join(src, 'features', 'image-forensics', 'ui');
const MB = 1048576;
const { forensicsFindings: { list, checks }, forensicsExtraction } = loadPageScriptsWith({}, path.join(src, 'ui-shared', 'dom.js'), ...['strings.js', 'findings.js', 'describe.js', 'extraction.js'].map((name) => path.join(ui, name)));
const never = new AbortController().signal;

// A JPG that holds what `hidden` has for a passphrase.
function pictureWith(hidden, answer) {
  const t = { ext: 'jpg', size: 90000, complete: true, details: { kind: 'jpg', rows: [], fields: { when: '', place: null } }, carried: { found: [], followed: true, unknown: [], stored: [], rows: 0, palettes: 1 } };
  const made = forensicsExtraction.create({
    api: { identify }, isOpen: () => !t.closed,
    extract: async (_t, words) => { const output = hidden[Buffer.from(words).toString()]; return answer ?? { output: output && Uint8Array.from(output) }; },
  });
  return { t, made, run: (words, signal = never) => made.run(t, new TextEncoder().encode(words), signal), cards: () => list(t).map(({ title, text, method }) => `${title}: ${text} (${method})`).join(' | '), checked: () => checks(t).filter(({ name }) => /ZIP|Steghide/.test(name)).map(({ name, state, result }) => `${name} ${state} ${result}`).join(' | ') };
}

(async () => {
  console.log('a file hidden with steghide');
  let p = pictureWith({ pier: Buffer.from('meet at nine'), page: Buffer.from('<!doctype html><script>document.title = 1</script>'), noise: Buffer.from([0, 1, 2, 255]) });
  const typed = new TextEncoder().encode('pier'), { first, say } = await p.made.run(p.t, typed, never);
  expect('has a card with what can be done with it', p.cards() === 'Hidden file recovered: hidden file, 12 B (Steghide)' && list(p.t)[0].opens[0].file === first && list(p.t)[0].opens[0].label === 'Open' && list(p.t)[0].saves[0].what.bytes === first.bytes && !say, p.cards());
  expect('and a line in the checks', p.checked() === 'Steghide ok 1 file', p.checked());
  expect('the passphrase is wiped', typed.every((byte) => !byte));
  await p.run('page');
  await p.run('noise');
  expect('others are kept beside it, a web page as the text it is', p.t.taken.map(({ kind }) => kind).join() === 'text,text,data' && p.checked() === 'Steghide ok 3 files', p.checked());
  const again = await p.run('pier');
  expect('the same file again is the card that is there', again.first === first && p.t.taken.length === 3);
  const wrong = await p.run('nope');
  expect('a wrong passphrase says so', wrong.say === 'Could not extract with this passphrase.' && !wrong.bad && !wrong.first);
  p = pictureWith({});
  await p.run('nope');
  expect('and leaves nothing in the cards or the checks', p.cards() === '' && p.checked() === '');

  console.log('the limits');
  p = pictureWith({}, { slow: true });
  expect('one that never ends is said to be', (await p.run('pier')).say === 'Steghide did not finish in time.' && p.checked() === 'Steghide bad Timed out', p.checked());
  p = pictureWith({}, { flooded: true });
  expect('and one that is too large', (await p.run('pier')).say === 'Too large to take out, over 16 MB');
  p = pictureWith({ a: Buffer.alloc(9 * MB, 1), b: Buffer.alloc(9 * MB, 2) });
  await p.run('a');
  const over = await p.run('b');
  expect('16 MB count for all of them together', over.say === 'Too large to take out, over 16 MB' && over.bad && p.t.taken.length === 1, over.say);

  console.log('one that is stopped');
  p = pictureWith({}, new Promise(() => {}));
  const stop = new AbortController(), running = p.run('pier', stop.signal);
  stop.abort();
  expect('says so, and nothing comes out', (await running).say === 'Cancelled.' && p.checked() === 'Steghide off Cancelled' && !p.t.taken, p.checked());
  p = pictureWith({ pier: Buffer.from('meet at nine') });
  p.t.closed = true;
  expect('nothing is kept for a tab that was closed', !(await p.run('pier')).first && !p.t.taken);
  expect('only a JPG or a BMP can hold one', p.made.fits(p.t) && !p.made.fits({ ext: 'png' }) && p.made.fits({ ext: 'png', details: { kind: 'bmp' } }));
  finish();
})();
