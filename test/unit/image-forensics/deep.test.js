// SPDX-License-Identifier: AGPL-3.0-or-later
// Deep analysis in the Forensic window: which checks fit a picture, what each finds and leaves alone, what the cards and the checks say, and how it is
// stopped.   node test/unit/image-forensics/deep.test.js
const fs = require('fs');
const path = require('path');
const { inApp } = require('../../../src/shared/node/paths');
const { createCodes } = require('../../../src/features/image-forensics/codes');
const { loadPageScriptsWith, PageWorker } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const src = path.join(__dirname, '..', '..', '..', 'src'), ui = path.join(src, 'features', 'image-forensics', 'ui'), at = (name) => path.join(ui, name);
class Worker { constructor(name) { return new (PageWorker(...(name === 'jpg-signs.js' ? ['jpg-rows.js', name] : [name]).map(at)))(); } }
const { forensicsFindings: { list }, forensicsBytes, forensicsPixels, forensicsDeep } = loadPageScriptsWith({ Worker, Promise, AbortController, setTimeout, clearTimeout, TextEncoder },
  path.join(src, 'ui-shared', 'dom.js'), ...['worker.js', 'strings.js', 'findings.js', 'png-parts.js', 'first-rows.js', 'byte-checks.js', 'pixel-checks.js', 'deep.js'].map(at));

const logged = [], W = 120, H = 90;
let hiddenCodes = async () => [];
const codes = createCodes({ decoded: async ({ data }) => ({ data, width: W, height: H }), giveBack() {}, hiddenCodes: (...what) => hiddenCodes(...what), log: (...words) => logged.push(words.join(' ')) });

function pictureOf(kind, { bytes, pixels = Buffer.alloc(W * H * 4, 9), times = [0] } = {}) {
  const t = { ext: kind, token: { data: pixels }, complete: true, details: { kind, rows: [], fields: { when: '', place: null } }, carried: { found: [], followed: true, unknown: [], stored: [], rows: 0, palettes: 1, times }, picture: {} };
  const api = { tool: async (name) => Uint8Array.from(fs.readFileSync(inApp('native', 'bin', 'forensic', name))), took: (name) => logged.push(name), codes: codes.look, stopCodes: codes.stop };
  const parts = { api, bytesOf: async () => bytes && Uint8Array.from(bytes), pixels: async () => ({ data: Uint8Array.from(pixels), width: W, height: H }), isOpen: () => true, took: api.took };
  const deep = forensicsDeep.create({ api, byteChecks: forensicsBytes.create(parts), pixelChecks: forensicsPixels.create(parts), kindOf: () => kind, timesOf: () => times.length > 1 });
  const run = (...ids) => deep.run(t, ids.length ? ids : deep.checksOf(t).map(({ id }) => id), () => {});
  return { t, deep, run, rows: () => deep.rows(t).map(({ name, state, result }) => `${name}: ${state} ${result}`).join(' | '), cards: () => list(t).map(({ level, title, text }) => `${level}: ${title}: ${text}`).join(' | ') };
}

let seed = 5;
const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };

// A grey JPG whose blocks hold these numbers, ten in each.
function jpgOf(values) {
  const part = (marker, ...body) => [0xff, marker, 0, body.length + 2, ...body], many = Math.ceil(values.length / 10), across = 32, down = Math.ceil(many / across), bits = [];
  for (let block = 0; block < across * down; block++) {
    bits.push('0');
    for (const value of values.slice(block * 10, block * 10 + 10)) {
      const size = 32 - Math.clz32(Math.abs(value));
      bits.push(size.toString(2).padStart(4, '0'), (value < 0 ? value + (1 << size) - 1 : value).toString(2).padStart(size, '0'));
    }
    bits.push('0000');
  }
  const all = bits.join(''), scan = all.padEnd(Math.ceil(all.length / 8) * 8, '1').match(/.{8}/g).map((byte) => parseInt(byte, 2)).flatMap((byte) => (byte === 255 ? [255, 0] : [byte]));
  return Buffer.from([0xff, 0xd8, ...part(0xdb, 0, ...Array(64).fill(1)), ...part(0xc0, 8, down * 8 >> 8, down * 8 & 255, across * 8 >> 8, across * 8 & 255, 1, 1, 17, 0), ...part(0xc4, 0, 1, ...Array(15).fill(0), 0),
    ...part(0xc4, 16, 0, 0, 0, 11, ...Array(12).fill(0), ...Array(11).keys()), ...part(0xda, 1, 1, 0, 0, 63, 0), ...scan, 0xff, 0xd9]);
}
// As in a photo: the further a number is from nothing, the rarer it is.
const photo = Array.from({ length: 6000 }, () => { const size = 1 + Math.floor(-Math.log((noise() + 1) / 257) * 2.5); return noise() & 1 ? size : -size; });
const withMessage = photo.map((value) => (value === 1 ? value : value & ~1 | noise() & 1)).map((value) => value || -2);

