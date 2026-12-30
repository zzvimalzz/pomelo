// SPDX-License-Identifier: AGPL-3.0-or-later
// Printing an HTML page to PDF in a hidden Electron window. The page is built from a user's document, so the window runs offline.
const fs = require('fs');
const { pathToFileURL } = require('url');
const { currentContext, CancelledError } = require('../engine-kit/context');
const { withTempFile } = require('#shared/node/fs');

// The page that gets printed is built from a user's document. It gets the pictures, fonts and style sheets it names on this PC, or on
// the network share the document itself is on. Any other address would tell someone that the file was opened, and a frame or an object
// would put the text of another file in the PDF.
const DRAWN_WITH = ['image', 'font', 'stylesheet'];
const LOCAL = /^file:\/\/\/[a-z]:\//i;
const shares = new Map();      // webContents id -> the start of the URL of everything on the document's share, when it is on one
const mayLoad = ({ url, resourceType, webContentsId }) => resourceType === 'mainFrame'
  || (DRAWN_WITH.includes(resourceType) && (LOCAL.test(url) || (shares.has(webContentsId) && url.startsWith(shares.get(webContentsId)))));

const PRINT_ID = '0564f6d0465035f3c0a3bac4526ca2a21383d612dec7593a82cb7ffb2d912785';
let printSession;
function offlineSession() {
  if (!printSession) {
    printSession = require('electron').session.fromPartition(`pomelo-print-${PRINT_ID.slice(0, 12)}`);
    printSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => callback({ cancel: !mayLoad(details) }));
  }
  return printSession;
}

// The conversion process has no windows: it hands each page to the main process, where htmlToPdf prints it.
let elsewhere = null;
const printWith = (print) => { elsewhere = print; };

const PRINT_LIMIT_MS = 10 * 60 * 1000;

// src: the document the page was built from. signal: closes the window and rejects with CancelledError; the conversion's own by default.
async function htmlToPdf(html, out, { landscape = false, src, signal = currentContext()?.signal } = {}) {
  if (signal?.aborted) throw new CancelledError();
  if (elsewhere) return elsewhere(html, out, { landscape, src }, signal);
  const { BrowserWindow } = require('electron');
  await withTempFile('html', async (file) => {
    fs.writeFileSync(file, html, 'utf8');
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, session: offlineSession() } });
    const { id } = win.webContents;
    const { host } = src ? pathToFileURL(src) : {};
    if (host) shares.set(id, `file://${host}/`);
    require('#shared/electron/windows').lockNavigation(win);
    const printing = async () => {
      await win.loadFile(file);
      return win.webContents.printToPDF({
        pageSize: 'A4', landscape, printBackground: true, preferCSSPageSize: true,   // a document that states its own page size keeps it
        margins: { top: 0.7, bottom: 0.7, left: 0.8, right: 0.8 },
      }).catch((e) => { throw /Printing failed/.test(e.message) ? new Error('This document is too long for one PDF. Split it and try again') : e; });
    };
    let timer;
    const stopped = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('This file took too long and was stopped')), PRINT_LIMIT_MS);
      signal?.addEventListener('abort', () => reject(new CancelledError()), { once: true });
    });
    try {
      fs.writeFileSync(out, await Promise.race([printing(), stopped]));
    } finally {
      clearTimeout(timer);
      win.destroy();
      shares.delete(id);
    }
  });
}

module.exports = { htmlToPdf, printWith };
