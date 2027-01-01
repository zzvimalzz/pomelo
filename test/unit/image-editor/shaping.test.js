// SPDX-License-Identifier: AGPL-3.0-or-later
// Marks under the hand: moving, resizing and turning them on a picture that is itself turned, what they line up with, what a press finds,
// and their order.
//   node test/unit/image-editor/shaping.test.js
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const ui = (name) => `src/features/image-editor/ui/${name}.js`;
const { editorGeometry: g, editorMarks: marks, editorShaping: s, editorModel: model } = loadPageScripts(ui('geometry'), ui('backdrop-model'), ui('model'), ui('pomelo-emoji'), ui('shapes'), ui('marks'), ui('shaping'));

const W = 1200, H = 800;
const WAYS = { 'as it is': {}, 'turned right': { rotate: 90 }, 'turned left': { rotate: 270 }, 'flipped': { flipH: true }, 'turned and flipped': { rotate: 90, flipV: true }, 'levelled': { angle: 9 }, 'all of it': { rotate: 270, flipH: true, angle: -12, crop: { x: 0.2, y: 0.25, w: 0.5, h: 0.5 } } };
const placesOf = (way) => g.places({ ...g.neutral(), ...way }, W, H);
const plain = placesOf({});
const near = (a, b, tolerance = 0.1) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
const at = (mark, places) => { const b = s.boxOf(mark, places); return [b.cx, b.cy]; };
const each = (test) => Object.entries(WAYS).filter(([, way]) => !test(placesOf(way))).map(([name]) => name);
const all = (name, test) => { const wrong = each(test); expect(name, wrong.length === 0, wrong.join(', ')); };

const rect = { kind: 'rect', cx: 600, cy: 400, w: 200, h: 80, angle: 0, size: 6, colour: '#e84d6f', dash: 'solid', fill: null, strength: 100, corner: 'sharp', flip: false };
const line = { kind: 'line', size: 6, colour: '#e84d6f', dash: 'solid', bend: 0 };

console.log('angles');
all('an angle of the picture and back is the same angle', (p) => near([p.angleToShown(p.angleToSource(33))], [33]));
all('a level box drawn on the shown picture is level there', (p) => { const b = s.boxOf(s.boxed(rect, [200, 150], [320, 210], p), p); return near([b.cx, b.cy, b.w, b.h, b.angle], [260, 180, 120, 60, 0]); });

console.log('moving');
all('a mark goes as far as the pointer, whatever way the picture is turned', (p) => { const [x, y] = at(rect, p), [tx, ty] = at(s.moved(rect, 30, -20, p, [W, H]), p); return near([tx - x, ty - y], [30, -20]); });
expect('its middle stays on the picture', near(at(s.moved(rect, 5000, -5000, plain, [W, H]), plain), [W, 0]));

const put = (cx, cy, w = 200) => { const m = s.kept({ ...rect, w, cx, cy }, plain, [W, H], [W, H]); return [m.cx, m.cy]; };
expect('one that grew over the right or bottom edge is moved back onto the picture', near(put(1150, 300), [1100, 300]) && near(put(600, 780), [600, 760]) && near(put(400, 300), [400, 300]));
expect('but never further than its left side allows', near(put(900, 300, 1400), [700, 300]), String(put(900, 300, 1400)));

console.log('mirroring');
all('another picture flipped across leans the other way in the same place, and twice is as it was', (p) => {
  const image = { ...rect, kind: 'image', angle: 20, flipH: false, flipV: false }, once = s.mirrored(image, 'flipH', p), twice = s.mirrored(once, 'flipH', p), turn = (m) => s.boxOf(m, p).angle;
  const lean = ((turn(once) + turn(image)) % 360 + 360) % 360;
  return once.flipH && !once.flipV && near(at(once, p), at(image, p)) && Math.min(lean, 360 - lean) < 0.1 && !twice.flipH && Math.abs((twice.angle - image.angle) % 360) < 0.1;
});

