// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel window's drop: files that arrive after the wheel closed start nothing.   node test/unit/gesture/wheel-window.test.js
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const until = require('../../support/until');

const screen = { getCursorScreenPoint: () => ({ x: 900, y: 500 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }), screenToDipPoint: (p) => p };
const realLoad = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? { ipcMain: { on() {}, handle() {} }, screen, BrowserWindow: class {}, app: {} } : realLoad(request, ...rest));
const { WheelWindow } = require('../../../src/features/gesture/wheel.window');
Module._load = realLoad;

(async () => {
  const dropped = [];
  const sent = [];
  const wheel = new WheelWindow({ onDrop: async (paths, targetId) => { dropped.push([paths, targetId]); return []; }, onUnlock: () => {}, onUnlockEnd: () => {} });
  wheel.win = { webContents: { send: (channel) => sent.push(channel) }, hide() {}, setFocusable() {} };

  await wheel.drop(['C:\\a.jpg'], 'compress');
  expect('a drop before any wheel was shown starts nothing', dropped.length === 0 && wheel.busy === false);

  wheel.nextPage();
  expect('a key pressed when no wheel is on show turns no page', sent.length === 0);
  wheel.shown = true;
  wheel.nextPage();
  expect('on the wheel on show it turns the page', sent.splice(0).join() === 'wheel:next-page');
  await wheel.drop(['C:\\a.jpg'], 'compress');
  expect('a drop on the wheel on show is passed on, and the wheel folds away', dropped.length === 1 && dropped[0][1] === 'compress' && wheel.shown === false && sent.join() === 'wheel:close', JSON.stringify([dropped, sent]));

  let away = 0;
  wheel.win.hide = () => { away++; };
  wheel.releaseSoon();
  expect('a mouse button reported released just after the drop does not keep its window there', await until('the window to go', () => away === 1, 2000));

  await wheel.drop(['C:\\a.jpg'], 'compress');
  expect('a drop that arrives after the wheel closed starts nothing', dropped.length === 1);

  console.log('the wheel without a file');
  let bounds = null;
  Object.assign(wheel.win, { getBounds: () => bounds, setBounds: (b) => { bounds = b; }, showInactive() { sent.push('shown'); }, focus() { sent.push('focused'); }, setAlwaysOnTop() {} });
  wheel.win.webContents.send = (channel, data) => sent.push(channel === 'wheel:key' ? `key ${data}` : channel);
  wheel.markLoaded();
  let ended = 0;
  const picked = [];
  const openTools = () => { sent.length = 0; return wheel.openDesktop({ name: 'Notes' }, [], { onPick: (id) => { picked.push(id); return []; }, onEnd: () => { ended++; } }); };
  expect('it opens without taking focus', (await openTools()) === true && sent.join() === 'wheel:open,shown' && wheel.shown);
  wheel.pressAt({ x: 900, y: 500 });
  wheel.pressKey('ArrowUp');
  expect('a click on it leaves it open, and its keys reach the page', wheel.shown && sent.at(-1) === 'key ArrowUp');
  wheel.pickTool('focus');
  expect('a click on a tool shows its new state first', picked.join() === 'focus' && sent.at(-1) === 'wheel:targets' && wheel.shown);
  await until('it folds', () => !wheel.shown);
  expect('and then it folds by itself, and says so once', ended === 1 && !wheel.desktop);
  await openTools();
  wheel.desktop.onPick = () => { folded = wheel.fold(); };
  let folded;
  wheel.win.once = (event, done) => { wheel.win.hide = () => done(event); };
  wheel.pickTool('snip');
  expect('a tool that needs the screen folds it at once, and knows when it is gone', !wheel.shown && sent.at(-1) === 'wheel:close' && await folded === 'hide' && ended === 2);
  await openTools();
  wheel.pressAt({ x: 10, y: 10 });
  expect('a click elsewhere folds it', !wheel.shown && ended === 3);
  await openTools();
  wheel.pressKey('Other');
  expect('so does any other key', !wheel.shown && ended === 4);
  await openTools();
  await wheel.openWheel({ name: 'a.pdf' }, []);
  expect('a wheel for files takes its place', ended === 5 && !wheel.desktop && wheel.shown);
  wheel.pressAt({ x: 10, y: 10 });
  wheel.pressKey('Other');
  expect('and is not folded by a click or a key', wheel.shown);
  wheel.hide();
  sent.length = 0;
  wheel.openWheel({ name: 'a.pdf' }, []);
  expect('a wheel whose page is there opens without waiting for a promise, because none settles while Pomelo itself drags', wheel.shown && sent.join() === 'wheel:open,shown');
  wheel.hide();
  sent.length = 0;
  wheel.asking = true;
  expect('it leaves the password card alone', (await openTools()) === false && ended === 5 && sent.length === 0);
  wheel.asking = false;
  clearTimeout(wheel.hideTimer);
  clearTimeout(wheel.closeTimer);
  finish();
})();
