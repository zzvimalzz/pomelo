// SPDX-License-Identifier: AGPL-3.0-or-later
// The worker that looks through the pixels for a pattern in the lowest bits and for colour under clear parts.
//   node test/unit/image-forensics/pixel-findings.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const code = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'src', 'features', 'image-forensics', 'ui', 'pixel-findings.js'), 'utf8');
function look(pixels, width, palette = false) {
  let found;
  const self = { postMessage: ({ id, answer }) => { found = id === 7 && answer; } };
  vm.runInNewContext(code, { self });
  self.onmessage({ data: { pixels: pixels.buffer, width, height: pixels.length / 4 / width, palette } });
  self.onmessage({ data: { id: 7 } });
  return JSON.stringify(found);
}

// of(x, y, channel): each value.
const picture = (w, h, of) => Uint8Array.from({ length: w * h * 4 }, (_, i) => of((i >> 2) % w, Math.floor((i >> 2) / w), i % 4));
let seed = 1;
const noise = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed >> 16 & 255; };
const NOTHING = '{"low":null,"clear":null}';
// Squares of 8 pixels, set and not set by turns, in the first `squares` squares of 32 pixels of a picture that is 10 of them wide.
const W = 321, H = 321;
const hidden = (channel, bit, squares) => picture(W, H, (x, y, c) => {
  if (c === 3) return 255;
  const value = noise(), inside = c === channel && x < 320 && y < 320 && Math.floor(y / 32) * 10 + Math.floor(x / 32) < squares;
  return inside ? value & ~(1 << bit) | ((x >> 3) + (y >> 3) & 1) << bit : value;
});

console.log('a pattern in the lowest bits');
expect('noise alone is nothing', look(picture(W, H, (x, y, c) => (c === 3 ? 255 : noise())), W) === NOTHING);
expect('smooth shading is nothing, though its low bits are in order', look(picture(W, H, (x, y, c) => (c === 3 ? 255 : (x + y) >> 2)), W) === NOTHING);
let right = 0;
for (const channel of [0, 1, 2]) for (const bit of [0, 1, 2]) if (look(hidden(channel, bit, 40), W) === `{"low":{"channel":${channel},"bit":${bit}},"clear":null}`) right++;
expect('one in any colour, in bits 0 to 2, is found where it is', right === 9, right);
expect('but not one in bit 3', look(hidden(1, 3, 40), W) === NOTHING);
expect('eight squares of a large picture are enough, seven are not', look(hidden(1, 0, 8), W) !== NOTHING && look(hidden(1, 0, 7), W) === NOTHING);
const small = (squares) => picture(193, 193, (x, y, c) => (c === 3 ? 255 : c === 2 && y < 32 && x < squares * 32 ? noise() & 254 | (x >> 3) + (y >> 3) & 1 : noise()));
expect('and four of a small one, but not three', look(small(4), 193) === '{"low":{"channel":2,"bit":0},"clear":null}' && look(small(3), 193) === NOTHING);
expect('a bit that is nearly all the same is not a pattern', look(picture(W, H, (x, y, c) => (c === 3 ? 255 : noise() | 1)), W) === NOTHING);
expect('a palette is not looked at, because its numbers mean nothing', look(hidden(1, 0, 40), W, true) === NOTHING);
expect('a picture smaller than a square is nothing', look(picture(20, 20, () => noise()), 20) === NOTHING && look(picture(1, 1, () => 0), 1) === NOTHING);

console.log('colour under the clear parts');
// A solid disc in the middle of clear white, with `size` x `size` clear pixels of another colour, `from` the left and the top.
const cut = (from, size, colour = [255, 255, 40]) => picture(W, H, (x, y, c) => {
  if (Math.hypot(x - 160, y - 160) < 60) return [200, 90, 30, 255][c];
  if (c === 3) return 0;
  return x >= from && y >= from && x < from + size && y < from + size ? colour[c] : 255;
});
expect('a drawing there is found, with the colour it is seen in', look(cut(10, 40), W) === '{"low":null,"clear":{"channel":2}}', look(cut(10, 40), W));
expect('one colour under all of it is nothing', look(cut(0, 0), W) === NOTHING);
expect('1,000 pixels are not enough, 1,024 are', look(cut(10, 31), W) === NOTHING && look(cut(10, 32), W) !== NOTHING);
const edge = picture(W, H, (x, y, c) => { const away = Math.max(Math.abs(x - 160), Math.abs(y - 160)); return c === 3 ? (away <= 60 ? 255 : 0) : away <= 68 ? 90 : 0; });
expect('the colours that a soft edge leaves within 8 pixels are nothing', look(edge, W) === NOTHING);
expect('and nothing is said of a solid picture', look(cut(10, 40).map((v, i) => (i % 4 === 3 ? 255 : v)), W) === NOTHING);

finish();
