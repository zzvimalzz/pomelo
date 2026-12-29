// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('player', {
  onView: (cb) => ipcRenderer.on('player:view', (_e, value) => cb(value)),
  onCover: (cb) => ipcRenderer.on('player:cover', (_e, value) => cb(value)),
  onLoud: (cb) => ipcRenderer.on('player:loud', (_e, value) => cb(value)),
  ready: () => ipcRenderer.send('player:ready'),
  drawn: () => ipcRenderer.send('player:drawn'),
  sleep: (shape, colours) => ipcRenderer.send('player:sleep', shape, colours),
  open: () => ipcRenderer.send('player:open'),
  fold: () => ipcRenderer.send('player:fold'),
  hold: () => ipcRenderer.send('player:hold'),
  move: () => ipcRenderer.send('player:move'),
  letGo: () => ipcRenderer.send('player:let-go'),
  listen: (on) => ipcRenderer.send('player:listen', on),
  pick: (id) => ipcRenderer.send('player:pick', id),
  mute: (on) => ipcRenderer.send('player:mute', on),
  press: (key) => ipcRenderer.send('player:press', key),
  seek: (at) => ipcRenderer.send('player:seek', at),
  volume: (volume) => ipcRenderer.send('player:volume', volume),
});
