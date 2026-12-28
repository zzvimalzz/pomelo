// SPDX-License-Identifier: AGPL-3.0-or-later
// The Forensic page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only that window may ask.
const { fromWindow } = require('#shared/electron/ipc');

// Everything here is a function of index.js. state(): the open pictures. file(token), details(token), carried(token),
// pixels(token, exact, page, most), video(token): the checks, and what is played. found(token, what): something that was found, to look
// into. codes(token, lowBits), stopCodes(token): see codes.js. piece(token, what, begin, end) and done(token, what): the bytes of one of those, and that the page has them. save(token, what): ask where,
// and save something that was found. identify(bytes): what kind of file it is, and its hashes. pour(token, purpose, what), pourPiece(id, bytes) and
// pourEnd(id, whole, stopped): a file that the page opened, one piece at a time.
// tool(name): the bytes of a program that the page runs. close(token), openDropped(paths), openDialog(), copy(text). timings(times) and took(what, ms, count) are for the log. isForensics(sender):
// is this the window's page.
function registerForensicsIpc({ state, file, details, carried, pixels, video, found, codes, stopCodes, piece, done, save, identify, pour, pourPiece, pourEnd, tool, close, openDropped, openDialog, copy, timings, took, isForensics }) {
  const ipcMain = fromWindow(isForensics);
  ipcMain.handle('forensics:state', () => state());
  ipcMain.handle('forensics:file', (_e, token) => file(token));
  ipcMain.handle('forensics:details', (_e, token) => details(token));
  ipcMain.handle('forensics:carried', (_e, token) => carried(token));
  ipcMain.handle('forensics:pixels', (_e, token, exact, page, most) => pixels(token, exact === true, page, most));
  ipcMain.handle('forensics:video', (_e, token) => video(token));
  ipcMain.handle('forensics:found', (_e, token, what) => found(token, what));
  ipcMain.handle('forensics:codes', (_e, token, lowBits) => codes(token, lowBits === true));
  ipcMain.handle('forensics:codes-stop', (_e, token) => stopCodes(token));
  ipcMain.handle('forensics:piece', (_e, token, what, begin, end) => piece(token, what, begin, end));
  ipcMain.handle('forensics:done', (_e, token, what) => done(token, what));
  ipcMain.handle('forensics:save', (_e, token, what) => save(token, what));
  ipcMain.handle('forensics:identify', (_e, bytes) => identify(bytes));
  ipcMain.handle('forensics:pour', (_e, token, purpose, what) => pour(token, purpose, what));
  ipcMain.handle('forensics:pour-piece', (_e, id, bytes) => pourPiece(id, bytes));
  ipcMain.handle('forensics:pour-end', (_e, id, whole, stopped) => pourEnd(id, whole, stopped));
  ipcMain.handle('forensics:tool', (_e, name) => tool(name));
  ipcMain.handle('forensics:close', (_e, token) => close(token));
  ipcMain.handle('forensics:drop', (_e, paths) => openDropped(paths));
  ipcMain.handle('forensics:open', () => openDialog());
  ipcMain.handle('forensics:copy', (_e, text) => copy(text));
  ipcMain.handle('forensics:timings', (_e, times) => timings(times));
  ipcMain.handle('forensics:took', (_e, what, ms, count) => took(what, ms, count));
}

module.exports = { registerForensicsIpc };
