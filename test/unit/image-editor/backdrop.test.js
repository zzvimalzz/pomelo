// SPDX-License-Identifier: AGPL-3.0-or-later
// What follows from a backdrop without drawing it: the page round the picture, the corners, the shadows, the styles, and what of a stored one is kept.
//   node test/unit/image-editor/backdrop.test.js
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const { editorBackdropModel: b } = loadPageScripts('src/features/image-editor/ui/geometry.js', 'src/features/image-editor/ui/backdrop-model.js');
const page = (patch, w = 1200, h = 900) => b.pageOf({ ...b.NONE, ...patch }, w, h);
const is = (made, width, height, x, y) => made.width === width && made.height === height && made.x === x && made.y === y;
const near = (a, c, by = 1e-6) => Math.abs(a - c) <= by;

console.log('the page');
expect('without a backdrop it is the picture', is(page({}), 1200, 900, 0, 0) && b.isNone(b.NONE));
expect('padding is a share of the short side, the same on every side', is(page({ pad: 10 }), 1380, 1080, 90, 90) && is(page({ pad: 40 }, 500, 3000), 900, 3400, 200, 200));
expect('a shape adds only the room it needs', is(page({ page: '1:1' }), 1200, 1200, 0, 150) && is(page({ page: '16:9' }), 1600, 900, 200, 0) && is(page({ page: '9:16' }), 1200, 2133, 0, 617) && is(page({ page: '4:5' }), 1200, 1500, 0, 300));
expect('the padding is inside the shape', is(page({ page: '1:1', pad: 10 }), 1380, 1380, 90, 240));
expect('the picture can be put anywhere from edge to edge', is(page({ page: '1:1', at: [0, -1] }), 1200, 1200, 0, 0) && is(page({ page: '1:1', at: [0, 1] }), 1200, 1200, 0, 300) && is(page({ pad: 10, at: [1, -1] }), 1380, 1080, 180, 0));
const wide = page({ pad: 40, page: '9:16' }, 16000, 4000), full = page({ pad: 40 }, 16384, 16384);
expect('no side is longer than what can be saved', wide.width <= 16384 && wide.height <= 16384 && wide.width >= 16000 && is(full, 16384, 16384, 0, 0), JSON.stringify([wide, full]));
expect('a picture of one pixel has a page', is(page({ pad: 40, page: '1:1' }, 1, 1), 1, 1, 0, 0));

console.log('a free page');
const [W, H] = [1200, 900], look = { ...b.NONE, pad: 10 }, was = { ...b.pageOf({ ...look, page: '16:9' }, W, H) };
const free = b.freed(look, W, H, was);
const same = (a, c) => JSON.stringify(a) === JSON.stringify(c);
const pull = (from, handle, dx, dy, ratio = null) => b.pulled(from, W, H, b.pageOf(from, W, H), handle, dx, dy, ratio);
expect('it begins as the page it was', free.page === 'free' && same(b.pageOf(free, W, H), was));
expect('the padding goes on round it', is(b.pageOf({ ...free, pad: 20 }, W, H), was.width + 180, was.height + 180, was.x + 90, was.y + 90));
expect('a side moves alone, and a corner moves two', same(b.pageOf(pull(free, 'e', 100, 50), W, H), { ...was, width: was.width + 100 }) && same(b.pageOf(pull(free, 'nw', -40, -30), W, H), { width: was.width + 40, height: was.height + 30, x: was.x + 40, y: was.y + 30 }));
const cutOff = b.pageOf(pull(free, 'e', -600, 0), W, H);
expect('it can cut the picture off', cutOff.width === was.width - 600 && cutOff.width - cutOff.x < W && cutOff.x === was.x);
expect('a tenth of the picture stays, whichever side is moved', ['e', 'w', 'n', 's', 'se', 'nw'].every((handle) => { const p = b.pageOf(pull(free, handle, handle.includes('e') ? -9e4 : 9e4, handle.includes('s') ? -9e4 : 9e4), W, H); return Math.min(p.width - p.x, W) - Math.max(-p.x, 0) >= 120 && Math.min(p.height - p.y, H) - Math.max(-p.y, 0) >= 90; }));
expect('no side becomes longer than twice the longer one of the picture', ['e', 'w', 'n', 's'].every((handle) => { const p = b.pageOf(pull(free, handle, handle === 'w' ? -9e4 : 9e4, handle === 'n' ? -9e4 : 9e4), W, H); return Math.max(p.width, p.height) === 2 * W; }));
const large = b.freed({ ...b.NONE, pad: 40 }, W, H, b.pageOf({ ...b.NONE, pad: 40, page: '9:16' }, W, H));
expect('but a page that is longer already keeps its size', b.pageOf(large, W, H).height > 2 * W && b.pageOf(pull(large, 's', 0, 500), W, H).height === b.pageOf(large, W, H).height);
const held = b.pageOf(pull(free, 'se', 160, 0, was.width / was.height), W, H);
expect('a corner can keep the shape', near(held.width / held.height, was.width / was.height, 0.002) && held.width > was.width);
const wideShot = b.pageOf(b.freed(b.NONE, 4000, 1000, { width: 1000, height: 1000, x: -2900, y: 0 }), 4000, 1000);
expect('one made on another picture still shows some of this one', wideShot.width === 1000 && [[500, 500], [300, 4000], [1, 1]].every(([w, h]) => { const p = b.pageOf(b.freed(b.NONE, 4000, 1000, wideShot), w, h); return p.width >= 1 && p.height >= 1 && p.x > -w && p.y > -h; }));

