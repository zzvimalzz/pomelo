// SPDX-License-Identifier: AGPL-3.0-or-later
// The messages of the player's page: what is pressed in it, and where it is pulled.
const { fromWindow } = require('#shared/electron/ipc');

const KEYS = ['play', 'previous', 'next'];

function registerPlayerIpc(player) {
  const ipcMain = fromWindow((sender) => sender === player.win?.webContents);
  ipcMain.on('player:ready', () => player.onReady());
  ipcMain.on('player:open', () => player.open());
  ipcMain.on('player:fold', () => player.fold());
  ipcMain.on('player:hold', () => player.hold());
  ipcMain.on('player:move', () => player.move());
  ipcMain.on('player:let-go', () => player.letGo());
  ipcMain.on('player:landed', () => player.land());
  ipcMain.on('player:listen', (_e, on) => player.tell('loud', on === true ? 'on' : 'off'));
  ipcMain.on('player:press', (_e, key) => { if (KEYS.includes(key)) player.tell(key); });
  ipcMain.on('player:seek', (_e, at) => { if (Number.isFinite(at) && at >= 0) player.tell('seek', Math.round(at)); });
  ipcMain.on('player:volume', (_e, volume) => { if (Number.isFinite(volume) && volume >= 0 && volume <= 1) player.tell('volume', Math.round(volume * 100)); });
}

module.exports = { registerPlayerIpc };
