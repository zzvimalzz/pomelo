// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the real toast window through single, stacked and summary states with a fake slow converter.
//   npx electron test/ui/toast-shot.js
const { app, BrowserWindow, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const sharp = require('sharp');
const { Toast, heightFor } = require('../../src/features/jobs/toast.window');
const { Jobs } = require('../../src/features/jobs/jobs');
const { timingFormats } = require('../../src/features/conversion');
const { expect: check, failed } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');

app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.join(__dirname, '..', 'shots');

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });

  // converter that finishes jobs when told to
  const pending = [];
  const convert = (src, to, { onProgress, signal }) => new Promise((resolve, reject) => {
    pending.push({ src, to, onProgress, signal, resolve: (output) => resolve(output === null ? [] : [output ?? src.replace(/\.\w+$/, '.' + to)]), reject });
    signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true });
  });
  const jobs = new Jobs({ convert, formats: timingFormats, concurrency: 3, maxStack: 3, freeMemory: () => 8 * 1024 ** 3 });
  const toast = new Toast({ onRemove: (id) => jobs.remove(id), onCancel: (id) => jobs.cancel(id), onClick: (id) => jobs.activate(id) });
  jobs.on('change', (v) => toast.update(v));

  const shot = async (name) => fs.writeFileSync(path.join(out, name), await sharp((await toast.win.webContents.capturePage()).toPNG()).flatten({ background: '#6b7280' }).toBuffer());
  const dom = () => toast.win.webContents.executeJavaScript(`({ cards: [...document.querySelectorAll('.card')].map((c) => ({ title: c.querySelector('.title').textContent, ring: !!c.querySelector('.ring'), classes: c.className })), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })`);
  const wa = screen.getPrimaryDisplay().workArea;
  const inCorner = () => { const b = toast.win.getBounds(); return b.x + b.width <= wa.x + wa.width && b.x + b.width >= wa.x + wa.width - 10 && b.y + b.height <= wa.y + wa.height && b.y + b.height >= wa.y + wa.height - 10; };

  nativeTheme.themeSource = 'dark';

  console.log('1 conversion');
  jobs.addConversion('C:/v/holiday.mov', 'mp4', 'MP4');
  await sleep(800);
  pending[0].onProgress(0.4);
  await sleep(400);
  let d = await dom();
  check('one card, window height fits one card', d.cards.length === 1 && toast.win.getBounds().height === heightFor(1), `${toast.win.getBounds().height}px`);
  check('bottom-right of the work area', inCorner());
  const geo = await toast.win.webContents.executeJavaScript(`(() => { const r = document.querySelector('.ring').getBoundingClientRect(), x = document.querySelector('.cancel').getBoundingClientRect(); return { dx: Math.abs((r.left + r.width / 2) - (x.left + x.width / 2)), dy: Math.abs((r.top + r.height / 2) - (x.top + x.height / 2)), closeShown: getComputedStyle(document.querySelector('.close')).display !== 'none' }; })()`);
  check('the cancel X sits in the centre of the ring', geo.dx < 1 && geo.dy < 1, JSON.stringify(geo));
  check('no separate dismiss button while working', !geo.closeShown);
  await shot('toast-1-progress.png');

  console.log('3 at once (same file to different formats): stacked, newest on top');
  jobs.addConversion('C:/v/holiday.mov', 'gif', 'GIF');
  jobs.addConversion('C:/v/holiday.mov', 'mp3', 'MP3');
  await sleep(900);
  pending[1].onProgress(0.7);
  await sleep(400);
  d = await dom();
  check('three cards', d.cards.length === 3, d.cards.map((c) => c.title).join(' | '));
  check('newest (MP3) is on top, oldest (MP4) at the bottom', /MP3/.test(d.cards[0].title) && /MP4/.test(d.cards[2].title));
  check('window grew upward to fit three cards', toast.win.getBounds().height === heightFor(3) && inCorner(), `${toast.win.getBounds().height}px`);
  await shot('toast-3-stack.png');

  console.log('a 4th conversion: everything folds into one summary card');
  jobs.addConversion('C:/v/notes.docx', 'pdf', 'PDF');
  await sleep(900);
  d = await dom();
  check('one summary card with a ring', d.cards.length === 1 && d.cards[0].ring, d.cards.map((c) => c.title).join(' | '));
  check('window shrank to one card, still in the corner', toast.win.getBounds().height === heightFor(1) && inCorner());
  await shot('toast-summary-0.png');
  pending[0].resolve();
  await sleep(500);
  pending[1].onProgress(0.5);
  await sleep(600);
  await shot('toast-summary-1.png');

  console.log('clicking the X on the summary cancels what is left');
  await toast.win.webContents.executeJavaScript(`document.querySelector('.cancel').click()`);
  await sleep(500);
  await shot('toast-summary-cancelled.png');

  console.log('finishing a fresh batch');
  jobs.remove('summary');
  await sleep(300);
  const first = pending.length;
  for (const f of ['a', 'b', 'c', 'd']) jobs.addConversion(`C:/v/${f}.docx`, 'pdf', 'PDF');
  await sleep(700);
  for (const p of pending.slice(first)) p.resolve();
  await sleep(500);
  for (const p of pending.slice(first)) p.resolve();
  await sleep(800);
  d = await dom();
  check('no horizontal overflow', d.sw <= d.cw);
  await shot('toast-summary-done.png');

  console.log('light theme, error and info cards stacked');
  nativeTheme.themeSource = 'light';
  await sleep(300);
  jobs.remove('summary');
  await sleep(300);
  jobs.addInfo({ title: "Shortcuts can't be converted", detail: 'Drag the file the shortcut points to instead.' });
  jobs.addConversion('C:/v/broken.docx', 'pdf', 'PDF');
  await sleep(700);
  pending[pending.length - 1].reject(new Error('LibreOffice produced no output'));
  await sleep(700);
  d = await dom();
  check('info + error stacked, error newest on top', d.cards.length === 2 && /Conversion failed/.test(d.cards[0].title), d.cards.map((c) => c.title).join(' | '));
  await shot('toast-light-mixed.png');

  console.log('a file saved in the output folder: the card names the folder, in both themes');
  for (const theme of ['dark', 'light']) {
    nativeTheme.themeSource = theme;
    for (const c of [...jobs.view().cards]) jobs.remove(c.id);
    await sleep(400);
    jobs.addConversion('C:/v/holiday.mov', 'mp4', 'MP4');
    await sleep(500);
    pending.at(-1).resolve('C:/Users/me/Converted files for the quarterly report/holiday.mp4');
    await sleep(700);
    const card = await toast.win.webContents.executeJavaScript(`(() => { ${SEEN} const el = document.querySelector('.card .detail'); return { words: el.textContent, fits: el.scrollWidth <= el.clientWidth && el.scrollHeight < 2 * parseFloat(getComputedStyle(el).fontSize), ...ink(el) }; })()`);
    check(`${theme}: the card says the folder it went to, shortened in the middle`, card.words === 'Saved in Converted fi… report · click to show', card.words);
    check(`${theme}: the whole sentence fits on one line of the card`, card.fits);
    const ratio = contrast(card.text, card.back);
    check(`${theme}: the sentence has 4.5:1 contrast or more`, ratio >= 4.5, ratio.toFixed(2));
    await shot(`toast-saved-in-folder-${theme}.png`);
  }

  console.log('compress cards, in both themes');
  const squeezed = fs.mkdtempSync(path.join(os.tmpdir(), 'pomelo-toast-'));
  try {
    const source = path.join(squeezed, 'photo.jpg');
    const result = path.join(squeezed, 'photo.pomelo.jpg');
    fs.writeFileSync(source, Buffer.alloc(1000, 1));
    fs.writeFileSync(result, Buffer.alloc(260, 1));
    const detail = () => toast.win.webContents.executeJavaScript(`(() => { ${SEEN} const el = document.querySelector('.card .detail'); return { words: el.textContent, title: document.querySelector('.card .title').textContent, classes: document.querySelector('.card').className, fits: el.scrollHeight <= el.clientHeight, ...ink(el) }; })()`);
    for (const theme of ['dark', 'light']) {
      nativeTheme.themeSource = theme;
      for (const c of [...jobs.view().cards]) jobs.remove(c.id);
      await sleep(400);
      jobs.addConversion(source, 'compress', 'Compress');
      await sleep(600);
      check(`${theme}: a running compress card says Compressing…`, (await detail()).title === 'Compressing…', (await detail()).title);
      pending.at(-1).resolve(result);
      await sleep(700);
      let card = await detail();
      check(`${theme}: the finished card says how much smaller, and none of it is cut off`, card.title === 'photo.pomelo.jpg' && card.words === '74% smaller · Saved next to the original · click to show' && card.fits, JSON.stringify(card));
      check(`${theme}: and its sentence has 4.5:1 contrast or more`, contrast(card.text, card.back) >= 4.5, contrast(card.text, card.back).toFixed(2));
      await shot(`toast-compressed-${theme}.png`);
      for (const c of [...jobs.view().cards]) jobs.remove(c.id);
      await sleep(400);
      jobs.addConversion(source, 'compress', 'Compress');
      await sleep(600);
      pending.at(-1).resolve(null);
      await sleep(700);
      card = await detail();
      check(`${theme}: a file that came out no smaller is an info card, Already small`, card.title === 'Already small' && card.words === 'Pomelo could not save at least 5%' && /info/.test(card.classes) && !/clickable/.test(card.classes) && card.fits, JSON.stringify(card));
      check(`${theme}: and its sentence has 4.5:1 contrast or more`, contrast(card.text, card.back) >= 4.5, contrast(card.text, card.back).toFixed(2));
      await shot(`toast-already-small-${theme}.png`);
      for (const c of [...jobs.view().cards]) jobs.remove(c.id);
      await sleep(400);
      jobs.addConversion(source, 'compress', 'Compress');
      await sleep(600);
      pending.at(-1).reject(Object.assign(new Error('This PDF is signed'), { plainCopy: 'signed' }));
      await sleep(700);
      card = await detail();
      check(`${theme}: a signed file is a question on a card that can be clicked`, card.title === 'photo.jpg is signed' && card.words === "The compressed copy won't be signed · click to compress anyway" && /info/.test(card.classes) && /clickable/.test(card.classes) && card.fits, JSON.stringify(card));
      check(`${theme}: and its sentence has 4.5:1 contrast or more`, contrast(card.text, card.back) >= 4.5, contrast(card.text, card.back).toFixed(2));
      await shot(`toast-sign-offer-${theme}.png`);
    }
  } finally { fs.rmSync(squeezed, { recursive: true, force: true }); }

  console.log('a colour that was picked');
  for (const [theme, colour] of [['light', '#ffffff'], ['dark', '#28282c'], ['light', '#2f7fd6'], ['dark', '#2f7fd6']]) {
    nativeTheme.themeSource = theme;
    for (const c of [...jobs.view().cards]) jobs.remove(c.id);
    await sleep(400);
    jobs.addInfo({ title: colour.toUpperCase(), detail: 'Copied', colour });
    await sleep(600);
    const card = await toast.win.webContents.executeJavaScript(`(() => { ${SEEN} const el = document.querySelector('.icon'), fill = seen(getComputedStyle(el).backgroundColor), { back } = ink(document.querySelector('.detail'));
      return { fill, back, ring: seen(getComputedStyle(el).boxShadow.match(/(?:rgba?|color)\\([^)]*\\)/)[0], \`rgb(\${fill})\`), words: document.querySelector('.card').innerText.split('\\n').filter(Boolean).join() }; })()`);
    const shown = Math.max(contrast(card.fill, card.back), contrast(card.ring, card.back));
    check(`${theme}: ${colour} is the picture of its card, with an edge that shows (${shown.toFixed(2)}:1)`, card.words.startsWith(`${colour.toUpperCase()},Copied`) && card.fill.map((v) => v.toString(16).padStart(2, '0')).join('') === colour.slice(1) && shown >= 3, JSON.stringify(card));
    await shot(`toast-colour-${theme}-${colour.slice(1)}.png`);
  }

  console.log('a card that is a button');
  for (const c of [...jobs.view().cards]) jobs.remove(c.id);
  await sleep(400);
  const opened = [];
  jobs.addInfo({ title: 'Update your Pomelo to v0.2.0', detail: 'Click to open Pomelo and download it.', onClick: () => opened.push(1) });
  await sleep(600);
  check('it looks clickable', (await toast.win.webContents.executeJavaScript(`document.querySelector('.card').classList.contains('clickable')`)) === true);
  await shot('toast-update-available.png');
  await toast.win.webContents.executeJavaScript(`document.querySelector('.card').click()`);
  await sleep(500);
  check('clicking it runs its action and the card goes away', opened.length === 1 && jobs.view().cards.length === 0, `${opened.length} clicks, ${jobs.view().cards.length} cards`);

  console.log('the window is there only while it has a card');
  for (const c of [...jobs.view().cards]) jobs.remove(c.id);
  await sleep(500);
  check('window closed with the last card', toast.win === null && BrowserWindow.getAllWindows().length === 0);
  jobs.addInfo({ title: 'Back again' });
  jobs.addInfo({ title: 'And once more' });
  await sleep(900);
  d = await dom();
  check('and open again for the next one, in its corner', toast.win.isVisible() && d.cards.length === 2 && toast.win.getBounds().height === heightFor(2) && inCorner(), d.cards.map((c) => c.title).join(' | '));

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
