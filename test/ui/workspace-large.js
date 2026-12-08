// SPDX-License-Identifier: AGPL-3.0-or-later
// Large PDFs in the real PDF window: files of about 100 MB, 500 MB and 1 GB with big pictures or with many pages, opened one after another
// beside a small one. For each it prints what the page and its renderer cost (time to the first page, bytes read, memory, jumping, scrolling,
// thumbnails, searching, closing the tab) and fails when a figure is over its budget. Takes a good while, opens a window, and needs 8 GB free
// in the temp folder (skipped without it). Needs the PDF engine (skipped without it).
//   npx electron test/ui/workspace-large.js [L100-img L500-txt ...]
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const conversion = require('../../src/features/conversion');
const { sleep } = require('../../src/shared/node/fs');
const large = require('../support/large-pdf');
const { makeWorkspace, js, firstPage, jump } = require('../support/workspace-page');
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
// box in the page.
const BUDGETS = {
  'L100-img': { first: 1, read: 8, set: 300, extra: 300 },
  'L100-txt': { first: 1, read: 8, set: 650, extra: 300 },
  'L500-img': { first: 1.5, read: 12, set: 700, extra: 300 },
  'L500-txt': { first: 2, read: 12, set: 1150, extra: 420 },
  'L1G-img': { first: 2.5, read: 16, set: 950, extra: 375, scrolled: 2800 },
  'L1G-txt': { first: 2.5, read: 16, set: 1300, extra: 650, scrolled: 6500, closed: 350 },
};
const SCROLLED = 100;
const SCROLLED_FAR = 500;
const THUMBNAILS = 200;
const THUMBNAIL_MS = 35;
const SEARCH_PAGES = 3000;
const SEARCH_LIMIT_MS = 120000;
const CLOSED_MB = 100;
const CLOSED_WAIT_MS = 40000;
const FIRST_HIT_S = 1;
const ALL_HITS_S = 60;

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
  const wanted = process.argv.slice(2);
  const dir = tmp.dir('large-ui');
  const workspace = makeWorkspace(dir);
  const small = path.join(dir, 'small.pdf');
  large.make(python, 'small', small);
  await workspace.open([small]);
  await firstPage(workspace.getWindow(), performance.now());
  for (const name of Object.keys(BUDGETS).filter((n) => !wanted.length || wanted.includes(n))) {
    const file = path.join(dir, `${name}.pdf`);
    large.make(python, name, file);
    await measure(workspace, name, file, fs.statSync(file).size);
    if (name === 'L500-txt') await rebuilt(workspace, name, file);
    fs.rmSync(file, { force: true });
  }
  const closed = new Promise((resolve) => workspace.getWindow().once('closed', resolve));
  workspace.getWindow().close();
  await closed;
}

app.whenReady().then(main).then(() => finish(), (e) => { expect('the run finished', false, e.stack); finish(1); });
