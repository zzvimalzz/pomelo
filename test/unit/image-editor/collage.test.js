// SPDX-License-Identifier: AGPL-3.0-or-later
// The numbers of a collage: every layout from two to nine pictures, its size, what is seen in a cell, the lines between them and what a change does to the rest of the edit.
//   node test/unit/image-editor/collage.test.js
const { loadPageScripts } = require('../../support/page-script');
const { COLLAGE } = require('../../../src/features/image-editor/limits');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const { editorCollageModel: C, editorCollageShapes: shapes, editorCollageMotion: motion, editorModel: model, editorOutline: O } = loadPageScripts(...['geometry', 'backdrop-model', 'model', 'outline', 'collage-shapes', 'collage-layouts', 'collage-model', 'collage-motion'].map((name) => `src/features/image-editor/ui/${name}.js`));
const photos = (n, width = 6000, height = 4000) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, width, height }));
const near = (a, b, by = 1e-6) => Math.abs(a - b) <= by;
const json = JSON.stringify;

console.log('the layouts');
const counts = Object.keys(C.LAYOUTS).map(Number);
expect('there are some for every number from the least to the most, which the main process knows too', counts.join() === '2,3,4,5,6,7,8,9' && json([C.LEAST, C.MOST]) === json(COLLAGE));
for (const n of counts) {
  const wrong = C.LAYOUTS[n].filter((boxes) => {
    const area = boxes.reduce((sum, [l, t, r, b]) => sum + (r - l) * (b - t), 0);
    const apart = boxes.every((a, i) => boxes.every((b, j) => i === j || a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]));
    return boxes.length !== n || !near(area, 1) || !apart || boxes.flat().some((v) => v < 0 || v > 1);
  });
  expect(`${n} pictures fill the page in ${C.LAYOUTS[n].length} layouts, none over another`, C.LAYOUTS[n].length > 1 && wrong.length === 0, json(wrong));
}
const shares = counts.flatMap((n) => C.LAYOUTS[n]).filter((boxes) => {
  const collage = { ...C.start(photos(boxes.length)), boxes, gap: 14 }, size = C.sizeOf(collage), rects = C.placesOf(collage, size), gap = 0.014 * size[0];
  const left = Math.min(...rects.map((r) => r.x)), right = size[0] - Math.max(...rects.map((r) => r.x + r.w)), top = Math.min(...rects.map((r) => r.y)), bottom = size[1] - Math.max(...rects.map((r) => r.y + r.h));
  return [left, right, top, bottom].some((v) => !near(v, gap, 1)) || rects.some((r) => ![r.x, r.y, r.w, r.h].every(Number.isInteger) || r.w < 100 || r.h < 100);
});
expect('the gap round the page is the one between the pictures, and every cell is in whole pixels', shares.length === 0, json(shares));

console.log('the size');
const long = (n, w, h) => C.start(photos(n, w, h)).long;
expect('photos make one of 6000 pixels at most, small pictures a smaller one, and tiny ones 1500 at least', long(2) === 6000 && long(4, 800, 600) === 1600 && long(9, 100, 80) === 1500, `${long(2)} ${long(4, 800, 600)} ${long(9, 100, 80)}`);
const made = C.start(photos(3));
expect('each shape of page has its long side as long', Object.entries(C.PAGES).every(([page, ratio]) => { const [w, h] = C.sizeOf({ ...made, page }); return Math.max(w, h) === 6000 && near(w / h, ratio, 0.001); }));

