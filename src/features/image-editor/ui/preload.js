// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const pathsOf = (files) => [...files].map((file) => webUtils.getPathForFile(file)).filter(Boolean);

contextBridge.exposeInMainWorld('editorApi', {
  state: () => ipcRenderer.invoke('imged:state'),
  pixels: (token, begin, end) => ipcRenderer.invoke('imged:pixels', token, begin, end),
  pixelsDone: (token) => ipcRenderer.invoke('imged:pixels-done', token),
  close: (token) => ipcRenderer.invoke('imged:close', token),
  addImages: () => ipcRenderer.invoke('imged:add-images'),
  chooseForCollage: (count) => ipcRenderer.invoke('imged:collage-choose', count),
  dropOnCollage: (files, count) => ipcRenderer.invoke('imged:collage-drop', pathsOf(files), count),
  readForCollage: (token, part) => ipcRenderer.invoke('imged:collage-read', token, part),
  createCollage: () => ipcRenderer.invoke('imged:collage-create'),
  showInFolder: (token) => ipcRenderer.invoke('imged:show', token),
  readText: (token, jpg) => ipcRenderer.invoke('imged:read-text', token, jpg),
  copyText: (text) => ipcRenderer.invoke('imged:copy-text', text),
  openLink: (url) => ipcRenderer.invoke('imged:open-link', url),
  installEngine: (purpose) => ipcRenderer.invoke('imged:install-engine', purpose),
  cutOut: (token, jpg) => ipcRenderer.invoke('imged:cut-out', token, jpg),
  stopCutOut: (token) => ipcRenderer.invoke('imged:stop-cut-out', token),
  details: (token) => ipcRenderer.invoke('imged:details', token),
  places: (text) => ipcRenderer.invoke('imged:places', text),
  setView: (patch) => ipcRenderer.invoke('imged:view', patch),
  recentColours: (colour) => ipcRenderer.invoke('imged:recent-colours', colour),
  fullScreen: (on) => ipcRenderer.invoke('imged:full-screen', on),
  savePixels: (token, total, begin, piece) => ipcRenderer.invoke('imged:save-pixels', token, total, begin, piece),
  save: (token, options) => ipcRenderer.invoke('imged:save', token, options),
  setDirty: (token, dirty) => ipcRenderer.invoke('imged:dirty', token, dirty),
  closeWindow: () => ipcRenderer.invoke('imged:close-window'),
  timings: (times) => ipcRenderer.invoke('imged:timings', times),
  took: (what, ms, count, slowest) => ipcRenderer.invoke('imged:took', what, ms, count, slowest),
  onInstallNote: (cb) => { const on = (_e, progress) => cb(progress); ipcRenderer.on('imged:install-note', on); return () => ipcRenderer.off('imged:install-note', on); },
  onFullScreen: (cb) => ipcRenderer.on('imged:full-screen-changed', (_e, on) => cb(on)),
  onClosing: (cb) => ipcRenderer.on('imged:closing', () => cb()),
  onOpened: (cb) => ipcRenderer.on('imged:opened', (_e, images) => cb(images)),
  onCollage: (cb) => ipcRenderer.on('imged:collage', (_e, tokens) => cb(tokens)),
});

// A drop is read here and sent on, so the page never sees a path. A drop made up by a script has no file behind it. One meant for a collage is stopped by the page
// before it gets here (collage.js), and its files come back through dropOnCollage.
const carriesFiles = (e) => e.isTrusted && e.dataTransfer.types.includes('Files');
document.addEventListener('dragover', (e) => { if (carriesFiles(e)) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  ipcRenderer.invoke('imged:drop', pathsOf(e.dataTransfer.files));
});
