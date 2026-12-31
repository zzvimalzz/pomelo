// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('toast', {
  onView: (cb) => ipcRenderer.on('toast:view', (_e, view) => cb(view)),
  reveal: (id) => ipcRenderer.send('toast:reveal', id),
  remove: (id) => ipcRenderer.send('toast:remove', id),
  cancel: (id) => ipcRenderer.send('toast:cancel', id),
  click: (id) => ipcRenderer.send('toast:click', id),
  size: (width, height) => ipcRenderer.send('toast:size', width, height),
  ready: () => ipcRenderer.send('toast:ready'),
});
