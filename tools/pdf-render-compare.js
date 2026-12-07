// SPDX-License-Identifier: AGPL-3.0-or-later
// Dev tool: opens every PDF of a folder in the real workspace window and prints how long the first page took, how long pages reached by
// scrolling took at 100 %, and, for the first pages of each file, the time pdf.js and PyMuPDF take to draw a page at 100 dpi and how alike
// the two pictures are. It exits 1 when a page is below 0.97 or a file does not open. Needs the PDF engine (npm run setup:pdf).
//   npx electron tools/pdf-render-compare.js <folder>
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { createWorkspace } = require('../src/features/pdf-workspace');
const { uniquePath, runPdfTool, probeLocked, checkPassword, asPdf, pdfSourceExts, convertFile } = require('../src/features/conversion');
const { APP_ROOT } = require('../src/shared/node/paths');
const { withTempDir, sleep } = require('../src/shared/node/fs');
const { runCapture } = require('../src/shared/node/process');

const MAX_COMPARED = 100;
const JUMPS = 10;
const LEAST_SIMILAR = 0.97;
const FIRST_PAGE_LIMIT_MS = 30000;
const python = path.join(APP_ROOT, 'vendor', 'pyenv', 'Scripts', 'python.exe');

app.on('window-all-closed', () => {});
// Without this Chromium stops drawing a window that another program covers, and every time here would be a lie.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const js = (win, code) => win.webContents.executeJavaScript(code);
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const ms = (n) => `${Math.round(n)} ms`;

// Ends with the state of the window: 'page' once a page is drawn, 'failed' when the failure panel shows, '' after the time limit.
async function firstPage(win, started) {
  while (performance.now() - started < FIRST_PAGE_LIMIT_MS) {
    const state = await js(win, `document.querySelector('.page[data-loaded="true"] canvas') ? 'page' : document.getElementById('failure').hidden ? '' : 'failed'`).catch(() => '');
    if (state) return state;
    await sleep(10);
  }
  return '';
}

// How long page n takes from the jump to a finished picture: null when it was drawn already (an earlier jump brought it into the buffer),
// -1 when it was not drawn in 15 s.
const jump = (win, n) => js(win, `(async () => {
  const viewer = window.workspaceViewer.viewer;
  const view = viewer.getPageView(${n - 1});
  const started = performance.now();
  const drawn = view.renderingState === 3 && view.canvas;
  viewer.currentPageNumber = ${n};
  if (drawn) return null;
  while (view.renderingState !== 3 || !view.canvas) {
    if (performance.now() - started > 15000) return -1;
    await new Promise((r) => setTimeout(r, 2));
  }
  return performance.now() - started;
})()`);

const draw = (win, n) => js(win, `(async () => {
  const page = await window.workspaceViewer.viewer.pdfDocument.getPage(${n});
  const viewport = page.getViewport({ scale: 100 / 72 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const started = performance.now();
  await page.render({ canvas, viewport, background: 'white' }).promise;
  const took = performance.now() - started;
  page.cleanup();
  return { took, png: canvas.toDataURL('image/png').slice('data:image/png;base64,'.length) };
})()`);

async function measure(workspace, file) {
  const started = performance.now();
  await workspace.open([file]);
  const win = workspace.getWindow();
  const state = await firstPage(win, started);
  const result = { name: path.basename(file), state, first: performance.now() - started };
  if (state === 'page') {
    await js(win, `window.workspaceViewer.viewer.currentScaleValue = '1'`);
    result.pages = await js(win, 'window.workspaceViewer.viewer.pagesCount');
    await jump(win, 1);
    result.jumps = [];
    for (let n = 2; n <= result.pages && result.jumps.length < JUMPS; n++) {
      const took = await jump(win, n);
      if (took !== null) result.jumps.push(took);
    }
    await withTempDir(async (shots) => {
      const drawn = {};
      for (let n = 1; n <= Math.min(result.pages, MAX_COMPARED); n++) {
        const { took, png } = await draw(win, n);
        fs.writeFileSync(path.join(shots, `${n}.png`), Buffer.from(png, 'base64'));
        drawn[n] = took;
      }
      const lines = (await runCapture(python, [path.join(__dirname, 'pdf-render-compare.py'), file, shots])).trim().split('\n');
      result.rows = lines.map((line) => { const row = JSON.parse(line); return { ...row, drawn: drawn[row.page] }; });
    });
  }
  const closed = new Promise((resolve) => win.once('closed', resolve));
  win.close();
  await closed;
  return result;
}

function report(r) {
  if (r.state !== 'page') return console.log(`${r.name}: ${r.state === 'failed' ? 'the window shows the failure panel' : 'no page was drawn in 30 s'}`);
  const worst = r.rows.reduce((a, b) => (b.similarity < a.similarity ? b : a));
  const jumps = r.jumps.filter((t) => t >= 0);
  const scrolling = jumps.length ? `scrolling to a page ${ms(median(jumps))} median, ${ms(Math.max(...jumps))} worst` : 'no scrolling measured';
  console.log(`${r.name}: ${r.pages} pages, first page ${ms(r.first)}, ${scrolling}${r.jumps.includes(-1) ? ', a jump timed out' : ''}, worst similarity ${worst.similarity.toFixed(4)} (page ${worst.page})`);
  console.log('    page  pdf.js ms  MuPDF ms  similarity');
  for (const row of r.rows) console.log(`    ${String(row.page).padStart(4)}  ${row.drawn.toFixed(0).padStart(9)}  ${row.ms.toFixed(0).padStart(8)}  ${row.similarity.toFixed(4).padStart(10)}${row.similarity < LEAST_SIMILAR ? '  below 0.97' : ''}`);
}

async function main(folder) {
  const files = fs.readdirSync(folder).filter((n) => /\.pdf$/i.test(n)).sort().map((n) => path.join(folder, n));
  if (!files.length) throw new Error(`There are no PDF files in ${folder}`);
  let settings = { pdfView: {} };
  const results = [];
  await withTempDir(async (temp) => {
    const workspace = createWorkspace({
      hasPdfEngine: () => true, asset: (n) => path.join(APP_ROOT, 'assets', n), getSettings: () => settings, setSettings: (patch) => { settings = { ...settings, ...patch }; },
      notify: () => {}, log: () => {}, openExternal: async () => {}, copyText: () => {}, uniquePath, runPdfTool, probeLocked, checkPassword, asPdf, pdfSourceExts,
      makePdf: (src, outDir, signal) => convertFile(src, 'pdf', { outDir, signal }), showInFolder: () => {}, targetsFor: () => [], explainNoTargets: () => '', convert: () => {},
      signaturesFile: path.join(temp, 'signatures.json'),
    });
    workspace.registerIpc();
    for (const file of files) {
      const result = await measure(workspace, file);
      report(result);
      results.push(result);
    }
  });
  const opened = results.filter((r) => r.state === 'page');
  const rows = opened.flatMap((r) => r.rows.map((row) => ({ ...row, name: r.name })));
  const worst = rows.reduce((a, b) => (b.similarity < a.similarity ? b : a));
  const slowest = opened.reduce((a, b) => (b.first > a.first ? b : a));
  console.log(`\n${results.length} files, ${rows.length} pages compared. Worst similarity ${worst.similarity.toFixed(4)} (${worst.name}, page ${worst.page}). Slowest first page ${ms(slowest.first)} (${slowest.name}).`);
  return opened.length === results.length && worst.similarity >= LEAST_SIMILAR ? 0 : 1;
}

app.whenReady().then(() => main(path.resolve(process.argv[2] || ''))).then((code) => app.exit(code), (e) => { console.error(e.message); app.exit(2); });