(async () => {
  console.log('which checks fit');
  const fitting = (kind, more) => { const { deep, t } = pictureOf(kind, more); return deep.checksOf(t).map(({ id }) => id).join(); };
  expect('a JPG', fitting('jpg') === 'signs,codes');
  expect('a PNG and a BMP', fitting('png') === 'ways,codes' && fitting('bmp') === 'ways,codes');
  expect('an animation, and an animated PNG', fitting('gif', { times: [1, 2] }) === 'codes,frames' && fitting('png', { times: [1, 2] }) === 'ways,codes,frames');
  const one = pictureOf('jpg');
  expect('each stands in the checks before it ran', one.rows() === 'JPEG steganography: later Not run yet | Hidden codes: later Not run yet', one.rows());
  one.t.picture = { failed: true };
  expect('a picture that cannot be shown has only what reads its bytes', one.deep.checksOf(one.t).map(({ id }) => id).join() === 'signs');

  console.log('the numbers of a JPG');
  const plain = pictureOf('jpg', { bytes: jpgOf(photo) }), told = await plain.run('signs');
  expect('a photo has no signs', told.say === 'No hidden content found by these checks.' && plain.rows().startsWith('JPEG steganography: ok Nothing |') && plain.cards() === '', plain.rows());
  const loaded = pictureOf('jpg', { bytes: jpgOf(withMessage) }), { first } = await loaded.run('signs');
  expect('one with a message is worth a look and no more', first?.id === 'signs' && loaded.cards().startsWith('worth: Signs of a message in the JPG') && loaded.rows().startsWith('JPEG steganography: ok 1 found'), loaded.cards());
  const other = pictureOf('jpg', { bytes: Buffer.from('nothing') });
  expect('one that is stored in another way is not judged', (await other.run('signs')).say === 'Not for this JPG.' && other.rows().startsWith('JPEG steganography: off Not for this JPG'), other.rows());

  console.log('other orders of the lowest bits');
  const pixels = Buffer.from(Uint8Array.from({ length: W * H * 4 }, noise)), hidden = Buffer.from(pixels);
  const clean = pictureOf('png', { pixels });
  await clean.run('ways');
  expect('noise holds nothing', clean.rows().startsWith('Extended pixel analysis: ok Nothing'), clean.rows());
  [...Buffer.from('read it from top to bottom\0')].flatMap((byte) => Array.from({ length: 8 }, (_, i) => byte >> 7 - i & 1)).forEach((bit, i) => { const place = (i % H * W + Math.floor(i / H)) * 4 + 1; hidden[place] = hidden[place] & 254 | bit; });
  const upright = pictureOf('png', { pixels: hidden });
  await upright.run('ways');
  expect('a text that runs down the picture is found once', upright.cards() === 'found: Text in the lowest bits: “read it from top to bottom”', upright.cards());
  const [card] = list(upright.t);
  expect('and is shown and kept from where it is', card.view.channel === 1 && card.saves[0].what.where === 'b1,g,lsb,yx', JSON.stringify(card));

  console.log('hidden codes');
  let asked;
  hiddenCodes = async (_data, more) => { asked = more; return [{ kind: 'qr', text: 'javascript:alert(1)', channel: 2, bit: 0 }, { kind: 'barcode', text: '4006381333931', channel: 0, bit: null }, { kind: 'qr', text: 'C:\\a\n\u202eb\u0085', channel: 1, bit: 1 }]; };
  const coded = pictureOf('png');
  await coded.run('codes');
  expect('say where they are, and their text is only text', coded.cards() === 'found: QR code in Bit 0 of blue: “javascript:alert(1)” | found: Barcode in Red: “4006381333931” | found: QR code in Bit 1 of green: “C:\\a\u240a\ufffdb\ufffd”', coded.cards());
  expect('Save as keeps every character', Buffer.from(list(coded.t)[2].saves[0].what.bytes).toString() === 'C:\\a\n\u202eb\u0085');
  expect('the low bits are looked at where they are kept', asked.low === 2 && asked.timeout === 30000);
  await pictureOf('jpg').run('codes');
  expect('and not in a JPG', asked.low === 0);
  expect('the log has the time and the number, not the text', logged.some((line) => /codes looked for in .*: 3$/.test(line)) && !logged.some((line) => /javascript|4006/.test(line)), logged.join(' | '));
  hiddenCodes = async () => { throw Object.assign(new Error('no'), { code: 'NO_ENGINE' }); };
  const bare = pictureOf('jpg', { bytes: jpgOf(photo) });
  expect('without the engine it says what is needed', (await bare.run('codes')).say === 'Hidden codes needs the PDF engine.' && (await bare.run()).say === 'No hidden content found by these checks. Hidden codes needs the PDF engine.' && bare.rows().endsWith('Hidden codes: off Needs the PDF engine'), bare.rows());
  hiddenCodes = async () => { throw new Error('broken'); };
  const broken = pictureOf('png'), reply = await broken.run('codes');
  expect('a failure is not called nothing found', reply.say === 'Not every check finished.' && reply.bad && broken.rows().endsWith('Hidden codes: bad Could not be read'), broken.rows());

  console.log('Stop');
  let ended = false;
  hiddenCodes = (_data, { signal }) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => { ended = true; reject(new Error('Cancelled')); }); setImmediate(() => stopped.t.job.stop.abort()); });
  const stopped = pictureOf('gif', { times: [1, 2] });
  expect('ends the reader and what would come after it', (await stopped.run()).say === 'Cancelled.' && ended && stopped.rows() === 'Hidden codes: off Cancelled | Frame comparison: later Not run yet' && !stopped.t.job, stopped.rows());
  coded.t.job = null;
  hiddenCodes = () => new Promise(() => setImmediate(() => coded.t.job.stop.abort()));
  await coded.run('codes');
  hiddenCodes = async () => { throw new Error('broken'); };
  await coded.run('codes');
  expect('what an earlier run found stays', coded.cards().includes('4006381333931') && coded.rows().endsWith('Hidden codes: ok 3 found'), coded.rows());
  finish();
})();
