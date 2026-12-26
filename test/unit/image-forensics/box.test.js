// SPDX-License-Identifier: AGPL-3.0-or-later
// The programs that look for files and hidden text in a picture: what they can reach, how they are ended, and what is made of their answers.
//   node test/unit/image-forensics/box.test.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Worker } = require('worker_threads');
const JSZip = require('jszip');
const sharp = require('sharp');
const { inApp } = require('../../../src/shared/node/paths');
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const ui = path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui');
const { forensicsBytes: { filesIn, bitsIn, partOf }, forensicsFirstRows } = loadPageScripts(path.join(ui, 'first-rows.js'), path.join(ui, 'byte-checks.js'));
const [binwalk, ruby, packed] = ['binwalk.wasm', 'ruby.wasm', 'ruby.files'].map((name) => fs.readFileSync(inApp('native', 'bin', 'forensic', name)));
const MOST = 8 * 1048576;

function ask(script, messages, ms = 60000) {
  const worker = new Worker(`const { parentPort } = require('worker_threads'); globalThis.self = { postMessage: (m) => parentPort.postMessage(m) }; parentPort.on('message', (data) => self.onmessage({ data })); ${fs.readFileSync(path.join(ui, script), 'utf8')}`, { eval: true });
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => resolve('late'), ms);
    worker.on('message', (answer) => { clearTimeout(late); resolve(answer); });
    worker.on('error', reject);
    for (const message of messages) worker.postMessage(message);
  }).finally(() => worker.terminate());
}
const run = (program, files, name, bytes, args, ms) => ask('box.js', [{ program: new Uint8Array(program), packed: files && new Uint8Array(files), name, bytes: Uint8Array.from(bytes), args, most: MOST }], ms);
const words = ({ output, failed }) => (failed ? 'failed' : Buffer.from(output).toString('latin1').trim());
const script = (code, ms) => run(ruby, packed, 'picture.png', Buffer.from('the picture'), ['ruby', '--disable-gems', '-e', code], ms);
const files = async (bytes, kind, known = {}) => JSON.stringify(filesIn((await run(binwalk, null, `picture.${kind}`, bytes, ['binwalk', `/picture.${kind}`])).output, kind, known));
const bits = async (bytes, kind = 'png') => bitsIn((await run(ruby, packed, `picture.${kind}`, bytes, ['ruby', '--disable-gems', '/z/run.rb', `/picture.${kind}`])).output);

