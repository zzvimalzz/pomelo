// SPDX-License-Identifier: AGPL-3.0-or-later
// What OutGuess, Jsteg and F5 hid in the numbers of a JPG, taken out by the worker of the Forensic window: exact bytes from files of the programs
// themselves, and nothing from other pictures.   node test/unit/image-forensics/jpg-messages.test.js
const path = require('path');
const sharp = require('sharp');
const { loadPageScripts, PageWorker } = require('../../support/page-script');
const { message, phrase, outguessOpen, outguess, f5Open, f5, jsteg, jstegOld, jstegShort } = require('../../support/jpg-messages');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui');
const Reader = PageWorker(...['jpg-rows.js', 'outguess.js', 'jsteg.js', 'f5.js', 'jpg-messages.js'].map((name) => path.join(ui, name)));

// Asks one worker about one picture, one question after the other.
async function ask(bytes, ...questions) {
  const worker = new Reader(), said = [];
  worker.postMessage({ bytes: Uint8Array.from(bytes).buffer });
  for (const [id, [method, words]] of questions.entries()) {
    const { promise, resolve } = Promise.withResolvers();
    worker.onmessage = ({ data }) => resolve(data);
    worker.postMessage({ id, method, input: new TextEncoder().encode(words) });
    const { answer: { output, off } } = await promise;
    said.push(off ?? (output ? Buffer.from(output).toString() : 'nothing'));
  }
  worker.terminate();
  return said;
}

(async () => {
  console.log('files of the programs themselves');
  expect('OutGuess with a passphrase, spaces and other letters kept', (await ask(outguess, ['OutGuess', phrase]))[0] === message);
  expect('OutGuess without one', (await ask(outguessOpen, ['OutGuess', '']))[0] === message);
  expect('F5 with a passphrase', (await ask(f5, ['F5', phrase]))[0] === message);
  expect('F5 without one', (await ask(f5Open, ['F5', '']))[0] === message);
  expect('Jsteg, the later program and that of 1993, whatever the passphrase', [...await ask(jsteg, ['Jsteg', '']), ...await ask(jstegOld, ['Jsteg', phrase])].every((said) => said === message));
  expect('two letters', (await ask(jstegShort, ['Jsteg', '']))[0] === 'hi');
  const again = await ask(f5, ['OutGuess', phrase], ['F5', phrase.trim()], ['F5', phrase]);
  expect('one picture can be asked more than once', again[2] === message && !again.slice(0, 2).includes(message), again.join(' | '));

  console.log('other pictures');
  let seed = 9;
  const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
  const drawn = (made) => sharp(Buffer.from(Uint8Array.from({ length: 163 * 90 * 3 }, noise)), { raw: { width: 163, height: 90, channels: 3 } }).jpeg({ quality: 70, ...made }).toBuffer();
  const plain = await drawn();
  expect('one that holds nothing', (await ask(plain, ['OutGuess', ''], ['Jsteg', ''], ['F5', ''])).join() === 'nothing,nothing,nothing');
  expect('a progressive one is named', (await ask(await drawn({ progressive: true }), ['OutGuess', ''], ['Jsteg', ''], ['F5', ''])).join() === 'a progressive JPG,a progressive JPG,a progressive JPG');
  expect('one that is cut short', (await ask(plain.subarray(0, plain.length >> 1), ['F5', '']))[0] === 'this JPG');
  const { forensicsJpg, forensicsJsteg } = loadPageScripts(path.join(ui, 'jpg-rows.js'), path.join(ui, 'jsteg.js'));
  const fits = async (bits) => { const values = new Int16Array(128); [...bits].forEach((bit, i) => { values[forensicsJpg.PLACES[i % 64] + (i & ~63)] = 2 + Number(bit); }); return (await forensicsJsteg.extract({ values, each: 1, first: 1 })).output?.join(); };
  expect('a message that ends with the picture is whole, and one that is a bit short is none', await fits('00010100100100101001') === undefined && await fits('0001010' + '01001000' + '01101001') === '72,105' && await fits('0001010' + '01001000' + '0110100') === undefined);
  const flatOne = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#808080' } }).jpeg().toBuffer();
  expect('one of a single colour, which has no numbers to look at', (await ask(flatOne, ['Jsteg', '']))[0] === 'nothing');
  const vast = Buffer.from(outguess), frame = vast.indexOf(Buffer.from([0xff, 0xc0]));
  vast.fill(0xff, frame + 5, frame + 9);
  expect('one that claims to be 65,535 pixels wide and high takes no memory for them', (await ask(vast, ['F5', phrase]))[0] === 'this JPG');
  const flat = await sharp({ create: { width: 12704, height: 12704, channels: 3, background: '#808080' } }).toColourspace('b-w').jpeg().toBuffer();
  expect(`a flat one of 161 megapixels in ${Math.round(flat.length / 1024)} KB takes no gigabyte`, (await ask(flat, ['OutGuess', '']))[0] === 'this JPG');
  expect('no JPG at all', (await ask(Buffer.from('BM and nothing else'), ['OutGuess', '']))[0] === 'this JPG');
  finish();
})();
