// SPDX-License-Identifier: AGPL-3.0-or-later
// Waiting for a snip, with a clock of its own: which picture on the clipboard is the one, and when to stop waiting.   node test/unit/desktop-tools/snip.test.js
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

let now = 0;
Date.now = () => now;
const realLoad = Module._load;
Module._load = (request, ...rest) => (request === '#shared/node/fs' ? { sleep: async (ms) => { now += ms; } } : realLoad(request, ...rest));
const { takeSnip } = require('../../../src/features/desktop-tools/snip');
Module._load = realLoad;

// events: what happens at which second. The helper is asked in between, and what is on the clipboard stays there.
function desk(events) {
  const state = { clip: 7, snipping: false, picture: 'an old picture' }, start = now;
  const catchUp = () => { while (events.length && now - start >= events[0][0] * 1000) Object.assign(state, events.shift()[1]); };
  return {
    open: async () => {},
    look: async () => { catchUp(); return { clip: state.clip, snipping: state.snipping }; },
    readPicture: async () => state.picture,
  };
}
const up = { snipping: true }, gone = { snipping: false };
const seconds = async (events) => { const start = now, taken = await takeSnip(desk(events)); return { picture: taken?.picture ?? null, after: (now - start) / 1000 }; };

(async () => {
  let done = await seconds([[1, up], [4, { clip: 8, picture: 'snip' }]]);
  expect('the picture is there as soon as the clipboard changes', done.picture === 'snip' && done.after < 4.2, JSON.stringify(done));
  done = await seconds([[1, up], [90, { clip: 8, picture: 'snip' }]]);
  expect('the user can take long to choose a place', done.picture === 'snip', JSON.stringify(done));
  done = await seconds([[1, up], [4, { clip: 8, picture: null }], [4.3, { clip: 9, picture: 'snip' }]]);
  expect('a picture that cannot be read yet is read a little later', done.picture === 'snip');
  done = await seconds([[1, up], [3, gone], [6, { clip: 8, picture: 'from a browser' }]]);
  expect('cancelled: a picture copied afterwards is not taken for it', done.picture === null && done.after < 5.5, JSON.stringify(done));
  done = await seconds([[1, up], [3, { clip: 8, picture: null }], [3.1, gone]]);
  expect('text copied from the picture is no snip', done.picture === null);
  done = await seconds([]);
  expect('when the snipping never comes up it stops after 30 seconds', done.picture === null && Math.round(done.after) === 30, JSON.stringify(done));

  const first = takeSnip(desk([[1, up], [5, { clip: 8, picture: 'snip' }]])), second = takeSnip(desk([[1, up], [5, { clip: 8, picture: 'snip' }]]));
  expect('snipping again before the first has ended gives one picture', await first === null && (await second).picture === 'snip');
  const failure = await takeSnip({ ...desk([]), open: async () => { throw new Error('no such tool'); } }).catch((e) => e.message);
  expect('nothing waits when it cannot be opened', failure === 'no such tool');
  finish();
})().catch((e) => { console.error(e); finish(2); });