let seed = 5;
const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
const W = 120, H = 90;
const values = () => Buffer.from(Uint8Array.from({ length: W * H * 3 }, noise));
function hide(pixels, message, channels, depth = 1) {
  const places = Array.from({ length: W * H }, (_, i) => channels.flatMap((channel) => Array.from({ length: depth }, (_bit, bit) => [i * 3 + channel, depth - 1 - bit]))).flat();
  [...message].flatMap((byte) => Array.from({ length: 8 }, (_, i) => byte >> 7 - i & 1)).forEach((one, i) => { const [at, bit] = places[i]; pixels[at] = pixels[at] & ~(1 << bit) | one << bit; });
  return pixels;
}
const png = (pixels) => sharp(pixels, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
const { bmp, protectedBmp, emptyBmp, message: payload, phrase } = require('../../support/bmp');
const sample = (rows, height = H) => bmp(rows, W, height);

async function extract() {
  const program = fs.readFileSync(inApp('native', 'bin', 'forensic', 'extract.wasm'));
  const read = (bytes, value, most = MOST) => ask('box.js', [{ program, name: 'picture', bytes, args: ['extract'], input: new TextEncoder().encode(value), most }]);
  expect('a passphrase with non-Latin letters and spaces at both ends', Buffer.from((await read(protectedBmp, phrase)).output).equals(payload));
  expect('spaces are significant', (await read(protectedBmp, phrase.trim())).failed === true);
  expect('an empty passphrase', Buffer.from((await read(emptyBmp, '')).output).equals(payload));
  expect('no other passphrase is tried', (await read(emptyBmp, phrase)).failed === true);
  expect('a truncated BMP gives no file', (await read(protectedBmp.subarray(0, 60), phrase)).failed === true);
  expect('too much output gives no partial file', (await read(protectedBmp, phrase, 3)).failed === true);
}

// A PNG of the two greys 10 and 11, without checksums.
function twoGreys(values) {
  const part = (name, data) => { const size = Buffer.alloc(4); size.writeUInt32BE(data.length); return Buffer.concat([size, Buffer.from(name), data, Buffer.alloc(4)]); };
  const rows = Array.from({ length: H }, (_, y) => Buffer.from([0, ...values.subarray(y * W, (y + 1) * W).map((value) => value & 1)]));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', Buffer.from([0, 0, 0, W, 0, 0, 0, H, 8, 3, 0, 0, 0])), part('PLTE', Buffer.from([10, 10, 10, 11, 11, 11])), part('IDAT', zlib.deflateSync(Buffer.concat(rows))), part('IEND', Buffer.alloc(0))]);
}
const zip = (name, data) => new JSZip().file(name, data).generateAsync({ type: 'nodebuffer' });

async function reach() {
  console.log('what a program can reach');
  const tried = (code) => script(`begin; ${code}; puts 'reached'; rescue Exception => e; puts 'no'; end`).then(words);
  expect('the picture it was given', words(await script(`print File.read('/picture.png')`)) === 'the picture');
  expect('no file of the PC', words(await script(`puts %w[C:/Windows/win.ini /c/Windows/win.ini ${__filename.replaceAll('\\', '/')} /etc/passwd ../../Windows/win.ini].map { |f| File.exist?(f) }.uniq.inspect`)) === '[false]');
  expect('nothing can be written, the picture included', await tried(`File.write('/new.txt', 'x')`) === 'no' && await tried(`File.write('/picture.png', 'x')`) === 'no' && await tried(`File.open('/picture.png', 'r+') { |f| f.write('x'); f.flush }`) === 'no');
  expect('no other program', words(await script(`system('echo reached')`)) === '' && await tried('`echo reached`') === 'no' && await tried('fork') === 'no');
  expect('and the programs ask for nothing but files, a clock, chance and an end', [binwalk, ruby].every((program) => WebAssembly.Module.imports(new WebAssembly.Module(program)).every(({ module, kind }) => module === 'wasi_snapshot_preview1' && kind === 'function')));
  expect('no network', await tried(`require 'socket'; TCPSocket.new('127.0.0.1', 80)`) === 'no');
  expect('nothing of the PC in its environment', words(await script('puts ENV.to_h.size')) === '0');
}

async function ending() {
  console.log('a program that does not behave');
  expect('one that prints without end is ended', words(await script(`loop { $stdout.write('x' * 65536) }`)) === 'failed');
  expect('one that takes memory without end is ended at 1 GB', words(await script(`a = []; loop { a << 'x' * 50_000_000 }`)) === 'failed');
  expect('one that never ends can be stopped', await script('loop {}', 1500) === 'late');
  expect('one that ends with an error gives nothing', words(await script(`puts 'x'; exit 3`)) === 'failed');
  const { bytes } = await script('raise');
  expect('the picture is handed back, also after a failure', Buffer.from(bytes).toString() === 'the picture');
}

async function inside() {
  console.log('files inside');
  const picture = await png(values()), archive = await zip('note.txt', Buffer.from('meet at the old pier')), plain = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#345' } }).jpeg().toBuffer();
  const other = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), plain.subarray(2)]);
  const found = JSON.stringify([{ kind: 'zip', at: picture.length + 9, size: archive.length }]);
  expect('a picture alone holds none', await files(picture, 'png') === '[]');
  expect('one behind other bytes is found where it is', await files(Buffer.concat([picture, Buffer.from('some data'), archive]), 'png') === found, found);
  expect('one that was shown already is left out', await files(Buffer.concat([picture, archive]), 'png', { end: picture.length, found: [{ kind: 'zip', size: archive.length }] }) === '[]');
  expect('a JPG behind a JPG is one, a small copy before its end is not', await files(Buffer.concat([other, Buffer.from('123'), other]), 'jpg', { end: other.length }) !== '[]' && await files(Buffer.concat([other, Buffer.from('123'), other]), 'jpg', { end: other.length * 2 + 3 }) === '[]');
  expect('bytes that are no picture give an answer too', await files(Buffer.from('nothing'), 'png') === '[]');
}

