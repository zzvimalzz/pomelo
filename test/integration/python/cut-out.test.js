// SPDX-License-Identifier: AGPL-3.0-or-later
// The helper that finds the subject of a picture, python/cut_out.py, against masks made by hand: how close it comes, a picture without a subject, one that is not a
// picture, and stopping it. Needs the background removal engine (skipped without it).
//   node test/integration/python/cut-out.test.js
const sharp = require('sharp');
const { detectEngines, getEngines, findSubject } = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const W = 1500, H = 1000;
const svg = (inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${inner}</svg>`);
// A mug on a table: a body with a handle that one can see through.
const MUG = (fill, handle) => `<rect x="520" y="300" width="380" height="460" rx="40" fill="${fill}"/><path d="M900 400h70a110 130 0 0 1 0 260h-70" fill="none" stroke="${handle}" stroke-width="52"/>`;
const ROOM = '<defs><linearGradient id="wall" x2="0" y2="1"><stop stop-color="#cfd8dc"/><stop offset="1" stop-color="#90a4ae"/></linearGradient><linearGradient id="mug"><stop stop-color="#e2583e"/><stop offset=".5" stop-color="#c43c26"/><stop offset="1" stop-color="#7d2315"/></linearGradient></defs><rect width="1500" height="1000" fill="url(#wall)"/><rect y="700" width="1500" height="300" fill="#8d6e53"/><ellipse cx="740" cy="765" rx="270" ry="22" fill="#5d4632"/>';

(async () => {
  detectEngines();
  if (!getEngines().cutout) { console.log('  background removal not installed: skipped'); finish(0); return; }
  const jpg = (inner) => sharp(svg(inner)).flatten({ background: '#fff' }).jpeg({ quality: 95 }).toBuffer();

  const mug = await jpg(ROOM + MUG('url(#mug)', '#a8321f')), wanted = await sharp(svg(MUG('#fff', '#fff'))).extractChannel(3).raw().toBuffer();
  const [found, blank, broken, stopped] = await Promise.all([
    findSubject(mug), findSubject(await jpg('')), findSubject(Buffer.from('not a picture')).catch((e) => e),
    (async () => {
      const stopping = new AbortController(), started = Date.now();
      setTimeout(() => stopping.abort(), 1500);
      const error = await findSubject(mug, { signal: stopping.signal }).then(() => null, (e) => e);
      return { error, ms: Date.now() - started };
    })(),
  ]);
  expect('the mask has the size of the picture', found?.width === W && found.height === H && found.data.length === W * H, JSON.stringify({ ...found, data: 0 }));
  let both = 0, either = 0;
  for (let i = 0; i < wanted.length; i++) { const a = found.data[i] > 127, b = wanted[i] > 127; both += a && b; either += a || b; }
  expect('it is the one made by hand, but for its rim', both / either > 0.97, String(both / either));
  const at = (x, y) => found.data[y * W + x];
  expect('with the hole in the handle, and nothing of the room', at(950, 530) < 30 && at(100, 100) === 0 && at(1400, 900) === 0 && at(700, 500) === 255, [at(950, 530), at(100, 100), at(1400, 900), at(700, 500)].join());
  expect('a blank picture has no clear subject', blank === null);
  expect('what is not a picture is refused in words', broken instanceof Error && broken.message === 'The background could not be removed', broken?.message);
  expect('it can be stopped', stopped.error?.name === 'CancelledError' || /cancel/i.test(String(stopped.error?.message)), String(stopped.error));
  expect('and ends at once', stopped.ms < 4000, `${stopped.ms} ms`);
  finish();
})();
