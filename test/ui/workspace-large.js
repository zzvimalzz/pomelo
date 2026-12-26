// SPDX-License-Identifier: AGPL-3.0-or-later
// Large PDFs in the real PDF window: files of about 100 MB, 500 MB and 1 GB with big pictures or with many pages, opened one after another
// beside a small one, then a 70 megapixel photo with a colour profile and a page with 5000 annotations. For each it prints what the page and
// its renderer cost (time to the first page, bytes read, memory, jumping, scrolling, thumbnails, searching, closing the tab) and fails when a
// figure is over its budget. Takes a good while, opens a window, and needs 8 GB free
// in the temp folder (skipped without it). Needs the PDF engine (skipped without it).
//   npx electron test/ui/workspace-large.js [L100-img L500-txt photo annotations ten pages3000 ...]
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const conversion = require('../../src/features/conversion');
const { sleep } = require('../../src/shared/node/fs');
const large = require('../support/large-pdf');
const { makeWorkspace, js, until, firstPage, jump } = require('../support/workspace-page');
const { expect, within } = require('../support/expect');
const finish = require('../support/finish');
const tmp = require('../support/tmp');

app.on('window-all-closed', () => {});
// Without this Chromium stops drawing a window that another program covers, and every time here would be a lie.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const { MB } = large;
// For each file: seconds to the first page, MB read to draw it, MB of working set after opening, MB of private memory the renderer holds
// above the size of the file, and for the 1 GB files the working set after scrolling 500 pages (garbage that Chromium has not collected
// yet is in it, so it is high on a PC with room to spare) and the MB still held above where the renderer started after the tab is closed.
// The main process may grow by 50 MB. Taken on the development PC with 16 GB: the page-heavy files cost most, as every page of them is a
// box in the page, and the working set after opening depends on what the window opened before (265 MB for L100-txt opened first, 655 to
// 840 MB after L100-img).
const BUDGETS = {
  'L100-img': { first: 1, read: 8, set: 300, extra: 300 },
  'L100-txt': { first: 1, read: 8, set: 900, extra: 300 },
  'L500-img': { first: 1.5, read: 12, set: 850, extra: 300 },
  'L500-txt': { first: 2, read: 12, set: 1300, extra: 420 },
  'L1G-img': { first: 2.5, read: 16, set: 950, extra: 375, scrolled: 2800 },
  'L1G-txt': { first: 2.5, read: 16, set: 1400, extra: 650, scrolled: 6500, closed: 2200 },
};
const SCROLLED = 100;
const SCROLLED_FAR = 500;
const THUMBNAILS = 200;
const THUMBNAIL_MS = 35;
const SEARCH_PAGES = 3000;
const SEARCH_LIMIT_MS = 120000;
const CLOSED_MB = 120;
const CLOSED_WAIT_MS = 40000;
const FIRST_HIT_S = 1;
const ALL_HITS_S = 60;

const PHOTO = { width: 9600, height: 7296, first: 2.5, set: 1100 };
const ANNOTATIONS = { count: 5000, markers: 1667, shown: 5, set: 3000, alive: 1000 };

// A window with its first page takes 0.45 to 0.6 s or, in about four opens of ten, 1.25 to 1.35 s on the development PC: the page then
// sits idle for about 0.9 s before the window's first paint, with or without the GPU, the PDF engine or the acrylic background.
const TEN = { first: 1500, scroll: 300, photoScroll: 1000, turn: 1200, runs: 5 };
const THREE_THOUSAND = { thumbnail: THUMBNAIL_MS, firstHit: FIRST_HIT_S, allHits: ALL_HITS_S };

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const metrics = (win) => {
  const all = app.getAppMetrics();
  const renderer = all.find((m) => m.pid === win.webContents.getOSProcessId());
  return { set: renderer.memory.workingSetSize / 1024, private: renderer.memory.privateBytes / 1024, main: all.find((m) => m.type === 'Browser').memory.privateBytes / 1024 };
};

const thumbnails = (win) => js(win, `(async () => {
  const thumbs = window.workspaceSidebar.thumbs;
  const started = performance.now();
  let done = 0;
  await new Promise((resolve) => { for (let n = 1; n <= ${THUMBNAILS}; n++) thumbs.want(n, () => { if (++done === ${THUMBNAILS}) resolve(); }); });
  return performance.now() - started;
})()`);

