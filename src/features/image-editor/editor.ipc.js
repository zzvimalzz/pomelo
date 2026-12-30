// SPDX-License-Identifier: AGPL-3.0-or-later
// The editor page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only the editor window
// may ask: a handler refuses any other sender.
const { fromWindow } = require('#shared/electron/ipc');

// images: the open pictures (images.js). state(): what the page starts from. closeImage(token): close a tab's picture, and the
// window with the last one. openDropped(paths): open the pictures among the paths of a drop. addImages(): ask for pictures to add
// as layers and decode them. collage: choosing pictures for one with choose(count) or drop(paths, count), count being how many it
// has, reading the part of each that it needs with read(token, part), and a tab for it with create() (index.js). showInFolder(token): show the file in Explorer.
// reader: reading a picture's text, copying it and opening an address in it (read-text.js). installFor(purpose): install the engine for 'text' or 'cutOut'.
// cutter: finding the subject of a picture, and stopping that (cut-out.js).
// details: the details of a picture and the places to choose from (details.js). setView(patch): keep the valid fields of the view
// (view.js). recentColours(colour): the colours chosen lately, with this one added. setFullScreen(on): enter or leave full screen. save(token, options): write the picture the page rendered and sent with
// images.receive (save.js). setDirty(token, dirty): whether the page has changes to save. closeWindow(): close the window now that the page
// has dealt with unsaved changes. timings(times): log when the page reached each step of opening. took(what, ms, count, slowest): log how
// long something in the page took (TOOK in index.js).
// isEditor(sender): is this the editor window's page.
function registerEditorIpc({ images, state, closeImage, openDropped, addImages, collage, showInFolder, reader, cutter, installFor, details, setView, recentColours, setFullScreen, save, setDirty, closeWindow, timings, took, isEditor }) {
  const ipcMain = fromWindow(isEditor);
  ipcMain.handle('imged:state', () => state());
  ipcMain.handle('imged:pixels', (_e, token, begin, end) => images.pixels(token, begin, end));
  ipcMain.handle('imged:pixels-done', (_e, token) => { images.pixelsDone(token); });
  ipcMain.handle('imged:close', (_e, token) => { closeImage(token); });
  ipcMain.handle('imged:drop', (_e, paths) => { openDropped(paths); });
  ipcMain.handle('imged:add-images', () => addImages());
  ipcMain.handle('imged:collage-choose', (_e, count) => collage.choose(count));
  ipcMain.handle('imged:collage-drop', (_e, paths, count) => collage.drop(paths, count));
  ipcMain.handle('imged:collage-read', (_e, token, part) => collage.read(token, part));
  ipcMain.handle('imged:collage-create', () => collage.create());
  ipcMain.handle('imged:show', (_e, token) => { showInFolder(token); });
  ipcMain.handle('imged:read-text', (_e, token, jpg) => reader.read(token, jpg));
  ipcMain.handle('imged:copy-text', (_e, text) => { reader.copy(text); });
  ipcMain.handle('imged:open-link', (_e, url) => { reader.open(url); });
  ipcMain.handle('imged:install-engine', (_e, purpose) => installFor(purpose));
  ipcMain.handle('imged:cut-out', (_e, token, jpg) => cutter.find(token, jpg));
  ipcMain.handle('imged:stop-cut-out', (_e, token) => { cutter.stop(token); });
  ipcMain.handle('imged:details', (_e, token) => details.read(token));
  ipcMain.handle('imged:places', (_e, text) => details.places(text));
  ipcMain.handle('imged:view', (_e, patch) => { setView(patch); });
  ipcMain.handle('imged:recent-colours', (_e, colour) => recentColours(colour));
  ipcMain.handle('imged:full-screen', (_e, on) => { setFullScreen(on === true); });
  ipcMain.handle('imged:save-pixels', (_e, token, total, begin, piece) => { images.receive(token, total, begin, piece); });
  ipcMain.handle('imged:save', (_e, token, options) => save(token, options));
  ipcMain.handle('imged:dirty', (_e, token, dirty) => { setDirty(token, dirty); });
  ipcMain.handle('imged:close-window', () => { closeWindow(); });
  ipcMain.handle('imged:timings', (_e, times) => { timings(times); });
  ipcMain.handle('imged:took', (_e, what, ...numbers) => { took(what, numbers); });
}

module.exports = { registerEditorIpc };
