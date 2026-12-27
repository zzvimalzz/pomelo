// SPDX-License-Identifier: AGPL-3.0-or-later
// The editor page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only the editor window
// may ask: a handler refuses any other sender.
const { ipcMain } = require('electron');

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
  const guard = (e) => { if (!isEditor(e.sender)) throw new Error('not the editor window'); };
  ipcMain.handle('imged:state', (e) => { guard(e); return state(); });
  ipcMain.handle('imged:pixels', (e, token, begin, end) => { guard(e); return images.pixels(token, begin, end); });
  ipcMain.handle('imged:pixels-done', (e, token) => { guard(e); images.pixelsDone(token); });
  ipcMain.handle('imged:close', (e, token) => { guard(e); closeImage(token); });
  ipcMain.handle('imged:drop', (e, paths) => { guard(e); openDropped(paths); });
  ipcMain.handle('imged:add-images', (e) => { guard(e); return addImages(); });
  ipcMain.handle('imged:collage-choose', (e, count) => { guard(e); return collage.choose(count); });
  ipcMain.handle('imged:collage-drop', (e, paths, count) => { guard(e); return collage.drop(paths, count); });
  ipcMain.handle('imged:collage-read', (e, token, part) => { guard(e); return collage.read(token, part); });
  ipcMain.handle('imged:collage-create', (e) => { guard(e); return collage.create(); });
  ipcMain.handle('imged:show', (e, token) => { guard(e); showInFolder(token); });
  ipcMain.handle('imged:read-text', (e, token, jpg) => { guard(e); return reader.read(token, jpg); });
  ipcMain.handle('imged:copy-text', (e, text) => { guard(e); reader.copy(text); });
  ipcMain.handle('imged:open-link', (e, url) => { guard(e); reader.open(url); });
  ipcMain.handle('imged:install-engine', (e, purpose) => { guard(e); return installFor(purpose); });
  ipcMain.handle('imged:cut-out', (e, token, jpg) => { guard(e); return cutter.find(token, jpg); });
  ipcMain.handle('imged:stop-cut-out', (e, token) => { guard(e); cutter.stop(token); });
  ipcMain.handle('imged:details', (e, token) => { guard(e); return details.read(token); });
  ipcMain.handle('imged:places', (e, text) => { guard(e); return details.places(text); });
  ipcMain.handle('imged:view', (e, patch) => { guard(e); setView(patch); });
  ipcMain.handle('imged:recent-colours', (e, colour) => { guard(e); return recentColours(colour); });
  ipcMain.handle('imged:full-screen', (e, on) => { guard(e); setFullScreen(on === true); });
  ipcMain.handle('imged:save-pixels', (e, token, total, begin, piece) => { guard(e); images.receive(token, total, begin, piece); });
  ipcMain.handle('imged:save', (e, token, options) => { guard(e); return save(token, options); });
  ipcMain.handle('imged:dirty', (e, token, dirty) => { guard(e); setDirty(token, dirty); });
  ipcMain.handle('imged:close-window', (e) => { guard(e); closeWindow(); });
  ipcMain.handle('imged:timings', (e, times) => { guard(e); timings(times); });
  ipcMain.handle('imged:took', (e, what, ...numbers) => { guard(e); took(what, numbers); });
}

module.exports = { registerEditorIpc };
