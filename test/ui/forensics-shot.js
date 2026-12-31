// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the real Forensic window: every state, the findings with the ribbon, the details and the strings with their search, saving what was
// found, what a file leaves out of its picture, the frames and pages, the video of a photo, the small picture inside, what is in the pixels, the views
// with their strip and the lens, zoom, tabs and the keys, in light and dark. Saves screenshots.   npx electron test/ui/forensics-shot.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const JSZip = require('jszip');
const sharp = require('sharp');
const { write } = require('../../src/features/image-editor/metadata');
const { inApp } = require('../../src/shared/node/paths');
const { runCapture } = require('../../src/shared/node/process');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { dir } = require('../support/tmp');
const { pagedTiff } = require('../support/paged-tiff');
const { closeAll, windowOf, js, until, sleep, hand } = require('../support/editor-window');
const { saved } = require('../support/forensics-explorer');
const { openForensics, ready, shot, readable } = require('../support/forensics-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const root = dir('forensics-shot');
const W = 1600, H = 1066;

(async () => {
  await app.whenReady();
  const at = (name) => path.join(root, name);
  const scene = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#f7b267"/><stop offset="1" stop-color="#5b7db1"/></linearGradient><filter id="n"><feTurbulence baseFrequency=".8" numOctaves="3"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .3 0"/></filter></defs><rect width="100%" height="100%" fill="url(#s)"/><circle cx="1150" cy="320" r="130" fill="#fff3d6"/><path d="M0 760 420 430 760 720 1050 520 1600 820V1066H0z" fill="#2f4858"/><rect width="100%" height="100%" filter="url(#n)"/></svg>`);
  const jpg = await sharp(scene).jpeg({ quality: 88 }).toBuffer();
  fs.writeFileSync(at('plain.jpg'), jpg);
  fs.writeFileSync(at('harbour.jpg'), jpg);
  await runCapture(inApp('native', 'bin', 'exiftool', 'perl.exe'), [inApp('native', 'bin', 'exiftool', 'exiftool.pl'), '-config', '', '-overwrite_original', '-IFD0:Make=Acme', '-IFD0:Model=Acme One', '-IFD0:Software=Adobe Photoshop 27.1', '-IFD0:ModifyDate=2026:07:02 10:11:12', '-ExifIFD:LensModel=Acme 35mm F1.8', at('harbour.jpg')]);
  await write(at('harbour.jpg'), { ext: 'jpg', changes: { when: '2026-05-06T07:08:09', title: '<img src=x onerror="document.title=1">', place: { lat: 3.139, lon: 101.687 } } });
  const code = Buffer.from('meet at the old pier').toString('base64');
  const tail = Buffer.concat([Buffer.from(`PK\x03\x04\0${code}\0flag{not_a_real_one}\0C:\\Users\\sample\\poster.xcf\0<img src=x onerror="document.title=1">\0`), Buffer.from(Uint8Array.from({ length: 60000 }, (_, i) => (i * 7919 + (i >> 3) * 104729) % 251))]);
  fs.appendFileSync(at('harbour.jpg'), tail);
  const ROWS = 100000;
  fs.writeFileSync(at('rows.jpg'), Buffer.concat([jpg, Buffer.from(`\0${Array.from({ length: ROWS }, (_, i) => `row ${String(i + 1).padStart(6, '0')}${i % 7 ? '' : ' that is long enough to need a second line in the panel'}`).join('\n')}`)]));
  fs.writeFileSync(at('liar.png'), jpg.subarray(0, 400));
  await sharp({ create: { width: 90, height: 60, channels: 4, background: { r: 200, g: 60, b: 90, alpha: .5 } } }).png().toFile(at('small.png'));
  // Grey, with a square that only bit 0 of green knows about.
  const VW = 1200, VH = 800, square = { left: 300, top: 200, right: 900, bottom: 600 };
  const secret = Buffer.alloc(VW * VH * 4, 128);
  for (let y = 0, i = 0; y < VH; y++) for (let x = 0; x < VW; x++, i += 4) {
    if (x >= square.left && x < square.right && y >= square.top && y < square.bottom) secret[i + 1] |= 1;
    secret[i + 3] = 255;
  }
  await sharp(secret, { raw: { width: VW, height: VH, channels: 4 } }).png().toFile(at('secret.png'));
  // 85 is 01010101: every step from bit to bit turns the whole view from white to black or back.
  await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 85, g: 85, b: 85 } } }).png().toFile(at('steps.png'));
  // Blue, with 100 green rows at the bottom that the file does not speak of, and a GIF whose second frame has them.
  const LW = 600, LH = 400, LEFT_OUT = 100, layers = await sharp({ create: { width: LW, height: LH + LEFT_OUT, channels: 3, background: '#2040c0' } }).composite([{ input: { create: { width: LW, height: LEFT_OUT, channels: 3, background: '#10a040' } }, left: 0, top: LH }]).png().toBuffer();
  const low = { 'low.png': Buffer.from(layers), 'low.jpg': await sharp(layers).jpeg({ quality: 90 }).toBuffer() };
  low['low.png'].writeUInt32BE(LH, 20);
  low['low.png'].writeUInt32BE(zlib.crc32(low['low.png'].subarray(12, 29)), 29);
  low['low.jpg'].writeUInt16BE(LH, low['low.jpg'].indexOf(Buffer.from([0xff, 0xc0])) + 5);
  const [short, tall] = await Promise.all([sharp(layers).extract({ left: 0, top: 0, width: LW, height: LH }), sharp(layers)].map((one) => one.gif().toBuffer()));
  // The second frame brings its own colours, which stood at the start of its file.
  const colours = 13 + 3 * 2 ** ((tall[10] & 7) + 1), second = tall.indexOf(Buffer.from([0x2c, 0, 0, 0, 0]), colours);
  low['low.gif'] = Buffer.concat([short.subarray(0, -1), tall.subarray(second, second + 9), Buffer.from([0x80 | tall[10] & 7]), tall.subarray(13, colours), tall.subarray(second + 10)]);
  for (const [name, data] of Object.entries(low)) fs.writeFileSync(at(name), data);
  // Five frames of one grey each, of which the third is over at once. The same as a PNG, with a red picture before them that is not one of them.
  const FW = 480, FH = 320, SHADES = [40, 81, 120, 160, 200], flat = (shade) => Buffer.alloc(FW * FH * 3, shade);
  await sharp(Buffer.concat(SHADES.map(flat)), { raw: { width: FW, height: FH * 5, channels: 3, pageHeight: FH } }).gif({ delay: [100, 100, 20, 100, 400] }).toFile(at('five.gif'));
  // Lossy and solid, but for its third frame, which is nearly clear.
  const hues = Buffer.concat(SHADES.map((shade, k) => { const one = Buffer.alloc(FW * FH * 4, k === 2 ? 3 : 255); for (let i = 0; i < FW * FH; i++) one.set(k === 2 ? [201, 90, 30] : [shade, i % 256, i >> 8 & 255], i * 4); return one; }));
  await sharp(hues, { raw: { width: FW, height: FH * 5, channels: 4, pageHeight: FH } }).webp({ quality: 80, exact: true, delay: 100 }).toFile(at('five.webp'));
  fs.writeFileSync(at('cut.gif'), fs.readFileSync(at('five.gif')).subarray(0, -40));
  const part = (name, ...data) => { const body = Buffer.concat([Buffer.from(name), ...data]), ends = Buffer.alloc(8); ends.writeUInt32BE(body.length - 4); ends.writeUInt32BE(zlib.crc32(body), 4); return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]); };
  const numbers = (...all) => { const out = Buffer.alloc(all.length * 4); all.forEach((value, i) => out.writeUInt32BE(value, i * 4)); return out; };
  const rowsOf = (colour) => zlib.deflateSync(Buffer.concat(Array(FH).fill(Buffer.concat([Buffer.from([0]), Buffer.concat(Array(FW).fill(Buffer.from(colour)))]))));
  fs.writeFileSync(at('five.png'), Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', numbers(FW, FH), Buffer.from([8, 2, 0, 0, 0])), part('acTL', numbers(5, 0)), part('IDAT', rowsOf([200, 0, 0])),
    ...SHADES.flatMap((shade, i) => [part('fcTL', numbers(i * 2, FW, FH, 0, 0), Buffer.from([0, 1, 0, i === 2 ? 30 : 10, 0, 0])), part('fdAT', numbers(i * 2 + 1), rowsOf([shade, shade, shade]))]), part('IEND')]));
  // Forty frames that get brighter, a hundred and fifty that do, and five of which the third has a square that is one step brighter than the rest.
  const SW = 96, SH = 64, LONG = 150;
  for (const [name, many, by] of [['many.gif', 40, 5], ['long.gif', LONG, 1]]) await sharp(Buffer.concat(Array.from({ length: many }, (_, i) => Buffer.alloc(SW * SH * 3, 20 + i * by))), { raw: { width: SW, height: SH * many, channels: 3, pageHeight: SH } }).gif({ delay: 50 }).toFile(at(name));
  const dim = Buffer.concat(Array.from({ length: 5 }, (_, frame) => Buffer.from(Uint8Array.from({ length: SW * SH * 3 }, (_, i) => { const x = Math.floor(i / 3) % SW, y = Math.floor(i / 3 / SW); return frame === 2 && x >= 30 && x < 60 && y >= 20 && y < 40 ? 200 : x === frame && !y ? 40 : 120; }))));
  const faint = await sharp(dim, { raw: { width: SW, height: SH * 5, channels: 3, pageHeight: SH } }).gif({ delay: 100, dither: 0 }).toBuffer();
  // sharp makes one colour of two that are a step apart, so the brighter one is changed in the lists of colours. It also makes one frame of two that
  // are the same, so each has a dot of its own.
  for (let i = faint.indexOf(Buffer.alloc(3, 200)); i >= 0; i = faint.indexOf(Buffer.alloc(3, 200))) faint.fill(121, i, i + 3);
  fs.writeFileSync(at('faint.gif'), faint);
  // A photo with a red video of 1.5 seconds behind it, as a phone saves them, and one whose video holds nothing.
  await runCapture(inApp('native', 'bin', 'ffmpeg.exe'), ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=160x120:r=20:d=1.5', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', at('red.mp4')]);
  const [photo, clip] = [await sharp({ create: { width: 640, height: 480, channels: 3, background: '#2040c0' } }).jpeg().toBuffer(), fs.readFileSync(at('red.mp4'))];
  fs.writeFileSync(at('moving.jpg'), Buffer.concat([photo, clip]));
  fs.writeFileSync(at('still.jpg'), Buffer.concat([photo, clip.subarray(0, clip.readUInt32BE(0)), Buffer.from('\0\0\0\x10moov12345678', 'latin1')]));
  fs.writeFileSync(at('pages.tif'), pagedTiff([{ width: FW, height: FH, data: flat(50) }, { width: 300, height: 400, data: Buffer.alloc(360000, 180) }]));
  // A photo of the whole scene inside a picture of the sun in it.
  await sharp(scene).extract({ left: 850, top: 60, width: 600, height: 400 }).jpeg().toFile(at('cropped.jpg'));
  await sharp(scene).resize(160).jpeg().toFile(at('inside.jpg'));
  await runCapture(inApp('native', 'bin', 'exiftool', 'perl.exe'), [inApp('native', 'bin', 'exiftool', 'exiftool.pl'), '-config', '', '-overwrite_original', `-ThumbnailImage<=${at('inside.jpg')}`, at('cropped.jpg')]);
  // Noise that was compressed hard, with a square of the noise as it was put into it.
  const [PW, PH] = [1200, 800], put = { left: 480, top: 240, width: 240, height: 240 }, raw = { raw: { width: PW, height: PH, channels: 3 } };
  let seed = 1;
  const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
  const fine = Buffer.from(Uint8Array.from({ length: PW * PH * 3 }, () => 110 + (noise() >> 4))), hard = await sharp(await sharp(fine, raw).jpeg({ quality: 30 }).toBuffer()).composite([{ input: await sharp(fine, raw).extract(put).png().toBuffer(), left: put.left, top: put.top }]).removeAlpha().raw().toBuffer();
  await sharp(hard, raw).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(at('pasted.jpg'));
  // Squares of 16 pixels in bit 0 of green, in a part of noise. The same as the first of two pages.
  const woven = Buffer.from(fine);
  for (let y = put.top; y < put.top + put.height; y++) for (let x = put.left; x < put.left + put.width; x++) { const i = (y * PW + x) * 3 + 1; woven[i] = woven[i] & 254 | (x >> 4) + (y >> 4) & 1; }
  await sharp(woven, raw).png().toFile(at('woven.png'));
  fs.writeFileSync(at('woven.tif'), pagedTiff([{ width: PW, height: PH, data: woven }, { width: 300, height: 400, data: Buffer.alloc(360000, 180) }]));
  // Clear all round a solid square, with a blue one under it that nobody sees.
  await sharp(Buffer.from(Uint8Array.from({ length: PW * PH * 4 }, (_, i) => { const x = (i >> 2) % PW, y = Math.floor((i >> 2) / PW); if (x >= 700 && y >= 300) return [200, 90, 30, 255][i % 4]; return i % 4 === 3 ? 0 : i % 4 === 2 && x >= 100 && x < 400 && y >= 100 && y < 300 ? 230 : 40; })), { raw: { width: PW, height: PH, channels: 4 } }).png().toFile(at('under.png'));
  // A wave that repeats every 8 pixels across and every 16 down.
  await sharp(Buffer.from(Uint8Array.from({ length: PW * PH * 3 }, (_, i) => { const at = Math.floor(i / 3); return Math.round(120 + 50 * Math.cos(2 * Math.PI * (at % PW / 8 + Math.floor(at / PW) / 16)) + noise() / 32); })), raw).png().toFile(at('wave.png'));
  const held = await new JSZip().file('note.txt', 'meet at the old pier').generateAsync({ type: 'nodebuffer' }), words = 'meet at the old pier at nine', spoken = Buffer.from(fine);
  [...Buffer.from(`${words}\0`)].flatMap((byte) => Array.from({ length: 8 }, (_, i) => byte >> 7 - i & 1)).forEach((bit, i) => { spoken[i] = spoken[i] & 254 | bit; });
  fs.writeFileSync(at('whisper.png'), Buffer.concat([await sharp(spoken, raw).png().toBuffer(), Buffer.from('some data'), held]));
  fs.writeFileSync(at('large.tif'), '');
  fs.truncateSync(at('large.tif'), 101 * 1048576);

  const notices = [], logged = [];
  let forensics, win, errors, copied, choose = [], target = null, offered;
  const start = async (theme, files, more = {}, size) => {
    [notices.length, logged.length, copied] = [0, 0, []];
    ({ forensics, win, errors } = await openForensics(theme, files.map(at), { notify: (m) => notices.push(m), log: (...parts) => logged.push(parts.join(' ')), copyText: (text) => copied.push(text), choosePictures: async () => choose, chooseTarget: async (file) => { offered = file; return target; }, ...more }, size));
  };
  const { press, click, mouse } = hand(() => win);
  const text = (selector) => js(win, `document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`);
  const seen = (selector) => js(win, `!!document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`);
  const tap = async (selector) => { const [x, y] = await js(win, `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`); for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); await sleep(150); };
  const cards = () => js(win, `[...document.querySelectorAll('.finding')].map((n) => n.querySelector('.lv').textContent + ': ' + n.querySelector('.tt').textContent).join(' | ')`);
  const lines = (box) => js(win, `Object.fromEntries([...document.querySelectorAll('${box} .line')].map((n) => [n.children[n.classList.contains('done') ? 1 : 0].textContent, n.children[n.classList.contains('done') ? 2 : 1].textContent]))`);
  const strings = () => js(win, `[...document.querySelectorAll('#strings .str')].filter((n) => n.checkVisibility()).map((n) => [...n.querySelectorAll('b')].map((b) => b.textContent).join(' = '))`);
  const chip = (name) => js(win, `[...document.querySelectorAll('.chip')].find((n) => n.textContent === '${name}').click()`).then(() => sleep(250));

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a picture with something in it`);
    await start(theme, ['harbour.jpg']);
    await until('the picture', () => seen('#canvas'));
    await shot(`${theme}-checking`);
    await ready();
    const found = await cards();
    check('the findings, the plainest first', found === 'Found: ZIP file after the picture | Worth a look: Saved again after it was taken | Note: Says where it was taken', found);
    check('the ribbon names the three parts of the file', (await text('.ribbon div')).replace(/\s+/g, ' ') === 'Details Picture ZIP', await text('.ribbon div'));
    check('the light over the picture and the progress are gone', !(await seen('#sweep')) && (await js(win, `document.querySelector('.ribbon').ariaBusy`)) === 'false');
    await shot(`${theme}-findings`);
    await tap('.finding button');
    await sleep(350);
    check('a finding opens and says what it does not prove', (await js(win, `document.querySelector('.finding').classList.contains('open')`)) && /harmless/.test(await text('.finding .more')));
    await press('F13');
    check('a key pressed after a click, as for a screenshot, draws no focus ring', (await js(win, `document.querySelectorAll('button:focus-visible').length`)) === 0);
    await shot(`${theme}-open`);
    await press('Tab');
    const first = await js(win, 'document.activeElement.textContent');
    await press('Tab');
    check('Tab goes on to what can be done with it', `${first}, ${await js(win, 'document.activeElement.textContent')}` === 'Open, Save as…');
    await press('Tab');
    check('the ring of a card reached with the keys goes round all of it', await js(win, `(() => { const card = document.activeElement.closest('.finding'); return !!card && getComputedStyle(card).outlineStyle === 'solid' && getComputedStyle(document.activeElement).outlineStyle === 'none'; })()`));
    for (const level of ['found', 'worth', 'note']) {
      const ratio = await readable(`.finding.${level} .lv`);
      check(`the word of a ${level} card can be read (${ratio.toFixed(1)})`, ratio >= 4.5);
    }
    await js(win, `[...document.querySelectorAll('.finding button')].find((n) => n.checkVisibility() && n.closest('.worth') && n.textContent === 'Show in Details').click()`);
    await sleep(400);
    const aimed = await js(win, `(() => { const box = document.querySelector('#details .scrolly').getBoundingClientRect(), all = [...document.querySelectorAll('#details .aimed')], at = all[0]?.getBoundingClientRect(); return { search: document.querySelector('.seek input').value, names: all.map((n) => n.children[0].textContent + ': ' + n.children[1].textContent), onShow: !!at && at.top >= box.top && at.bottom <= box.bottom, lines: document.querySelectorAll('#details .line').length }; })()`);
    check('Show in Details turns to the details, marks the line it is about, and keeps all the others', (await seen('#details')) && aimed.search === '' && aimed.names.length >= 1 && aimed.names.every((n) => n === 'Software: Adobe Photoshop 27.1') && aimed.onShow && aimed.lines > 20, JSON.stringify(aimed));
    await shot(`${theme}-aimed`);
    check('an empty search has nothing to clear', !(await seen('.seek button')));
    await js(win, `document.querySelector('.seek input').focus()`);
    await win.webContents.insertText('acme');
    await sleep(200);
    const few = await js(win, `document.querySelectorAll('#details .line').length`);
    check('a search leaves the lines that match', few > 0 && few < 10 && (await js(win, `document.querySelectorAll('#details mark').length`)) >= 1 && (await js(win, `document.querySelectorAll('#details .aimed').length`)) === 0, String(few));
    check('the search has one ring while it is typed in', (await js(win, `getComputedStyle(document.querySelector('.seek input')).outlineStyle`)) === 'none');
    await shot(`${theme}-search`);
    await tap('.seek button');
    check('its cross brings all of them back', (await js(win, `document.querySelector('.seek input').value`)) === '' && (await js(win, `document.querySelectorAll('#details .line').length`)) === aimed.lines && !(await seen('.seek button')));
    await win.webContents.insertText('acme');
    await press('Escape');
    check('and so does Esc', (await js(win, `document.querySelectorAll('#details .line').length`)) === aimed.lines);
    const rows = await lines('#details');
    check('the file, with its size, dimensions and hashes', rows.Kind === 'JPG image' && rows.Dimensions === `${W.toLocaleString('en')} × ${H.toLocaleString('en')}` && rows.MD5.length === 32 && rows['SHA-256'].length === 64, JSON.stringify(rows));
    check('the photo and the place', rows.Camera === 'Acme One' && rows.Taken === '6 May 2026, 07:08' && /Kuala Lumpur/.test(rows.Place));
    check('the quality of the JPG and 64 numbers', rows.Quality === '88' && (await js(win, `document.querySelectorAll('.grid8 i').length`)) === 64);
    check('words from the file stay words', rows.Title.startsWith('<img') && (await js(win, 'document.title')) === 'Pomelo');
    await shot(`${theme}-details`);
    await js(win, `document.querySelector('.tables').scrollIntoView()`);
    await sleep(200);
    await shot(`${theme}-tables`);
    await js(win, `[...document.querySelectorAll('#details .tog')].find((n) => n.innerText === 'File').click()`);
    await forensics.open([at('harbour.jpg')]);
    await sleep(200);
    check('opening the same file again adds no tab, and what was folded stays folded', !(await seen('.tab')) && (await js(win, `[...document.querySelectorAll('#details .tog')].find((n) => n.innerText === 'File').getAttribute('aria-expanded')`)) === 'false');
    await js(win, `[...document.querySelectorAll('#details .line')].find((n) => n.firstChild.textContent === 'MD5').querySelector('.cp').click()`);
    await sleep(100);
    check('a value is copied whole', copied[0] === rows.MD5);

    await js(win, `document.querySelector('#seg [data-view="strings"]').click()`);
    await until('the strings', async () => (await strings()).length > 0);
    await sleep(400);
    await shot(`${theme}-strings`);
    await chip('Encoded');
    const coded = await strings();
    check('encoded text shows what it says', coded.length === 1 && coded[0] === `${code} = meet at the old pier`, JSON.stringify(coded));
    for (const [what, selector] of Object.entries({ 'the decoded text': '.str p b', 'the chip that is on': '.chip.on', 'a chip that is off': '.chip:not(.on)', 'the text itself': '.str > b' })) {
      const ratio = await readable(selector);
      check(`${what} can be read (${ratio.toFixed(1)})`, ratio >= 4.5);
    }
    const [lit, off] = await js(win, `['.chip.on', '.chip:not(.on)'].map((one) => getComputedStyle(document.querySelector(one)).backgroundColor)`);
    check('the chosen chip is not like the others', lit === (theme === 'light' ? 'rgb(28, 28, 30)' : 'rgb(245, 245, 247)') && lit !== off, `${lit} ${off}`);
    await shot(`${theme}-encoded`);
    await js(win, `document.querySelectorAll('.str .cp')[0].click()`);
    await js(win, `document.querySelectorAll('.str .cp')[1].click()`);
    await sleep(100);
    check('each of the two is copied by itself', copied.at(-2) === code && copied.at(-1) === 'meet at the old pier', JSON.stringify(copied.slice(-2)));
    await chip('Flags');
    check('the flags', (await strings()).join() === 'flag{not_a_real_one}', JSON.stringify(await strings()));
    await chip('Paths');
    check('the paths', (await strings()).includes('C:\\Users\\sample\\poster.xcf'));
    await chip('Links');
    check('the links', (await strings()).some((one) => one.includes('http://ns.adobe.com')));
    await chip('All');
    await js(win, `document.querySelector('#strings input').focus()`);
    await win.webContents.insertText('old pier');
    await sleep(300);
    check('a search looks in the decoded text as well', (await strings()).length === 1 && (await js(win, `document.querySelector('#strings mark').textContent`)) === 'old pier');
    await press('Escape');
    await win.webContents.insertText('onerror');
    await sleep(300);
    check('text from the file stays text here too', (await strings()).some((one) => one.startsWith('<img')) && (await js(win, 'document.title')) === 'Pomelo');
    await press('Escape');
    await win.webContents.insertText('nothing like it');
    await sleep(300);
    check('and one that finds nothing says so', (await text('#strings .nope')) === 'No match');
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }

  console.log('saving what was found');
  const save = () => js(win, `[...document.querySelectorAll('.finding.found .btn')].find((n) => n.textContent === 'Save as…')?.click()`).then(() => sleep(300));
  const told = () => text('.finding.found .btn.soft');
  await js(win, `document.querySelector('#seg [data-view="findings"]').click()`);
  await sleep(350);
  await save();
  check('the name says what it is, beside the picture', offered === at('harbour (hidden).zip'), offered);
  check('cancelling saves nothing', !fs.existsSync(at('harbour (hidden).zip')) && (await told()) === 'Save as…');
  const whole = fs.readFileSync(at('harbour.jpg'));
  target = at('harbour.jpg');
  await save();
  check('the picture itself is never written over', fs.readFileSync(at('harbour.jpg')).equals(whole) && notices.at(-1)?.detail === 'That is the picture itself. Choose another name.', JSON.stringify(notices));
  target = at('taken out.zip');
  await save();
  check('what is saved is what was hidden, byte for byte', await until('the file', async () => (await told()) === 'Saved') && fs.readFileSync(target).equals(tail));
  await shot('dark-saved');
  check('it carries the mark of a downloaded file', fs.readFileSync(`${target}:Zone.Identifier`, 'utf8') === '[ZoneTransfer]\r\nZoneId=3\r\n');
  check('nothing was opened or unpacked, and the log names no file', fs.readdirSync(root).filter((name) => /taken|hidden|notes/.test(name)).length === 1 && logged.some((line) => /found was saved in \d+ ms: \d+ bytes/.test(line)) && !logged.some((line) => /harbour|taken/.test(line)), logged.join('\n'));
  await sleep(1300);
  check('the button can be used again', (await told()) === 'Save as…');
  const { token } = await js(win, `window.forensicsApi.state()`).then(({ pictures }) => pictures[0]);
  offered = null;
  check('only what was found can be asked for', (await js(win, `Promise.allSettled([['${token}', 'part IDAT'], ['${token}', '../x'], ['${token}'], ['${token}', 'thumbnail'], ['none', 'after']].map((args) => window.forensicsApi.save(...args))).then((all) => all.every((one) => one.status === 'rejected'))`)) && offered === null, offered);
  fs.appendFileSync(at('harbour.jpg'), 'more');
  target = at('late.zip');
  await save();
  check('a picture that changed since then is refused', !fs.existsSync(target) && notices.at(-1).detail === 'The picture has changed. Open it again.', JSON.stringify(notices.at(-1)));

  console.log('a hundred thousand rows');
  await start('light', ['rows.jpg']);
  await ready();
  await js(win, `document.querySelector('#seg [data-view="strings"]').click()`);
  await sleep(500);
  const made = () => js(win, `document.querySelectorAll('#strings .str').length`);
  check('only the rows near the part on show are made', (await made()) > 0 && (await made()) <= 200, await made());
  const scrolled = (to) => js(win, `document.querySelector('#strings .scrolly').scrollTop = ${to}`).then(() => sleep(400));
  await scrolled(1e9);
  await scrolled(1e9);
  const last = await js(win, `(() => { const box = document.querySelector('#strings .scrolly').getBoundingClientRect(), row = [...document.querySelectorAll('#strings .str')].at(-1), r = row.getBoundingClientRect(); return { text: row.textContent, onShow: r.top < box.bottom && r.bottom > box.top }; })()`);
  check('the last one can be reached', last.text === `row ${ROWS}` && last.onShow && (await made()) <= 200, JSON.stringify(last));
  await shot('light-rows');
  await scrolled(1400000);
  const middle = await js(win, `(() => { const box = document.querySelector('#strings .scrolly').getBoundingClientRect(); const row = document.elementFromPoint(box.left + 30, box.top + box.height / 2).closest('.str'); return row?.textContent; })()`);
  check('and so can any in between', /^row \d{6}/.test(middle ?? ''), middle);
  await js(win, `document.querySelector('#seg [data-view="details"]').click()`);
  await sleep(300);
  await js(win, `document.querySelector('#seg [data-view="strings"]').click()`);
  await sleep(300);
  check('the list is where it was after a look at another tab', (await js(win, `document.elementFromPoint(${await js(win, `(() => { const box = document.querySelector('#strings .scrolly').getBoundingClientRect(); return [box.left + 30, box.top + box.height / 2].join(); })()`)})?.closest('.str')?.textContent`)) === middle, middle);
  await js(win, `document.querySelector('#strings input').focus()`);
  const typed = Date.now();
  await win.webContents.insertText('row 0777');
  await until('the search', async () => (await js(win, `document.querySelector('#strings .str')?.textContent`)) === 'row 077700');
  check('a search through all of them is quick', Date.now() - typed < 1000, `${Date.now() - typed} ms`);
  check('no error in the page', errors.length === 0, errors.join('\n'));

  console.log('the other states');
  await start('light', ['plain.jpg']);
  await ready();
  check('nothing found is said plainly', (await text('.quiet')) === 'Nothing found by the first checks' && (await cards()) === '');
  const all = await lines('.folds');
  check('the checks say what each one said', all['After the picture'] === 'Nothing' && all['Parts of the file'] === 'As expected' && all['Small picture inside'] === 'None' && all['Kind of file'] === 'Matches', JSON.stringify(all));
  check('and each of them can be seen', await js(win, `[...document.querySelectorAll('.folds .line')].every((n) => n.checkVisibility({ opacityProperty: true }))`) && (await readable('.folds .line.off span')) >= 4.5);
  await shot('light-nothing');
  const opened = logged.find((line) => line.startsWith('forensic window:'));
  check('the log says how long the window and each check took, and names no file', /page \d+ ms.*checked \d+ ms/.test(opened ?? '') && logged.some((line) => /layout of the file drawn in \d+ ms/.test(line)) && !logged.some((line) => /plain/.test(line)), logged.join('\n'));

  console.log('zoom');
  const zoom = () => text('#zoomval');
  check('a picture opens fitted', (await zoom()) === 'Fit');
  await press('=');
  await sleep(600);
  const closer = parseInt(await zoom(), 10);
  check('+ comes closer', closer > 0, await zoom());
  await press('-');
  await sleep(600);
  check('- goes back out', parseInt(await zoom(), 10) < closer, await zoom());
  await press('0');
  await sleep(600);
  check('0 fits it again', (await zoom()) === 'Fit');
  const well = await js(win, `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2 - 30]; })()`);
  win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(well[0]), y: Math.round(well[1]), deltaY: 800, canScroll: true });
  await sleep(300);
  const wheeled = parseInt(await zoom(), 10), place = () => js(win, `document.getElementById('under').style.transform`), before = await place();
  check('the wheel zooms', wheeled > 0, await zoom());
  mouse('mouseMove', well);
  mouse('mouseDown', well);
  mouse('mouseMove', [well[0] + 60, well[1] + 30], true);
  await sleep(100);
  mouse('mouseUp', [well[0] + 60, well[1] + 30]);
  await sleep(100);
  check('a drag moves the picture', (await place()) !== before);

  // The colour of a point of the picture, given in its own pixels, as it is drawn now.
  const drawn = (x, y, w) => js(win, `(() => { const d = devicePixelRatio, u = document.getElementById('under').getBoundingClientRect(), c = document.getElementById('canvas').getBoundingClientRect(), k = u.width / ${w}; return [...document.getElementById('canvas').getContext('2d').getImageData(Math.round((u.left - c.left + (${x} + .5) * k) * d), Math.round((u.top - c.top + (${y} + .5) * k) * d), 1, 1).data].slice(0, 3).join(); })()`);
  const spot = (x, y, w) => js(win, `(() => { const u = document.getElementById('under').getBoundingClientRect(), k = u.width / ${w}; return [u.left + (${x} + .5) * k, u.top + (${y} + .5) * k]; })()`);
  const inside = [600, 400, VW], outside = [150, 100, VW], WHITE = '255,255,255', BLACK = '0,0,0', GREY = '128,128,128', MARKED = '128,129,128';
  const filled = () => until('the small views', () => logged.some((line) => /small views drawn/.test(line)));
  const chosen = () => js(win, `[...document.querySelectorAll('#strip [aria-checked="true"]')].map((n) => n.title).join()`);
  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: channels, bits and the lens`);
    await start(theme, ['secret.png']);
    await ready();
    check('a picture starts as itself', (await text('#tools .on')) === 'Picture' && !(await seen('#strip')) && (await js(win, `document.getElementById('lens').disabled`)) && !(await seen('#what')) && (await drawn(...inside)) === MARKED, await drawn(...inside));
    await press('2');
    await filled();
    await sleep(900);
    check('Channels has a small view of each, the transparency too', (await js(win, `[...document.querySelectorAll('#strip .th')].map((n) => n.textContent).join()`)) === 'Red,Green,Blue,Alpha' && (await chosen()) === 'Red');
    await shot(`${theme}-channels`);
    await js(win, `document.querySelectorAll('#strip .th')[3].click()`);
    await sleep(900);
    check('the transparency of a solid picture is white', (await drawn(...inside)) === WHITE, await drawn(...inside));
    await press('3');
    await sleep(900);
    const before = logged.length;
    await js(win, `document.querySelectorAll('#strip .sw')[1].click()`);
    await until('the small views', () => logged.slice(before).some((line) => /small views drawn in \d+ ms: 8/.test(line)));
    await sleep(900);
    check('bit 0 of green shows the square', (await chosen()) === 'Green,Bit 0' && (await drawn(...inside)) === WHITE && (await drawn(...outside)) === BLACK, `${await chosen()} ${await drawn(...inside)} ${await drawn(...outside)}`);
    const small = await js(win, `[...document.querySelectorAll('#strip .th canvas')].map((c) => { const g = c.getContext('2d'), p = (x, y) => g.getImageData(c.width * x | 0, c.height * y | 0, 1, 1).data[0]; return p(.5, .5) + ' ' + p(.1, .1); }).join()`);
    check('and so does its small view, but none of the others', small === '255 0,0 0,0 0,0 0,0 0,0 0,0 0,255 255', small);
    for (const [what, selector] of Object.entries({ 'the chosen bit': '.th[aria-checked="true"]', 'another bit': '.th:not([aria-checked="true"])', 'the view that is on': '#tools .on .lbl' })) {
      const ratio = await readable(selector);
      check(`the name of ${what} can be read (${ratio.toFixed(1)})`, ratio >= 4.5);
    }
    await shot(`${theme}-bits`);
    await press('Right');
    await sleep(300);
    check('the arrow keys go from bit to bit', (await chosen()) === 'Green,Bit 1' && (await drawn(...inside)) === BLACK);
    await press('Left');
    await press('Left');
    await sleep(300);
    check('and round', (await chosen()) === 'Green,Bit 7' && (await drawn(...inside)) === WHITE);
    await press('Right');
    await sleep(300);

    const place = [square.left, 400, VW];
    mouse('mouseMove', await spot(...place));
    await press('L');
    await sleep(300);
    const lens = async () => [await drawn(square.left + 40, 400, VW), await drawn(square.left - 40, 400, VW), await drawn(...outside)].join(' ');
    check('the lens shows the bit round the pointer, and the picture everywhere else', (await seen('#ring')) && (await lens()) === `${WHITE} ${BLACK} ${GREY}`, await lens());
    await shot(`${theme}-lens`);
    const [px, py] = await spot(...place), ring = () => js(win, `(() => { const r = document.getElementById('ring').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const near = ([a, b], [c, d]) => Math.hypot(a - c, b - d) < 2;
    await press('=');
    await sleep(600);
    const plus = [await ring(), await spot(...place)];
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(px), y: Math.round(py), deltaY: 300, canScroll: true });
    await sleep(400);
    const wheel = [await ring(), await spot(...place)];
    check('it stays on its spot while zooming, with the keys and with the wheel', [...plus, ...wheel].every((point) => near(point, [px, py])), JSON.stringify([[px, py], plus, wheel]));
    check('and what it shows is as sharp there', (await drawn(square.left, 400, VW)) === WHITE && (await drawn(square.left - 1, 400, VW)) === BLACK, `${await drawn(square.left, 400, VW)} ${await drawn(square.left - 1, 400, VW)}`);
    await press('0');
    await press('L');
    await sleep(600);
    check('without it the view fills the picture again', !(await seen('#ring')) && (await drawn(...outside)) === BLACK);
    await click('#what');
    check('What am I looking at? says how to read the view, and its limit', /8 bits/.test(await text('#how')) && /JPG/.test(await text('#how')));
    await sleep(300);
    await shot(`${theme}-how`);
    const corner = await js(win, `['what', 'how', 'well'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })`), [button, words, well] = corner;
    check('from the top left of the window, with the words right under it', button[0] < 20 && button[3] <= well[1] && words[0] - well[0] === 10 && words[1] - well[1] === 10, JSON.stringify(corner));
    for (const line of ['h2', 'p', 'p + p']) check(`its ${line} can be read`, (await readable(`.how ${line}`)) >= 4.5);
    await press('Escape');
    check('Esc closes it', !(await seen('#how')));
    await press('1');
    await sleep(900);
    check('Picture brings the picture back', !(await seen('#strip')) && (await drawn(...inside)) === MARKED && (await drawn(...outside)) === GREY);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }
  check('the log says how long the views took', ['exact pixels decoded in \\d+ ms: 1200x800', 'first view drawn in \\d+ ms: 960000', 'small views drawn in \\d+ ms: 8'].every((what) => logged.some((line) => new RegExp(what).test(line))), logged.join('\n'));
  await press('3');
  await sleep(900);
  await forensics.open([at('small.png')]);
  await ready();
  await js(win, `document.querySelector('.tab').click()`);
  await sleep(300);
  check('a tab that is shown again starts as the picture', (await text('#tools .on')) === 'Picture' && !(await seen('#strip')) && (await drawn(...inside)) === MARKED);
  win.setSize(900, 600);
  await press('3');
  await sleep(900);
  check('the smallest window holds the tools and the strip', await js(win, `(() => { const w = document.getElementById('well').getBoundingClientRect(); return ['pill', 'strip'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.left >= w.left && r.right <= w.right && document.getElementById(id).scrollWidth <= Math.ceil(r.width); }); })()`));
  const rows = await js(win, `['what', 'tabs', 'panelbtn'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return (r.top + r.height / 2) | 0; }).join()`);
  check('the title row stays one row with several tabs', rows === '22,22,22', rows);
  await shot('dark-bits-small-window');
  await press('1');
  await sleep(800);
  await js(win, `document.querySelectorAll('.tab')[1].click()`);
  await sleep(300);
  fs.appendFileSync(at('small.png'), 'more');
  notices.length = 0;
  await press('2');
  await until('the notice', () => notices.length > 0);
  await sleep(300);
  check('a file that changed since then gives no view, and a notice says why', notices[0]?.title === "Can't show this view" && notices[0].detail === 'The picture has changed. Open it again.' && (await text('#tools .on')) === 'Picture' && !(await seen('#strip')), JSON.stringify(notices));

  await start('light', ['steps.png']);
  await ready();
  await js(win, `window.Drawer = window.Worker; window.Worker = class extends window.Drawer { constructor(file) { super(file); setTimeout(() => this.onmessage({ data: { failed: true } }), 100); } }; 0`);
  await press('3');
  await sleep(1000);
  check('a view that cannot be drawn says so and leaves the picture', (await text('#how')) === "This view can't be shown" && (await text('#tools .on')) === 'Picture' && !(await seen('#strip')));
  await js(win, `window.Worker = window.Drawer; 0`);
  await press('3');
  await filled();
  await sleep(900);
  const steps = await js(win, `(async () => {
    const canvas = document.getElementById('canvas'), g = canvas.getContext('2d'), shade = () => g.getImageData(canvas.width / 2, canvas.height / 2 - 60, 1, 1).data[0], times = [];
    for (let n = 0; n < 16; n++) {
      const before = shade(), asked = performance.now();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      while (shade() === before && performance.now() - asked < 2000) await new Promise(requestAnimationFrame);
      times.push(Math.round(performance.now() - asked));
    }
    return times.sort((a, b) => a - b);
  })()`);
  check('going from bit to bit of 12 megapixels is quick', steps[8] < 200, `${steps.join(' ')} ms`);
  check('no error in the page', errors.length === 0, errors.join('\n'));

  const act = (label) => js(win, `[...document.querySelectorAll('.finding .btn')].find((n) => n.textContent === '${label}')?.click()`).then(() => sleep(1000));
  const BLUE = '32,64,192', GREEN = '16,160,64', close = (a, b) => a.split(',').every((value, i) => Math.abs(value - b.split(',')[i]) < 12);
  const labels = () => js(win, `[...document.querySelectorAll('.finding .btn')].map((n) => n.textContent).join()`);
  // A JPG keeps whole blocks of 16 rows, so its 500 rows are stored as 512.
  for (const [theme, name, hidden] of [['light', 'low.png', 100], ['dark', 'low.jpg', 112]]) {
    console.log(`${theme}: rows that ${name} hides`);
    await start(theme, [name]);
    await ready();
    check('they are found', (await cards()) === 'Found: More picture than is shown' && (await text('.finding .ds')) === `${hidden} hidden rows`, `${await cards()} ${await text('.finding .ds')}`);
    await tap('.finding button');
    const height = () => js(win, `(() => { const { width, height } = document.getElementById('under').getBoundingClientRect(); return Math.round(height / width * ${LW}); })()`);
    const own = await height();
    await act('Show');
    check('Show adds them at the bottom', own === LH && (await height()) === LH + hidden && close(await drawn(300, LH + 50, LW), GREEN) && close(await drawn(300, 50, LW), BLUE) && (await labels()) === 'Hide' && (await zoom()) === 'Fit', `${own} ${await height()} ${await drawn(300, LH + 50, LW)} ${await labels()}`);
    await shot(`${theme}-hidden-rows`);
    await act('Hide');
    check('Hide takes them away', (await height()) === LH && (await labels()) === 'Show');
    await act('Show');
    await press('2');
    await sleep(1200);
    check('a view lies over the picture as it was', (await height()) === LH && (await labels()) === 'Show' && (await text('#tools .on')) === 'Channels' && close(await drawn(300, 50, LW), '32,32,32'), `${await height()} ${await drawn(300, 50, LW)}`);
    await act('Show');
    check('and Show leaves the view', (await height()) === LH + hidden && (await text('#tools .on')) === 'Picture' && close(await drawn(300, LH + 50, LW), GREEN));
    await forensics.open([at('small.png')]);
    await ready();
    await js(win, `document.querySelector('.tab').click()`);
    await sleep(400);
    check('a tab that is shown again starts without them', (await height()) === LH && (await labels()) === 'Show');
    fs.appendFileSync(at(name), 'more');
    await act('Show');
    check('a file that changed since then is refused, and a notice says why', notices.at(-1)?.title === "Can't show this" && notices.at(-1).detail === 'The picture has changed. Open it again.' && (await height()) === LH && (await labels()) === 'Show', JSON.stringify(notices));
    check('the log says how long it took', logged.some((line) => line.includes('hidden rows shown in') && line.endsWith(`: ${LW * (LH + hidden)}`)), logged.join('\n'));
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }

  console.log('a frame that reaches past the picture');
  await start('light', ['low.gif']);
  await ready();
  const place2 = () => js(win, `document.getElementById('number').value + ' ' + document.getElementById('many').textContent`), under = () => js(win, `(() => { const { width, height } = document.getElementById('under').getBoundingClientRect(); return Math.round(height / width * 1000); })()`);
  check('it is found by its number, and the picture stands on its first frame', (await text('.finding .ds')) === 'Frame 2, 100 hidden rows' && (await place2()) === '1 / 2', `${await text('.finding .ds')} ${await place2()}`);
  await tap('.finding button');
  await act('Show');
  check('Show goes to that frame, and shows all of it', (await place2()) === '2 / 2' && (await under()) === Math.round((LH + LEFT_OUT) / LW * 1000) && close(await drawn(300, LH + 50, LW), GREEN), `${await place2()} ${await under()} ${await drawn(300, LH + 50, LW)}`);
  await shot('light-hidden-frame');
  await act('Hide');
  check('Hide leaves the frame as it is shown', (await place2()) === '2 / 2' && (await under()) === Math.round(LH / LW * 1000));
  await act('Show');
  await press(',');
  await sleep(500);
  check('another frame comes without hidden rows', (await place2()) === '1 / 2' && (await under()) === Math.round(LH / LW * 1000) && (await labels()) === 'Show', `${await place2()} ${await labels()}`);
  check('no error in the page', errors.length === 0, errors.join('\n'));

  await start('light', ['low.gif'], { readImage: async () => { throw new Error('no picture'); } });
  await ready();
  check('one in a picture that cannot be shown is found as well', (await text('.finding .ds')) === 'Frame 2, 100 hidden rows' && (await seen('#mid')) && !(await seen('#canvas')) && !(await seen('#film')), await text('.finding .ds'));
  await act('Show');
  await press('2');
  await press('.');
  await press('=');
  await sleep(600);
  check('Show gives the whole frame, with nothing over it, and with the zoom only', !(await seen('#mid')) && (await seen('#canvas')) && !(await seen('#tools')) && !(await seen('#lens')) && !(await seen('#strip')) && parseInt(await zoom(), 10) > 0 && close(await drawn(300, LH + 50, LW), GREEN), await drawn(300, LH + 50, LW));
  await act('Hide');
  check('Hide brings the message back', (await text('#mid')) === "This picture can't be shown" && !(await seen('#canvas')) && !(await seen('#pill')));
  check('no error in the page', errors.length === 0, errors.join('\n'));

  // The small pictures that are there: the grey in the middle of each once it is drawn, whether it is the one on show, and where it is.
  const film = () => js(win, `[...document.querySelectorAll('#roll canvas')].map((c) => { const [grey, , , solid] = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data, r = c.getBoundingClientRect(); return { grey: solid ? grey : null, on: c.parentElement.classList.contains('on'), at: [r.left + r.width / 2, r.top + r.height / 2] }; })`);
  const middleOf = () => drawn(240, 160, FW), greyOf = (shade) => [shade, shade, shade].join(), stands = async (frame) => (await place2()) === `${frame} / 5` && (await middleOf()) === greyOf(SHADES[frame - 1]);
  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: an animated picture`);
    await start(theme, ['five.gif']);
    await ready();
    check('it stands on its first frame and does not play', (await stands(1)) && (await text('#time')) === '0.1 s' && (await js(win, `document.getElementById('play').title`)) === 'Play (Space)', `${await place2()} ${await middleOf()}`);
    await sleep(400);
    check('and goes on standing there', await stands(1));
    check('a frame that is over at once is found', (await cards()) === 'Worth a look: A frame too short to see' && (await text('.finding .ds')) === 'Frame 3, 0.02 s', await cards());
    await tap('.finding button');
    await act('Show');
    check('Show goes to it', (await stands(3)) && (await text('#time')) === '0.02 s', `${await place2()} ${await middleOf()}`);
    await shot(`${theme}-frames`);
    await until('the small pictures', async () => (await film()).every(({ grey }) => grey));
    const cells = await film();
    check('the film has a small picture of each frame', cells.map(({ grey }) => grey).join() === SHADES.join() && cells.map(({ on }) => Number(on)).join('') === '00100', JSON.stringify(cells));
    check('with nothing to scroll when all of them fit', await js(win, `(() => { const f = document.getElementById('film'); return f.scrollHeight === f.clientHeight; })()`));
    for (const [what, selector] of Object.entries({ number: '#number', 'number of frames': '#many', time: '#time', 'number under a small picture': '.shot:not(.on)', 'number under the one on show': '.shot.on' })) check(`the ${what} can be read`, (await readable(selector)) >= 4.5, String(await readable(selector)));
    await press('.');
    await sleep(200);
    check('the full stop goes on', await stands(4));
    await press(',');
    await press(',');
    await sleep(200);
    check('the comma goes back', await stands(2));
    for (let n = 0; n < 2; n++) await press(',');
    await sleep(200);
    check('and round', await stands(5));
    const over = (frame) => cells[frame - 1].at;
    mouse('mouseMove', over(2));
    mouse('mouseDown', over(2));
    mouse('mouseUp', over(2));
    await sleep(200);
    check('a click on a small picture goes to it', await stands(2), await place2());
    await press('F13');
    check('a key pressed after it draws no focus ring', (await js(win, `document.querySelectorAll(':focus-visible').length`)) === 0);
    await press('.');
    await press('.');
    await sleep(200);

    await press('3');
    await js(win, `document.querySelectorAll('#strip .th')[0].click()`);
    await filled();
    await sleep(900);
    const bits = async () => `${await middleOf()} ${await js(win, `[...document.querySelectorAll('#strip .th canvas')].map((c) => c.getContext('2d').getImageData(5, 5, 1, 1).data[0] ? 1 : 0).join('')`)}`;
    const planesOf = (shade) => `${shade & 128 ? WHITE : BLACK} ${Array.from({ length: 8 }, (_, bit) => shade >> bit & 1).join('')}`;
    await js(win, `document.querySelectorAll('#strip .th')[7].click()`);
    await sleep(900);
    check('a view shows the frame on show', (await bits()) === planesOf(SHADES[3]), await bits());
    check('the frames are beside the picture and take nothing of its height', await js(win, `(() => { const [side, well, strip, pill] = ['frames', 'well', 'strip', 'pill'].map((id) => document.getElementById(id).getBoundingClientRect()); return side.width === 136 && side.right <= well.left && pill.top - strip.bottom < 12; })()`));
    await shot(`${theme}-frames-bits`);
    await press(',');
    await press(',');
    await sleep(500);
    check('and stays on for the next, with its small views', (await place2()) === '2 / 5' && (await bits()) === planesOf(SHADES[1]) && (await text('#tools .on')) === 'Bit planes' && (await chosen()).endsWith('Bit 7'), `${await place2()} ${await bits()}`);
    await press('1');
    await sleep(900);

    await js(win, `{ const film = document.getElementById('film'); window.passed = []; new MutationObserver(() => window.passed.push(film.ariaValueNow | 0)).observe(film, { attributeFilter: ['aria-valuenow'] }); }`);
    await press('Space');
    await sleep(1600);
    const passed = await js(win, 'window.passed');
    check('Space plays it, round and round', passed.length > 6 && passed.every((frame, i) => frame === (i + 2) % 5 + 1) && (await js(win, `document.getElementById('play').title`)) === 'Pause (Space)', passed.join());
    await press('Space');
    const stopped = await place2();
    await sleep(500);
    check('and stops it again', (await place2()) === stopped && (await stands(Number(stopped[0]))), `${stopped} ${await place2()}`);
    await js(win, `document.querySelector('#seg [data-view="details"]').click()`);
    const said = await lines('#details');
    check('Details says how many frames there are, and how long they are on show', said.Frames === '5' && said['Shown for'] === '0.1 s, 0.02 to 0.4 s' && said.Pages === undefined, JSON.stringify([said.Frames, said['Shown for']]));
    const curves = () => js(win, `document.querySelector('.hist').toDataURL()`), first = await curves();
    await press('.');
    await sleep(300);
    check('the histogram is that of the frame on show', (await curves()) !== first);

    await press('Space');
    await forensics.open([at('small.png')]);
    await ready();
    check('a picture with one frame has no panel for them', !(await seen('#film')));
    await js(win, `document.querySelector('.tab').click()`);
    await sleep(300);
    const back = await place2();
    await sleep(500);
    check('a tab that is shown again stands on the frame it was on', back.endsWith('/ 5') && (await place2()) === back && (await stands(Number(back[0]))), `${back} ${await place2()}`);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }
  check('the log says how long the first frame and the playing took', ['first frame shown in \\d+ ms: 5', 'frames played in \\d+ ms: \\d+'].every((what) => logged.some((line) => new RegExp(what).test(line))), logged.join('\n'));
  win.setSize(900, 600);
  await press('3');
  await sleep(900);
  check('the smallest window holds the frames and the strip', await js(win, `(() => { const w = document.getElementById('well').getBoundingClientRect(), u = document.getElementById('under').getBoundingClientRect(), s = document.getElementById('strip').getBoundingClientRect(); return u.height > 200 && u.bottom <= s.top && ['pill', 'strip'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.left >= w.left && r.right <= w.right; }); })()`));
  await shot('dark-frames-small-window');
  await press('1');
  await js(win, `document.getElementById('film').focus()`);
  await press('Home');
  await sleep(300);
  const home = await stands(1);
  await press('Down');
  await sleep(200);
  const down = await stands(2);
  await press('End');
  await sleep(200);
  check('the film has its keys when it has the focus', home && down && (await stands(5)) && (await js(win, `(() => { const s = document.getElementById('film'); return [s.getAttribute('aria-label'), s.getAttribute('aria-valuenow'), s.getAttribute('aria-valuemax'), s.getAttribute('aria-valuetext')].join(); })()`)) === 'Frame,5,5,Frame 5 of 5, 0.4 s');
  await js(win, `document.getElementById('play').focus()`);
  await press('Space');
  await sleep(300);
  check('Space on the button plays once, not twice', (await js(win, `document.getElementById('play').title`)) === 'Pause (Space)');
  check('the focus ring round it is whole', await js(win, `(() => { const play = document.getElementById('play'), { outlineOffset, outlineWidth } = getComputedStyle(play), out = parseFloat(outlineOffset) + parseFloat(outlineWidth), { left, top } = play.getBoundingClientRect(), panel = document.getElementById('frames').getBoundingClientRect(); return play.matches(':focus-visible') && top - out >= panel.top && left - out >= panel.left; })()`));

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a film with more frames than fit`);
    await start(theme, ['many.gif']);
    await ready();
    const view = () => js(win, `(() => { const f = document.getElementById('film'), b = f.getBoundingClientRect(), all = [...f.querySelectorAll('canvas')], inside = all.filter((c) => { const r = c.getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; }), at = (c) => parseInt(c.parentElement.title.slice(6), 10); return { top: Math.round(f.scrollTop), made: all.length, first: at(inside[0]), last: at(inside.at(-1)), on: inside.some((c) => c.parentElement.classList.contains('on')), middle: [b.left + b.width / 2, b.top + b.height / 2] }; })()`);
    const begin = await view();
    check('it starts at the first', begin.first === 1 && begin.on, JSON.stringify(begin));
    check('and makes the small picture of every frame', await until('all small pictures', async () => (await film()).filter(({ grey }) => grey !== null).length === 40));
    await shot(`${theme}-film`);
    const [x, y] = begin.middle;
    mouse('mouseMove', [x, y + 100]);
    mouse('mouseDown', [x, y + 100]);
    for (const by of [60, 0, -60, -100]) { mouse('mouseMove', [x, y + by], true); await sleep(40); }
    mouse('mouseUp', [x, y - 100]);
    await sleep(200);
    const pulled = await view();
    check('a drag scrolls it, and goes to no frame', Math.abs(pulled.top - 200) < 3 && (await place2()) === '1 / 40', JSON.stringify(pulled));
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(x), y: Math.round(y), deltaX: 0, deltaY: -120 });
    await sleep(400);
    check('so does the wheel, which leaves the zoom alone', (await view()).top > pulled.top + 50 && (await zoom()) === 'Fit', JSON.stringify(await view()));
    await press(',');
    await sleep(900);
    const end = await view();
    check('a frame that is not in view is brought there', (await place2()) === '40 / 40' && end.on && end.last === 40, JSON.stringify(end));
    for (const [typed, key, there] of [['25', 'Enter', '25 / 40'], ['7', 'Escape', '25 / 40'], ['999', 'Enter', '40 / 40'], ['no', 'Enter', '40 / 40']]) {
      await tap('#number');
      const chosen = await js(win, `(() => { const n = document.getElementById('number'); return document.activeElement === n && n.value.slice(n.selectionStart, n.selectionEnd) === n.value; })()`);
      await js(win, `document.getElementById('number').value = '${typed}'`);
      await press(key);
      await sleep(900);
      check(`${typed} and ${key} in the place of the number: ${there}`, chosen && (await place2()) === there && (await view()).on, `${await place2()} ${JSON.stringify(await view())}`);
    }
    await press('Space');
    await sleep(2600);
    const run = await view();
    await press('Space');
    check('and stays there while it plays', run.on && parseInt(await place2(), 10) > begin.last, `${JSON.stringify(run)} ${await place2()}`);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }
  console.log('a long film');
  await start('light', ['long.gif']);
  await ready();
  const near = (await film()).length;
  check('makes only the small pictures near the first', near < 60, String(near));
  await js(win, `document.getElementById('film').scrollTop = document.getElementById('film').scrollHeight`);
  check('and those of its end when it is scrolled there', await until('the last small pictures', async () => Math.abs((await film()).at(-1).grey - LONG - 19) < 8), JSON.stringify((await film()).at(-1)));
  check('no error in the page', errors.length === 0, errors.join('\n'));

  check('the log says how long the small frames took', logged.some((line) => /small frames drawn in \d+ ms: \d+/.test(line)), logged.join('\n'));

  console.log('something faint in one frame');
  await start('light', ['faint.gif']);
  await ready();
  check('it is found', (await cards()) === 'Worth a look: A pattern too faint to see' && (await text('.finding .ds')) === 'Frame 3, Red, bit 0', `${await cards()} ${await text('.finding .ds')}`);
  await tap('.finding button');
  await act('Show');
  await sleep(700);
  check('Show goes to that frame, where it can be seen', (await place2()) === '3 / 5' && (await text('#tools .on')) === 'Bit planes' && (await drawn(45, 30, SW)) === WHITE && (await drawn(10, 10, SW)) === BLACK, `${await place2()} ${await drawn(45, 30, SW)} ${await drawn(10, 10, SW)}`);

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: a photo with a video`);
    await start(theme, ['moving.jpg']);
    await ready();
    const movie = () => js(win, `(() => { const v = document.getElementById('video'), r = v.getBoundingClientRect(), u = document.getElementById('under').getBoundingClientRect(); return { on: !v.hidden, wide: v.videoWidth, at: v.currentTime, over: Math.abs(r.left - u.left) < 1 && Math.abs(r.width - u.width) < 1 && Math.abs(r.height - u.height) < 1, tip: document.getElementById('run').title, time: document.getElementById('played').textContent }; })()`);
    check('it can be played, and is a photo until then', (await cards()) === 'Note: Video after the picture' && (await seen('#movie')) && !(await seen('#film')) && !(await movie()).on && (await movie()).tip === 'Play (Space)', JSON.stringify(await movie()));
    check('the time can be read', (await readable('#played')) >= 4.5);
    await shot(`${theme}-movie-photo`);
    await press('Space');
    await until('the video', async () => (await movie()).at > .2);
    const playing = await movie();
    check('Space plays it, in the place of the photo', playing.on && playing.over && playing.wide === 160 && playing.tip === 'Pause (Space)' && / \/ 1\.5 s$/.test(playing.time), JSON.stringify(playing));
    await shot(`${theme}-movie`);
    await until('the end', async () => !(await movie()).on);
    check('at its end the photo is back', (await movie()).at === 0 && (await movie()).tip === 'Play (Space)', JSON.stringify(await movie()));
    await js(win, `{ const seek = document.getElementById('seek'); seek.value = '.5'; seek.dispatchEvent(new Event('input')); }`);
    await until('the middle', async () => Math.abs((await movie()).at - .75) < .06);
    check('the bar goes to a place in it, and it stands there', (await movie()).on && (await movie()).tip === 'Play (Space)', JSON.stringify(await movie()));
    await press('2');
    await sleep(500);
    check('a view is that of the photo, without the bar of the video', !(await movie()).on && !(await seen('#movie')) && (await text('#tools .on')) === 'Channels');
    await press('1');
    await sleep(500);
    check('which is back with the photo', await seen('#movie'));
    await press('Space');
    await until('the video', async () => (await movie()).at > .1);
    await forensics.open([at('small.png')]);
    await ready();
    check('it ends with another tab', !(await seen('#movie')) && !(await movie()).on && (await js(win, `document.getElementById('video').getAttribute('src')`)) === null);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }
  check('the log says how long opening it took', logged.some((line) => /video opened in \d+ ms: \d+/.test(line)), logged.join('\n'));
  await start('light', ['still.jpg']);
  await ready();
  await press('Space');
  check('a video that Chromium cannot play says so', await until('the words', async () => (await text('#how')) === "This video can't be played here") && !(await seen('#video')), await text('#how'));

  console.log('frames of other files');
  await start('light', ['five.png']);
  await ready();
  check('an animated PNG shows its frames, not the still picture before them', await until('the first frame', () => stands(1)), `${await place2()} ${await middleOf()}`);
  await press('2');
  await press('.');
  await sleep(900);
  check('and its exact values', (await place2()) === '2 / 5' && (await middleOf()) === greyOf(SHADES[1]) && (await text('#tools .on')) === 'Channels', `${await place2()} ${await middleOf()}`);
  await js(win, `document.querySelector('#seg [data-view="details"]').click()`);
  check('a time that does not come out even is rounded', (await lines('#details'))['Shown for'] === '0.1 s, 0.033 to 0.1 s', (await lines('#details'))['Shown for']);
  await start('light', ['five.webp']);
  await ready();
  const apart = await js(win, `(async () => {
    const { pictures: [{ token }] } = await forensicsApi.state(), fetched = async (what, length) => { const bytes = await forensicsApi.piece(token, what, 0, length); await forensicsApi.done(token, what); return new Uint8Array(bytes); };
    const reader = forensicsWorker.open('frame-reader.js', async () => { const bytes = await fetched('bytes', (await forensicsApi.file(token)).length); return [{ bytes: bytes.buffer, kind: 'webp' }, [bytes.buffer]]; }, () => {});
    const found = [];
    for (let frame = 0; frame < 5; frame++) {
      const { data } = await reader.ask({ frame, exact: true }), { length } = await forensicsApi.pixels(token, true, frame), kept = await fetched('pixels', length);
      found.push(kept.reduce((sum, value, i) => sum + (value !== data[i]), 0));
    }
    reader.end();
    return found;
  })()`);
  check('the solid frames of a WebP are decoded to the values that libvips gives', apart.every((count, frame) => frame === 2 || count === 0), apart.join());
  await press('2');
  for (let i = 0; i < 2; i++) { await press('.'); await sleep(600); }
  const red = await middleOf(), kept = await js(win, `forensicsApi.state().then(({ pictures: [{ token }] }) => forensicsApi.pixels(token, true, 2).then(async ({ length }) => { const middle = ${(160 * FW + 240) * 4}, bytes = new Uint8Array(await forensicsApi.piece(token, 'pixels', middle, middle + 4)); await forensicsApi.done(token, 'pixels'); return [...bytes]; }))`);
  check('a nearly clear one is shown with the values in the file', (await place2()) === '3 / 5' && kept[3] === 3 && red === greyOf(kept[0]), `${await place2()} ${red} ${kept}`);
  await start('light', ['cut.gif']);
  await ready();
  await press(',');
  await sleep(600);
  check('a frame that is cut off is said to be, and the one before stays', (await text('#how')) === "This frame can't be shown" && (await stands(1)), `${await text('#how')} ${await place2()}`);
  await press('.');
  await sleep(300);
  check('the others can still be shown', await stands(2));
  await start('light', ['five.gif', 'small.png']);
  await js(win, `document.querySelectorAll('.tab')[0].click()`);
  await ready();
  await js(win, `document.querySelectorAll('.tab')[1].click()`);
  fs.appendFileSync(at('five.gif'), 'more');
  await js(win, `document.querySelectorAll('.tab')[0].click()`);
  await until('the notice', () => notices.length > 0);
  await sleep(300);
  check('a file that changed since then is refused, and a notice says why', notices[0]?.detail === 'The picture has changed. Open it again.' && (await stands(1)), JSON.stringify(notices));
  const lost = await js(win, `new Promise((give) => { const reader = window.forensicsWorker.open('frame-reader.js', () => Promise.reject(new Error('gone')), (told) => { reader.end(); failed = told; }); let failed; reader.ask({ frame: 0 }).then((answer) => give([answer, failed])); setTimeout(give, 3000); })`);
  check('bytes that cannot be fetched leave nobody waiting', lost?.[0] === null && lost[1] === false, JSON.stringify(lost));
  check('no error in the page', errors.length === 0, errors.join('\n'));

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: the pages of a TIFF`);
    await start(theme, ['pages.tif']);
    await ready();
    const dimensions = async () => (await lines('#details')).Dimensions;
    check('it stands on its first page, with nothing to play', (await place2()) === '1 / 2' && !(await seen('#play')) && (await text('#time')) === '' && (await middleOf()) === greyOf(50) && (await dimensions()) === '480 × 320', `${await place2()} ${await middleOf()} ${await dimensions()}`);
    await press('3');
    await js(win, `document.querySelectorAll('#strip .th')[7].click()`);
    await sleep(900);
    const dark = await middleOf();
    await press('Space');
    await press('.');
    await sleep(900);
    check('the next is shown in its own size, in the same view', (await place2()) === '2 / 2' && dark === BLACK && (await drawn(150, 200, 300)) === WHITE && (await under()) === 1333 && (await zoom()) === 'Fit' && (await dimensions()) === '300 × 400' && (await lines('#details')).Pages === '2', `${await place2()} ${await drawn(150, 200, 300)} ${await under()} ${await dimensions()}`);
    await shot(`${theme}-pages`);
    await press('1');
    await sleep(900);
    check('and as itself', (await drawn(150, 200, 300)) === greyOf(180));
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }

  const tools = () => js(win, `[...document.querySelectorAll('.tool')].filter((n) => n.checkVisibility()).map((n) => n.title).join()`);
  // How bright a part of the picture is drawn, on average.
  const glow = ({ left, top, width, height }) => js(win, `(() => { const d = devicePixelRatio, u = document.getElementById('under').getBoundingClientRect(), c = document.getElementById('canvas').getBoundingClientRect(), k = u.width / ${PW} * d; const { data } = document.getElementById('canvas').getContext('2d').getImageData((u.left - c.left) * d + ${left} * k, (u.top - c.top) * d + ${top} * k, ${width} * k, ${height} * k); return data.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : v), 0) / data.length * 4 / 3; })()`);
  const corner = { left: 40, top: 40, width: 240, height: 240 }, ALL = 'Picture (1),Channels (2),Bit planes (3),Error levels (4),Noise (5),Spectrum (6),Compare (7),More (8)', drew = (what) => until(what, () => logged.some((line) => line.includes(`${what} drawn in`))).then(() => sleep(900));
  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: error levels, noise and the spectrum`);
    await start(theme, ['pasted.jpg']);
    await ready();
    check('a JPG has every way to look at it', (await tools()) === ALL, await tools());
    await press('4');
    await drew('error levels');
    const [part, rest] = [await glow(put), await glow(corner)];
    check('a part that was compressed less stands out in the error levels', part > rest * 1.3 && !(await seen('#strip')) && !(await js(win, `document.getElementById('lens').disabled`)), `${part} ${rest}`);
    await shot(`${theme}-levels`);
    await click('#what');
    check('What am I looking at? explains them', /saved once more/.test(await text('#how')) && /never proof/.test(await text('#how')));
    await press('5');
    await drew('noise');
    check('noise shows the grain, stronger where it was not compressed away', (await text('#tools .on')) === 'Noise' && (await glow(put)) > (await glow(corner)) * 1.2 && !(await seen('#how')), `${await glow(put)} ${await glow(corner)}`);
    await shot(`${theme}-noise`);
    const own = await glow(corner);
    await press('L');
    mouse('mouseMove', await spot(600, 360, PW));
    await sleep(300);
    check('the lens works on it', (await seen('#ring')) && Math.abs((await glow(corner)) - own) > 20);
    await press('6');
    await drew('spectrum');
    check('the spectrum stands in place of the picture, without the lens', (await under()) === 1000 && !(await seen('#ring')) && (await js(win, `document.getElementById('lens').disabled`)) && (await zoom()) === 'Fit', `${await under()} ${await zoom()}`);
    check('the name of the view on can be read', (await readable('.tool.on .lbl')) >= 4.5);
    await press('5');
    await sleep(1800);
    check('another view brings the picture back, and the lens', (await under()) === 667 && (await seen('#ring')), String(await under()));
    await press('1');
    await sleep(900);
    win.setSize(900, 600);
    await press('4');
    await sleep(900);
    check('the smallest window holds all six', await js(win, `(() => { const w = document.getElementById('well').getBoundingClientRect(), r = document.getElementById('pill').getBoundingClientRect(); return r.left >= w.left && r.right <= w.right; })()`));
    await shot(`${theme}-levels-small-window`);

    await start(theme, ['wave.png']);
    await ready();
    check('error levels are for a JPG only', (await tools()) === ALL.replace('Error levels (4),', ''), await tools());
    await press('4');
    await sleep(300);
    check('and their key does nothing', (await text('#tools .on')) === 'Picture');
    await press('=');
    await sleep(600);
    const [near, there] = [await zoom(), await place()];
    await press('6');
    await drew('spectrum');
    const dots = [await drawn(640, 576, 1024), await drawn(384, 448, 1024), await drawn(640, 448, 1024)];
    check('a wave is two dots in the right place', parseInt(dots[0], 10) > 240 && parseInt(dots[1], 10) > 240 && parseInt(dots[2], 10) < 160, dots.join(' '));
    await shot(`${theme}-spectrum`);
    await press('=');
    await sleep(600);
    check('it can be zoomed', parseInt(await zoom(), 10) > 0, await zoom());
    await press('1');
    await sleep(600);
    check('and the picture is as near and in the same place as before', (await zoom()) === near && (await place()) === there, `${near} ${await zoom()}, ${there} ${await place()}`);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }
  await start('light', ['five.gif']);
  await ready();
  await press('6');
  await drew('spectrum');
  await press('.');
  await sleep(900);
  check('the spectrum stays on for the next frame', (await place2()) === '2 / 5' && (await under()) === 1000 && (await text('#tools .on')) === 'Spectrum', `${await place2()} ${await under()}`);
  await press('1');
  await sleep(600);
  check('which is the one that comes back', (await stands(2)) && (await under()) === 667, `${await place2()} ${await middleOf()} ${await under()}`);

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: what is in the pixels`);
    await start(theme, ['woven.png']);
    await ready();
    check('a pattern in the lowest bits is worth a look', (await cards()) === 'Worth a look: A pattern in the lowest bits' && (await text('.finding .ds')) === 'Green, bit 0' && (await lines('.folds')).Pixels === 'Pattern', `${await cards()} ${await text('.finding .ds')}`);
    await tap('.finding button');
    await act('Show');
    await filled();
    const squares = [await drawn(put.left + 8, put.top + 8, PW), await drawn(put.left + 24, put.top + 8, PW)];
    check('Show opens that bit, with the pattern in it', (await text('#tools .on')) === 'Bit planes' && (await chosen()) === 'Green,Bit 0' && squares.sort().join() === [BLACK, WHITE].join(), `${await chosen()} ${squares}`);
    await shot(`${theme}-pattern`);
    await start(theme, ['under.png']);
    await ready();
    check('colour under clear parts is a note', (await cards()) === 'Note: Colour under the clear parts' && (await text('.finding .ds')) === 'Blue', await cards());
    await tap('.finding button');
    await act('Show');
    check('and Show opens the channel it is in', (await text('#tools .on')) === 'Channels' && (await chosen()) === 'Blue' && (await drawn(200, 200, PW)) === '230,230,230' && (await drawn(500, 200, PW)) === '40,40,40', `${await chosen()} ${await drawn(200, 200, PW)}`);
    await shot(`${theme}-under`);
    check('no error in the page', errors.length === 0, errors.join('\n'));
  }
  await start('light', ['woven.tif']);
  await ready();
  check('of several pages it is said which', (await text('.finding .ds')) === 'Green, bit 0, page 1', await text('.finding .ds'));
  await press('.');
  await sleep(600);
  await tap('.finding button');
  await act('Show');
  await sleep(600);
  check('and Show goes there', (await place2()) === '1 / 2' && (await chosen()) === 'Green,Bit 0', `${await place2()} ${await chosen()}`);
  check('the log says how long looking through the pixels took', logged.some((line) => /pixels looked through in \d+ ms: 960000/.test(line)), logged.join('\n'));

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: the small picture inside`);
    await start(theme, ['cropped.jpg']);
    await ready();
    check('one that differs is worth a look', (await cards()) === 'Worth a look: The small picture inside differs', await cards());
    await tap('.finding button');
    await sleep(400);
    const pair = await js(win, `[...document.querySelectorAll('.pair figure')].map((n) => { const c = n.querySelector('canvas'), r = c.getBoundingClientRect(), card = n.closest('.finding').getBoundingClientRect(); return [n.innerText.trim(), c.width, r.width > 80 && r.right < card.right && r.bottom < card.bottom].join(); }).join(' | ')`);
    check('both are there to compare', pair === 'On show,240,true | Inside,160,true', pair);
    check('and what they are can be read', (await readable('.pair figcaption')) >= 4.5);
    await shot(`${theme}-inside`);
  }
  target = at('small picture.jpg');
  await act('Save as…');
  check('it is saved byte for byte, and its name says what it is', offered === at('cropped (inside).jpg') && fs.readFileSync(target).equals(fs.readFileSync(at('inside.jpg'))), offered);
  target = null;

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: files and words inside`);
    await start(theme, ['whisper.png']);
    await ready();
    const found = await cards();
    check('both are found', found === 'Found: ZIP file inside the file | Found: Text in the lowest bits | Worth a look: Unknown data after the picture', found);
    check('with the words', /“meet at the old pier at nine”/.test(await text('.finding:nth-child(2)')), await text('.finding:nth-child(2)'));
    await js(win, `document.querySelectorAll('.finding button')[0].click()`);
    await sleep(350);
    await shot(`${theme}-inside-file`);
    await js(win, `document.querySelectorAll('.finding')[1].querySelector('button').click()`);
    await sleep(350);
    await shot(`${theme}-lowest-bits`);
  }
  const keep = async (card, name) => { target = at(name); await js(win, `[...document.querySelectorAll('.finding')[${card}].querySelectorAll('.btn')].find((n) => n.textContent === 'Save as…').click()`); await saved(target); return fs.readFileSync(target); };
  check('the file is saved byte for byte', (await keep(0, 'held.zip')).equals(held) && offered === at('whisper (inside).zip'), offered);
  check('and so are the words', (await keep(1, 'words.txt')).toString() === words && offered === at('whisper (hidden).txt'), offered);
  target = null;
  check('the log says how long both looks took, and no word of what was found', ['files inside looked for', 'lowest bits looked through'].every((what) => logged.some((line) => new RegExp(`${what} in \\d+ ms`).test(line))) && !logged.some((line) => /whisper|pier|note/.test(line)), logged.join('\n'));
  check('no error in the page', errors.length === 0, errors.join('\n'));
  const shared = { at, start, open: (files) => forensics.open(files.map(at)), ready, keep, shot, readable, logged, notices, copied: () => copied, errors: () => errors, forensics: () => forensics, offered: () => offered, saveTo: (file) => { target = file; } };
  console.log('while it is examined');
  await start('light', ['plain.jpg']);
  win.webContents.debugger.attach();
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await forensics.open([at('harbour.jpg')]);
  await until('the picture', () => js(win, `document.querySelector('.tab.on').textContent.includes('harbour') && !document.getElementById('canvas').hidden`));
  const seenAt = Date.now(), pink = () => js(win, `(() => { const c = document.querySelector('.ribbon canvas'), d = c.getContext('2d').getImageData(0, c.height / 2, c.width, 1).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 180 && d[i + 1] < 110) n++; return n / c.width; })()`);
  check('the checks are open from the start', await js(win, `document.querySelector('.folds .sec:last-child').classList.contains('open') && document.querySelector('.folds .sec:last-child .line').checkVisibility()`));
  const early = await pink();
  check('its wave fills up', await until('more of it', async () => await pink() > early + .2));
  check('the light is over the picture meanwhile', await seen('#sweep') && await js(win, `document.querySelector('.ribbon').ariaBusy`) === 'true');
  const kinds = () => js(win, `['wait', 'ok', 'off', 'bad'].map((kind) => document.querySelectorAll('.folds .line.' + kind).length)`);
  check('a check that waits turns a ring, and its answer comes in its turn', await until('some of them', async () => { const [wait, ok] = await kinds(); return wait > 2 && ok > 1; }) && await js(win, `getComputedStyle(document.querySelector('.line.wait .spin')).animationName`) === 'rot', JSON.stringify(await kinds()));
  await js(win, `document.querySelector('.line.ok').kept = true`);
  await shot('light-examining');
  await ready();
  check(`that is to be seen for three seconds, however soon it is done (${Date.now() - seenAt} ms)`, Date.now() - seenAt > 2500 && !(await seen('#sweep')));
  check('then none waits, and an answer that was there was left alone', (await kinds())[0] === 0 && await js(win, `document.querySelector('.line.ok').kept === true`), JSON.stringify(await kinds()));
  for (const part of ['hidden-content', 'explorer', 'explorer-files', 'explorer-large', 'more']) await require(`./forensics-${part}`)(shared);
  console.log('a program that never ends');
  await start('light', ['plain.jpg']);
  await ready();
  await js(win, `(() => { const Plain = Worker, later = setTimeout; window.Worker = class extends Plain { constructor(script) { super(script); this.stuck = script === 'box.js'; } postMessage(...what) { if (!this.stuck) super.postMessage(...what); } }; window.setTimeout = (run, ms) => later(run, ms >= 20000 && ms <= 30000 ? 200 : ms); })()`);
  await forensics.open([at('small.png')]);
  await until('the first checks', async () => (await text('#name')) === 'small.png' && seen('#canvas'));
  await ready();
  const ended = await lines('.folds');
  check('it is ended, and the other checks are not affected', ended['Files inside'] === 'Took too long' && ended['Lowest bits'] === 'Took too long' && ended['Kind of file'] === 'Matches', JSON.stringify(ended));
  check('nothing claims that all was looked at', (await text('.quiet')) === 'Not everything was checked', await text('.quiet'));

  console.log('tabs');
  await start('light', ['plain.jpg']);
  await ready();
  await forensics.open([at('liar.png')]);
  await ready();
  check('a second picture is a second tab, on show', (await js(win, `document.querySelectorAll('.tab').length`)) === 2 && (await text('.tab.on')) === 'liar.png');
  const names = () => js(win, `[...document.querySelectorAll('.tab')].map((t) => t.title + (t.classList.contains('on') ? '*' : '')).join()`);
  const [tabX, tabY, wide] = await js(win, `(() => { const [a, b] = [...document.querySelectorAll('.tab')].map((t) => t.getBoundingClientRect()); return [a.left + 20, a.top + a.height / 2, b.left - a.left]; })()`);
  mouse('mouseDown', [tabX, tabY]);
  for (let n = 1; n <= 6; n++) { mouse('mouseMove', [tabX + wide * n / 6, tabY], true); await sleep(20); }
  mouse('mouseUp', [tabX + wide, tabY]);
  await sleep(400);
  check('a tab is dragged to another place, and the picture on show stays on show', (await names()) === 'liar.png*,plain.jpg', await names());
  const liar = await cards();
  check('a wrong name and a file cut short are worth a look', liar === 'Worth a look: Named PNG, but it is a JPG | Worth a look: The picture is cut short or damaged', liar);
  check('a picture that cannot be shown says so, and its findings stay', (await text('.mid')) === "This picture can't be shown" && (await seen('#findings')));
  await shot('light-broken');
  await forensics.open([at('small.png'), at('large.tif')]);
  await sleep(400);
  check('a file that is too large is said to be, and is not read', (await text('.mid')) === 'Over 100 MB, too large to examine' && !(await seen('#panel .inner')) && !(await seen('#panelbtn')), await text('.mid'));
  await shot('light-large');
  await press('W', ['control']);
  await ready();
  check('Ctrl+W closes the tab and shows its neighbour', (await text('.tab.on')) === 'small.png' && (await js(win, `document.getElementById('under').classList.contains('glass')`)));
  await shot('light-small');
  for (let i = 0; i < 3; i++) await press('W', ['control']);
  await sleep(400);
  check('without pictures the window asks for one', (await text('.mid h1')) === 'Drop a picture' && !(await seen('.tab')));
  await shot('light-empty');
  choose = [at('plain.jpg')];
  await click('.mid .btn');
  await ready();
  check('Open shows the picture that was chosen', (await text('#name')) === 'plain.jpg' && (await seen('#canvas')));
  choose = [];
  check('no error in the page', errors.length === 0, errors.join('\n'));

  console.log('a check that does not finish');
  await start('dark', ['plain.jpg'], { findHidden: async () => { throw Object.assign(new Error('late'), { code: 'SLOW' }); } }, [900, 600]);
  await ready();
  const late = await lines('.folds');
  check('Checks opens by itself and names it, and the others are not affected', (await js(win, `document.querySelector('.folds .sec:last-child').classList.contains('open')`)) && late['After the picture'] === 'Took too long' && late['Kind of file'] === 'Matches', JSON.stringify(late));
  check('and it does not claim that nothing was found', (await text('.quiet')) === 'Not everything was checked', await text('.quiet'));
  check('the smallest window holds it all', await js(win, `document.documentElement.scrollWidth <= innerWidth && document.getElementById('panel').getBoundingClientRect().right <= innerWidth`));
  await shot('dark-stopped');
  check('its words can be read', (await readable('.line.bad span')) >= 4.5);
  check('it has a cross, in red', await js(win, `(() => { const mark = document.querySelector('.line.bad .i'), [r, g, b] = getComputedStyle(mark).color.match(/[\\d.]+/g).map(Number); const cross = document.createElement('div'); cross.innerHTML = pomeloUi.icon('close'); return mark.outerHTML === cross.innerHTML && r > g * 1.3 && r > b * 1.3; })()`));

  await closeAll(forensics);
  await forensics.open([at('gone.jpg')]);
  check('a file that is not there opens no window, and a notice says so', notices.length === 1 && !windowOf(), JSON.stringify(notices));
  finish();
})().catch((e) => { console.error(e); finish(1); });
