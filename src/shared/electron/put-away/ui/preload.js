// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('putAway', { onNear: (cb) => ipcRenderer.on('put-away:near', (_e, value) => cb(value)) });
