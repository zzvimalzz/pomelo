// SPDX-License-Identifier: AGPL-3.0-or-later
// The Forensic page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only that window may ask.
const { fromWindow } = require('#shared/electron/ipc');

// Everything here is a function of index.js. state(): the open pictures. file(token), details(token), carried(token), pixels(token, exact):
// the checks. piece(token, what, begin, end) and done(token, what): the bytes of the file or the pixels, and that the page has them.
// save(token, name): ask where, and save something that was found. close(token), openDropped(paths), openDialog(), copy(text).
// timings(times) and took(what, ms, count) are for the log. isForensics(sender): is this the window's page.
function registerForensicsIpc({ state, file, details, carried, pixels, piece, done, save, close, openDropped, openDialog, copy, timings, took, isForensics }) {
  const ipcMain = fromWindow(isForensics);
  ipcMain.handle('forensics:state', () => state());
  ipcMain.handle('forensics:file', (_e, token) => file(token));
  ipcMain.handle('forensics:details', (_e, token) => details(token));
  ipcMain.handle('forensics:carried', (_e, token) => carried(token));
  ipcMain.handle('forensics:pixels', (_e, token, exact) => pixels(token, exact === true));
  ipcMain.handle('forensics:piece', (_e, token, what, begin, end) => piece(token, what, begin, end));
  ipcMain.handle('forensics:done', (_e, token, what) => done(token, what));
  ipcMain.handle('forensics:save', (_e, token, name) => save(token, name));
  ipcMain.handle('forensics:close', (_e, token) => close(token));
  ipcMain.handle('forensics:drop', (_e, paths) => openDropped(paths));
  ipcMain.handle('forensics:open', () => openDialog());
  ipcMain.handle('forensics:copy', (_e, text) => copy(text));
  ipcMain.handle('forensics:timings', (_e, times) => timings(times));
  ipcMain.handle('forensics:took', (_e, what, ms, count) => took(what, ms, count));
}

module.exports = { registerForensicsIpc };
