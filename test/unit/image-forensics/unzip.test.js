// SPDX-License-Identifier: AGPL-3.0-or-later
// The worker of the Forensic window that opens a ZIP: what comes out, what a passphrase opens, and what a hostile ZIP cannot do.
//   node test/unit/image-forensics/unzip.test.js
const crypto = require('crypto');
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');
const JSZip = require('jszip');
const locked = require('../../support/locked-zip');
const { loadPageScripts, loadPageScriptsWith, pageWorker, PageWorker } = require('../../support/page-script');
const { expect, within } = require('../../support/expect');
const finish = require('../../support/finish');

const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui');
const scripts = ['aes.js', 'mixed.js', 'unzip.js'].map((name) => path.join(ui, name));
const MB = 1048576;
const worker = pageWorker(...scripts), encoded = (words) => new TextEncoder().encode(words);
async function ask(what, more) {
  worker.postMessage({ id: 1, what, ...more });
  const [{ answer, failed }] = await once(worker, 'message');
  return failed ? { why: 'failed' } : answer;
}
// Opens a ZIP and takes every file out, with a passphrase when there is one: { count, why, files: [{ path, bytes, why, … }] }.
async function open(bytes, phrase) {
  await ask('forget');
  worker.postMessage({ bytes: Uint8Array.from(bytes) });
  const list = await ask('list');
  if (list.why) return list;
  if (phrase !== undefined && list.files.length) await ask('unlock', { n: 0, passphrase: encoded(phrase) });
  for (const [n, file] of list.files.entries()) Object.assign(file, await ask('take', { n }));
  return list;
}
const said = ({ why, count, files }) => why ?? [count, ...files.map(({ path: name, bytes, why: stuck }) => (bytes ? `${name}:${bytes.length}` : `${name}!${stuck}`))].join(' ');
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
// A ZIP of one stored file, locked in the old way.
function oldLock(name, data, phrase) {
  let [a, b, c] = [0x12345678, 0x23456789, 0x34567890];
  const table = Uint32Array.from({ length: 256 }, (_, i) => ~zlib.crc32(Buffer.of(i), 0xffffffff)), step = (sum, byte) => (table[(sum ^ byte) & 255] ^ sum >>> 8) >>> 0, mix = (byte) => { a = step(a, byte); b = Math.imul(b + (a & 255), 134775813) + 1 >>> 0; c = step(c, b >>> 24); };
  for (const byte of Buffer.from(phrase)) mix(byte);
  const sum = zlib.crc32(data), plain = Buffer.concat([Buffer.alloc(11), Buffer.of(sum >>> 24), data]), body = Buffer.alloc(plain.length);
  for (let i = 0; i < plain.length; i++) { const t = (c | 2) & 0xffff; body[i] = plain[i] ^ Math.imul(t, t ^ 1) >>> 8; mix(plain[i]); }
  const facts = Buffer.alloc(26), end = Buffer.alloc(22);
  facts.writeUInt16LE(20, 0);
  facts.writeUInt16LE(1, 2);
  [sum, body.length, data.length].forEach((value, i) => facts.writeUInt32LE(value, 10 + i * 4));
  facts.writeUInt16LE(name.length, 22);
  const start = Buffer.concat([Buffer.from(LOCAL, 'latin1'), facts, Buffer.from(name), body]), list = Buffer.concat([Buffer.from(ENTRY, 'latin1'), Buffer.of(20, 0), facts, Buffer.alloc(14), Buffer.from(name)]);
  end.write(END, 'latin1');
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(start.length, 16);
  return Buffer.concat([start, list, end]);
}
// One ZIP with the files of several, each as it stands in its own.
function joined(...zips) {
  const bodies = [], lists = [];
  let at = 0;
  for (const zip of zips) {
    const start = zip.readUInt32LE(zip.length - 6), list = patched(zip.subarray(start, -22), ENTRY, (data, entry) => data.writeUInt32LE(data.readUInt32LE(entry + 42) + at, entry + 42));
    bodies.push(zip.subarray(0, start));
    lists.push(list);
    at += start;
  }
  const list = Buffer.concat(lists), end = Buffer.alloc(22);
  end.write(END, 'latin1');
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, list, end]);
}
// Files called 0, 1, 2 … with their name as contents.
function manyFiles(count) {
  const bodies = [], lists = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const name = Buffer.from(`${i}`), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.write(LOCAL, 'latin1');
    entry.write(ENTRY, 'latin1');
    for (const [data, from] of [[local, 14], [entry, 16]]) { data.writeUInt32LE(zlib.crc32(name), from); data.writeUInt32LE(name.length, from + 4); data.writeUInt32LE(name.length, from + 8); data.writeUInt16LE(name.length, from + 12); }
    entry.writeUInt32LE(at, 42);
    bodies.push(local, name, name);
    lists.push(entry, name);
    at += 30 + name.length * 2;
  }
  const list = Buffer.concat(lists), end = Buffer.alloc(22);
  end.write(END, 'latin1');
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, list, end]);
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
  expect('and none is locked', both.files.every(({ lock }) => lock === ''));
  expect('the list says how large each is, how much room it takes, and where', both.files[0].size === 20 && both.files[0].place === 0 && both.files[1].place > both.files[0].packed && both.files[1].packed > 4990, JSON.stringify({ ...both.files[1], bytes: 0 }));
  const low = (await open(await zipOf([['a', Buffer.alloc(5000, 1)], ['b', noise]], { compression: 'STORE' }))).files;
  expect('and how mixed its bytes are', low[0].mixed === 0 && low[1].mixed > .98, low.map(({ mixed }) => mixed).join());
  expect('data before and after it does no harm', said(await open(Buffer.concat([Buffer.from('some words'), small, Buffer.from('and more')]))) === said(both));
  expect('one that was written in one go too', said(await open(await zipOf([['note.txt', 'meet']], { streamFiles: true }))) === '1 note.txt:4');
  expect('a passphrase that is not needed changes nothing', said(await open(small, 'words')) === said(both));
  expect('folders are no files, and one without files is empty', said(await open(await new JSZip().file('map/a.txt', 'a').generateAsync({ type: 'nodebuffer' }))) === '1 map/a.txt:1' && said(await open(await new JSZip().generateAsync({ type: 'nodebuffer' }))) === '0');
  const old = patched(await zipOf([['caf_.txt', 'x']]), 'caf_', (data, at) => { data[at + 3] = 0x82; });
  expect('a name in the letters of old Windows is read', said(await open(old)) === '1 café.txt:1', said(await open(old)));

  console.log('a locked one');
  const { letter, phrase, aes256, aes128, oldPhrase, old: classic } = locked;
  const right = await open(aes256, phrase);
  expect('AES with 256 bits', right.count === 2 && right.files[1].path === 'letter.txt' && text(right, 1) === letter && right.files[1].lock === 'AES-256', said(right));
  expect('and with 128', text(await open(aes128, phrase)) === letter && (await open(aes128, phrase)).files[0].lock === 'AES-128');
  expect('the old way, with a passphrase in other letters and with spaces', text(await open(classic, oldPhrase)) === letter && (await open(classic, oldPhrase)).files[0].lock === 'ZipCrypto');
  for (const [name, zip, words] of [['AES', aes128, phrase], ['the old way', classic, oldPhrase]]) {
    const tries = [];
    for (const one of [undefined, '', words.trim().replace('  ', ' '), `${words} `, words.toUpperCase()]) tries.push(said(await open(zip, one)));
    expect(`${name}: no passphrase, an empty one and nearly the right one open nothing`, tries.every((one) => one === '1 letter.txt!locked'), tries.join());
  }
  await open(classic);
  let opened = 0;
  for (let i = 0; i < 2000; i++) if (!(await ask('unlock', { n: 0, passphrase: encoded(`try ${i}`) })).why) opened++;
  expect('nor do two thousand others, though the old way tells one in 256 of them only by its contents', opened === 0 && (await ask('take', { n: 0 })).why === 'locked', opened);
  const touched = Buffer.from(aes128);
  touched[80] ^= 1;
  expect('contents that were changed do not come out of AES', said(await open(touched, phrase)) === '1 letter.txt!locked' && (await ask('unlock', { n: 0, passphrase: encoded(phrase) })).why === 'damaged' && (await ask('unlock', { n: 0, passphrase: encoded('no') })).why === 'locked');

  console.log('passphrases');
  const mixed = joined(aes256, aes128, classic);
  await open(mixed);
  expect('three files with two of them', (await ask('list')).files.map(({ lock }) => lock).join() === 'AES-256,AES-256,AES-128,ZipCrypto');
  const right2 = await ask('unlock', { n: 1, passphrase: encoded(phrase) });
  expect('the first opens those it is for, and the other stays locked', !right2.why && (await ask('take', { n: 2 })).bytes && (await ask('take', { n: 3 })).why === 'locked');
  expect('a wrong one for it says so, and takes nothing away', (await ask('unlock', { n: 3, passphrase: encoded('no') })).why === 'locked' && (await ask('take', { n: 1 })).bytes.length === letter.length);
  expect('with both every file opens', !(await ask('unlock', { n: 3, passphrase: encoded(oldPhrase) })).why && (await ask('take', { n: 3 })).bytes && (await ask('take', { n: 0 })).bytes);
  await ask('forget');
  expect('once they are forgotten none does', (await ask('take', { n: 0 })).why === 'locked' && (await ask('take', { n: 3 })).why === 'locked');
  const heavy = patched(aes256, ENTRY, (data, at) => { if (at < 400) data.writeUInt32LE(2048 * MB, at + 24); });
  await open(heavy);
  expect('one that is too large leaves the smallest locked one to tell whether it is right', (await ask('unlock', { n: 0, passphrase: encoded('no') })).why === 'locked' && !(await ask('unlock', { n: 0, passphrase: encoded(phrase) })).why && (await ask('take', { n: 0 })).why === 'damaged' && (await ask('take', { n: 1 })).bytes, JSON.stringify((await ask('list')).files.map(({ why }) => why)));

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
  expect('its names come as they are, only to be shown, the first thousand letters of them', strange.files.map((one) => one.path).join('|') === names.map((name) => name.slice(0, 1000)).join('|'));
  const bomb = await zipOf([['swell.bin', Buffer.alloc(300 * MB)], ['note.txt', 'small']], { compressionOptions: { level: 9 } }), started = performance.now(), swelled = await open(bomb);
  expect('what unpacks to a lot gives its first piece only', said(swelled) === '2 swell.bin:1048576 note.txt:5' && swelled.files[0].more && !swelled.files[1].more, said(swelled));
  within('and soon', performance.now() - started, 3000, 'ms');
  const lying = patched(bomb, ENTRY, (data, at) => data.writeUInt32LE(5, at + 24));
  expect('one that is larger than its list says is damaged', said(await open(lying)) === '2 swell.bin!damaged note.txt:5');
  const flood = patched(bomb, ENTRY, (data, at) => { if (data.readUInt32LE(at + 24) > MB) data.writeUInt32LE(1025 * MB, at + 24); });
  const { files: [over] } = await open(flood);
  expect('one of over 1 GB is too large to open, and can still be read in pieces', over.why === 'large' && over.bytes.length === MB && over.more && (await ask('piece', { n: 0, at: 299 })).bytes.length === MB);
  expect('but not further than it goes', (await ask('piece', { n: 0, at: 300 })).why === 'damaged');
  const far = patched(small, ENTRY, (data, at) => { data.writeUInt32LE(0xfffffff0, at + 20); data.writeUInt32LE(0xfffffff0, at + 42); });
  expect('sizes and places beyond its end', said(await open(far)) === '2 note.txt!damaged map/noise.bin!damaged');
  const half = [...'abc'].map((name) => [name, Buffer.concat([Buffer.from(name), Buffer.alloc(9 * MB)])]);
  expect('files of 9 MB come whole', said(await open(await zipOf(half))) === [3, ...[...'abc'].map((name) => `${name}:${9 * MB + 1}`)].join(' '));
  const crowd = manyFiles(65000);
  worker.postMessage({ bytes: Uint8Array.from(crowd) });
  const since = performance.now(), listed = await ask('list');
  within('sixty-five thousand files are listed soon', performance.now() - since, 3000, 'ms');
  expect('the first ten thousand of them, and how many there are', listed.count === 65000 && listed.files.length === 10000 && Buffer.from((await ask('take', { n: 9999 })).bytes).toString() === '9999');
  const heap = patched(await zipOf(Array.from({ length: 3000 }, (_, i) => [`${i}`.padStart(4, '0'), i ? 'x' : crypto.randomBytes(4 * MB)]), { compression: 'STORE' }), ENTRY, (data, at) => { data.writeUInt32LE(4 * MB, at + 20); data.writeUInt32LE(0, at + 42); });
  worker.postMessage({ bytes: Uint8Array.from(heap) });
  const from = performance.now();
  expect('three thousand that all lie in the same place', (await ask('list')).count === 3000);
  within('cost no more than others', performance.now() - from, 3000, 'ms');
  const deep = await open(await zipOf([['inner.zip', small]]));
  expect('a ZIP in it is a file like others', said(deep) === `1 inner.zip:${small.length}`);
  let seed = 11;
  const next = (most) => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return (seed >> 8) % most; };
  let failed = 0;
  for (let k = 0; k < 1000; k++) {
    const data = Buffer.from([small, aes256, classic][next(3)]);
    for (let i = 0; i < 4; i++) data[next(data.length)] = next(256);
    if (said(await open(data, phrase)).includes('failed')) failed++;
  }
  expect('damage anywhere ends in an answer', failed === 0, failed);
  const likeness = said(await open(Buffer.alloc(MB, LOCAL + END, 'latin1')));
  expect('and so does data that only looks like one', ['damaged', 'part'].includes(likeness), likeness);

  console.log('a large one, in pieces');
  const large = Buffer.alloc(20 * MB + 100, 'the same words again. ');
  for (let at = 0; at < large.length; at += MB) large.writeUInt32LE(at, at);
  const pieceOf = async (n, at) => Buffer.from((await ask('piece', { n, at })).bytes ?? []), same = async (n, at) => (await pieceOf(n, at)).equals(large.subarray(at * MB, (at + 1) * MB));
  for (const [how, zip, key] of [['packed', await zipOf([['a', large], ['b', 'b']])], ['stored', await zipOf([['a', large], ['b', 'b']], { compression: 'STORE' })], ['locked in the old way', oldLock('a', large, 'low tide'), 'low tide']]) {
    const [one] = (await open(zip, key)).files;
    expect(`${how}: its first piece comes first`, one.more === true && Buffer.from(one.bytes).equals(large.subarray(0, MB)));
    expect(`${how}: any other, forwards, backwards and the short last one`, await same(0, 3) && await same(0, 4) && await same(0, 20) && await same(0, 1) && await same(0, 19) && (await pieceOf(0, 20)).length === 100);
  }
  await open(oldLock('a', large, 'low tide'));
  expect('a wrong passphrase for it is told', (await ask('unlock', { n: 0, passphrase: encoded('high tide') })).why === 'locked' && (await ask('take', { n: 0 })).why === 'locked');
  await open(patched(await zipOf([['a', large]]), ENTRY, (data, at) => data.writeUInt32LE(30 * MB, at + 24)));
  expect('one that ends too soon is damaged', (await ask('piece', { n: 0, at: 25 })).why === 'damaged');
  await worker.terminate();

  console.log('one that is kept open');
  let loads = 0;
  const timers = { setTimeout: (run, ms) => setTimeout(run, ms === 30000 ? limit : ms), clearTimeout };
  let limit = 30000;
  const { forensicsZip } = loadPageScriptsWith({ Worker: PageWorker(...scripts), ...timers }, path.join(ui, 'worker.js'), path.join(ui, 'opened-zip.js'));
  const kept = (bytes) => forensicsZip.open(async () => { loads++; return bytes && Uint8Array.from(bytes); });
  let zip = kept(aes256);
  expect('its bytes are asked for once', (await zip.list()).count === 2 && (await zip.take(1)).why === 'locked' && loads === 1);
  const typed = encoded(phrase);
  expect('a passphrase opens it and is wiped here', !(await zip.unlock(1, typed)).why && typed.every((byte) => !byte) && Buffer.from((await zip.take(1)).bytes).toString() === letter);
  const drop = new AbortController(), [first, second, last] = [zip.take(0, drop.signal), zip.take(1, drop.signal), zip.take(1)];
  drop.abort();
  expect('an answer nobody waits for is dropped, and the last one counts', await first === null && await second === null && (await last).bytes.length === letter.length);
  zip.end();
  zip = kept(await zipOf(half));
  await zip.list();
  loads = 0;
  limit = 1;
  const slow = await zip.take(0);
  limit = 30000;
  expect('one that takes too long is ended, and the next question starts afresh', slow.why === 'slow' && (await zip.take(1)).bytes.length === 9 * MB + 1 && loads === 1, slow.why);
  zip.end();
  zip = kept(aes256);
  await zip.unlock(1, encoded(phrase));
  loads = 0;
  zip.rest();
  expect('one that rests comes back with its bytes and its passphrase', Buffer.from((await zip.take(1)).bytes).toString() === letter && loads === 0);
  const ending = zip.take(1);
  zip.end();
  expect('nothing comes out of one that was closed', await ending === null && await zip.list() === null);
  zip = kept(null);
  expect('one whose bytes cannot be read is damaged', (await zip.list()).why === 'damaged');
  zip.end();
  finish();
})();