console.log('resizing');
all('another picture keeps its shape', (p) => { const { w, h } = s.resized({ kind: 'image', image: 'a', name: 'a.png', cx: 600, cy: 400, w: 200, h: 80, angle: 20, size: 0 }, [1, 1], 60, 5, false, p); return Math.abs(w - 200) > 5 && near([w / h], [2.5], 0.01); });
all('a corner follows the pointer and the opposite one stays', (p) => {
  const from = s.boxOf(rect, p), to = s.boxOf(s.resized(rect, [1, 1], 40, 30, false, p), p), turn = from.angle * Math.PI / 180;
  const corner = (b, x, y) => [b.cx + x * b.w / 2 * Math.cos(turn) - y * b.h / 2 * Math.sin(turn), b.cy + x * b.w / 2 * Math.sin(turn) + y * b.h / 2 * Math.cos(turn)];
  const [ax, ay] = corner(from, 1, 1), [bx, by] = corner(to, 1, 1);
  return near(corner(from, -1, -1), corner(to, -1, -1)) && near([bx - ax, by - ay], [40, 30]);
});
const even = s.resized(rect, [1, 1], 100, 0, true, plain);
expect('Shift keeps the shape', near([even.w / even.h], [rect.w / rect.h], 0.01) && even.w > rect.w);
const stroke = s.stroke({ kind: 'pen', size: 10, colour: '#000000' }, [[100, 100], [150, 140], [200, 100]], plain);
expect('a stroke has a box that holds its line', near([stroke.cx, stroke.cy, stroke.w, stroke.h], [150, 120, 110, 50]));
const level = s.resized({ ...rect, h: 0 }, [1, 1], 100, 0, true, plain);
expect('a shape with no height grows along its width only', near([level.w, level.cx], [300, 650]) && level.h < 20 && Math.abs(level.cy - 400) < 20, JSON.stringify(level));
const wide = s.resized(stroke, [1, 1], 100, 0, false, plain);
expect('and its points spread with it, its line as thick as it was', near(wide.points[0], [-100, -20]) && near(wide.points[2], [100, -20]) && wide.size === 10, JSON.stringify(wide));
const flat = s.stroke({ kind: 'marker', size: 10, colour: '#000000' }, [[100, 100], [200, 100]], plain);
expect('a level stroke can be made longer', near(s.resized(flat, [1, 1], 50, 20, false, plain).points[1], [75, 0]));
expect('a thicker line grows the box of its stroke', near([s.sized(stroke, 20).w, s.sized(stroke, 20).size], [120, 20]));

console.log('lines');
all('an end follows the pointer and the other stays', (p) => {
  const drawn = s.between(line, [100, 100], [300, 180], p), longer = s.resized(drawn, [1, 0], 50, 40, false, p), start = s.resized(drawn, [-1, 0], -20, 10, false, p);
  const box = (b) => { const { cx, cy, w, angle } = s.boxOf(b, p), t = angle * Math.PI / 180; return [cx - Math.cos(t) * w / 2, cy - Math.sin(t) * w / 2, cx + Math.cos(t) * w / 2, cy + Math.sin(t) * w / 2]; };
  return near(box(drawn), [100, 100, 300, 180]) && near(box(longer), [100, 100, 350, 220]) && near(box(start), [80, 110, 300, 180]);
});
expect('Shift keeps a line to whole steps', near(s.straight([0, 0], [100, 4]), [100, 0]) && near(s.straight([0, 0], [70, 72]), [71, 71]) && near(s.square([10, 10], [60, 30]), [60, 60]) && near(s.square([10, 10], [0, 40]), [-20, 40]));

console.log('turning');
all('a mark turned to an angle has it on the shown picture', (p) => near([((s.boxOf(s.turned(rect, 40, false, p), p).angle - 40) % 360 + 540) % 360 - 180], [0]));
expect('Shift turns in steps of 15 degrees, and near a quarter it is drawn to it', near([s.turned(rect, 40, true, plain).angle, s.turned(rect, 88, false, plain).angle, s.turned(rect, 80, false, plain).angle], [45, 90, 80]));