// Searches for a word that every page has; resolves when the first hit came and when every page was searched, or null for the second when
// that did not happen in time.
const search = (win) => js(win, `(async () => {
  const viewer = window.workspaceViewer.viewer;
  const finder = viewer.findController;
  const started = performance.now();
  let first = null;
  const seen = ({ matchesCount }) => { if (first === null && matchesCount.total > 0) first = performance.now() - started; };
  viewer.eventBus.on('updatefindmatchescount', seen);
  viewer.eventBus.dispatch('find', { source: window, type: '', query: 'Page', caseSensitive: false, entireWord: false, highlightAll: false, findPrevious: false, matchDiacritics: false });
  let all = null;
  while (performance.now() - started < ${SEARCH_LIMIT_MS}) {
    await new Promise((r) => setTimeout(r, 200));
    let searched = 0;
    for (const found of finder.pageMatches) if (found) searched++;
    if (searched === viewer.pagesCount) { all = performance.now() - started; break; }
  }
  viewer.eventBus.off('updatefindmatchescount', seen);
  viewer.eventBus.dispatch('findbarclose', { source: window });
  return { first, all };
})()`);

async function measure(workspace, name, file, size) {
  const win = workspace.getWindow();
  const budget = BUDGETS[name];
  const text = name.endsWith('txt');
  console.log(`${name}: ${(size / MB).toFixed(0)} MB`);
  const before = metrics(win);
  const readBefore = workspace.served();
  const started = performance.now();
  await workspace.open([file]);
  const state = await firstPage(win, started, 60000);
  const first = (performance.now() - started) / 1000;
  expect(`${name}: the first page is drawn`, state === 'page', state);
  if (state !== 'page') return;
  await sleep(1000);
  const opened = metrics(win);
  within(`${name}: first page`, first, budget.first, 's');
  within(`${name}: read to draw the first page`, (workspace.served() - readBefore) / MB, budget.read, 'MB');
  within(`${name}: renderer working set after opening`, opened.set, budget.set, 'MB');
  within(`${name}: renderer private memory after opening`, opened.private, size / MB + budget.extra, 'MB');
  within(`${name}: main process growth by opening`, opened.main - before.main, 50, 'MB');

  const pages = await js(win, 'window.workspaceViewer.viewer.pagesCount');
  await js(win, `window.workspaceViewer.viewer.currentScaleValue = '1'`);
  const last = await jump(win, pages);
  within(`${name}: jump to the last page of ${pages}`, last ?? 0, 5000, 'ms');
  await jump(win, 1);
  const times = [];
  for (let n = 2; n <= Math.min(pages, SCROLLED + 1); n++) {
    const took = await jump(win, n);
    if (took !== null) times.push(took);
  }
  within(`${name}: scrolling ${SCROLLED} pages, median time to a sharp page (${times.length} drawn)`, median(times), text ? 300 : 1000, 'ms');
  const thumbnail = (await thumbnails(win)) / THUMBNAILS;
  within(`${name}: a thumbnail`, thumbnail, THUMBNAIL_MS, 'ms');

  const found = await search(win);
  expect(`${name}: a hit came`, found.first !== null);
  if (pages <= SEARCH_PAGES) {
    within(`${name}: search, first hit`, (found.first ?? Infinity) / 1000, FIRST_HIT_S, 's');
    within(`${name}: search, every page`, (found.all ?? Infinity) / 1000, ALL_HITS_S, 's');
  } else {
    console.log(`  ${name}: search of ${pages} pages: first hit ${((found.first ?? NaN) / 1000).toFixed(1)} s, ${found.all === null ? `not finished in ${SEARCH_LIMIT_MS / 1000} s` : `every page ${(found.all / 1000).toFixed(1)} s`}`);
  }

  if (budget.scrolled) {
    for (let n = SCROLLED + 2; n <= SCROLLED_FAR; n++) await jump(win, n);
    within(`${name}: renderer working set after scrolling ${SCROLLED_FAR} pages`, metrics(win).set, budget.scrolled, 'MB');
  }

  await js(win, `document.querySelector('.tab.on .x').click()`);
  let waited = 0;
  while (metrics(win).private - before.private > (budget.closed ?? CLOSED_MB) && waited < CLOSED_WAIT_MS) { await sleep(2000); waited += 2000; }
  within(`${name}: renderer private memory above where it was, ${waited / 1000} s after closing the tab`, metrics(win).private - before.private, budget.closed ?? CLOSED_MB, 'MB');
}

