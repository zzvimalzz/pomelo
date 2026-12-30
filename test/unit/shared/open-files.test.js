// SPDX-License-Identifier: AGPL-3.0-or-later
// What the windows that keep files open share: opening them one at a time, closing with changes that are not saved, keeping the view, the
// endings of a picture and the reasons a file cannot be read or saved.
const { EventEmitter } = require('events');
const { oneAtATime } = require('../../../src/shared/core/queue');
const { createLeaving } = require('../../../src/shared/core/leaving');
const { rememberView } = require('../../../src/shared/core/stored-view');
const { spellings } = require('../../../src/shared/core/spellings');
const { whyNotRead, WHY_NOT_SAVED } = require('../../../src/shared/core/refusals');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

class Window extends EventEmitter {
  gone = false;
  isDestroyed() { return this.gone; }
  close() {
    let stay = false;
    this.emit('close', { preventDefault: () => { stay = true; } });
    if (stay) return;
    this.gone = true;
    this.emit('closed');
  }
}

(async () => {
  console.log('one at a time');
  {
    const seen = [], waiting = {};
    const work = oneAtATime(async (name) => {
      seen.push(`start ${name}`);
      await new Promise((resolve, reject) => { waiting[name] = { resolve, reject }; });
      seen.push(`end ${name}`);
      return name.toUpperCase();
    });
    const [a, b, c] = ['a', 'b', 'c'].map((name) => work(name));
    await new Promise(setImmediate);
    expect('the second call waits for the first', seen.join() === 'start a', seen.join());
    waiting.a.resolve();
    expect('each call gives its own answer', await a === 'A');
    await new Promise(setImmediate);
    waiting.b.reject(new Error('no'));
    expect('a call that failed says so', await b.then(() => '', (e) => e.message) === 'no');
    await new Promise(setImmediate);
    waiting.c.resolve();
    expect('and does not stop the ones after it', await c === 'C' && seen.join() === 'start a,end a,start b,start c,end c', seen.join());
  }

  console.log('closing a window');
  {
    let changes = true, asked = 0;
    const leaving = createLeaving({ unsaved: () => changes, ask: () => { asked++; } });
    expect('with no window there is nothing to close', await leaving.leaveIfSaved() === true);
    let win = new Window();
    leaving.watch(win);
    win.close();
    expect('with changes the window stays and its page asks', !win.gone && asked === 1);
    expect('it is not closed for the user while it has changes', await leaving.leaveIfSaved() === false && !win.gone && asked === 1);
    leaving.leave();
    expect('it goes once the page has dealt with them', win.gone && asked === 1);
    win = new Window();
    leaving.watch(win);
    win.close();
    expect('the next window asks again', !win.gone && asked === 2);
    changes = false;
    expect('without changes it closes at once', await leaving.leaveIfSaved() === true && win.gone && asked === 2);
  }

  console.log('keeping the view');
  {
    let stored = { pictureView: { window: { x: 1 }, panel: true } }, written = 0;
    const settings = { getSettings: () => stored, setSettings: (patch) => { written++; stored = { ...stored, ...patch }; } };
    const clean = (raw) => Object.fromEntries(Object.entries(raw ?? {}).filter(([key, value]) => key === 'panel' && typeof value === 'boolean'));
    rememberView(settings, 'pictureView', clean, { panel: true });
    rememberView(settings, 'pictureView', clean, { panel: 'no', other: 1 });
    expect('what is stored already or is not valid is not written', written === 0);
    rememberView(settings, 'pictureView', clean, { panel: false });
    expect('a change is, beside what else is stored', written === 1 && JSON.stringify(stored) === '{"pictureView":{"window":{"x":1},"panel":false}}', JSON.stringify(stored));
  }

  console.log('endings and reasons');
  expect('a format comes with its other endings, itself first', spellings('jpg').join() === 'jpg,jpeg' && spellings('tiff').join() === 'tiff,tif' && spellings('heic').join() === 'heic,heif' && spellings('png').join() === 'png');
  expect('a file that is gone, in use or damaged each has its sentence', whyNotRead({ code: 'ENOENT' }) === 'The file is no longer there.' && whyNotRead({ code: 'EBUSY' }) === "Windows won't let Pomelo read this file." && whyNotRead(new Error('x')) === 'The file could not be read.');
  expect('a full drive is named', WHY_NOT_SAVED['no-space']({ name: 'a.pdf', drive: 'D:' }) === 'There is not enough free space on D: to save a.pdf.');

  finish();
})();
