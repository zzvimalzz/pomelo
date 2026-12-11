// SPDX-License-Identifier: AGPL-3.0-or-later
// The workspace page's messages to the main process. The preload (ui/preload.js) sends the same channel names. Only the workspace
// window may ask: a handler refuses any other sender.
const { ipcMain } = require('electron');

// documents: the open documents (documents.js). state(): what the page starts from. closeDocument(token): close a tab's file, and the
// window with the last one. openDropped(paths): open the PDFs among the paths of a drop. setFocus(on): enter or leave full screen.
// putRevision(token, bytes), apply(token, ops, accept), undo(token), redo(token), save(token), saveAs(token), reload(token): the document's revisions (index.js).
// convertTargets(token): the formats the document's file can be converted to. convert(token, to): start converting its file to one of them.
// chooseSources(): ask for PDFs, pictures and documents and resolve their paths, which the preload keeps. dropSources(paths): answer what the
// page needs to name those files, chosen or dropped on the page. unlockSource(id, password): does the password open the PDF to insert. extract(token, pages): save those pages as a new file.
// split(token, request, total): save the document's pages as several files. splitPlan(request, total): the first and last page of each file that would make.
// properties(token): what the PDF engine reports about the document. details(token): its folder and when it was changed. rename(token, name): give the
// file another name. showInFolder(token): show it in Explorer. engine(): is the PDF engine installed. installEngine(key): install the PDF engine ('pdf') or
// LibreOffice ('soffice') and resolve { ok, message }.
// signatures(): the signatures kept, as { signatures: [{ id, name, png, kind, text, face }], default }. saveSignature(record): keep one, or replace the one with that
// id. forgetSignature(id), orderSignatures(ids), defaultSignature(id): let one go, put them in another order, make one the default. Each answers the new state, or { error } with the sentence when it is refused.
// setUnsaved(on): the page holds changes that are not a revision yet (marks and field values), so closing the window must ask first. closeWindow(): close the window now that the page has dealt with unsaved changes. setDock(side): keep the dock's place. setView(patch): keep the valid fields of the view (view.js). checkLink(url): the address a link may open, or null. openLink(url): open it. copyLink(url): put
// it on the clipboard. copyLinks(urls): put the ones that may be opened on it, one to a line, and answer how many. timings(times): log when the page
// reached each step of opening. isWorkspace(sender): is this the workspace window's page.
function registerWorkspaceIpc({ timings, documents, state, closeDocument, openDropped, putRevision, apply, properties, chooseSources, dropSources, unlockSource, extract, split, splitPlan, details, rename, showInFolder, engine, installEngine, undo, redo, save, saveAs, convertTargets, convert, reload, closeWindow, setUnsaved, setFocus, setDock, setView, signatures, saveSignature, forgetSignature, orderSignatures, defaultSignature, checkLink, openLink, copyLink, copyLinks, isWorkspace }) {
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
}

module.exports = { registerWorkspaceIpc };
