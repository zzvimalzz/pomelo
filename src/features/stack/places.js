// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the pile and the open card are on the screens. The sizes are those of ui/stack.css and ui-shared/stack-look.css.
const PILES = { small: { width: 134, height: 144 }, medium: { width: 160, height: 172 }, large: { width: 188, height: 202 } };
const MARGIN = 32;
const RIM = 7;
const RADIUS = 26;
const SHADOW = 20;
const HEAD = 44, TILE = 114, GAP = 8, FOOT = 12, ROWS = 3;
const CORNER = { x: 20, y: 64 };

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

const savedFrom = (pile) => { const { x, y } = around(middle(pile), PILES.medium); return { x, y }; };

function pilePlace(saved, areas, size) {
  const [main] = areas, pile = PILES[size];
  const known = Number.isFinite(saved?.x) && Number.isFinite(saved?.y);
  const { x, y } = middle(known ? { ...saved, ...PILES.medium } : { x: main.x + main.width - pile.width - CORNER.x, y: main.y + main.height - pile.height - CORNER.y, ...pile });
  return within(around({ x, y }, pile), areas.find((a) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height) ?? main);
}

module.exports = { PILES, MARGIN, RADIUS, cardSize, within, middle, around, savedFrom, pilePlace };
