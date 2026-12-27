// SPDX-License-Identifier: AGPL-3.0-or-later
// The worker of the Forensic window that opens a ZIP: what comes out, what a passphrase opens, and what a hostile ZIP cannot do.
//   node test/unit/image-forensics/unzip.test.js
const crypto = require('crypto');
const path = require('path');
const { once } = require('events');
const JSZip = require('jszip');
const locked = require('../../support/locked-zip');
const { loadPageScripts, pageWorker, askWorker } = require('../../support/page-script');
const { expect, within } = require('../../support/expect');
const finish = require('../../support/finish');

const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui');
const scripts = ['aes.js', 'unzip.js'].map((name) => path.join(ui, name));
const MB = 1048576;
const open = (bytes, phrase) => askWorker(scripts, [{ bytes: Uint8Array.from(bytes), passphrase: phrase === undefined ? undefined : new TextEncoder().encode(phrase) }]);
// The answers to many of [bytes, phrase], one after the other in one worker.
async function openAll(all) {
  const worker = pageWorker(...scripts), answers = [];
  for (const [bytes, phrase] of all) {
    worker.postMessage({ bytes: Uint8Array.from(bytes), passphrase: new TextEncoder().encode(phrase) });
    answers.push((await once(worker, 'message'))[0]);
  }
  await worker.terminate();
  return answers;
}
const said = ({ refused, failed, count, files, left }) => (refused ?? (failed ? 'failed' : [count, ...files.map(({ name, bytes }) => `${name}:${bytes.length}`), ...left.map(({ name, why }) => `${name}!${why}`)].join(' ')));
const text = ({ files }, i = 0) => Buffer.from(files[i].bytes).toString();

