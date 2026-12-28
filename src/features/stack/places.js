// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the pile, the open card and the cross are on the screens. The sizes are those of ui/stack.css.
const PILE = { width: 160, height: 172 };
const MARGIN = 32;
const RIM = 7;
const RADIUS = 26;
const SHADOW = 20;
const CROSS = { width: 128, height: 128 };
const HEAD = 44, TILE = 114, GAP = 8, FOOT = 12, ROWS = 3;
const CORNER = { x: 20, y: 24 };

function cardSize(count) {
  const rows = Math.min(ROWS, Math.max(1, Math.ceil(count / 3)));
  return { width: 340 + 2 * (RIM + MARGIN), height: HEAD + rows * TILE + (rows - 1) * GAP + FOOT + 2 * (RIM + MARGIN) };
}

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const within = (r, area) => ({
  ...r,
  x: Math.round(clamp(r.x, area.x - SHADOW, area.x + area.width - r.width + SHADOW)),
  y: Math.round(clamp(r.y, area.y - SHADOW, area.y + area.height - r.height + SHADOW)),
});
const middle = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const around = (point, size) => ({ x: point.x - size.width / 2, y: point.y - size.height / 2, ...size });

function pilePlace(saved, areas) {
  const [main] = areas;
  const known = Number.isFinite(saved?.x) && Number.isFinite(saved?.y);
  const pile = known ? { x: saved.x, y: saved.y, ...PILE } : { x: main.x + main.width - PILE.width - CORNER.x, y: main.y + main.height - PILE.height - CORNER.y, ...PILE };
  const { x, y } = middle(pile);
  return within(pile, areas.find((a) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) ?? main);
}

const crossPlace = (area) => within({ x: area.x + (area.width - CROSS.width) / 2, y: area.y + area.height - CROSS.height + 4, ...CROSS }, area);
const isOver = (point, cross) => Math.hypot(point.x - middle(cross).x, point.y - middle(cross).y) < 48;

module.exports = { PILE, MARGIN, RADIUS, cardSize, within, middle, around, pilePlace, crossPlace, isOver };
