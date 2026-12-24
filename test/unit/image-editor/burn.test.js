// SPDX-License-Identifier: AGPL-3.0-or-later
// Redactions: which pixels they cover, what they are replaced with, and that the result does not depend on what was under them.
//   node test/unit/image-editor/burn.test.js
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const { editorBurn: burn } = loadPageScripts('src/features/image-editor/ui/burn.js');

const W = 120, H = 90;
const picture = (colour) => {
  const pixels = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pixels.set(colour(x, y), (y * W + x) * 4);
  return { width: W, height: H, pixels };
};
const scene = picture((x, y) => [x * 2, y * 2, 90, 255]);
const box = (cx, cy, w, h, more) => ({ kind: 'box', cx, cy, w, h, angle: 0, style: 'solid', colour: '#ffffff', ...more });
const stroke = (points, size, more) => ({ kind: 'brush', points, size, style: 'solid', colour: '#ffffff', ...more });
const whole = (source, items) => burn.create(source, items).patch({ x: 0, y: 0, w: W, h: H });
const pixel = (rgba, x, y) => [...rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
const touched = (rgba) => { const set = []; for (let i = 0; i < W * H; i++) if (rgba[i * 4 + 2] !== 90) set.push([i % W, Math.floor(i / W)]); return set; };
const extent = (points) => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
const equal = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

console.log('what is covered');
const onGrid = touched(whole(scene, [box(50, 40, 20, 10)]));
expect('a box on whole pixels grows by two on every side', extent(onGrid).join() === '38,33,61,46' && onGrid.length === 24 * 14, extent(onGrid).join());
const between = touched(whole(scene, [box(50.4, 40.4, 20, 10)]));
expect('one between pixels takes each pixel it touches, and two more', extent(between).join() === '38,33,62,47', extent(between).join());
const turned = whole(scene, [box(60, 45, 40, 12, { angle: 30 })]);
expect('a turned box covers its corners and leaves the corners of the rectangle round it', pixel(turned, 76, 57)[2] === 255 && pixel(turned, 45, 60)[2] === 90, `${pixel(turned, 76, 57)} ${pixel(turned, 45, 60)}`);
expect('one that hangs over the edge is cut there', extent(touched(whole(scene, [box(0, 0, 20, 20)]))).join() === '0,0,11,11');
expect('one outside the picture covers nothing', touched(whole(scene, [box(-60, -60, 20, 20)])).length === 0);
const line = whole(scene, [stroke([[20, 20], [60, 20], [60, 60]], 10)]);
expect('a stroke covers its whole path, with round ends', [[20, 20], [40, 20], [60, 20], [60, 40], [60, 60], [40, 26], [14, 20]].every(([x, y]) => pixel(line, x, y)[2] === 255) && pixel(line, 14, 14)[2] === 90 && pixel(line, 40, 40)[2] === 90);
expect('a single press leaves a dot', extent(touched(whole(scene, [stroke([[50, 50]], 10)]))).join() === '43,43,56,56', extent(touched(whole(scene, [stroke([[50, 50]], 10)]))).join());
expect('a point is told inside or outside as it is drawn', burn.covers(box(50, 40, 20, 10), 38, 33) && !burn.covers(box(50, 40, 20, 10), 37.9, 33) && burn.covers(stroke([[20, 20], [60, 20]], 10), 40, 26));

const row = (cx, cy, more) => ({ cx, cy, w: 40, h: 10, angle: 0, ...more });
expect('a line of text is met by a box that covers a corner of it, and not by one beside it', burn.meets(box(70, 45, 4, 4), row(50, 38)) && !burn.meets(box(90, 38, 20, 10), row(50, 38)) && !burn.meets(box(50, 60, 20, 10), row(50, 38)));
expect('a slanted line is met where it runs, not in the corners of the rectangle round it', burn.meets(box(60, 48, 4, 4), row(50, 38, { angle: 45 })) && !burn.meets(box(64, 24, 4, 4), row(50, 38, { angle: 45 })));
expect('and by a thin stroke across it', burn.meets(stroke([[50, 10], [50, 80]], 2), row(50, 38)) && !burn.meets(stroke([[80, 10], [80, 80]], 2), row(50, 38)));

console.log('what replaces it');
expect('Solid is its colour, and opaque', pixel(whole(scene, [box(50, 40, 20, 10, { colour: '#e84d6f' })]), 50, 40).join() === '232,77,111,255');
expect('the last one drawn is on top', pixel(whole(scene, [box(50, 40, 20, 10), box(50, 40, 4, 4, { colour: '#17171a' })]), 50, 40).join() === '23,23,26,255');
const clear = picture(() => [0, 0, 0, 0]);
expect('over a transparent picture it is opaque too, solid or frosted', pixel(whole(clear, [box(50, 40, 20, 10)]), 50, 40)[3] === 255 && pixel(whole(clear, [box(50, 40, 20, 10, { style: 'frosted' })]), 50, 40).join() !== '0,0,0,0' && pixel(whole(clear, [box(50, 40, 20, 10, { style: 'frosted' })]), 50, 40)[3] === 255);
const halves = picture((x) => (x < 60 ? [220, 40, 40, 255] : [40, 40, 220, 255]));
const frosted = whole(halves, [box(60, 45, 60, 30, { style: 'frosted' })]);
expect('Frosted takes the colours beside it: red on the left, blue on the right', pixel(frosted, 34, 45)[0] > pixel(frosted, 34, 45)[2] + 60 && pixel(frosted, 86, 45)[2] > pixel(frosted, 86, 45)[0] + 60, `${pixel(frosted, 34, 45)} ${pixel(frosted, 86, 45)}`);
const everywhere = whole(scene, [box(60, 45, 200, 200, { style: 'frosted' })]);
expect('over the whole picture there is no colour to take, and it is grey', Math.max(...pixel(everywhere, 60, 45).slice(0, 3)) - Math.min(...pixel(everywhere, 60, 45).slice(0, 3)) < 30);

console.log('nothing of what was there');
const items = [
  box(30, 30, 30, 20, { style: 'frosted' }), box(52, 34, 18, 22), box(90, 30, 24, 16, { style: 'frosted', angle: 20 }),
  stroke([[20, 70], [50, 62], [80, 74]], 12, { style: 'frosted' }), stroke([[100, 60], [104, 80]], 8), box(1, 80, 20, 30, { style: 'frosted' }),
];
let seed = 3;
const noise = () => (seed = (seed * 16807) % 2147483647) % 256;
const secret = picture((x, y) => (items.some((item) => burn.covers(item, x, y)) ? [noise(), noise(), noise(), noise()] : [x * 2, y * 2, 90, 255]));
expect('the two pictures do differ under the redactions', !equal(scene.pixels, secret.pixels));
expect('and come out the same, byte for byte', equal(whole(scene, items), whole(secret, items)));
for (const item of items) expect(`${item.style} ${item.kind}: alone it takes nothing from under itself`, (() => {
  const under = picture((x, y) => (burn.covers(item, x, y) ? [noise(), noise(), noise(), 255] : [x * 2, y * 2, 90, 255]));
  return equal(whole(scene, [item]), whole(under, [item]));
})());

console.log('part by part');
const full = whole(scene, items);
const part = burn.create(scene, items).patch({ x: 25, y: 20, w: 50, h: 45 });
expect('a part is the same as that part of the whole', [...Array(45).keys()].every((y) => equal(part.subarray(y * 50 * 4, (y + 1) * 50 * 4), full.subarray(((y + 20) * W + 25) * 4, ((y + 20) * W + 75) * 4))));
const boxes = (before, after) => JSON.stringify(burn.changed(before, after, W, H));
expect('nothing changes between the same items', boxes(items, JSON.parse(JSON.stringify(items))) === '[]');
expect('a moved box changes where it was and where it is', boxes([box(20, 20, 10, 10)], [box(60, 20, 10, 10)]) === JSON.stringify([{ x: 12, y: 12, w: 16, h: 16 }, { x: 52, y: 12, w: 16, h: 16 }]), boxes([box(20, 20, 10, 10)], [box(60, 20, 10, 10)]));
expect('a solid one that stays is left alone', burn.changed([items[1]], [items[1], box(90, 80, 4, 4)], W, H).length === 1);
expect('a frosted one that stays is drawn again, because its colours may be covered now', burn.changed([items[0]], [items[0], items[1]], W, H).length === 2);
const short = stroke([[20, 20], [40, 20]], 10), long = stroke([[20, 20], [40, 20], [60, 20]], 10);
expect('a solid stroke that grows changes only at its new end', boxes([short], [long]) === JSON.stringify([{ x: 32, y: 12, w: 36, h: 16 }]), boxes([short], [long]));
function applied(before, after) {
  const now = whole(scene, before), next = burn.create(scene, after);
  for (const b of burn.changed(before, after, W, H)) { const p = next.patch(b); for (let y = 0; y < b.h; y++) now.set(p.subarray(y * b.w * 4, (y + 1) * b.w * 4), ((b.y + y) * W + b.x) * 4); }
  return equal(now, whole(scene, after));
}
expect('patching only what changed gives the same picture: added, moved, taken away, all gone', applied([], items) && applied(items, items.map((i) => (i.kind === 'box' ? { ...i, cx: i.cx + 9 } : i))) && applied(items, items.slice(2)) && applied(items, []) && applied([short], [long]) && applied([long], [short]));

finish();
