// SPDX-License-Identifier: AGPL-3.0-or-later
// The workspace page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only the workspace
// window may ask: a handler refuses any other sender.
const { fromWindow } = require('#shared/electron/ipc');

function registerWorkspaceIpc({ timings, tabMoved, documents, state, closeDocument, openDropped, putRevision, apply, properties, chooseSources, dropSources, unlockSource, extract, split, splitPlan, details, rename, showInFolder, engine, installEngine, undo, redo, save, saveAs, convertTargets, convert, reload, closeWindow, setUnsaved, setFocus, setDock, setView, recentColours, signatures, saveSignature, forgetSignature, orderSignatures, defaultSignature, checkLink, openLink, copyLink, copyLinks, isWorkspace }) {
  const ipcMain = fromWindow(isWorkspace);
  // The store refuses with a sentence a person can read, which the page shows as it is.
  const sentence = (run) => { try { return run(); } catch (e) { return { error: e.message }; } };
  ipcMain.handle('pdfws:state', () => state());
  ipcMain.handle('pdfws:read', (_e, token, begin, end) => documents.read(token, begin, end));
  ipcMain.handle('pdfws:unlock', (_e, token, password) => { documents.unlock(token, password); });
  ipcMain.handle('pdfws:close', (_e, token) => { closeDocument(token); });
  ipcMain.handle('pdfws:put-revision', (_e, token, bytes) => putRevision(token, bytes));
  ipcMain.handle('pdfws:apply', (_e, token, ops, accept) => apply(token, ops, accept));
  ipcMain.handle('pdfws:choose-sources', () => chooseSources());
  ipcMain.handle('pdfws:drop-sources', (_e, paths) => dropSources(paths));
  ipcMain.handle('pdfws:unlock-source', (_e, id, password) => unlockSource(id, password));
  ipcMain.handle('pdfws:extract', (_e, token, pages) => extract(token, pages));
  ipcMain.handle('pdfws:split', (_e, token, request, total) => split(token, request, total));
  ipcMain.handle('pdfws:split-plan', (_e, request, total) => splitPlan(request, total));
  ipcMain.handle('pdfws:properties', (_e, token) => properties(token));
  ipcMain.handle('pdfws:details', (_e, token) => details(token));
  ipcMain.handle('pdfws:rename', (_e, token, name) => rename(token, name));
  ipcMain.handle('pdfws:show', (_e, token) => { showInFolder(token); });
  ipcMain.handle('pdfws:engine', () => engine());
  ipcMain.handle('pdfws:install-engine', (_e, key) => installEngine(key));
  ipcMain.handle('pdfws:undo', (_e, token) => undo(token));
  ipcMain.handle('pdfws:redo', (_e, token) => redo(token));
  ipcMain.handle('pdfws:save', (_e, token) => save(token));
  ipcMain.handle('pdfws:save-as', (_e, token, openCopy) => saveAs(token, openCopy === true));
  ipcMain.handle('pdfws:convert-targets', (_e, token) => convertTargets(token));
  ipcMain.handle('pdfws:convert', (_e, token, to) => { convert(token, to); });
  ipcMain.handle('pdfws:reload', (_e, token) => reload(token));
  ipcMain.handle('pdfws:close-window', () => { closeWindow(); });
  ipcMain.handle('pdfws:unsaved', (_e, on) => { setUnsaved(on); });
  ipcMain.handle('pdfws:drop', (_e, paths) => { openDropped(paths); });
  ipcMain.handle('pdfws:dock', (_e, side) => { setDock(side); });
  ipcMain.handle('pdfws:view', (_e, patch) => { setView(patch); });
  ipcMain.handle('pdfws:recent-colours', (_e, colour) => recentColours(colour));
  ipcMain.handle('pdfws:focus', (_e, on) => { setFocus(on === true); });
  ipcMain.handle('pdfws:signatures', () => signatures());
  ipcMain.handle('pdfws:save-signature', (_e, record) => sentence(() => saveSignature(record)));
  ipcMain.handle('pdfws:forget-signature', (_e, id) => sentence(() => forgetSignature(id)));
  ipcMain.handle('pdfws:order-signatures', (_e, ids) => sentence(() => orderSignatures(ids)));
  ipcMain.handle('pdfws:default-signature', (_e, id) => sentence(() => defaultSignature(id)));
  ipcMain.handle('pdfws:check-link', (_e, url) => checkLink(url));
  ipcMain.handle('pdfws:open-link', (_e, url) => { openLink(url); });
  ipcMain.handle('pdfws:copy-link', (_e, url) => { copyLink(url); });
  ipcMain.handle('pdfws:copy-links', (_e, urls) => copyLinks(urls));
  ipcMain.handle('pdfws:timings', (_e, times) => { timings(times); });
  ipcMain.handle('pdfws:tab-moved', (_e, ...numbers) => { tabMoved(...numbers); });
}

module.exports = { registerWorkspaceIpc };
