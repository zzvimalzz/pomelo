// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('carry', {
  onTake: (cb) => ipcRenderer.on('carry:take', (_e, value) => cb(value)),
  onTo: (cb) => ipcRenderer.on('carry:to', (_e, value) => cb(value)),
  onLoud: (cb) => ipcRenderer.on('carry:loud', (_e, value) => cb(value)),
  onLand: (cb) => ipcRenderer.on('carry:land', (_e, value) => cb(value)),
  onDrop: (cb) => ipcRenderer.on('carry:drop', () => cb()),
  onLeave: (cb) => ipcRenderer.on('carry:leave', () => cb()),
  onEnter: (cb) => ipcRenderer.on('carry:enter', (_e, value) => cb(value)),
  ready: () => ipcRenderer.send('carry:ready'),
  shown: () => ipcRenderer.send('carry:shown'),
  landed: () => ipcRenderer.send('carry:landed'),
  left: () => ipcRenderer.send('carry:left'),
});
