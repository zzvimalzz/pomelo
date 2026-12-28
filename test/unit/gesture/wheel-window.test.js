// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel window's drop: files that arrive after the wheel closed start nothing.   node test/unit/gesture/wheel-window.test.js
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const realLoad = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? { ipcMain: { on() {}, handle() {} }, screen: {}, BrowserWindow: class {}, app: {} } : realLoad(request, ...rest));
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

  await wheel.drop(['C:\\a.jpg'], 'compress');
  expect('a drop that arrives after the wheel closed starts nothing', dropped.length === 1);
  finish();
})();
