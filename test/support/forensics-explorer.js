// SPDX-License-Identifier: AGPL-3.0-or-later
// Finding one's way in the file explorer of the Forensic window, for the suites that drive it, and files to put in a ZIP.
const fs = require('fs');
const zlib = require('zlib');
const JSZip = require('jszip');
const { js, until, windowOf, hand } = require('./editor-window');

const zipOf = (files, more = {}) => { const zip = new JSZip(); for (const [name, data] of Object.entries(files)) zip.file(name, data, { createFolders: false }); return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', ...more }); };

// A ZIP of one file that is `chunks` times 64 MB of nothing, which takes 64 KB each.
function zipOfZeros(name, chunks) {
  const zeros = Buffer.alloc(64 * 1048576), chunk = zlib.deflateRawSync(zeros, { finishFlush: zlib.constants.Z_FULL_FLUSH }), body = Buffer.concat([...Array(chunks).fill(chunk), Buffer.of(3, 0)]), facts = Buffer.alloc(26), end = Buffer.alloc(22);
  let sum = 0;
  for (let i = 0; i < chunks; i++) sum = zlib.crc32(zeros, sum);
  [[20, 0], [8, 4], [name.length, 22]].forEach(([value, at]) => facts.writeUInt16LE(value, at));
  [sum, body.length, chunks * zeros.length].forEach((value, i) => facts.writeUInt32LE(value, 10 + i * 4));
  const start = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), facts, Buffer.from(name), body]), list = Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), Buffer.of(20, 0), facts, Buffer.alloc(14), Buffer.from(name)]);
  end.write('PK\x05\x06', 'latin1');
  [[1, 8], [1, 10]].forEach(([value, at]) => end.writeUInt16LE(value, at));
  [[list.length, 12], [start.length, 16]].forEach(([value, at]) => end.writeUInt32LE(value, at));
  return Buffer.concat([start, list, end]);
}

// A sound of so many seconds that swells and fades.
function wavOf(seconds, rate = 8000) {
  const size = seconds * rate * 2, data = Buffer.alloc(44 + size);
  data.write('RIFF');
  data.writeUInt32LE(36 + size, 4);
  data.write('WAVEfmt ', 8);
  for (const [value, at, bytes] of [[16, 16, 4], [1, 20, 2], [1, 22, 2], [rate, 24, 4], [rate * 2, 28, 4], [2, 32, 2], [16, 34, 2]]) data.writeUIntLE(value, at, bytes);
  data.write('data', 36);
  data.writeUInt32LE(size, 40);
  for (let i = 0; i < size / 2; i++) data.writeInt16LE(Math.round(Math.sin(i / 5) * 20000 * Math.abs(Math.sin(i / 9000))), 44 + i * 2);
  return data;
}

const page = (code) => js(windowOf(), code);
const { press } = hand(windowOf);
const named = (words, from) => `[...document.querySelectorAll('${from} button')].find((n) => n.checkVisibility() && (n.textContent.trim() || n.getAttribute('aria-label')) === ${JSON.stringify(words)})`;
const can = (words, from = '.case') => page(`!!${named(words, from)}`);
const push = (words, from = '.case') => page(`(() => { const one = ${named(words, from)}; one.focus(); one.click(); })()`);
const text = (selector) => page(`document.querySelector(${JSON.stringify(selector)})?.innerText.replace(/\\s*\\n\\s*/g, ' ') ?? null`);
// A file is there before its contents are, and its downloaded-file mark comes after them.
const saved = (file) => until('the saved file', () => fs.existsSync(`${file}:Zone.Identifier`));
const isOpen = () => page(`!!document.querySelector('.case')`);
const rows = () => page(`[...document.querySelectorAll('.rows [role=treeitem]')].map((n) => (n.title || n.textContent) + (n.classList.contains('on') ? '*' : ''))`);
const chosen = () => page(`document.querySelector('.rows .on')?.title ?? null`);
const shown = async (name) => await until(`${name} on the right`, async () => (await page(`document.querySelector('.who b')?.textContent`)) === name) && text('.who span');
const views = () => page(`[...document.querySelectorAll('.read .top .seg3 button')].map((n) => n.textContent).join()`);
const turn = async (name) => { await push(name, '.read .top'); await until(`the view ${name}`, () => page(`document.querySelector('.stage > .sight')?.getAttribute('aria-label') === '${name}'`)); };

// Opens the ZIP or the file that the first card is about.
async function open() {
  await page(`(() => { const head = document.querySelector('.finding > button'); if (head.getAttribute('aria-expanded') !== 'true') head.click(); })()`);
  await push('Open', '.finding.open');
  await until('the explorer', isOpen);
}
async function choose(name) {
  await page(`[...document.querySelectorAll('.rows [role=treeitem]')].find((n) => n.title === ${JSON.stringify(name)}).click()`);
  return shown(name.split('/').at(-1));
}

module.exports = { zipOf, zipOfZeros, wavOf, page, press, can, push, text, saved, isOpen, rows, chosen, shown, views, turn, open, choose };
