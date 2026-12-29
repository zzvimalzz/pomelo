// SPDX-License-Identifier: AGPL-3.0-or-later
// The page of the player in the hand: the record follows the pointer, the edge bulges out to meet it, and let go it flies there and goes in.
const api = window.carry, bud = window.pomeloBud, sound = window.pomeloSound, record = window.pomeloRecord(document.getElementById('ball'));
const FOLLOWS = 22, NEARS = 70, SIZES = 90, HELD = 0.72, OVER = 0.5, PULL = 210, BRAKE = 25, INSIDE = 16, REACH = 120, LANDS_MS = 700, HALF = 76;
const BUD = { depth: 28, half: 30, corner: 24, shoulder: 16 };
const { style } = document.getElementById('ball');
const still = matchMedia('(prefers-reduced-motion: reduce)');

let at = { x: 0, y: 0 }, to = null, speed = { x: 0, y: 0 }, edge = null, dock = null, near = 0, size = 1, lean = 0, turn = 0;
let phase = 'held', since = 0, last = 0, playing = false;

const ease = (from, goal, ms, over) => (still.matches ? goal : from + (goal - from) * (1 - Math.exp(-ms / over)));

function follow(ms) {
  const next = { x: ease(at.x, to.x, ms, FOLLOWS), y: ease(at.y, to.y, ms, FOLLOWS) };
  speed = { x: (next.x - at.x) / ms * 1000, y: (next.y - at.y) / ms * 1000 };
  at = next;
  near = ease(near, to.near, ms, NEARS);
  size = ease(size, to.over ? OVER : HELD, ms, SIZES);
}

function fly(ms, now) {
  const seconds = ms / 1000, away = Math.hypot(to.x - at.x, to.y - at.y);
  for (const way of ['x', 'y']) {
    speed[way] += ((to[way] - at[way]) * PULL - speed[way] * BRAKE) * seconds;
    at[way] += speed[way] * seconds;
  }
  near = ease(near, 1, ms, NEARS);
  size = Math.min(size, 0.22 + (HELD - 0.22) * Math.min(1, away / REACH));
  if (away > INSIDE && now - since < LANDS_MS && !still.matches) return;
  phase = 'landed';
  style.opacity = 0;
  near = 0;
  api.landed();
}

function draw(ms) {
  const fast = Math.hypot(speed.x, speed.y), part = Math.min(fast / 14000, 0.12);
  lean = ease(lean, part, ms, 50);
  if (fast > 30) turn = Math.atan2(speed.y, speed.x);
  style.transform = `translate(${(at.x - HALF).toFixed(2)}px, ${(at.y - HALF).toFixed(2)}px) scale(${size.toFixed(3)})`;
  record.drop.style.transform = `rotate(${turn}rad) scale(${1 + lean}, ${1 - lean * 0.7}) rotate(${-turn}rad)`;
  if (!still.matches) record.roll(speed.x * ms / 1000 * 0.8);
  if (still.matches) sound.hold(playing); else sound.step(ms, playing);
  record.paint(ms);
  if (!dock) return;
  edge = { side: dock.side, x: ease(edge.x, dock.x, ms, FOLLOWS), y: ease(edge.y, dock.y, ms, FOLLOWS) };
  bud.move(edge);
  bud.toward({ depth: near * 38, half: 20 + near * 34, corner: 30, shoulder: 10 + near * 18 });
}

function run(now) {
  const ms = Math.max(1, Math.min(now - last, 34));
  last = now;
  if (phase === 'held') follow(ms);
  if (phase === 'landing') fly(ms, now);
  if (phase === 'dropped') size = ease(size, 0, ms, 45);
  draw(ms);
  requestAnimationFrame(run);
}

function meet(next) {
  if (edge && edge.side !== next.side) near = 0;
  if (edge?.side !== next.side) edge = next;
  dock = next;
}

api.onTake(async ({ from, cover, plays }) => {
  playing = plays;
  at = { x: from.x, y: from.y };
  size = from.size;
  to ??= { ...at, near: 0 };
  if (size < 1) { near = 1; bud.from(BUD); }
  await record.show(cover);
  document.body.style.visibility = '';
  last = performance.now();
  requestAnimationFrame(run);
  requestAnimationFrame(() => requestAnimationFrame(api.shown));
});
api.onTo((next) => {
  if (phase !== 'held') return;
  to = next;
  meet(next.edge);
});
api.onLand((place) => {
  phase = 'landing';
  since = performance.now();
  to = place;
  meet(place);
});
api.onDrop(() => { phase = 'dropped'; });
api.onLoud((loud) => sound.hear(loud));
api.onLeave(() => {
  document.body.style.visibility = 'hidden';
  requestAnimationFrame(() => requestAnimationFrame(api.left));
});
api.onEnter(({ x, y }) => {
  at = { x: at.x + x, y: at.y + y };
  document.body.style.visibility = '';
});
document.body.style.visibility = 'hidden';
api.ready();
