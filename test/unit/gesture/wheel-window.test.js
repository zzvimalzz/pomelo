// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel window's drop: files that arrive after the wheel closed start nothing.   node test/unit/gesture/wheel-window.test.js
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const realLoad = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? { ipcMain: { on() {}, handle() {} }, screen: { getCursorScreenPoint: () => ({ x: 500, y: 500 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) }, BrowserWindow: class {}, app: {} } : realLoad(request, ...rest));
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

  // A window that notes what is asked of it, with a page that is ready when the test says so.
  const rig = (onDrop) => {
    const log = [];
    const w = new WheelWindow({ onDrop, onUnlock: () => {}, onUnlockEnd: () => {} });
    const noted = Object.fromEntries(['hide', 'show', 'showInactive', 'focus', 'setFocusable', 'setBounds', 'getBounds', 'setAlwaysOnTop', 'setSkipTaskbar', 'setMovable', 'setIgnoreMouseEvents'].map((name) => [name, () => { log.push(name); }]));
    w.win = { ...noted, webContents: { send: (channel) => log.push(channel) } };
    return { w, log };
  };
  const info = { name: 'a.pdf' }, targets = [{ id: 'docx' }];
  {
    let answer;
    const { w, log } = rig(() => new Promise((resolve) => { answer = resolve; }));
    w.markLoaded();
    await w.openWheel(info, targets);
    const checking = w.drop(['C:\\locked.pdf'], 'docx');
    await w.openWheel(info, targets);
    log.length = 0;
    answer([{ token: 't' }]);
    await checking;
    expect('files found locked after the next wheel is up do not turn that wheel into their card', w.shown && !w.asking && log.length === 0, log.join());
    const next = w.drop(['C:\\locked.pdf'], 'docx');
    answer([{ token: 't' }]);
    await next;
    expect('on the wheel they were dropped on they do', w.asking && log.includes('wheel:unlock-open'), log.join());
    w.hide();
  }
  for (const [what, end] of [['released', (w) => w.releaseSoon()], ['cancelled', (w) => w.hide()]]) {
    const { w, log } = rig(async () => []);
    const opening = w.openWheel(info, targets);
    end(w);
    w.markLoaded();
    await opening;
    expect(`a gesture ${what} before the page is ready leaves no wheel up`, !w.shown && !log.includes('wheel:open'), log.join());
    await w.openWheel(info, targets);
    expect('and the next one opens as usual', w.shown && log.includes('wheel:open'));
    w.hide();
  }
  finish();
})();