const watchSet = (win) => {
  let peak = 0;
  const timer = setInterval(() => { peak = Math.max(peak, metrics(win).set); }, 100);
  return () => { clearInterval(timer); return peak; };
};

// A single JPEG of 70 million pixels with a colour profile: pdf.js decodes that in JavaScript at full size unless the window opens the file
// without its WebAssembly colour code, which lets the browser decode and shrink it. The left and right ends of the picture are checked
// against the colours the file was made with, so a picture that is drawn at the wrong size or colour fails here.
async function photo(workspace, dir, python) {
  const file = path.join(dir, 'photo.pdf');
  large.photo(python, file, PHOTO.width, PHOTO.height);
  const win = workspace.getWindow();
  const stop = watchSet(win);
  const started = performance.now();
  await workspace.open([file]);
  const state = await firstPage(win, started, 60000);
  const first = (performance.now() - started) / 1000;
  expect('photo: the first page is drawn', state === 'page', state);
  within('photo: first page', first, PHOTO.first, 's');
  await sleep(3000);
  within('photo: renderer working set at its highest', stop(), PHOTO.set, 'MB');
  const ends = await js(win, `(() => {
    const canvas = document.querySelector('.page canvas');
    const at = (fx) => [...canvas.getContext('2d').getImageData(Math.round(canvas.width * fx), Math.round(canvas.height / 2), 16, 16).data].reduce((sum, v, i) => { sum[i % 4] += v / 256; return sum; }, [0, 0, 0, 0]).slice(0, 3).map(Math.round);
    return { left: at(0.02), right: at(0.9) };
  })()`);
  const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) <= 20);
  expect('photo: the left end is the colour the file was made with', near(ends.left, [72, 103, 206]), JSON.stringify(ends));
  expect('photo: the right end is the colour the file was made with', near(ends.right, [180, 102, 104]), JSON.stringify(ends));
  await js(win, `document.querySelector('.tab.on .x').click()`);

  const locked = path.join(dir, 'photo (locked).pdf');
  large.lock(python, file, locked, 'secret');
  await workspace.open([locked]);
  expect('photo, protected: the file asks for its password', await until('the password card', () => js(win, `!!document.querySelector('.veil input') && !document.querySelector('.veil input').disabled`)));
  await js(win, `(() => { const f = document.querySelector('.veil input'); f.value = 'secret'; f.dispatchEvent(new Event('input')); document.querySelector('.veil .primary').click(); })()`);
  expect('photo, protected: the page is drawn once the password is given', await until('the page', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas')`), 30000));
  await js(win, `document.querySelector('.tab.on .x').click()`);
  fs.rmSync(file, { force: true });
  fs.rmSync(locked, { force: true });
}

// One page of notes, highlights and ink strokes: a marker for every note has to stand within seconds, and the renderer has to stay small.
async function annotations(workspace, dir, python) {
  const file = path.join(dir, 'annotations.pdf');
  large.annots(python, file, 'mixed', ANNOTATIONS.count);
  const win = workspace.getWindow();
  const stop = watchSet(win);
  const started = performance.now();
  await workspace.open([file]);
  expect('annotations: the first page is drawn', (await firstPage(win, started, 60000)) === 'page');
  let markers = 0;
  while (performance.now() - started < 20000 && markers < ANNOTATIONS.markers) {
    markers = await js(win, `document.querySelectorAll('.cmark').length`);
    await sleep(100);
  }
  const shown = (performance.now() - started) / 1000;
  expect(`annotations: a marker for each of the ${ANNOTATIONS.markers} notes`, markers === ANNOTATIONS.markers, markers);
  within('annotations: time until the markers stand', shown, ANNOTATIONS.shown, 's');
  await sleep(5000);
  within('annotations: renderer working set at its highest', stop(), ANNOTATIONS.set, 'MB');
  const asked = performance.now();
  await js(win, '1');
  within('annotations: the page answers a request', performance.now() - asked, ANNOTATIONS.alive, 'ms');
  await js(win, `document.querySelector('.tab.on .x').click()`);
  fs.rmSync(file, { force: true });
}

async function closeWindow(workspace) {
  const win = workspace.getWindow();
  if (!win || win.isDestroyed()) return;
  const closed = new Promise((resolve) => win.once('closed', resolve));
  win.close();
  await closed;
}

async function coldFirstPage(workspace, file) {
  await closeWindow(workspace);
  const started = performance.now();
  await workspace.open([file]);
  const state = await firstPage(workspace.getWindow(), started, 30000);
  expect('the first page is drawn', state === 'page', state);
  return performance.now() - started;
}

async function scrollTimes(win) {
  await js(win, `window.workspaceViewer.viewer.currentScaleValue = '1'`);
  const pages = await js(win, 'window.workspaceViewer.viewer.pagesCount');
  await jump(win, 1);
  const times = [];
  for (let n = 2; n <= pages; n++) {
    const took = await jump(win, n);
    if (took !== null) times.push(took);
  }
  return times;
}

async function tenPages(workspace, dir, python) {
  const text = path.join(dir, 'ten.pdf');
  large.make(python, 'ten', text);
  const firsts = [];
  for (let run = 0; run < TEN.runs; run++) firsts.push(await coldFirstPage(workspace, text));
  within(`ten pages: first page, slowest of ${TEN.runs} opens with the window`, Math.max(...firsts), TEN.first, 'ms');
  const win = workspace.getWindow();
  within('ten pages: scrolling, median time to a sharp page of text', median(await scrollTimes(win)), TEN.scroll, 'ms');

  await js(win, `document.querySelector('.dock .tool[aria-label="Pages"]').click()`);
  await until('ten sheets', () => js(win, `document.querySelectorAll('.pgrid .cell canvas').length >= 10`));
  const at = await js(win, `(() => { const r = document.querySelector('.cell[data-n="1"] .sheet').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  win.webContents.sendInputEvent({ type: 'mouseMove', ...at });
  for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
  await sleep(300);
  const started = performance.now();
  await js(win, `[...document.querySelectorAll('.optbar button')].find((b) => b.getAttribute('aria-label') === 'Rotate right').click()`);
  const turned = await until('the turned page', () => js(win, `!document.querySelector('.pgrid').classList.contains('busy') && document.querySelector('.cell[data-n="1"]').style.getPropertyValue('--r') < 1 && document.querySelectorAll('.pgrid .cell canvas').length >= 10`), 15000);
  expect('ten pages: Rotate right turns the page in the grid', turned, turned ? '' : JSON.stringify(await js(win, `({ busy: document.querySelector('.pgrid').classList.contains('busy'), shape: document.querySelector('.cell[data-n="1"]').style.getPropertyValue('--r'), drawn: document.querySelectorAll('.pgrid .cell canvas').length, window: [innerWidth, innerHeight] })`)));
  within('ten pages: Rotate right, click to the redrawn sheet', performance.now() - started, TEN.turn, 'ms');
  win.destroy();
  fs.rmSync(text, { force: true });

  const photos = path.join(dir, 'photos.pdf');
  large.photo(python, photos, 4000, 3000, 10);
  await coldFirstPage(workspace, photos);
  within('ten pages of photos: scrolling, median time to a sharp page', median(await scrollTimes(workspace.getWindow())), TEN.photoScroll, 'ms');
  await closeWindow(workspace);
  fs.rmSync(photos, { force: true });
}

async function threeThousand(workspace, dir, python) {
  const file = path.join(dir, 'pages3000.pdf');
  large.make(python, 'pages3000', file);
  await coldFirstPage(workspace, file);
  const win = workspace.getWindow();
  within('3 000 pages: a thumbnail', (await thumbnails(win)) / THUMBNAILS, THREE_THOUSAND.thumbnail, 'ms');
  const found = await search(win);
  within('3 000 pages: search, first hit', (found.first ?? Infinity) / 1000, THREE_THOUSAND.firstHit, 's');
  within('3 000 pages: search, every page', (found.all ?? Infinity) / 1000, THREE_THOUSAND.allHits, 's');
  await closeWindow(workspace);
  fs.rmSync(file, { force: true });
}

// pdf.js rebuilds a large file whose startxref is wrong with only some of its pages, and does not say so, so the window compares the count
// with the PDF engine's and offers the engine's repair.
async function rebuilt(workspace, name, file) {
  const copy = path.join(path.dirname(file), `${name} (startxref wrong).pdf`);
  fs.copyFileSync(file, copy);
  const fd = fs.openSync(copy, 'r+');
  const size = fs.fstatSync(fd).size;
  const tail = Buffer.alloc(1024);
  fs.readSync(fd, tail, 0, tail.length, size - tail.length);
  const found = /startxref\s+(\d+)/.exec(tail.toString('latin1'));
  fs.writeSync(fd, Buffer.from('12'.padEnd(found[1].length)), 0, found[1].length, size - tail.length + found.index + found[0].length - found[1].length);
  fs.closeSync(fd);
  const win = workspace.getWindow();
  await workspace.open([copy]);
  expect(`${name} with a wrong startxref: the first page is drawn`, (await firstPage(win, performance.now(), 120000)) === 'page');
  for (let waited = 0; waited < 60000 && !(await js(win, `!!document.querySelector('.docnote .btn')`)); waited += 500) await sleep(500);
  const words = await js(win, `document.querySelector('.docnote .btn')?.parentElement.textContent ?? ''`);
  const pages = large.FILES[name].pages;
  expect(`${name} with a wrong startxref: the window says how many of the engine's pages it shows and offers the repair`, words.includes(`of its ${pages.toLocaleString('en-GB')} pages are shown. Do you want to try to repair this PDF?Repair`), words);
  if (words) {
    const started = performance.now();
    await js(win, `document.querySelector('.docnote .btn').click()`);
    while (performance.now() - started < 300000 && await js(win, 'window.workspaceViewer.viewer.pagesCount') !== pages) await sleep(500);
    const shown = await js(win, 'window.workspaceViewer.viewer.pagesCount');
    expect(`${name} with a wrong startxref: Repair shows all ${pages} pages, in ${((performance.now() - started) / 1000).toFixed(1)} s`, shown === pages, shown);
  }
  await js(win, `document.querySelector('.tab.on .x').click()`);
  await sleep(500);
  await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === "Don't save")?.click()`);
  await sleep(1000);
  fs.rmSync(copy, { force: true });
}

async function main() {
  const python = conversion.detectEngines().pdf;
  const lacking = !python ? 'PDF engine not installed' : large.lackOfRoom();
  if (lacking) { console.log(`  ${lacking}: skipped`); return; }
  const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const only = (name) => !wanted.length || wanted.includes(name);
  const dir = tmp.dir('large-ui');
  const workspace = makeWorkspace(dir);
  const small = path.join(dir, 'small.pdf');
  large.make(python, 'small', small);
  await workspace.open([small]);
  await firstPage(workspace.getWindow(), performance.now());
  for (const name of Object.keys(BUDGETS).filter(only)) {
    const file = path.join(dir, `${name}.pdf`);
    large.make(python, name, file);
    await measure(workspace, name, file, fs.statSync(file).size);
    if (name === 'L500-txt') await rebuilt(workspace, name, file);
    fs.rmSync(file, { force: true });
  }
  await closeWindow(workspace);
  if (only('photo') || only('annotations')) {
    await workspace.open([small]);
    await firstPage(workspace.getWindow(), performance.now());
    if (only('photo')) await photo(workspace, dir, python);
    if (only('annotations')) await annotations(workspace, dir, python);
    await closeWindow(workspace);
  }
  if (only('ten')) await tenPages(workspace, dir, python);
  if (only('pages3000')) await threeThousand(workspace, dir, python);
}

app.whenReady().then(main).then(() => finish(), (e) => { expect('the run finished', false, e.stack); finish(1); });