async function lowest() {
  console.log('the lowest bits');
  const message = Buffer.from('meet at the old pier at nine');
  expect('noise holds nothing', (await bits(await png(values()))).length === 0);
  expect('nor does a smooth picture', (await bits(await png(Buffer.from(Uint8Array.from({ length: W * H * 3 }, (_, i) => (Math.floor(i / 3) % W + Math.floor(i / 3 / W)) & 255))))).length === 0);
  for (const [what, channels, depth, where] of [['all three colours', [0, 1, 2], 1, 'b1,rgb,lsb,xy'], ['green', [1], 1, 'b1,g,lsb,xy'], ['two bits of blue', [2], 2, 'b2,b,lsb,xy']]) {
    const pixels = hide(values(), Buffer.concat([message, Buffer.from([0, 200, 0])]), channels, depth), [one] = await bits(await png(pixels));
    expect(`a text in ${what} is found`, one?.kind === 'text' && one.where === where && one.text === message.toString(), JSON.stringify(one));
    const { answer } = await ask('low-bits.js', [{ pixels: (await sharp(pixels, { raw: { width: W, height: H, channels: 3 } }).ensureAlpha().raw().toBuffer().then((data) => Uint8Array.from(data))).buffer, width: W, height: H }, { id: 1, where }]);
    expect('and is taken out whole', Buffer.from(partOf(answer, one)).equals(message));
    expect('but not from other pixels', partOf(answer.map((byte) => byte ^ 1), one) === null);
  }
  const archive = await zip('note.txt', message), [file] = await bits(await png(hide(values(), archive, [0, 1, 2])));
  expect('a file is named by how it begins', file?.kind === 'zip' && file.text === '', JSON.stringify(file));
  const inBmp = await bits(sample(hide(values(), Buffer.concat([message, Buffer.from([0])]), [2, 1, 0])), 'bmp');
  expect('a BMP is looked through as well', inBmp.some(({ kind, text }) => kind === 'text' && text === message.toString()), JSON.stringify(inBmp));
  expect('a damaged PNG is a failure and no more', (await run(ruby, packed, 'picture.png', Buffer.from('nothing'), ['ruby', '--disable-gems', '/z/run.rb', '/picture.png'])).failed === true);
}

async function firstRows() {
  console.log('the first rows, for zsteg');
  const look = async (bytes, kind) => words(await run(ruby, packed, `picture.${kind}`, bytes, ['ruby', '--disable-gems', '/z/run.rb', `/picture.${kind}`]));
  const same = async (what, bytes, kind = 'png') => {
    const small = await forensicsFirstRows(kind, Uint8Array.from(bytes)), [whole, rows] = await Promise.all([look(bytes, kind), look(small, kind)]);
    expect(`${what}: the same answer from fewer bytes`, whole === rows && whole.includes('text') && small.length < bytes.length / 2, `${bytes.length} to ${small.length} bytes: ${rows.slice(0, 80)}`);
  };
  const pixels = hide(values(), Buffer.from('meet at the old pier at nine'), [0, 1, 2]), picture = () => sharp(pixels, { raw: { width: W, height: H, channels: 3 } });
  await same('a PNG', await picture().png().toBuffer());
  await same('interlaced', await picture().png({ progressive: true }).toBuffer());
  await same('16 bits', await picture().toColourspace('rgb16').png().toBuffer());
  await same('with clear parts', await picture().ensureAlpha(.5).png().toBuffer());
  const one = hide(values(), Buffer.from('meet at the old pier at nine'), [0]).filter((_, i) => i % 3 === 0);
  await same('grey', await sharp(one, { raw: { width: W, height: H, channels: 1 } }).toColourspace('b-w').png().toBuffer());
  await same('a palette', twoGreys(one));
  await same('a BMP', sample(pixels), 'bmp');
  await same('a BMP from the top down', sample(pixels, -H), 'bmp');
  const whole = await picture().png().toBuffer();
  await same('cut off in the middle', whole.subarray(0, whole.length * .8));
  const tall = Buffer.from(whole);
  tall.writeUInt32BE(60000, 20);
  expect('a PNG that claims to be huge is no more work', (await forensicsFirstRows('png', Uint8Array.from(tall))).length < whole.length / 2);
  const wide = Buffer.from(whole);
  wide.writeUInt32BE(2 ** 31 - 1, 16);
  expect('a row that would fill the memory is not unpacked', await forensicsFirstRows('png', Uint8Array.from(wide)) === null);
  const empty = Buffer.from('0000000049444154000000000000', 'hex').subarray(0, 12), stuffed = Buffer.concat([whole.subarray(0, 33), Buffer.alloc(150000 * 12, empty), whole.subarray(33)]);
  expect('of very many parts only the first are read', (await forensicsFirstRows('png', Uint8Array.from(stuffed))).length < 200);
  expect('what is no PNG gives nothing', await forensicsFirstRows('png', Uint8Array.from(Buffer.from('nothing at all'))) === null);
}

(async () => {
  await extract();
  await reach();
  await ending();
  await inside();
  await lowest();
  await firstRows();
  finish();
})();