console.log('lining up');
const pull = (cx, cy) => { const { dx, dy, x, y } = s.aligned({ ...rect, cx, cy }, plain, [W, H], 6); return [dx, dy, x, y]; };
expect('the middle of a mark is drawn to the middle of the picture', JSON.stringify(pull(604, 397)) === JSON.stringify([-4, 3, 600, 400]), JSON.stringify(pull(604, 397)));
expect('its side to the edge, and nothing further away', JSON.stringify(pull(103, 300)) === JSON.stringify([-3, 0, 0, null]), JSON.stringify(pull(103, 300)));

console.log('what a press finds');
const covers = (mark, x, y, slack = 0) => marks.covers(mark, plain, [x, y], slack);
all('a bent line goes through the point it was pulled to, and is found there', (p) => {
  const flat = s.between(line, [300, 300], [500, 380], p), [x, y] = s.boxOf(flat, p).cx > 0 && [370, 420], arc = s.bent(flat, [x, y], 5, p);
  const { cx, cy, angle } = s.boxOf(arc, p), turn = angle * Math.PI / 180, off = (y - cy) * Math.cos(turn) - (x - cx) * Math.sin(turn);
  return arc.bend !== 0 && marks.covers(arc, p, [cx - Math.sin(turn) * off, cy + Math.cos(turn) * off], 1) && !marks.covers(arc, p, [cx, cy], 1) && s.bent(arc, [cx + 1, cy], 5, p).bend === 0;
});
all('the box round a bent arrow touches it on every side', (p) => {
  const arrow = { ...s.between({ ...line, kind: 'arrow' }, [300, 300], [600, 420], p), bend: 0.4 }, [left, top, right, bottom] = marks.bounds(arrow, p);
  const found = (x0, y0, x1, y1) => Array.from({ length: 2001 }, (_, i) => [x0 + (x1 - x0) * i / 2000, y0 + (y1 - y0) * i / 2000]).some((point) => marks.covers(arrow, p, point, 0.5));
  return [[left, top, right, top], [left, bottom, right, bottom], [left, top, left, bottom], [right, top, right, bottom]].every(([a, b, c, d]) => found(a, b, c, d))
    && ![[left, top - 2, right, top - 2], [left, bottom + 2, right, bottom + 2], [left - 2, top, left - 2, bottom], [right + 2, top, right + 2, bottom]].some(([a, b, c, d]) => found(a, b, c, d));
});
expect('a line bends as far as half its length', s.bent(s.between(line, [300, 300], [500, 300], plain), [400, 900], 5, plain).bend === 0.5);
expect('a stroke is found along its line', covers(stroke, 100, 102) && covers(stroke, 150, 137) && !covers(stroke, 150, 100));
all('a mark is found where it is shown', (p) => { const turned = { ...stroke, angle: 25 }; const [x, y] = p.toShown([turned.cx, turned.cy]); return marks.covers({ ...turned, points: [[-50, 0], [50, 0]] }, p, [x, y]) && !marks.covers({ ...turned, points: [[-50, 0], [50, 0]] }, p, [x + 300, y]); });

console.log('order');
const pile = [{ ...rect, cx: 200 }, { ...rect, cx: 900 }, { ...rect, cx: 260 }];
const up = s.restacked(pile, 0, 1, plain);
expect('a mark goes past the next one it touches', up.at === 2 && up.marks.map((m) => m.cx).join() === '900,260,200', JSON.stringify(up));
expect('and no further when it touches none', s.restacked(pile, 1, 1, plain) === null && s.restacked(pile, 0, -1, plain) === null);

console.log('in the edit');
const edit = { ...model.neutral(), exposure: 1, marks: [rect] };
expect('marks are not an adjustment, and are not carried to another picture', !model.adjusted({ ...model.neutral(), marks: [rect] }) && model.adjusted(edit) && !('marks' in JSON.parse(model.copy(edit))) && model.paste({ ...model.neutral(), marks: [line] }, model.copy(edit)).marks[0] === line);
const history = model.createHistory();
const typed = (text) => history.commit({ ...model.neutral(), marks: text ? [{ ...rect, text }] : [] }, 'typing', true);
typed('a'); typed('ab');
expect('typing is one step', history.canUndo() && (history.undo(), history.current().marks.length === 0) && !history.canUndo());
history.redo(); typed('');
expect('and none at all when everything typed is taken away', !history.canUndo());

finish();