console.log('what is seen of a picture');
const rect = { x: 0, y: 0, w: 300, h: 300 }, picture = { width: 600, height: 400 }, cell = C.cell('a');
expect('it covers its cell, from the middle', json(C.seenIn(cell, rect, picture)) === json({ x: 100, y: 0, w: 400, h: 400, k: 0.75 }));
expect('it can be moved to its edge and no further, and not where there is nothing more', json(C.moved(cell, rect, picture, 5000, 5000)) === json({ id: 'a', x: 0, y: 0.5, zoom: 1 }) && C.moved(cell, rect, picture, -30, 0).x === 0.7);
const closer = C.zoomed(cell, rect, picture, 2, 0.25, 0.25), was = C.seenIn(cell, rect, picture), is = C.seenIn(closer, rect, picture);
expect('zoomed, what is under the pointer stays there', closer.zoom === 2 && near(was.x + was.w / 4, is.x + is.w / 4) && near(was.y + was.h / 4, is.y + is.h / 4), json([was, is]));
expect('never smaller than its cell, nor over five times as large', C.zoomed(closer, rect, picture, 0.01).zoom === 1 && C.zoomed(closer, rect, picture, 100).zoom === 5);

console.log('more, fewer and other pictures');
const five = C.withCells({ ...made, layout: 2, gap: 3 }, photos(5).map(({ id }) => C.cell(id)));
expect('another number begins with the first layout, and keeps the rest', five.layout === 0 && five.boxes.length === 5 && five.gap === 3);
const mine = [[0, 0, 0.3, 1], [0.3, 0, 1, 0.5], [0.3, 0.5, 1, 1]];
expect('as many in another order keep the layout, dragged lines and all', C.withCells({ ...made, boxes: mine }, [...made.cells].reverse()).boxes === mine);
const one = C.start(photos(1)), none = C.start([]);
expect('one picture is shown with a free place beside it, and keeps its layout for the second', C.placesOf(one, C.sizeOf(one)).length === 2 && C.withCells(C.laidOut(one, 1), photos(2).map(({ id }) => C.cell(id))).layout === 1);
expect('one with none is square', json(C.sizeOf(none).map((side) => side / C.sizeOf(none)[0])) === '[1,1]' && none.cells.length === 0);
expect('a shaped layout stays what it is with another number', Object.keys(C.KINDS).every((kind) => C.withCells(C.laidOut(made, kind), five.cells).layout === kind));
expect('two that are swapped take what is seen of them along', C.swapped([{ id: 'a', x: 0 }, { id: 'b', x: 1 }, { id: 'c', x: 0.5 }], 0, 1).map(({ id, x }) => id + x).join() === 'b1,a0,c0.5');

console.log('the shaped layouts and the fruit');
const inside = (place, [w, h]) => shapes.edgeOf(place).every(([x, y]) => x > -1e-6 && y > -1e-6 && x < w + 1e-6 && y < h + 1e-6);
const within = ([px, py], points) => points.reduce((is, [x, y], i) => { const [u, v] = points.at(i - 1); return (y > py) !== (v > py) && px < (u - x) * (py - y) / (v - y) + x ? !is : is; }, false);
for (const kind of Object.keys(C.KINDS)) {
  const wrong = [2, 3, 5, 7, 9].flatMap((n) => Object.keys(C.PAGES).flatMap((page) => [0, C.RANGES.gap[1]].flatMap((gap) => [0, 100].map((corners) => ({ ...C.laidOut(C.start(photos(n)), kind), page, gap, corners })))))
    .filter((collage) => { const size = C.sizeOf(collage), places = C.placesOf(collage, size); return places.length !== collage.cells.length || places.some((place) => !inside(place, size) || place.w < 60 || place.h < 60 || !Number.isFinite(place.shade)); });
  expect(`all ${kind} are on the page, whatever its shape, gap and corners`, wrong.length === 0, json(wrong.map(({ cells, page, gap, corners }) => [cells.length, page, gap, corners])));
}
for (const kind of Object.keys(C.KINDS).filter((name) => name !== 'prints' && name !== 'fan')) {
  const over = [2, 3, 6, 9].filter((n) => {
    const edges = C.placesOf(C.laidOut(C.start(photos(n)), kind), [1280, 853]).map(shapes.edgeOf);
    return edges.some((edge, i) => edges.some((other, j) => i !== j && edge.some((point) => within(point, other))));
  });
  expect(`no picture in ${kind} lies over another`, over.length === 0, json(over));
}

