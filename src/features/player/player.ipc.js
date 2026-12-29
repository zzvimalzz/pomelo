// SPDX-License-Identifier: AGPL-3.0-or-later
// The messages of the player's page: what is pressed in it, and where it is pulled.
const { fromWindow } = require('#shared/electron/ipc');

const KEYS = ['play', 'previous', 'next', 'shuffle', 'repeat'];

function registerPlayerIpc(player) {
  const ipcMain = fromWindow((sender) => sender === player.win?.webContents);
  ipcMain.on('player:ready', () => player.onReady());
  ipcMain.on('player:open', () => player.open());
  ipcMain.on('player:fold', () => player.fold());
  ipcMain.on('player:hold', () => player.hold());
  ipcMain.on('player:move', () => player.move());
  ipcMain.on('player:let-go', () => player.letGo());
  ipcMain.on('player:landed', () => player.land());
  ipcMain.on('player:listen', (_e, on) => player.listen(on === true));
  ipcMain.on('player:pick', (_e, id) => player.playing.pick(id));
  ipcMain.on('player:press', (_e, key) => { if (KEYS.includes(key)) player.ask(key); });
  ipcMain.on('player:mute', (_e, on) => player.ask('mute', on === true ? 1 : 0));
  ipcMain.on('player:seek', (_e, at) => { if (Number.isFinite(at) && at >= 0) player.ask('seek', Math.round(at)); });
  ipcMain.on('player:volume', (_e, volume) => { if (Number.isFinite(volume) && volume >= 0 && volume <= 1) player.ask('volume', Math.round(volume * 100)); });
}

module.exports = { registerPlayerIpc };
