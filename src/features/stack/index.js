// SPDX-License-Identifier: AGPL-3.0-or-later
// The stack: files from anywhere, floating above every window until they are dragged out.
const { Stack } = require('./stack');
const { StackWindow } = require('./stack.window');
const { LookWindow } = require('./look.window');
const { registerStackIpc, registerLookIpc } = require('./stack.ipc');

function createStack({ openWindow, file, dir, temp, uniquePath, getSaved, getLook, save, glass, layOnDesktop, icon, kindOf, coverOf, canEdit, open, notify, log }) {
  const stack = new Stack({ file, dir, temp, uniquePath });
  const pile = new StackWindow({ stack, openWindow, getSaved, getLook, save, glass, layOnDesktop, icon, kindOf, coverOf, isLooking: () => !!look.win });
  const look = new LookWindow({ stack, pile, kindOf, canEdit, open });
  stack.on('full', () => notify({ title: 'The stack is full', detail: 'Take something off first.' }));
  const landing = (work) => work.then(() => pile.landed()).catch((e) => log('not put on the stack:', e.code ?? e.message));
  const add = (paths) => landing(stack.add(paths));
  const addPicture = (bytes, name) => landing(stack.addPicture(bytes, name));
  registerLookIpc(look);
  registerStackIpc({ stack, pile, look: (id) => look.show(id), add, addPicture: (bytes) => addPicture(bytes) });
  if (getSaved().shown && stack.items.length) pile.show();
  return {
    add,
    addPicture,
    toggle: () => pile.toggle(),
    restyle: () => pile.restyle(),
    isShown: () => pile.shown,
    carried: () => pile.carried,
    isInside: (file) => stack.isInside(file),
    setGlass: (glass) => pile.setGlass(glass),
  };
}

module.exports = { createStack };
