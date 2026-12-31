// SPDX-License-Identifier: AGPL-3.0-or-later
// The page of the player in the hand: the record drips out of the edge, follows the pointer, and let go it flies to an edge and goes in.
const api = window.carry, bud = window.pomeloBud, sound = window.pomeloSound, waves = window.pomeloWaves, neck = window.pomeloNeck, record = window.pomeloRecord(document.getElementById('ball'));
const FOLLOWS = 22, NEARS = 70, SIZES = 90, HELD = 0.72, OVER = 0.5, PULL = 210, BRAKE = 25, INSIDE = 16, REACH = 120, LANDS_MS = 700, OPENS_MS = 200, HALF = 76;
const DISK = 54, STICKS = 60, JOLT = 0.16, SEED = 0.3, HIDDEN = 12, SEEN = 40, FLAT = { depth: 0, half: 36, corner: 0, shoulder: 14 }, MELTS = 62, TAG = { deep: 28, foot: 32 };
const { style } = document.getElementById('ball'), slice = document.getElementById('slice');
const still = matchMedia('(prefers-reduced-motion: reduce)');

let at = { x: 0, y: 0 }, to = null, speed = { x: 0, y: 0 }, edge = null, dock = null, near = 0, size = 1, lean = 0, turn = 0;
let grips = 0, brokeAt = -1e9, rest = null;
let phase = 'held', since = 0, last = 0, playing = false;

const ease = (from, goal, ms, over) => (still.matches ? goal : from + (goal - from) * (1 - Math.exp(-ms / over)));

const clamp = (v) => Math.max(0, Math.min(v, 1));

function place() {
  if (!edge) return [0, 1000];
  const x = at.x - edge.x, y = at.y - edge.y;
  return { right: [y, -x], left: [y, x], top: [x, y], bottom: [x, -y] }[edge.side];
}

function follow(ms) {
  const next = { x: ease(at.x, to.x, ms, FOLLOWS + grips), y: ease(at.y, to.y, ms, FOLLOWS + grips) };
  speed = { x: (next.x - at.x) / ms * 1000, y: (next.y - at.y) / ms * 1000 };
  at = next;
  near = ease(near, to.near, ms, NEARS);
  size = ease(size, to.over ? OVER : HELD * (0.55 + 0.45 * clamp(place()[1] / 60)), ms, SIZES);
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
  neck.let();
  style.opacity = 0;
  near = 0;
  api.landed();
}

function draw(ms) {
  const fast = Math.hypot(speed.x, speed.y), part = Math.min(fast / 14000, 0.12);
  lean = ease(lean, part, ms, 50);
  const after = performance.now() - brokeAt, shake = still.matches ? 0 : JOLT * Math.exp(-after / 130) * Math.cos(after / 38);
  if (fast > 30) turn = Math.atan2(speed.y, speed.x);
  style.transform = `translate(${(at.x - HALF).toFixed(2)}px, ${(at.y - HALF).toFixed(2)}px) scale(${size.toFixed(3)})`;
  record.drop.style.transform = `rotate(${turn}rad) scale(${1 + lean + shake}, ${1 - lean * 0.7 - shake}) rotate(${-turn}rad)`;
  if (!still.matches) record.roll(speed.x * ms / 1000 * 0.8);
  if (still.matches) sound.hold(playing); else sound.step(ms, playing);
  record.paint(ms);
  if (!dock) return;
  edge = { side: dock.side, x: ease(edge.x, dock.x, ms, FOLLOWS), y: ease(edge.y, dock.y, ms, FOLLOWS) };
  bud.move(edge);
  const [along, deep] = place(), tied = neck.tied;
  if (phase !== 'landed') neck.step(ms, [along, deep], DISK * size, dock.inTag ? TAG.deep : bud.now[0], still.matches, dock.inTag ? TAG.foot : undefined);
  if (tied && !neck.tied) brokeAt = performance.now();
  grips = ease(grips, neck.tied && phase === 'held' ? STICKS : 0, ms, 40);
  if (!neck.tied) rest = null;
  if (rest) {
    const melted = clamp((deep - HIDDEN) / MELTS);
    bud.from(Object.fromEntries(Object.entries(rest).map(([part, size_]) => [part, size_ + (FLAT[part] - size_) * melted])));
  }
  bud.toward(dock.inTag || neck.tied && phase === 'held' ? FLAT : { depth: near * 38, half: 20 + near * 34, corner: 30, shoulder: 10 + near * 18 });
  if (phase !== 'landed') style.opacity = clamp((deep - HIDDEN) / (SEEN - HIDDEN)).toFixed(2);
  slice.style.opacity = rest ? clamp(1 - deep / SEEN).toFixed(2) : 0;
  if (rest) bud.show(...waves.slices(record.colours.black, playing));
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
  if (edge && edge.side !== next.side) { near = 0; neck.let(); }
  if (edge?.side !== next.side) edge = next;
  dock = next;
}

api.onTake(async ({ from, cover, plays, shape }) => {
  playing = plays;
  at = { x: from.x, y: from.y };
  size = from.size;
  to ??= { ...at, near: 0 };
  if (shape) {
    const [depth, half, corner, shoulder] = shape;
    rest = from.inTag ? null : { depth, half, corner, shoulder };
    size = SEED;
    near = 1;
    bud.from(rest ?? FLAT);
    neck.start();
    grips = STICKS;
    edge = dock = { side: from.side, inTag: from.inTag, x: from.x, y: from.y };
    if (plays) sound.hold(true);
  }
  await record.show(cover);
  if (!still.matches) await new Promise((done) => setTimeout(done, readyAt + OPENS_MS - performance.now()));
  document.body.style.visibility = '';
  draw(1);
  // A frame is on the screen about three frames after it was drawn.
  let frames = 3;
  requestAnimationFrame(function wait(now) {
    last = now;
    if (--frames) { requestAnimationFrame(wait); return; }
    api.shown();
    run(now);
  });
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
const readyAt = performance.now();
api.ready();
