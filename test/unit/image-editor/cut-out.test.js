// SPDX-License-Identifier: AGPL-3.0-or-later
// What the main process does when the background of a picture is removed: which pictures it hands on, one at a time, stopping one, and what the page is told.
//   node test/unit/image-editor/cut-out.test.js
const { createCutter } = require('../../../src/features/image-editor/cut-out');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const MASK = { width: 2, height: 1, data: Uint8Array.from([255, 0]) };
const logged = [];
let answer = async () => MASK;
const cutter = createCutter({
  images: { get(token) { if (token === 'closed') throw new Error('unknown image'); } },
  findSubject: (jpg, options) => answer(jpg, options), log: (...line) => logged.push(line.join(' ')),
});
const told = async (given) => { answer = given; return JSON.stringify(await cutter.find('open', JPG)); };
const refused = (...args) => { try { cutter.find(...args); return false; } catch { return true; } };
// Works until it is stopped.
const endless = (jpg, { signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('cancelled'))); });

(async () => {
  expect('the mask comes back as it is', await cutter.find('open', JPG) === MASK);
  expect('a picture that is not open is refused, and so is anything but a JPG', refused('closed', JPG) && refused('open', new Uint8Array(4)) && refused('open', 'text'));
  expect('no clear subject', await told(async () => null) === '{"none":true}');
  expect('without the engine the page is told so, and nothing is logged', await told(async () => { throw Object.assign(new Error('not installed'), { code: 'NO_ENGINE' }); }) === '{"missing":true}' && logged.length === 0);
  expect('a failure is told and logged', await told(async () => { throw new Error('no memory'); }) === '{"failed":true}' && logged.length === 1);

  answer = endless;
  const first = cutter.find('one', JPG);
  await new Promise(setImmediate);
  let started = 0;
  answer = async (jpg, options) => { started++; return endless(jpg, options); };
  const second = cutter.find('two', JPG), third = cutter.find('three', JPG);
  expect('a picture that is being worked on is not taken twice', refused('one', JPG));
  await new Promise(setImmediate);
  expect('the next one waits', started === 0);
  cutter.stop('three');
  cutter.stop('one');
  expect('one that is stopped says so, and is not logged', JSON.stringify(await first) === '{"stopped":true}' && logged.length === 1);
  await new Promise(setImmediate);
  cutter.stop('nobody');
  cutter.stopAll();
  expect('all can be stopped, also those that had not begun', JSON.stringify(await Promise.all([second, third])) === '[{"stopped":true},{"stopped":true}]' && started === 1, String(started));
  answer = async () => MASK;
  expect('and the same picture can be tried again', await cutter.find('one', JPG) === MASK);
  finish();
})();
