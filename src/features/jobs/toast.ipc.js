// SPDX-License-Identifier: AGPL-3.0-or-later
// The toast page's messages to the main process. The preload (ui/preload.js) sends the same channel names.
const { fromWindow } = require('#shared/electron/ipc');

// onReady(): the page has loaded. onRemove(id): a card finished fading out. onCancel(id): the X in a progress ring was pressed.
// onClick(id): a card that is a button was clicked. onReveal(id): a finished card was clicked, to show its file. onSize: how much room the cards take.
// allowed(sender): the message came from the toast window.
function registerToastIpc({ onReady, onReveal, onRemove, onCancel, onClick, onSize, allowed }) {
  const ipcMain = fromWindow(allowed);
  ipcMain.on('toast:ready', onReady);
  ipcMain.on('toast:reveal', (_e, id) => onReveal(id));
  ipcMain.on('toast:remove', (_e, id) => onRemove(id));
  ipcMain.on('toast:cancel', (_e, id) => onCancel(id));
  ipcMain.on('toast:click', (_e, id) => onClick(id));
  ipcMain.on('toast:size', (_e, ...size) => { if (size.length === 2 && size.every((one) => Number.isInteger(one) && one > 0 && one < 1000)) onSize(...size); });
}

module.exports = { registerToastIpc };
