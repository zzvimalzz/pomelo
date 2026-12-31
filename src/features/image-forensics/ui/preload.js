// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('forensicsApi', {
  state: () => ipcRenderer.invoke('forensics:state'),
  file: (token) => ipcRenderer.invoke('forensics:file', token),
  details: (token) => ipcRenderer.invoke('forensics:details', token),
  carried: (token) => ipcRenderer.invoke('forensics:carried', token),
  pixels: (token, exact, page, most) => ipcRenderer.invoke('forensics:pixels', token, exact, page, most),
  video: (token) => ipcRenderer.invoke('forensics:video', token),
  found: (token, what) => ipcRenderer.invoke('forensics:found', token, what),
  piece: (token, what, begin, end) => ipcRenderer.invoke('forensics:piece', token, what, begin, end),
  done: (token, what) => ipcRenderer.invoke('forensics:done', token, what),
  codes: (token, lowBits) => ipcRenderer.invoke('forensics:codes', token, lowBits),
  stopCodes: (token) => ipcRenderer.invoke('forensics:codes-stop', token),
  save: (token, what) => ipcRenderer.invoke('forensics:save', token, what),
  identify: (bytes) => ipcRenderer.invoke('forensics:identify', bytes),
  pour: (token, purpose, what) => ipcRenderer.invoke('forensics:pour', token, purpose, what),
  pourPiece: (id, bytes) => ipcRenderer.invoke('forensics:pour-piece', id, bytes),
  pourEnd: (id, whole, stopped) => ipcRenderer.invoke('forensics:pour-end', id, whole, stopped),
  close: (token) => ipcRenderer.invoke('forensics:close', token),
  openDialog: () => ipcRenderer.invoke('forensics:open'),
  copy: (text) => ipcRenderer.invoke('forensics:copy', text),
  tool: (name) => ipcRenderer.invoke('forensics:tool', name),
  timings: (times) => ipcRenderer.invoke('forensics:timings', times),
  took: (what, ms, count) => ipcRenderer.invoke('forensics:took', what, ms, count),
  onOpened: (cb) => ipcRenderer.on('forensics:opened', (_e, pictures) => cb(pictures)),
});

// A drop is read here and sent on, so the page never sees a path. A drop made up by a script has no file behind it.
const carriesFiles = (e) => e.isTrusted && e.dataTransfer.types.includes('Files');
document.addEventListener('dragover', (e) => { if (carriesFiles(e)) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  ipcRenderer.invoke('forensics:drop', [...e.dataTransfer.files].map((file) => webUtils.getPathForFile(file)).filter(Boolean));
});
