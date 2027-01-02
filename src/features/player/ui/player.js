// SPDX-License-Identifier: AGPL-3.0-or-later
// The page of the player: the bud, the pill of a new song, and the open player with its line, its keys and its record.
const api = window.player, bud = window.pomeloBud, sound = window.pomeloSound, waves = window.pomeloWaves;
const surfaces = window.pomeloSurfaces, song = window.pomeloSong, { icon, reducedMotion } = window.pomeloUi;
const $ = (id) => document.getElementById(id);
const DRAG_PX = 4, VOLUME_MS = 1200, VOLUME_STEP = 0.05, TURN_MS = 260, BALL = 76, BOX = 488, SMALL = 15;
const FRAME_MS = 28, REST_MS = 80, SLEEPS_MS = 5000, SOON_MS = 150, MEETS_MS = 330, SWALLOWED_MS = 540, GATHERS_MS = 110, OPENS_MS = 200, SPIN = 0.9;
const NONE = { depth: 0, half: 34, corner: 24, shoulder: 16 }, MEETS = { depth: 38, half: 54, corner: 30, shoulder: 28 }, GATHERS = { depth: 13, half: 25, corner: 13, shoulder: 9 };
const SVG = 'http://www.w3.org/2000/svg';
const { body } = document;

let view = { keys: [], mode: 'rest', side: 'right', box: { x: 0, y: 0 }, origin: { x: 0, y: 0 }, now: { kind: 'nothing', players: [] } };
let over = false, passing = 0, listening = false, turnedAt = 0, drawing = 0, drawnAt = 0, ticking = 0, detours = [], detour = null, looked = [], sleeping = 0, seen = '', covered = false, laid = '', playAt = 0;

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const byVolume = () => view.now.kind === 'sound' || !!passing;

const record = window.pomeloRecord($('ball'));
const line = window.pomeloLine($('line'), { seek: api.seek, volume: setVolume, changed: () => { say(); move(); } });

$('previous').innerHTML = icon('previous');
$('next').innerHTML = icon('next');
$('shuffle').innerHTML = icon('shuffle');
for (let k = 0; k < 8; k++) document.querySelector('.fruit g').appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', bud.wedge(k * 45 + 4, k * 45 + 41, 1.6, 6.2));

function size() {
  if (detour) return detour;
  if (view.mode === 'song') return song.size;
  return view.mode !== 'rest' || view.inTag ? NONE : atRest();
}

function atRest() {
  if (over) return { depth: 36, half: 34, corner: 28, shoulder: 18 };
  if (view.quiet) return { depth: 19, half: 21, corner: 17, shoulder: 11 };
  return view.now.playing ? { depth: 28, half: 30, corner: 24, shoulder: 16 } : { depth: 24, half: 27, corner: 21, shoulder: 14 };
}

const grow = () => bud.toward(size(), view.mode === 'song' || song.out);

function goBy(first, ...then) {
  if (reducedMotion()) return;
  detour = first;
  detours = then.map(([next, ms]) => setTimeout(() => { detour = next; grow(); }, ms));
}

function drowse() {
  const now = [view.mode, over, view.now.id, view.now.playing, view.quiet, view.late && covered].join();
  if (now === seen) return;
  seen = now;
  clearTimeout(sleeping);
  if (view.mode === 'rest' && !over) sleeping = setTimeout(sleep, view.late && covered ? SOON_MS : SLEEPS_MS);
}

function sleep() {
  const { depth, half, corner, shoulder } = atRest(), { black } = record.colours;
  api.sleep([depth, half, corner, shoulder], Array.from({ length: 12 }, (_, k) => black[k * black.length / 12].map((v) => v.toString(16).padStart(2, '0')).join('')));
}

function drawCard() {
  const { side, now, plain } = view, { colours } = record, behind = clamp(now.players.length - 1, 0, 2), looks = [side, now.kind, plain, behind, playAt, devicePixelRatio, colours];
  if (looks.every((one, k) => one === looked[k])) return;
  looked = looks;
  surfaces.glow($('glow'), colours);
  surfaces.shade($('shade'), colours, behind);
  surfaces.card($('card'), colours, { side, plain, kind: now.kind, playAt });
}

function paint(ms = 0) {
  const { mode, now } = view, plays = now.playing, { colours } = record;
  if (reducedMotion()) sound.hold(plays);
  if (mode === 'rest') bud.show(...waves.slices(colours.black, plays));
  if (song.out) waves.ring($('song').querySelector('canvas'), colours.black, SMALL);
  if (mode !== 'open') return;
  drawCard();
  record.roll(line.paint(ms, colours.card));
  record.paint(ms);
  $('glow').style.opacity = (0.34 + 0.5 * sound.level).toFixed(2);
}

