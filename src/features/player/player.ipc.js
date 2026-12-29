// SPDX-License-Identifier: AGPL-3.0-or-later
// The messages of the player's two pages: what is pressed in it, and how it is carried.
const { fromWindow } = require('#shared/electron/ipc');

const KEYS = ['play', 'previous', 'next', 'shuffle', 'repeat'];
const areAll = (list, length, is) => Array.isArray(list) && list.length === length && list.every(is);

function registerPlayerIpc(player) {
  const ipcMain = fromWindow((sender) => sender === player.win?.webContents);
  ipcMain.on('player:ready', () => player.onReady());
  ipcMain.on('player:drawn', () => player.drawn());
  ipcMain.on('player:sleep', (_e, shape, colours) => { if (areAll(shape, 4, (one) => Number.isInteger(one) && one >= 0 && one < 100) && areAll(colours, 12, (one) => /^[0-9a-f]{6}$/.test(one))) player.sleep(shape, colours); });
  ipcMain.on('player:open', () => player.open());
  ipcMain.on('player:fold', () => player.fold());
  ipcMain.on('player:near', (_e, on) => player.carry.near(on === true));
  ipcMain.on('player:hold', (_e, shape) => { if (areAll(shape, 4, (one) => Number.isFinite(one) && one >= 0 && one < 300)) player.hold(shape); });
  ipcMain.on('player:move', () => player.move());
  ipcMain.on('player:let-go', () => player.letGo());
  ipcMain.on('player:listen', (_e, on) => player.listen(on === true));
  ipcMain.on('player:pick', (_e, id) => player.playing.pick(id));
  ipcMain.on('player:press', (_e, key) => { if (KEYS.includes(key)) player.ask(key); });
  ipcMain.on('player:mute', (_e, on) => player.ask('mute', on === true ? 1 : 0));
  ipcMain.on('player:seek', (_e, at) => { if (Number.isFinite(at) && at >= 0) player.ask('seek', Math.round(at)); });
  ipcMain.on('player:volume', (_e, volume) => { if (Number.isFinite(volume) && volume >= 0 && volume <= 1) player.ask('volume', Math.round(volume * 100)); });
}

function registerCarryIpc(carry) {
  const ipcMain = fromWindow((sender) => sender === carry.win?.webContents);
  ipcMain.on('carry:ready', () => carry.begun());
  ipcMain.on('carry:shown', () => carry.onShown());
  ipcMain.on('carry:left', () => carry.left());
  ipcMain.on('carry:landed', () => carry.landed());
}

module.exports = { registerPlayerIpc, registerCarryIpc };