console.log('the place of the picture');
const move = (from, x, y) => b.pageOf(b.movedTo(from, W, H, x, y), W, H);
expect('on a page of a shape it goes from edge to edge', move({ ...b.NONE, page: '1:1' }, 50, 9e4).y === 300 && move({ ...b.NONE, page: '1:1' }, 50, 9e4).x === 0 && move({ ...b.NONE, page: '1:1' }, 0, 40).y === 40);
const over = move(free, 9e4, -50);
expect('on a free page it can go over the edge, and the page keeps its size', over.width === was.width && over.height === was.height && over.x === was.width - 120 && over.y === -50);

console.log('an image behind it');
const cover = (fill, size = [2000, 1000]) => b.coverOf(fill, { width: 1000, height: 1000 }, size);
expect('it covers the page, from its middle', same(cover({ zoom: 100, at: [0, 0] }), { scale: 1, share: [0.5, 1], middle: [0.5, 0.5] }));
expect('a larger one shows less of itself', same(cover({ zoom: 200, at: [0, 0] }).share, [0.25, 0.5]) && cover({ zoom: 200, at: [0, 0] }).scale === 2);
expect('and never leaves the edge of the page', cover({ zoom: 100, at: [1, 1] }).middle.join() === '0.25,0.5' && cover({ zoom: 100, at: [-1, 0] }).middle.join() === '0.75,0.5');

console.log('the corners');
const corner = b.cornerOf(20, 1000, 800);
// Where the curve crosses the diagonal of the corner, against the quarter circle of the same radius.
const cut = ({ reach, power }) => reach * (1 - 2 ** (-1 / power)), circle = (radius) => radius * (1 - Math.SQRT1_2);
expect('they begin half a radius earlier than a quarter circle and cut off as much', near(corner.radius, 80) && near(corner.reach, 80 * 1.528665) && near(cut(corner), circle(80)) && corner.power > 2);
const round = b.cornerOf(100, 800, 800);
expect('fully round is a circle', near(round.reach, 400) && near(round.power, 2));
expect('and in between it goes from one to the other', [70, 80, 90].every((v) => { const c = b.cornerOf(v, 800, 800); return c.reach === 400 && c.power > 2 && c.power < 4 && near(cut(c), circle(c.radius)); }));
const line = b.outlineOf({ backdrop: { ...b.NONE, corners: 20 }, cutout: null }, 1000, 800);
expect('the outline is that curve all the way round', line.length === 100 && line.every(([x, y]) => x >= 0 && x <= 1000 && y >= 0 && y <= 800) && near(line[12][0], cut(corner), 0.01) && near(line[12][1], cut(corner), 0.01), String(line[12]));
expect('a picture without rounded corners has none, and neither has a cut-out', b.outlineOf({ backdrop: b.NONE, cutout: null }, 9, 9) === null && b.outlineOf({ backdrop: { ...b.NONE, corners: 20 }, cutout: {} }, 9, 9) === null);

console.log('the shadows');
const cast = (patch, w = 1000, h = 1000) => b.shadows({ ...b.NONE, lift: 60, ...patch }, w, h);
const [tight, broad] = cast({});
expect('a tight one and a wide soft one, both straight down', tight.sigma * 5 < broad.sigma && near(tight.x, 0) && near(broad.x, 0) && tight.y > 0 && broad.y > tight.y);
const [low, high] = [cast({ lift: 20 }), cast({ lift: 90 })];
expect('Lift makes both larger, further and stronger', [0, 1].every((i) => ['sigma', 'y', 'alpha'].every((key) => high[i][key] > low[i][key])));
expect('and they come in from nothing', cast({ lift: 0 }).every(({ alpha }) => alpha === 0) && cast({ lift: 1 }).every(({ alpha }) => alpha < 0.03));
expect('they are measured against the picture', near(cast({}, 4000, 4000)[1].sigma, broad.sigma * 4));
expect('Softness widens, Distance moves and Strength darkens the wide one', cast({ softness: 100 })[1].sigma > broad.sigma && near(cast({ distance: 100 })[1].y, broad.y * 2) && cast({ distance: 0 })[1].y === 0 && near(cast({ strength: 25 })[1].alpha, broad.alpha / 2));
const left = cast({ direction: 270 })[1];
expect('Direction turns them', near(left.x, -broad.y) && near(left.y, 0));
expect('neither is ever black', cast({ lift: 100, strength: 100 }).every(({ alpha }) => alpha <= 0.95));

