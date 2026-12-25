// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of a cut-out's mask that are worked out before it is drawn: the colours spread from the subject and the background, and which strokes are new.
//   node test/unit/image-editor/mask.test.js
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

global.window = {};
for (const file of ['geometry', 'backdrop-model', 'backdrop-draw', 'shaders', 'burn', 'mask']) require(`../../../src/features/image-editor/ui/${file}.js`);
const { spread, added } = global.window.editorMask;

console.log('the colours');
const W = 60, H = 40, SHADES = [[200, 40, 20], [10, 90, 180]];
const picture = { width: W, height: H, rgba: new Uint8Array(W * H * 4) };
for (let i = 0; i < W * H; i++) picture.rgba.set([...(i % W < 30 ? SHADES[0] : SHADES[1]), 255], i * 4);
const sure = (test) => Float32Array.from({ length: W * H }, (_, i) => (test(i % W, Math.floor(i / W)) ? 1 : 0));
const at = (rgba, x, y) => [...rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
const close = (a, b) => a.every((v, n) => Math.abs(v - b[n]) <= 1);
const left = spread(picture, sure((x) => x < 20));
expect('what is sure is spread over all of the rest', [[0, 0], [25, 10], [59, 39]].every(([x, y]) => close(at(left, x, y), [...SHADES[0], 255])), JSON.stringify(at(left, 59, 39)));
const sides = spread(picture, sure((x) => x < 5 || x >= 55));
expect('a pixel takes the colour that is near it', close(at(sides, 6, 20), [...SHADES[0], 255]) && close(at(sides, 53, 20), [...SHADES[1], 255]), JSON.stringify([at(sides, 6, 20), at(sides, 53, 20)]));
expect('where nothing is sure the picture stays as it is', Buffer.compare(Buffer.from(spread(picture, sure(() => false))), Buffer.from(picture.rgba)) === 0);

console.log('new strokes');
const stroke = (points, more) => ({ keep: false, size: 10, softness: 30, points, ...more });
const a = stroke([[1, 1], [2, 2]]), b = stroke([[5, 5]], { keep: true }), json = (v) => JSON.stringify(v);
expect('the first ones are all new', json(added([], [a, b])) === json([a, b]));
expect('a longer stroke goes on from its last point, and what follows it is whole', json(added([b, a], [b, stroke([[1, 1], [2, 2], [3, 3]]), b])) === json([stroke([[2, 2], [3, 3]]), b]));
expect('one that was taken back, changed or put before another means starting again', [[[a, b], [a]], [[a], [b]], [[a, b], [b, a]], [[a], [stroke([[1, 1], [2, 2]], { size: 11 })]], [[a], [stroke([[1, 1], [2, 3], [4, 4]])]]].every(([was, is]) => added(was, is) === null));

finish();
