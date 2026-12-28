// SPDX-License-Identifier: AGPL-3.0-or-later
// The messages of the stack's two pages. They name a file by its number; a path comes in only with a drop or a paste.
const { fromWindow } = require('#shared/electron/ipc');

const isId = (id) => Number.isInteger(id) && id > 0;

function registerStackIpc({ stack, pile, look, add, addPicture }) {
  const ipcMain = fromWindow((sender) => !!pile.win && sender === pile.win.webContents);
  ipcMain.on('stack:ready', () => pile.onReady());
  ipcMain.on('stack:add', (_e, paths) => { if (Array.isArray(paths)) add(paths); });
  ipcMain.on('stack:add-picture', (_e, bytes) => addPicture(bytes));
  ipcMain.on('stack:open', () => pile.open());
  ipcMain.on('stack:fold', () => pile.fold());
  ipcMain.on('stack:pin', () => pile.pin());
  ipcMain.on('stack:hold', () => pile.hold());
  ipcMain.on('stack:move', () => pile.move());
  ipcMain.on('stack:let-go', () => pile.letGo());
  ipcMain.on('stack:clear', () => pile.empty());
  ipcMain.on('stack:remove', (_e, id) => { if (isId(id)) stack.remove(id); });
  ipcMain.on('stack:press', (_e, id) => { if (isId(id)) pile.press(id); });
  ipcMain.on('stack:look', (_e, id) => { if (isId(id)) look(id); });
  ipcMain.handle('stack:drag', (_e, ids) => { if (Array.isArray(ids)) pile.drag(ids.filter(isId)); });
  ipcMain.handle('stack:picture', (_e, id) => (isId(id) ? pile.picture(id) : null));
}

function registerLookIpc(look) {
  const ipcMain = fromWindow((sender) => !!look.win && sender === look.win.webContents);
  ipcMain.on('look:ready', () => look.onReady());
  ipcMain.on('look:step', (_e, by) => { if (by === 1 || by === -1) look.step(by); });
  ipcMain.on('look:act', () => look.act());
  ipcMain.on('look:close', () => look.leave());
  ipcMain.handle('look:picture', (_e, id) => (isId(id) ? look.picture(id) : null));
  ipcMain.handle('look:text', (_e, id) => (isId(id) ? look.text(id) : null));
  ipcMain.handle('look:read', (_e, id, begin, end) => (isId(id) ? look.read(id, begin, end) : null));
}

module.exports = { registerStackIpc, registerLookIpc };