console.log('the styles');
expect('there are six and none', b.STYLES.map(({ name }) => name).join() === 'None,Clean,Studio,Glow,Night,Float,Flat');
const placed = { ...b.NONE, page: '1:1', at: [0.5, 0], free: [1, 0, 0, 0] };
expect('a style sets every control but the page and the place', b.STYLES.every((style) => { const made = b.styled(placed, style); return made.page === '1:1' && made.at[0] === 0.5 && made.free[0] === 1 && b.styleOf(made) === style; }));
expect('a control moved by hand is no style', b.styleOf({ ...b.styled(b.NONE, b.STYLES[2]), pad: 14 }) === null);
expect('every fill of a style exists', b.STYLES.every(({ set: { fill } }) => !fill || fill.kind !== 'gradient' || b.GRADIENTS[fill.value]) && Object.keys(b.GRADIENTS).length === 12);

console.log('from one to another');
const from = b.styled(b.NONE, b.STYLES[1]), to = b.styled({ ...b.NONE, page: '1:1' }, b.STYLES[5]);
const half = b.laid({ ...to, from, share: 0.5 }, 1200, 900), start = b.laid({ ...to, from, share: 0 }, 1200, 900), end = b.laid({ ...to, from, share: 1 }, 1200, 900);
expect('it begins at the one and ends at the other', start.pad === from.pad && end.pad === to.pad && JSON.stringify(start.sheet) === JSON.stringify(b.pageOf(from, 1200, 900)) && JSON.stringify(end.sheet) === JSON.stringify(b.pageOf(to, 1200, 900)));
expect('with both fills on the way', half.pad === (from.pad + to.pad) / 2 && half.fills[0] === from.fill && half.fills[1] === to.fill && half.share === 0.5);
expect('the direction goes the short way round', b.laid({ ...b.NONE, direction: 10, from: { ...b.NONE, direction: 350 }, share: 0.5 }, 9, 9).direction === 360);

console.log('what is stored');
const kept = { ...to, tinted: true };
expect('a backdrop is kept as it is', JSON.stringify(b.clean({ ...kept, at: [0, 0] })) === JSON.stringify(kept));
expect('what makes no sense is neutral', [null, 7, [], { pad: 'x', page: 'toString', fill: { kind: 'gradient', value: 'constructor' }, tinted: 1 }, { fill: { kind: 'colour', value: 'red' } }, { fill: 'blur' }].every((raw) => b.isNone(b.clean(raw))));
expect('numbers stay in their range', b.clean({ pad: 900, corners: -4 }).pad === 40 && b.clean({ pad: 900, corners: -4 }).corners === 0);
expect('an image of the user\'s, which goes with the window, is not kept, and neither is the place', b.clean({ fill: { kind: 'picture', value: 'x' }, at: [1, 1] }).fill === null && b.clean({ at: [1, 1] }).at.join() === '0,0');

expect('a free page is kept, unless its sides make no sense', same(b.clean(free), free) && [undefined, [1, 2, 3], [1, 2, 3, 'x'], [1, 2, 3, Infinity]].every((sides) => b.isNone(b.clean({ page: 'free', free: sides }))) && b.pageOf(b.clean({ page: 'free', free: [1e9, -1e9, 1e9, -1e9] }), W, H).width <= 16384);

console.log('clear parts');
const seen = (patch, cutout = null) => b.seeThrough({ backdrop: { ...b.NONE, ...patch }, cutout }, 1200, 900);
expect('there are some round a picture with no fill', !seen({}) && seen({ pad: 5 }) && seen({ corners: 5 }) && seen({ page: '1:1' }) && !seen({ page: 'free', free: [-0.1, -0.1, 0, 0] }) && seen({ page: 'free', free: [-0.1, 0, 0.1, 0] }) && seen({}, {}) && !seen({ lift: 50 }));
expect('and none with one', !seen({ pad: 5, corners: 5, fill: { kind: 'blur' } }) && !seen({ fill: { kind: 'glow' } }, {}));

finish();
