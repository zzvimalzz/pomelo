// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('stack', {
  onView: (cb) => ipcRenderer.on('stack:view', (_e, value) => cb(value)),
  onGlass: (cb) => ipcRenderer.on('stack:glass', (_e, value) => cb(value)),
  pathFor: (file) => webUtils.getPathForFile(file),
  ready: () => ipcRenderer.send('stack:ready'),
  add: (paths) => ipcRenderer.send('stack:add', paths),
  addPicture: (bytes) => ipcRenderer.send('stack:add-picture', bytes),
  open: () => ipcRenderer.send('stack:open'),
  fold: () => ipcRenderer.send('stack:fold'),
  pin: () => ipcRenderer.send('stack:pin'),
  hold: () => ipcRenderer.send('stack:hold'),
  move: () => ipcRenderer.send('stack:move'),
  letGo: () => ipcRenderer.send('stack:let-go'),
  clear: () => ipcRenderer.send('stack:clear'),
  remove: (id) => ipcRenderer.send('stack:remove', id),
  press: (id) => ipcRenderer.send('stack:press', id),
  look: (id) => ipcRenderer.send('stack:look', id),
  drag: (ids) => ipcRenderer.invoke('stack:drag', ids),
  picture: (id) => ipcRenderer.invoke('stack:picture', id),
});

contextBridge.exposeInMainWorld('look', {
  onItem: (cb) => ipcRenderer.on('look:item', (_e, value) => cb(value)),
  ready: () => ipcRenderer.send('look:ready'),
  step: (by) => ipcRenderer.send('look:step', by),
  act: () => ipcRenderer.send('look:act'),
  close: () => ipcRenderer.send('look:close'),
  picture: (id) => ipcRenderer.invoke('look:picture', id),
  text: (id) => ipcRenderer.invoke('look:text', id),
  read: (id, begin, end) => ipcRenderer.invoke('look:read', id, begin, end),
});

contextBridge.exposeInMainWorld('putAway', { onNear: (cb) => ipcRenderer.on('put-away:near', (_e, value) => cb(value)) });