console.log('the lines of a frame');
const apart = ([px, py], points) => Math.min(...points.map(([x, y], i) => { const [u, v] = points.at(i - 1), [dx, dy] = [x - u, y - v], t = Math.min(1, Math.max(0, ((px - u) * dx + (py - v) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - u - t * dx, py - v - t * dy); }));
const side = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
const crossed = (points) => points.some((a, i) => { const b = points[(i + 1) % points.length]; return points.some((c, j) => { const d = points[(j + 1) % points.length]; return Math.abs(i - j) > 1 && Math.abs(i - j) < points.length - 1 && side(a, b, c) * side(a, b, d) < -1e-6 && side(c, d, a) * side(c, d, b) < -1e-6; }); });
const drawn = [0, ...Object.keys(C.KINDS)].flatMap((kind) => [2, 5, 8].flatMap((n) => C.placesOf(C.laidOut(C.start(photos(n)), kind), [1280, 853]).flatMap(({ points }, i) => [0.35, 0.72].map((share) => ({ told: [kind, n, i, share], points, d: share * O.areaOf(points) / O.lengthOf(points) })))));
const untidy = drawn.filter(({ points, d }) => { const line = O.inset(points, d); return line.length < 3 || crossed(line) || line.some((point) => !within(point, points) || apart(point, points) < d * 0.9); });
expect(`${drawn.length} of them follow the edge of their picture at an even distance, and none crosses itself`, untidy.length === 0, json(untidy.map(({ told }) => told)));
const bare = shapes.bared(C.placesOf(C.laidOut(made, 'prints'), [1280, 853])[1]), print = C.placesOf(C.laidOut(made, 'prints'), [1280, 853])[1];
expect('a print in a frame is as large as its paper was, and stands where that did', shapes.edgeOf(bare).every((point) => apart(point, shapes.edgeOf(print)) < 0.01) && bare.paper === 0);

console.log('on the way');
const sceneOf = (collage, coming = 0) => motion.sceneOf(collage, coming);
const reach = ({ x, y, points }) => json(points.map(([px, py]) => [x + px, y + py]).reduce(([l, t, r, b], [px, py]) => [Math.min(l, px), Math.min(t, py), Math.max(r, px), Math.max(b, py)], [1e9, 1e9, -1e9, -1e9]).map(Math.round));
for (const n of [1, 3, 9]) {
  const waiting = sceneOf(C.start([], n), n), there = sceneOf(C.start(photos(n)));
  expect(`the places that wait for ${n} are those the pictures come to`, json([waiting.size, waiting.page, waiting.items.slice(0, n).map(({ place }) => place)]) === json([there.size, there.page, there.items.slice(0, n).map(({ place }) => place)]) && waiting.items.every(({ cell: held }) => !held));
}
const nine = C.start(photos(9)), ways = [[none, nine], [nine, C.laidOut(nine, 'slices')], [C.laidOut(nine, 'slices'), C.laidOut(nine, 'prints')], [nine, C.withCells(nine, C.swapped(nine.cells, 0, 8))], [made, five], ...Object.keys(C.KINDS).slice(2).map((kind) => [C.laidOut(nine, 'slices'), C.laidOut(nine, kind)])];
const off = ways.flatMap(([a, b], way) => {
  const [from, to] = [sceneOf(a), sceneOf(b)], at = motion.between(from, to);
  return [[0, from], [1, to]].filter(([t, scene]) => at(t).items.some(({ cell: held, place, alpha }) => {
    const same = held && scene.items.find((item) => item.cell?.id === held.id);
    return same && (alpha !== 1 || reach(place) !== reach(same.place));
  })).map(([t]) => [way, t]);
});
expect('each picture leaves from where it was and ends where it will be', off.length === 0, json(off));
expect('one that is new comes up, and one that is taken out fades', motion.between(sceneOf(made), sceneOf(five))(0).items.slice(3).every(({ alpha }) => alpha === 0) && motion.between(sceneOf(five), sceneOf(made))(1).items.slice(3).every(({ alpha }) => alpha === 0));
const thin = ways.flatMap(([a, b], way) => { const at = motion.between(sceneOf(a), sceneOf(b)), full = (t) => Math.min(...at(t).items.map(({ place }) => O.areaOf(place.points) / place.w / place.h)), least = Math.min(full(0), full(1)) / 2; return [0.25, 0.5, 0.75].filter((t) => full(t) < least).map((t) => [way, t]); });
expect('and none is turned inside out on the way', thin.length === 0, json(thin));
expect('nothing has to move where nothing is different', !motion.moves(sceneOf(five), sceneOf({ ...five, colour: '#000000' })) && motion.moves(sceneOf(five), sceneOf(five, 1)));

console.log('the lines');
const two = C.linesOf(C.LAYOUTS[4][1]);
expect('a grid of four has one line each way, over the whole page', two.length === 2 && two.every((line) => line.at === 0.5 && line.from === 0 && line.to === 1 && line.before.length === 2 && line.after.length === 2), json(two));
const steps = C.linesOf(C.LAYOUTS[4][0]);
expect('lines that do not meet are dragged apart from each other', steps.length === 3 && steps.filter((line) => line.axis === 0).map((line) => line.at).sort().join() === '0.4,0.6', json(steps));
const broken = counts.flatMap((n) => C.LAYOUTS[n].flatMap((boxes) => C.linesOf(boxes).flatMap((line) => [line.low - 1, line.high + 1, line.at + 0.03].filter((to) => {
  const next = C.pulled(boxes, line, to), area = next.reduce((sum, [l, t, r, b]) => sum + (r - l) * (b - t), 0);
  return !near(area, 1) || next.some(([l, t, r, b]) => r - l < 0.1 - 1e-9 || b - t < 0.1 - 1e-9);
}))));
expect('wherever one is dragged the page stays full, and no picture gets thinner than a tenth of it', broken.length === 0, json(broken));

console.log('the rest of the edit');
const edit = { ...model.neutral(), collage: made, cutout: { strokes: [], edge: 0 }, marks: [{ kind: 'text', cx: 3000, cy: 2000, w: 10 }, { kind: 'pen', points: [[0, 0, 1], [600, 400, 1]] }], redact: [{ kind: 'box', cx: 600, cy: 400, w: 50, h: 20, angle: 0 }] };
const gapped = C.arranged(edit, { ...made, gap: 0 }), square = C.arranged(edit, { ...made, page: '1:1' });
expect('a change of the collage gives up the cut-out, and leaves marks and redactions alone', gapped.cutout === null && gapped.marks === edit.marks && gapped.redact === edit.redact);
expect('on a page of another shape they keep their size and their place on it', json(square.marks[0]) === json({ kind: 'text', cx: 3000, cy: 3000, w: 10 }) && json(square.marks[1].points) === json([[0, 100, 1], [600, 500, 1]]) && square.redact[0].cy === 600 && square.redact[0].h === 20, json(square.marks));

const history = model.createHistory(made);
expect('a new collage has something to save, nothing to undo, and nothing to compare with', history.dirty() && !history.canUndo() && history.isNeutral());
history.commit(C.arranged(history.current(), { ...made, gap: 0 }), 'collage-gap');
expect('its settings are a step like any other', history.canUndo() && history.isNeutral());
history.markSaved(history.current());
expect('and once it is saved there is nothing to save, until it is changed', !history.dirty() && (history.undo(), history.dirty()));
expect('Copy edits leaves the collage behind', !('collage' in JSON.parse(model.copy(edit))) && model.paste({ ...model.neutral(), collage: made }, model.copy(model.neutral())).collage === made);
finish();
