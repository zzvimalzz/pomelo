// SPDX-License-Identifier: AGPL-3.0-or-later
// The workspace page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only the workspace
// window may ask: a handler refuses any other sender.
const { ipcMain } = require('electron');

function registerWorkspaceIpc({ timings, tabMoved, documents, state, closeDocument, openDropped, putRevision, apply, properties, chooseSources, dropSources, unlockSource, extract, split, splitPlan, details, rename, showInFolder, engine, installEngine, undo, redo, save, saveAs, convertTargets, convert, reload, closeWindow, setUnsaved, setFocus, setDock, setView, recentColours, signatures, saveSignature, forgetSignature, orderSignatures, defaultSignature, checkLink, openLink, copyLink, copyLinks, isWorkspace }) {
  const guard = (e) => { if (!isWorkspace(e.sender)) throw new Error('not the workspace window'); };
  // The store refuses with a sentence a person can read, which the page shows as it is.
  const sentence = (run) => { try { return run(); } catch (e) { return { error: e.message }; } };
  ipcMain.handle('pdfws:state', (e) => { guard(e); return state(); });
  ipcMain.handle('pdfws:read', (e, token, begin, end) => { guard(e); return documents.read(token, begin, end); });
  ipcMain.handle('pdfws:unlock', (e, token, password) => { guard(e); documents.unlock(token, password); });
  ipcMain.handle('pdfws:close', (e, token) => { guard(e); closeDocument(token); });
  ipcMain.handle('pdfws:put-revision', (e, token, bytes) => { guard(e); return putRevision(token, bytes); });
  ipcMain.handle('pdfws:apply', (e, token, ops, accept) => { guard(e); return apply(token, ops, accept); });
  ipcMain.handle('pdfws:choose-sources', (e) => { guard(e); return chooseSources(); });
  ipcMain.handle('pdfws:drop-sources', (e, paths) => { guard(e); return dropSources(paths); });
  ipcMain.handle('pdfws:unlock-source', (e, id, password) => { guard(e); return unlockSource(id, password); });
  ipcMain.handle('pdfws:extract', (e, token, pages) => { guard(e); return extract(token, pages); });
  ipcMain.handle('pdfws:split', (e, token, request, total) => { guard(e); return split(token, request, total); });
  ipcMain.handle('pdfws:split-plan', (e, request, total) => { guard(e); return splitPlan(request, total); });
  ipcMain.handle('pdfws:properties', (e, token) => { guard(e); return properties(token); });
  ipcMain.handle('pdfws:details', (e, token) => { guard(e); return details(token); });
  ipcMain.handle('pdfws:rename', (e, token, name) => { guard(e); return rename(token, name); });
  ipcMain.handle('pdfws:show', (e, token) => { guard(e); showInFolder(token); });
  ipcMain.handle('pdfws:engine', (e) => { guard(e); return engine(); });
  ipcMain.handle('pdfws:install-engine', (e, key) => { guard(e); return installEngine(key); });
  ipcMain.handle('pdfws:undo', (e, token) => { guard(e); return undo(token); });
  ipcMain.handle('pdfws:redo', (e, token) => { guard(e); return redo(token); });
  ipcMain.handle('pdfws:save', (e, token) => { guard(e); return save(token); });
  ipcMain.handle('pdfws:save-as', (e, token, openCopy) => { guard(e); return saveAs(token, openCopy === true); });
  ipcMain.handle('pdfws:convert-targets', (e, token) => { guard(e); return convertTargets(token); });
  ipcMain.handle('pdfws:convert', (e, token, to) => { guard(e); convert(token, to); });
  ipcMain.handle('pdfws:reload', (e, token) => { guard(e); return reload(token); });
  ipcMain.handle('pdfws:close-window', (e) => { guard(e); closeWindow(); });
  ipcMain.handle('pdfws:unsaved', (e, on) => { guard(e); setUnsaved(on); });
  ipcMain.handle('pdfws:drop', (e, paths) => { guard(e); openDropped(paths); });
  ipcMain.handle('pdfws:dock', (e, side) => { guard(e); setDock(side); });
  ipcMain.handle('pdfws:view', (e, patch) => { guard(e); setView(patch); });
  ipcMain.handle('pdfws:recent-colours', (e, colour) => { guard(e); return recentColours(colour); });
  ipcMain.handle('pdfws:focus', (e, on) => { guard(e); setFocus(on === true); });
  ipcMain.handle('pdfws:signatures', (e) => { guard(e); return signatures(); });
  ipcMain.handle('pdfws:save-signature', (e, record) => { guard(e); return sentence(() => saveSignature(record)); });
  ipcMain.handle('pdfws:forget-signature', (e, id) => { guard(e); return sentence(() => forgetSignature(id)); });
  ipcMain.handle('pdfws:order-signatures', (e, ids) => { guard(e); return sentence(() => orderSignatures(ids)); });
  ipcMain.handle('pdfws:default-signature', (e, id) => { guard(e); return sentence(() => defaultSignature(id)); });
  ipcMain.handle('pdfws:check-link', (e, url) => { guard(e); return checkLink(url); });
  ipcMain.handle('pdfws:open-link', (e, url) => { guard(e); openLink(url); });
  ipcMain.handle('pdfws:copy-link', (e, url) => { guard(e); copyLink(url); });
  ipcMain.handle('pdfws:copy-links', (e, urls) => { guard(e); return copyLinks(urls); });
  ipcMain.handle('pdfws:timings', (e, times) => { guard(e); timings(times); });
  ipcMain.handle('pdfws:tab-moved', (e, ...numbers) => { guard(e); tabMoved(...numbers); });
}

module.exports = { registerWorkspaceIpc };
