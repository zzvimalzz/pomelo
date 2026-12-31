// SPDX-License-Identifier: AGPL-3.0-or-later
// The worker that looks for a frame with something the others have not, too faint to see or not.   node test/unit/image-forensics/frame-findings.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui', 'frame-findings.js'), 'utf8');
const W = 60, H = 40;

// frames: of(x, y) for each, which gives [red, green, blue]. null stands for a frame that cannot be decoded.
async function look(frames, ask = {}) {
  class ImageDecoder {
    tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: frames.length } };
    completed = Promise.resolve();
    async decode({ frameIndex }) {
      const of = frames[frameIndex];
      if (!of) throw new Error('cut off');
      return { image: { displayWidth: W, displayHeight: H, close() {}, async copyTo(data) { for (let i = 0; i < W * H; i++) data.set([...of(i % W, Math.floor(i / W)), 255], i * 4); } } };
    }
  }
  const { promise, resolve } = Promise.withResolvers(), self = { postMessage: ({ id, answer }) => resolve(id === 7 && answer) };
  vm.runInNewContext(code, { self, ImageDecoder, Uint8Array, Uint32Array });
  self.onmessage({ data: { bytes: new ArrayBuffer(1), kind: 'gif' } });
  self.onmessage({ data: { id: 7, ...ask } });
  return JSON.stringify(await promise);
}

const sky = () => [24, 30, 54], inside = (x, y) => x >= 10 && x < 40 && y >= 10 && y < 20;
// A white dot that moves, with the sky one step brighter in the box where `step` says so.
const scene = (many, steps) => Array.from({ length: many }, (_, frame) => (x, y) => (x === frame * 2 && y === 30 ? [255, 255, 255] : inside(x, y) && steps[frame] ? sky().map((value, i) => value + steps[frame][i]) : sky()));
const found = (frame, more, channel, bit) => JSON.stringify({ faint: { frame, more, channel, bit } }), NOTHING = '{"faint":null}';

(async () => {
  expect('an ordinary animation has nothing', (await look(scene(12, {}))) === NOTHING);
  expect('one step brighter in one frame is found', (await look(scene(12, { 7: [1, 1, 1] }))) === found(7, 0, 0, 0), await look(scene(12, { 7: [1, 1, 1] })));
  expect('in the first and in the last too', (await look(scene(12, { 0: [0, -1, 0] }))) === found(0, 0, 1, 0) && (await look(scene(12, { 11: [0, 0, 2] }))) === found(11, 0, 2, 1));
  expect('of several the first is told', (await look(scene(12, { 3: [1, 0, 0], 9: [1, 0, 0] }))) === found(3, 1, 0, 0));
  expect('steps that differ are shading', (await look([...scene(11, {}), (x, y) => (inside(x, y) ? [24 + x % 2, 30, 54 + 1] : sky())])) === NOTHING);
  expect('and so are a few pixels', (await look([...scene(11, {}), (x, y) => (inside(x, y) && y < 16 ? [25, 30, 54] : sky())])) === NOTHING);
  expect('a change that can be seen is not faint', (await look(scene(12, { 7: [3, 3, 3] }))) === NOTHING);
  expect('neither is what stays', (await look(scene(12, { 6: [1, 1, 1], 7: [1, 1, 1] }))) === NOTHING);
  expect('what most frames have is how it was drawn', (await look(scene(8, { 1: [1, 1, 1], 3: [1, 1, 1], 5: [1, 1, 1] }))) === NOTHING);
  expect('three frames say too little', (await look(scene(3, { 1: [1, 1, 1] }))) === NOTHING);
  expect('a frame that cannot be decoded ends in an answer', (await look([...scene(6, {}), null])) === '{"off":"Not looked through"}');

  console.log('anything in one frame');
  const any = (frames) => look(frames, { any: true }), alone = (frame, count, more) => JSON.stringify({ alone: { frame, count, more } }), NONE = '{"alone":null}';
  const still = Array.from({ length: 12 }, () => sky), flash = (x, y) => (inside(x, y) ? [255, 255, 255] : sky()), at = (...all) => still.map((one, i) => (all.includes(i) ? flash : one));
  expect('a still animation has nothing', (await any(still)) === NONE);
  expect('one frame with pixels of its own is told, with how many', (await any(at(7))) === alone(7, 300, 0), await any(at(7)));
  expect('a dot that moves is not one', (await any(scene(12, {}))) === NONE);
  expect('nor is what stays', (await any(at(6, 7))) === NONE);
  expect('nor the first or the last frame, which are often drawn differently', (await any(at(0))) === NONE && (await any(at(11))) === NONE);
  expect('several such frames are how it was drawn', (await any(at(3, 9))) === NONE);
  expect('and so are all frames of a short one', (await any(at(3).slice(0, 7))) === NONE);
  expect('a frame that cannot be decoded ends in an answer', (await any([...still, null, sky])) === '{"off":"Not looked through"}');
  finish();
})();