function run(at) {
  const ms = clamp(at - drawnAt, 0, 100), moves = sound.step(ms, view.now.playing);
  drawnAt = at;
  paint(ms);
  const next = () => { drawing = requestAnimationFrame(run); };
  drawing = 0;
  if (view.mode === 'open' && (line.busy || record.spins)) next(); else if (moves) drawing = setTimeout(next, view.mode === 'rest' && !song.out ? REST_MS : FRAME_MS);
}

function move() {
  if (reducedMotion()) { paint(); return; }
  if (drawing) return;
  drawnAt = performance.now();
  drawing = requestAnimationFrame(run);
}

api.onLoud((loud) => { if (listening) sound.hear(loud); });

function listen() {
  const wanted = !!view.now.playing && !reducedMotion();
  if (wanted === listening) return;
  listening = wanted;
  sound.quiet();
  api.listen(wanted);
}

function say() {
  const { now } = view, asked = $('mute').matches(':hover') || byVolume() && (passing || $('line').matches(':hover'));
  $('deck').querySelector('i').textContent = asked ? `Volume ${Math.round(now.volume * 100)}%` : now.detail ?? '';
}

function drawKey(node, name, words) {
  if (node.title === words) return;
  node.innerHTML = icon(name);
  node.title = words;
  node.setAttribute('aria-label', words);
}

function drawDots() {
  const { players, id } = view.now, many = players.length > 1 ? players : [];
  $('dots').replaceChildren(...many.map((player) => {
    const dot = Object.assign(document.createElement('button'), { className: 'dot', title: player.name, onclick: () => api.pick(player.id) });
    dot.setAttribute('aria-label', player.name);
    dot.setAttribute('aria-current', player.id === id);
    return dot;
  }));
}

function layKeys({ keys, now }) {
  const row = $('keys'), missing = { shuffle: typeof now.shuffle !== 'boolean', repeat: typeof now.repeat !== 'string' };
  if (laid !== keys.join()) row.append(...keys.map($).filter((key) => row.contains(key)));
  laid = keys.join();
  for (const key of [...row.children, $('mute'), $('times')]) key.hidden = !keys.includes(key.id) || !!missing[key.id];
  const play = $('play').getBoundingClientRect();
  playAt = play.left + play.width / 2 - $('deck').getBoundingClientRect().left;
}

function draw() {
  const { mode, side, box, origin, now } = view, x = origin.x + box.x, y = origin.y + box.y;
  Object.assign(body.dataset, { mode, side, kind: now.kind });
  body.classList.toggle('paused', !now.playing);
  body.classList.toggle('tagged', !!view.inTag);
  body.classList.toggle('endless', !now.length);
  body.classList.toggle('silent', now.volume === null || now.volume === undefined);
  for (const [name, value] of Object.entries({ x, y, ox: origin.x, oy: origin.y })) body.style.setProperty(`--${name}`, `${value}px`);
  $('deck').querySelector('b').textContent = now.title;
  $('deck').querySelector('i').textContent = now.detail;
  if (song.say(now, mode === 'song', side)) { song.turn(); bud.push(side === 'left' || side === 'right' ? 'depth' : 'half', 260); }
  const to = mode === 'open' ? { x: x + (side === 'left' ? BALL : BOX - BALL), y: y + BALL } : origin;
  $('ball').style.translate = `${to.x - BALL}px ${to.y - BALL}px`;
  drawKey($('play'), now.playing ? 'pause' : 'play', now.playing ? 'Pause' : 'Play');
  drawKey($('mute'), now.muted ? 'muted' : 'sound', now.muted ? 'Sound on' : 'Mute');
  drawDots();
  $('previous').disabled = !now.previous;
  $('next').disabled = !now.next;
  drawKey($('repeat'), now.repeat === 'track' ? 'repeatOne' : 'repeat', { list: 'Repeat all', track: 'Repeat one' }[now.repeat] ?? 'Repeat');
  $('shuffle').setAttribute('aria-pressed', !!now.shuffle);
  $('repeat').setAttribute('aria-pressed', !!now.repeat && now.repeat !== 'none');
  layKeys(view);
  line.as({ byVolume: byVolume(), forMoment: !!passing, level: now.volume });
  say();
  grow();
  listen();
  move();
  drowse();
}

function clear() {
  if (view.mode === 'open') return;
  looked = [];
  for (const id of ['glow', 'shade', 'card']) $(id).width = 0;
  record.clear();
  line.clear();
  if (!song.out) $('song').querySelector('canvas').width = 0;
}

