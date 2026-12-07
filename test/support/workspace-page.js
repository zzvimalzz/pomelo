// SPDX-License-Identifier: AGPL-3.0-or-later
// The real PDF window with the real PDF engine behind it, and the readings that tools and suites take from its page: when the first page is
// drawn and how long a page takes after a jump. Runs under Electron.
const path = require('path');
const { createWorkspace } = require('../../src/features/pdf-workspace');
const { uniquePath, runPdfTool, probeLocked, checkPassword, asPdf, pdfSourceExts, convertFile } = require('../../src/features/conversion');
const { APP_ROOT } = require('../../src/shared/node/paths');
const { sleep } = require('../../src/shared/node/fs');

// `temp` is a folder for the signatures file. The IPC handlers are registered, so call this once.
function makeWorkspace(temp) {
  let settings = { pdfView: {} };
  const workspace = createWorkspace({
    hasPdfEngine: () => true, asset: (n) => path.join(APP_ROOT, 'assets', n), getSettings: () => settings, setSettings: (patch) => { settings = { ...settings, ...patch }; },
    notify: () => {}, log: () => {}, openExternal: async () => {}, copyText: () => {}, uniquePath, runPdfTool, probeLocked, checkPassword, asPdf, pdfSourceExts,
    makePdf: (src, outDir, signal) => convertFile(src, 'pdf', { outDir, signal }), showInFolder: () => {}, targetsFor: () => [], explainNoTargets: () => '', convert: () => {},
    signaturesFile: path.join(temp, 'signatures.json'),
  });
  workspace.registerIpc();
  return workspace;
}

const js = (win, code) => win.webContents.executeJavaScript(code);

// Ends with the state of the window: 'page' once a page is drawn, 'failed' when the failure panel shows, '' after `limit` ms.
async function firstPage(win, started, limit = 30000) {
  while (performance.now() - started < limit) {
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

module.exports = { makeWorkspace, js, firstPage, jump };
