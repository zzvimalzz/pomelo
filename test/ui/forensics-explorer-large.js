// SPDX-License-Identifier: AGPL-3.0-or-later
// Texts, bytes and large files in the file explorer of the Forensic window: a text page by page, the bytes piece by piece, their hashes, and saving and
// examining what is never whole in the window.
const crypto = require('crypto');
const fs = require('fs');
const sharp = require('sharp');
const { expect: check } = require('../support/expect');
const { until } = require('../support/editor-window');
const { zipOf, page, press, can, push, text, saved, shown, views, turn, open, choose } = require('../support/forensics-explorer');

const MB = 1048576;

module.exports = async function explorerLarge({ at, start, ready, shot, copied, notices, saveTo }) {
  const small = await sharp({ create: { width: 90, height: 60, channels: 3, background: '#c83c5a' } }).png().toBuffer();
  const opened = async (zip, first) => {
    fs.writeFileSync(at('holder.png'), Buffer.concat([small, zip]));
    await start('light', ['holder.png']);
    await ready();
    await open();
    await shown(first);
  };

  console.log('texts and bytes');
  const lines = Array.from({ length: 30000 }, (_, i) => `line ${i} é李🚤`).join('\n'), line = Array.from({ length: 400000 }, (_, i) => `é${i}`).join('');
  await opened(await zipOf({ 'empty.txt': '', 'one.txt': 'a', 'short.txt': 'x'.repeat(260000), 'lines.txt': Buffer.from(lines), 'line.txt': line, 'full.bin': Buffer.alloc(16 * MB, crypto.randomBytes(1000)) }), 'empty.txt');
  check('an empty file is an empty text', await page(`document.querySelector('.words').textContent === ''`));
  await turn('Hex');
  check('and has no bytes', await page(`document.querySelectorAll('.bytes s').length === 0`));
  await choose('one.txt');
  await turn('Hex');
  check('one letter is one line', await text('.bytes') === '0000 61 a', await text('.bytes'));
  const paged = () => page(`!!document.querySelector('.turner')`), words = () => page(`document.querySelector('.words').textContent`);
  // Types the number of a page and waits until its text is there.
  const leaf = async (n) => { const was = await words(); await page(`(() => { const f = document.querySelector('.turner input'); f.value = ${n}; f.dispatchEvent(new Event('input')); })()`); await until(`page ${n}`, async () => await words() !== was); return words(); };
  const all = async () => { const many = Number((await text('.turner')).match(/of (\d+)/)[1]), read = [await words()]; for (let n = 2; n <= many; n++) read.push(await leaf(n)); return read; };
  await choose('short.txt');
  check('a short text is on one page', !(await paged()) && (await words()).length === 260000);
  await choose('lines.txt');
  await shot('light-explorer-turner');
  const read = await all();
  check('a longer one is on several, cut between two lines, and together they are the text', read.length > 2 && read.join('') === lines && read.slice(0, -1).every((one) => one.endsWith('\n')), read.map((one) => one.length).join());
  await push('Decrease');
  check('a button turns back', await until('the page before', async () => await words() === read.at(-2)));
  await page(`(() => { const f = document.querySelector('.turner input'); for (const n of ['', '0', '999', '1', '2']) { f.value = n; f.dispatchEvent(new Event('input')); } })()`);
  check('of pages asked for one after the other the last is shown', await until('page 2', async () => await words() === read[1]));
  const clicked = Date.now();
  await choose('line.txt');
  check(`a text without a line end holds nothing up (${Date.now() - clicked} ms)`, (await words()).length < 262144);
  check('and is cut between two letters', (await all()).join('') === line);
  await push('Copy text');
  check('copying takes all of it', copied().at(-1) === line);
  await choose('full.bin');
  await page(`document.querySelector('.bytes').scrollTop = 1e9`);
  check('the last line of 16 MB is reached', await until('the last line', async () => (await page(`[...document.querySelectorAll('.bytes .roll > div')].at(-1)?.firstChild.textContent`)) === 'fffff0') && await page(`document.querySelectorAll('.bytes .roll > div').length < 80`));
  await page(`document.querySelector('.bytes .roll > div s').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))`);
  check('pointing at a byte lights it on both sides', await page(`document.querySelectorAll('.bytes .lit').length`) === 2);

  console.log('large files');
  const noise = crypto.randomBytes(20 * MB + 5), log = Buffer.alloc(40 * MB, 'one line of a long log\n');
  log.write('the very end', log.length - 13);
  const large = await sharp(crypto.randomBytes(2500 * 2500 * 3), { raw: { width: 2500, height: 2500, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
  const zip = await zipOf({ 'noise.bin': noise, 'log.txt': log, 'large.png': large, 'torn.bin': Buffer.alloc(18 * MB, 7), 'flood.bin': 'x' });
  const entry = (name) => zip.lastIndexOf(name) - 46;
  zip.writeUInt32LE(5, entry('torn.bin') + 16);
  zip.writeUInt32LE(1025 * MB, entry('flood.bin') + 24);
  await opened(zip, 'noise.bin');
  const hexed = (end) => until(`the bytes at ${end}`, () => page(`[...document.querySelectorAll('.bytes .roll > div')].some((n) => n.firstChild.textContent === '${end}' && n.querySelector('s'))`));
  await hexed('0000000');
  await page(`document.querySelector('.bytes').scrollTop = 1e9`);
  check('the last bytes of 20 MB are reached', await hexed('1400000') && await page(`[...document.querySelectorAll('.bytes .roll > div')].at(-1).querySelectorAll('s').length`) === 10);
  await page(`document.querySelector('.bytes').scrollTop = 0`);
  await hexed('0000000');
  await page(`document.querySelector('.bytes').focus()`);
  const first = () => page(`(() => { const box = document.querySelector('.bytes').getBoundingClientRect(); return parseInt([...document.querySelectorAll('.bytes .roll > div')].find((n) => n.getBoundingClientRect().bottom > box.top).firstChild.textContent, 16); })()`);
  await press('Down');
  await press('Down');
  check('a key moves by lines, however long it is', await until('the next lines', async () => { const now = await first(); return now > 0 && now < 160; }), await first());
  await turn('Details');
  const sums = () => page(`[...document.querySelectorAll('.about dd')].map((n) => n.textContent).join()`);
  check('its hashes are made when they are asked for', await until('the sums', async () => (await sums()).includes('Verified')) && (await sums()).includes(crypto.createHash('sha256').update(noise).digest('hex')) && (await sums()).includes(crypto.createHash('md5').update(noise).digest('hex')));
  await shot('light-explorer-large');
  const target = at('noise saved.bin');
  saveTo(target);
  await push('Save as…');
  await saved(target);
  check('Save as writes all of it', fs.readFileSync(target).equals(noise));
  await choose('log.txt');
  const last = Number((await text('.turner')).replace(/,/g, '').match(/of (\d+)/)[1]);
  check('a text of 40 MB can be read to its end', (await leaf(last)).includes('the very end') && await can('Copy this page'));
  await choose('torn.bin');
  await turn('Details');
  check('a damaged one says so once it was read', await until('its state', async () => (await sums()).includes('Damaged')), await sums());
  notices.length = 0;
  await push('Save as…');
  check('and does not take the place of a file that is there', await until('the notice', () => notices.at(-1)?.title === "Can't save this") && fs.readFileSync(target).equals(noise) && !fs.readdirSync(at('.')).some((name) => name.endsWith('.tmp')));
  await choose('flood.bin');
  check('one of over 1 GB is not opened', await text('.middle h3') === 'Over 1 GB, too large to open' && await views() === '', await text('.middle h3'));
  await choose('large.png');
  check('a picture of 18 MB is shown', await page(`!!document.querySelector('.pic canvas, .pic img')`));
  await push('Examine');
  await until('its tab', async () => await text('.tab.on') === 'large.png');
  await ready();
  check('and examined, all of it', (await page(`Object.fromEntries([...document.querySelectorAll('#details .line')].map((n) => [n.children[0].textContent, n.children[1].textContent]))`))['SHA-256'] === crypto.createHash('sha256').update(large).digest('hex'));
};
