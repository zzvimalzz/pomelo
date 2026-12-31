// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the player is on the screens. It hangs from a point on a free edge, and its window reaches from that edge as far as the open player needs.
const BOX = { width: 488, height: 152 };
const PANE = { x: 0, y: 10, width: 392, height: 132, radius: 34 };
const GAP = 14, SHADOW = 44, UNDER_TAG = 40, TAG_DEPTH = 38;
const WINDOW = { width: BOX.width + 2 * SHADOW, height: BOX.height + 2 * SHADOW };
const SIDES = ['right', 'left', 'top', 'bottom'];
const CORNER = { right: 84, left: 84, top: 150, bottom: 150 };
const TAGS = 300;
const FIRST = { side: 'right', part: 0.38 };
const TASKBAR = 120;
const RECORD = 76;

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const isFlat = (side) => side === 'top' || side === 'bottom';
const holds = (r, { x, y }) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
const touches = (r, point) => holds({ ...r, width: r.width + 1, height: r.height + 1 }, point);

function onEdge({ bounds: b, workArea: a }, side, { x, y }) {
  const corner = CORNER[side], middle = Math.round(b.x + b.width / 2);
  if (side === 'top' && Math.abs(x - middle) < TAGS) return { x: middle, y: a.y, inTag: true };
  if (isFlat(side)) return { x: Math.round(clamp(x, a.x + corner, a.x + a.width - corner)), y: side === 'top' ? a.y : a.y + a.height };
  return { x: side === 'left' ? a.x : a.x + a.width, y: Math.round(clamp(y, a.y + corner, a.y + a.height - corner)) };
}

function isShared(screen, side, { x, y }, screens) {
  const b = screen.bounds;
  const beyond = { left: { x: b.x - 1, y }, right: { x: b.x + b.width, y }, top: { x, y: b.y - 1 }, bottom: { x, y: b.y + b.height } }[side];
  return screens.some((other) => holds(other.bounds, beyond));
}

const distance = (a, side, { x, y }) => ({ left: x - a.x, right: a.x + a.width - x, top: y - a.y, bottom: a.y + a.height - y })[side];

function nearest(point, screens) {
  const screen = screens.find((s) => holds(s.bounds, point)) ?? screens[0];
  const docks = SIDES.map((side) => ({ side, ...onEdge(screen, side, point), away: distance(screen.workArea, side, point) }));
  const free = docks.filter((dock) => !isShared(screen, dock.side, dock, screens));
  return (free.length ? free : docks).reduce((best, dock) => (dock.away < best.away ? dock : best));
}

const withoutBar = (screens, filled) => screens.map((s) => (filled.some((point) => holds(s.bounds, point)) ? { bounds: s.bounds, workArea: s.bounds, filled: true } : s));

const screenOf = (dock, screens) => screens.find((s) => touches(s.workArea, dock) && distance(s.workArea, dock.side, dock) === 0) ?? screens[0];

function dockFor(saved, screens) {
  const known = SIDES.includes(saved?.side) && Number.isFinite(saved.x) && Number.isFinite(saved.y);
  const screen = known && screens.find((s) => touches(s.bounds, saved) && distance(s.bounds, saved.side, saved) < TASKBAR && !isShared(s, saved.side, saved, screens));
  if (screen) return { side: saved.side, ...onEdge(screen, saved.side, saved) };
  const { x, y, height } = screens[0].workArea;
  return { side: FIRST.side, ...onEdge(screens[0], FIRST.side, { x, y: y + height * FIRST.part }) };
}

function boxFrom({ side, x, y, inTag }, screens) {
  const { workArea: a } = screenOf({ side, x, y }, screens);
  if (isFlat(side)) return { x: clamp(x - BOX.width / 2, a.x + GAP, a.x + a.width - BOX.width - GAP) - x, y: inTag ? UNDER_TAG : side === 'top' ? GAP : -BOX.height - GAP };
  return { x: side === 'left' ? GAP : -BOX.width - GAP, y: clamp(y - BOX.height / 2, a.y + GAP, a.y + a.height - BOX.height - GAP) - y };
}

function originOf(side, box) {
  if (isFlat(side)) return { x: SHADOW - box.x, y: side === 'top' ? 0 : WINDOW.height };
  return { x: side === 'left' ? 0 : WINDOW.width, y: SHADOW - box.y };
}

function windowAt(dock, box) {
  const from = originOf(dock.side, box);
  return { x: dock.x - from.x, y: dock.y - from.y, ...WINDOW };
}

function paneInside(side, box) {
  const from = originOf(side, box), left = from.x + box.x + (side === 'left' ? BOX.width - PANE.width : PANE.x), top = from.y + box.y + PANE.y;
  return [left, top, WINDOW.width - left - PANE.width, WINDOW.height - top - PANE.height];
}

function recordAt({ side, x, y }, box, open) {
  return open ? { x: x + box.x + (side === 'left' ? RECORD : BOX.width - RECORD), y: y + box.y + RECORD, size: 1 } : { side, x, y, size: 0.3 };
}

function shapeFor(mode, side, box, inTag) {
  if (inTag) return mode === 'open' ? { x: 0, y: TAG_DEPTH, width: WINDOW.width, height: WINDOW.height - TAG_DEPTH } : { x: 0, y: 0, width: 1, height: 1 };
  if (mode === 'open') return { x: 0, y: 0, ...WINDOW };
  const from = originOf(side, box), [depth, reach] = mode === 'rest' ? [40, 58] : isFlat(side) ? [54, 148] : [264, 46];
  if (isFlat(side)) return { x: from.x - reach, y: side === 'top' ? 0 : from.y - depth, width: 2 * reach, height: depth };
  return { x: side === 'left' ? 0 : from.x - depth, y: from.y - reach, width: depth, height: 2 * reach };
}

module.exports = { WINDOW, BOX, PANE, nearest, withoutBar, screenOf, dockFor, windowAt, originOf, boxFrom, paneInside, recordAt, shapeFor };