function zipOf(files, more = {}) {
  const zip = new JSZip();
  for (const [name, data] of files) zip.file(name, data, { createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', ...more });
}
// Every place where `sign` stands, changed by change(place).
function patched(zip, sign, change) {
  const out = Buffer.from(zip);
  for (let at = out.indexOf(sign, 0, 'latin1'); at >= 0; at = out.indexOf(sign, at + 4, 'latin1')) change(out, at);
  return out;
}
const [LOCAL, ENTRY, END] = ['PK\x03\x04', 'PK\x01\x02', 'PK\x05\x06'];

(async () => {
  console.log('AES');
  const { forensicsAes: { expand, encrypt } } = loadPageScripts(path.join(ui, 'aes.js')), plain = '00112233445566778899aabbccddeeff';
  for (const [size, wanted] of [[16, '69c4e0d86a7b0430d8cdb78070b4c55a'], [24, 'dda97ca4864cdfe06eaf70a0ec0d7191'], [32, '8ea2b7ca516745bfeafc49904b496089']]) {
    const block = Uint32Array.from({ length: 4 }, (_, i) => Buffer.from(plain, 'hex').readUInt32BE(i * 4)), out = Buffer.alloc(16);
    encrypt(expand(Uint8Array.from({ length: size }, (_, i) => i)), block);
    block.forEach((word, i) => out.writeUInt32BE(word, i * 4));
    expect(`the example of FIPS 197 for ${size * 8} bits`, out.toString('hex') === wanted, out.toString('hex'));
  }

  console.log('an ordinary ZIP');
  const noise = crypto.randomBytes(5000), small = await zipOf([['note.txt', 'meet at the old pier'], ['map/noise.bin', noise]]);
  const both = await open(small);
  expect('its files come out whole, under their names', said(both) === '2 note.txt:20 map/noise.bin:5000' && text(both) === 'meet at the old pier' && noise.equals(Buffer.from(both.files[1].bytes)), said(both));
  expect('and say that they were packed and not locked', both.files[0].packed && both.files[0].lock === '' && !(await open(await zipOf([['a', 'b']], { compression: 'STORE' }))).files[0].packed);
  expect('data before and after it does no harm', said(await open(Buffer.concat([Buffer.from('some words'), small, Buffer.from('and more')]))) === said(both));
  expect('one that was written in one go too', said(await open(await zipOf([['note.txt', 'meet']], { streamFiles: true }))) === '1 note.txt:4');
  expect('a passphrase that is not needed changes nothing', said(await open(small, 'words')) === said(both));
  expect('folders are no files, and one without files is empty', said(await open(await new JSZip().file('map/a.txt', 'a').generateAsync({ type: 'nodebuffer' }))) === '1 map/a.txt:1' && said(await open(await new JSZip().generateAsync({ type: 'nodebuffer' }))) === '0');
  const old = patched(await zipOf([['caf_.txt', 'x']]), 'caf_', (data, at) => { data[at + 3] = 0x82; });
  expect('a name in the letters of old Windows is read', said(await open(old)) === '1 café.txt:1', said(await open(old)));

  console.log('a locked one');
  const { letter, phrase, aes256, aes128, oldPhrase, old: classic } = locked;
  const right = await open(aes256, phrase);
  expect('AES with 256 bits', right.count === 2 && right.files[1].name === 'letter.txt' && text(right, 1) === letter && right.files[1].lock === 'AES-256', said(right));
  expect('and with 128', text(await open(aes128, phrase)) === letter && (await open(aes128, phrase)).files[0].lock === 'AES-128');
  expect('the old way, with a passphrase in other letters and with spaces', text(await open(classic, oldPhrase)) === letter && (await open(classic, oldPhrase)).files[0].lock === 'ZipCrypto');
  for (const [name, zip, words] of [['AES', aes128, phrase], ['the old way', classic, oldPhrase]]) {
    const tries = await Promise.all([undefined, '', words.trim().replace('  ', ' '), `${words} `, words.toUpperCase()].map((one) => open(zip, one).then(said)));
    expect(`${name}: no passphrase, an empty one and nearly the right one open nothing`, tries.every((one) => one === '1 letter.txt!locked'), tries.join());
  }
  const opened = await openAll(Array.from({ length: 2000 }, (_, i) => [classic, `try ${i}`]));
  expect('nor do two thousand others, though the old way tells one in 256 of them only by its contents', opened.every(({ files }) => !files.length));
  const touched = Buffer.from(aes128);
  touched[80] ^= 1;
  expect('contents that were changed do not come out of AES', said(await open(touched, phrase)) === '1 letter.txt!locked');

  console.log('one that is not whole, or of another kind');
  expect('cut off', said(await open(small.subarray(0, -30))) === 'damaged' && said(await open(small.subarray(0, 40))) === 'damaged' && said(await open(Buffer.alloc(0))) === 'damaged');
  const later = patched(small, END, (data, at) => data.writeUInt16LE(3, at + 4));
  expect('one part of several, the first and the last', said(await open(later)) === 'part' && said(await open(Buffer.concat([Buffer.from('PK\x07\x08', 'latin1'), small.subarray(0, 60)]))) === 'part');
  const other = patched(small, ENTRY, (data, at) => data.writeUInt16LE(12, at + 10));
  expect('packed in a way that is not read', said(await open(other)) === '2 note.txt!kind map/noise.bin!kind');
  const wrong = patched(small, ENTRY, (data, at) => data.writeUInt32LE(1, at + 16));
  expect('with other contents than its list says', said(await open(wrong)) === '2 note.txt!damaged map/noise.bin!damaged');

  console.log('a hostile one');
  const names = ['../../up.txt', 'C:\\Windows\\up.txt', 'con', '<img src=x onerror=alert(1)>', 'n'.repeat(60000)], strange = await open(await zipOf(names.map((name, i) => [name, `${i}`])));
  expect('its names come as they are, only to be shown', strange.files.map(({ name }) => name).join('|') === names.join('|'));
  const bomb = await zipOf([['swell.bin', Buffer.alloc(300 * MB)], ['note.txt', 'small']], { compressionOptions: { level: 9 } }), started = performance.now(), swelled = await open(bomb);
  expect('what unpacks to more than is taken out is left, and the rest is not', said(swelled) === '2 note.txt:5 swell.bin!large', said(swelled));
  within('and soon', performance.now() - started, 3000, 'ms');
  const lying = patched(bomb, ENTRY, (data, at) => data.writeUInt32LE(5, at + 24));
  expect('also when its list says it is small', said(await open(lying)) === '2 note.txt:5 swell.bin!large');
  const far = patched(small, ENTRY, (data, at) => { data.writeUInt32LE(0xfffffff0, at + 20); data.writeUInt32LE(0xfffffff0, at + 42); });
  expect('sizes and places beyond its end', said(await open(far)) === '2 note.txt!damaged map/noise.bin!damaged');
  const half = [...'abc'].map((name) => [name, Buffer.concat([Buffer.from(name), Buffer.alloc(6 * MB)])]);
  expect('no more than 16 MB in all', said(await open(await zipOf(half))) === `3 a:${6 * MB + 1} b:${6 * MB + 1} c!large`);
  const twins = await open(await zipOf([...'abc'].map((name) => [name, Buffer.alloc(10 * MB, 7)])));
  expect('but the same contents count once', twins.files.length === 3);
  const crowd = await open(await zipOf(Array.from({ length: 3000 }, (_, i) => [`${i}`, `${i}`])));
  expect('of thousands the first 16, and how many there are', crowd.count === 3000 && crowd.files.length === 16);
  const deep = await open(await zipOf([['inner.zip', small]]));
  expect('a ZIP in it is a file like others', said(deep) === `1 inner.zip:${small.length}`);
  let seed = 11;
  const next = (most) => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return (seed >> 8) % most; };
  const broken = await openAll(Array.from({ length: 1000 }, () => { const data = Buffer.from([small, aes256, classic][next(3)]); for (let i = 0; i < 4; i++) data[next(data.length)] = next(256); return [data, phrase]; }));
  expect('damage anywhere ends in an answer', broken.length === 1000 && broken.every(({ failed }) => !failed));
  expect('and so does data that only looks like one', said(await open(Buffer.alloc(MB, LOCAL + END, 'latin1'))) !== 'late');
  finish();
})();
