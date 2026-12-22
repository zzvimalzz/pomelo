// SPDX-License-Identifier: AGPL-3.0-or-later
// Printing an HTML page to PDF in a hidden Electron window. The page is built from a user's document, so the window runs offline.
const fs = require('fs');
const { pathToFileURL } = require('url');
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

// src: the document the page was built from.
async function htmlToPdf(html, out, { landscape = false, src } = {}) {
  if (elsewhere) return elsewhere(html, out, { landscape, src });
  const { BrowserWindow } = require('electron');
  await withTempFile('html', async (file) => {
    fs.writeFileSync(file, html, 'utf8');
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, session: offlineSession() } });
    const { id } = win.webContents;
    const { host } = src ? pathToFileURL(src) : {};
    if (host) shares.set(id, `file://${host}/`);
    require('#shared/electron/windows').lockNavigation(win);
    try {
      await win.loadFile(file);
      const buf = await win.webContents.printToPDF({
        pageSize: 'A4', landscape, printBackground: true, preferCSSPageSize: true,   // a document that states its own page size keeps it
        margins: { top: 0.7, bottom: 0.7, left: 0.8, right: 0.8 },
      });
      fs.writeFileSync(out, buf);
    } finally {
      win.destroy();
      shares.delete(id);
    }
  });
}

module.exports = { htmlToPdf, printWith };