let clearing = 0, first = true;
api.onView((next) => {
  const { mode, now: from } = view;
  view = next;
  if (mode !== view.mode) {
    detours.forEach(clearTimeout);
    detour = null;
    over = false;
    clearTimeout(passing);
    passing = 0;
    clearTimeout(clearing);
    clearing = setTimeout(clear, 900);
    if (view.mode === 'open') line.start();
    if (mode === 'open' && view.mode === 'rest' && !view.inTag) goBy(NONE, [MEETS, MEETS_MS], [null, SWALLOWED_MS]);
    if (mode === 'rest' && view.mode === 'song') goBy(GATHERS, [null, GATHERS_MS]);
  }
  bud.move({ side: view.side, ...view.origin });
  if (mode === 'held' && view.mode === 'rest' && !view.inTag) bud.from(MEETS, 180);
  if (view.mode === 'held') bud.from(NONE);
  line.show(view.now);
  clearInterval(ticking);
  if (view.mode === 'open' && view.now.playing) ticking = setInterval(() => { line.say(); move(); }, 1000);
  draw();
  if (view.mode === 'open' && from.id && view.now.id !== from.id) turn(from.id, view.now);
  if (first) arrive(view.tag);
  first = false;
});

// Windows fades in every window that opens, so until then the bud looks like the resting one that is still behind it.
function arrive(tag) {
  const there = () => { if (detour === resting) detour = null; api.drawn(); grow(); };
  const [depth, half, corner, shoulder] = tag ?? [], resting = tag ? { depth, half, corner, shoulder } : null;
  if (reducedMotion()) { requestAnimationFrame(() => requestAnimationFrame(there)); return; }
  if (resting) { bud.from(resting); detour = resting; grow(); }
  setTimeout(there, OPENS_MS);
}

function turn(before, { id, players }) {
  if (reducedMotion()) return;
  const place = (one) => players.findIndex((player) => player.id === one), way = place(id) > place(before) ? 1 : -1;
  for (const node of document.querySelectorAll('.cover img, .deck b, .deck i')) node.animate([{ translate: `0 ${way * 22}px`, opacity: 0 }, {}], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  record.push(way * SPIN);
}

api.onCover(async (cover) => {
  document.querySelector('.cover img').src = cover.src;
  song.show(cover.src);
  covered = false;
  await record.show(cover);
  covered = true;
  drowse();
  move();
});

function pulls(node, click) {
  let from = null, going = false;
  node.addEventListener('pointerenter', () => api.near(true));
  node.addEventListener('pointerleave', () => api.near(false));
  node.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    node.setPointerCapture(e.pointerId);
    from = { x: e.screenX, y: e.screenY };
    going = false;
    api.near(true);
  });
  node.addEventListener('pointermove', (e) => {
    if (!from || !going && Math.hypot(e.screenX - from.x, e.screenY - from.y) < DRAG_PX) return;
    if (!going) api.hold(bud.now);
    going = true;
    api.move();
  });
  node.addEventListener('lostpointercapture', () => {
    if (!from) return;
    from = null;
    if (going) api.letGo(); else click();
  });
}
pulls($('bud'), api.open);
pulls($('song'), api.open);
pulls($('ball'), api.fold);
$('bud').addEventListener('pointerenter', () => { over = true; draw(); });
$('bud').addEventListener('pointerleave', () => { over = false; draw(); });

for (const key of ['shuffle', 'previous', 'play', 'next', 'repeat']) $(key).addEventListener('click', () => api.press(key));
$('mute').addEventListener('click', () => api.mute(!view.now.muted));
$('mute').addEventListener('pointerenter', say);
$('mute').addEventListener('pointerleave', say);

function setVolume(to) {
  view.now.volume = to;
  view.now.muted = false;
  api.volume(to);
}

function turnVolume(by) {
  clearTimeout(passing);
  passing = setTimeout(() => { passing = 0; draw(); }, VOLUME_MS);
  setVolume(clamp(view.now.volume - Math.sign(by) * VOLUME_STEP, 0, 1));
  draw();
}

function turnPlayer(by) {
  const { players, id } = view.now, next = players[players.findIndex((player) => player.id === id) + Math.sign(by)];
  if (!next || performance.now() - turnedAt < TURN_MS) return;
  turnedAt = performance.now();
  api.pick(next.id);
}

window.addEventListener('wheel', (e) => {
  if (view.mode !== 'open' || !e.deltaY) return;
  if (!$('mute').contains(e.target)) turnPlayer(e.deltaY); else if (Number.isFinite(view.now.volume)) turnVolume(e.deltaY);
});

matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', draw);
bud.watch(song.lay);
api.ready();
