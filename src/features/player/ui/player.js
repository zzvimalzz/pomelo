// SPDX-License-Identifier: AGPL-3.0-or-later
// The page of the player: the bud, the pill of a new song, the open player with its line and keys, and the ball while it is pulled.
const api = window.player, bud = window.pomeloBud, sound = window.pomeloSound, waves = window.pomeloWaves;
const { icon } = window.pomeloUi;
const $ = (id) => document.getElementById(id);
const DRAG_PX = 4, STRETCH_PX = 110, VOLUME_MS = 1200, VOLUME_STEP = 0.05, TURN_MS = 260, BALL = 76, BOX = 488, LARGE = 54, SMALL = 15;
const SVG = 'http://www.w3.org/2000/svg';
const { body } = document;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const { abs } = Math;

let view = { mode: 'rest', side: 'right', box: { x: 0, y: 0 }, now: { kind: 'nothing', players: [] } };
let toldAt = 0, over = false, volume = false, passing = 0, listening = false, near = 0, grip = { x: 0, y: 0 }, dragged = null, turnedAt = 0;
let colours = window.pomeloCover.fruit, drawing = 0, drawnAt = 0;

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const flat = () => view.side === 'top' || view.side === 'bottom';

$('previous').innerHTML = icon('previous');
$('next').innerHTML = icon('next');
$('shuffle').innerHTML = icon('shuffle');
for (let k = 0; k < 8; k++) document.querySelector('.fruit g').appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', bud.wedge(k * 45 + 4, k * 45 + 41, 1.6, 6.2));

function size() {
  if (view.mode === 'song') return flat() ? { depth: 48, half: 124, corner: 24, shoulder: 16 } : { depth: 236, half: 24, corner: 24, shoulder: 16 };
  if (view.mode === 'open') return { depth: 0, half: 34, corner: 24, shoulder: 16 };
  if (view.mode === 'held') return { depth: near * 38, half: 20 + near * 34, corner: 30, shoulder: 10 + near * 18 };
  if (over) return { depth: 36, half: 34, corner: 28, shoulder: 18 };
  if (view.quiet) return { depth: 19, half: 21, corner: 17, shoulder: 11 };
  return view.now.playing ? { depth: 28, half: 30, corner: 24, shoulder: 16 } : { depth: 24, half: 27, corner: 21, shoulder: 14 };
}

function paint() {
  const { mode, now } = view, plays = now.playing;
  if (still.matches) sound.hold(plays);
  if (mode === 'rest') bud.show([0, 1, 2, 3, 4].map((k) => (plays ? 0.16 + sound.ago(abs(k - 2) * 70) * (0.8 + 0.24 * Math.sin(sound.time * (6 + k * 1.7) + k * 2)) : 0.62)), [0, 1, 2, 3, 4].map((k) => waves.css(waves.tint(colours.black, k / 5 + sound.time * 0.04))));
  if (mode === 'song') waves.ring($('song').querySelector('canvas'), colours.black, SMALL);
  if (mode === 'open' || mode === 'held') {
    waves.orbit($('ring'), colours, LARGE);
    document.querySelector('.label').style.rotate = `${(sound.time * 40 % 360).toFixed(1)}deg`;
  }
  if (mode !== 'open') return;
  $('glow').style.opacity = (0.34 + 0.5 * sound.level).toFixed(2);
  waves.line($('line').querySelector('canvas'), colours.card, dragged ?? shownPart(), !!passing);
}

function run(at) {
  const moves = sound.step(clamp(at - drawnAt, 0, 100), view.now.playing);
  drawnAt = at;
  paint();
  drawing = moves ? setTimeout(() => requestAnimationFrame(run), view.mode === 'rest' ? 80 : 33) : 0;
}

function move() {
  if (still.matches) { paint(); return; }
  if (drawing || !(view.now.playing || sound.energy)) { if (!drawing) paint(); return; }
  drawnAt = performance.now();
  drawing = 1;
  requestAnimationFrame(run);
}

api.onLoud((loud) => { if (listening) sound.hear(loud); });

function listen() {
  const wanted = !!view.now.playing && !still.matches;
  if (wanted === listening) return;
  listening = wanted;
  sound.quiet();
  api.listen(wanted);
}

const position = () => { const { at, length, playing } = view.now; return Math.min(at + (playing ? (performance.now() - toldAt) / 1000 : 0), length); };
const byVolume = () => view.now.kind === 'sound' || volume;
const shownPart = () => (byVolume() ? view.now.volume : view.now.length ? position() / view.now.length : 0) ?? 0;

function drawLine() {
  const { now } = view, shown = dragged ?? shownPart(), told = byVolume() ? `Volume ${Math.round(shown * 100)}%` : `${time(shown * now.length)} of ${time(now.length)}`;
  $('line').style.setProperty('--at', shown);
  $('at').textContent = time((byVolume() || dragged === null ? position() : dragged * now.length) || 0);
  $('length').textContent = time(now.length || 0);
  Object.assign($('line'), { ariaLabel: byVolume() ? 'Volume' : 'Position', ariaValueNow: Math.round(shown * 100), ariaValueText: told });
  $('deck').querySelector('i').textContent = $('mute').matches(':hover') ? `Volume ${Math.round(now.volume * 100)}%` : byVolume() && ($('line').matches(':hover') || dragged !== null || passing) ? told : now.detail ?? '';
}

function drawKey(node, name, words) {
  if (node.title === words) return;
  node.innerHTML = icon(name);
  node.title = words;
  node.setAttribute('aria-label', words);
}

function drawDots() {
  const { players, id } = view.now, many = players.length > 1 ? players : [];
  body.classList.toggle('two', many.length === 2);
  body.classList.toggle('three', many.length > 2);
  $('dots').replaceChildren(...many.map((player) => {
    const dot = Object.assign(document.createElement('button'), { className: 'dot', title: player.name, onclick: () => api.pick(player.id) });
    dot.setAttribute('aria-label', player.name);
    dot.setAttribute('aria-current', player.id === id);
    return dot;
  }));
}

function draw() {
  const { mode, side, box, now, plain } = view;
  Object.assign(body.dataset, { mode, side, kind: now.kind });
  body.classList.toggle('paused', !now.playing);
  body.classList.toggle('fixed', !byVolume() && !now.seek);
  body.classList.toggle('plain', !!plain);
  body.classList.toggle('endless', !now.length);
  body.classList.toggle('silent', now.volume === null || now.volume === undefined);
  body.style.setProperty('--x', `${box.x}px`);
  body.style.setProperty('--y', `${box.y}px`);
  for (const text of [$('song'), $('deck')]) {
    text.querySelector('b').textContent = now.title;
    text.querySelector('i').textContent = now.detail;
  }
  if (mode !== 'held') {
    const to = mode === 'open' ? { x: box.x + (side === 'left' ? BALL : BOX - BALL), y: box.y + BALL } : { x: 0, y: 0 };
    $('ball').style.translate = `${to.x - BALL}px ${to.y - BALL}px`;
    $('drop').style.transform = '';
  }
  drawKey($('play'), now.playing ? 'pause' : 'play', now.playing ? 'Pause' : 'Play');
  drawKey($('mute'), now.muted ? 'muted' : 'sound', now.muted ? 'Sound on' : 'Mute');
  drawDots();
  $('previous').disabled = !now.previous;
  $('next').disabled = !now.next;
  drawKey($('repeat'), now.repeat === 'track' ? 'repeatOne' : 'repeat', { list: 'Repeat all', track: 'Repeat one' }[now.repeat] ?? 'Repeat');
  for (const [key, on] of [['shuffle', now.shuffle], ['repeat', now.repeat && now.repeat !== 'none']]) {
    $(key).hidden = typeof now[key] !== (key === 'shuffle' ? 'boolean' : 'string');
    $(key).setAttribute('aria-pressed', !!on);
  }
  drawLine();
  bud.toward(size());
  if (mode !== 'open') $('glow').style.opacity = '';
  listen();
  move();
}

let ticking = 0;
api.onView((next) => {
  if (body.classList.contains('landing') && next.mode === 'rest') { body.classList.remove('landing'); bud.burst(); }
  if (next.mode !== 'held') { near = 0; bud.move({ side: next.side, x: 0, y: 0 }); }
  if (next.mode !== 'open') { volume = false; clearTimeout(passing); passing = 0; }
  if (view.mode === 'rest' && next.mode !== 'rest') over = false;
  const from = view.now;
  view = next;
  toldAt = performance.now();
  clearInterval(ticking);
  if (view.mode === 'open' && view.now.playing) ticking = setInterval(drawLine, 1000);
  draw();
  if (view.mode === 'open' && from.id && next.now.id !== from.id) turn(from.id, next.now);
});

function turn(before, { id, players }) {
  if (still.matches) return;
  const place = (one) => players.findIndex((player) => player.id === one), way = place(id) > place(before) ? 1 : -1;
  for (const node of $('deck').children) if (node !== $('dots')) node.animate([{ translate: `0 ${way * 22}px`, opacity: 0 }, {}], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  $('drop').animate([{ translate: `0 ${way * 34}px`, scale: 0.8, opacity: 0 }, {}], { duration: 380, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}

api.onCover(async ({ kind, src, logo }) => {
  const img = document.querySelector('.tile img');
  img.src = $('song').querySelector('img').src = src;
  document.querySelector('.logo').src = logo ?? src;
  body.classList.toggle('own', kind === 'cover' && !logo);
  body.dataset.art = kind;
  if (!await img.decode().then(() => true, () => false)) return;
  colours = kind === 'fruit' ? window.pomeloCover.fruit : window.pomeloCover.coloursOf(img);
  ['a', 'b', 'c'].forEach((name, k) => body.style.setProperty(`--${name}`, waves.css(waves.tint(colours.black, k / 3))));
  ['lit', 'lit2'].forEach((name, k) => body.style.setProperty(`--${name}`, waves.css(waves.tint(colours.card, k / 2))));
  move();
});

api.onEdge((edge) => {
  ({ near } = edge);
  bud.move(edge);
  bud.toward(size());
});

api.onArrived(() => {
  body.classList.add('landing');
  bud.vanish();
  requestAnimationFrame(() => requestAnimationFrame(api.landed));
});

let calm = 0;
function stretch(e, from) {
  const x = e.screenX - from.x, y = e.screenY - from.y, part = clamp(Math.hypot(x, y) / STRETCH_PX, 0, 0.2), turn = Math.atan2(y, x);
  $('drop').style.transform = `rotate(${turn}rad) scale(${1 + part},${1 - part * 0.7}) rotate(${-turn}rad)`;
  clearTimeout(calm);
  calm = setTimeout(() => { $('drop').style.transform = ''; }, 60);
}

function pulls(node, click) {
  let from = null, going = false;
  node.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    node.setPointerCapture(e.pointerId);
    from = { x: e.screenX, y: e.screenY };
    going = false;
  });
  node.addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!going) {
      if (Math.hypot(e.screenX - from.x, e.screenY - from.y) < DRAG_PX) return;
      going = true;
      grip = { x: e.clientX - innerWidth / 2, y: e.clientY - innerHeight / 2 };
      $('ball').style.translate = `${grip.x - BALL}px ${grip.y - BALL}px`;
      api.hold();
    }
    if (!still.matches) stretch(e, from);
    from = { x: e.screenX, y: e.screenY };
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
$('mute').addEventListener('pointerenter', drawLine);
$('mute').addEventListener('pointerleave', drawLine);

const line = $('line');
const place = (e) => { const r = line.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
line.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || body.classList.contains('fixed')) return;
  line.setPointerCapture(e.pointerId);
  slide(e);
});
line.addEventListener('pointermove', (e) => { if (dragged === null) drawLine(); else slide(e); });
line.addEventListener('pointerleave', drawLine);
line.addEventListener('lostpointercapture', () => {
  if (dragged === null) return;
  if (!byVolume()) {
    view.now.at = dragged * view.now.length;
    toldAt = performance.now();
    api.seek(view.now.at);
  }
  dragged = null;
  drawLine();
});

function slide(e) {
  dragged = place(e);
  if (byVolume()) setVolume(dragged);
  drawLine();
}

function setVolume(to) {
  view.now.volume = to;
  view.now.muted = false;
  api.volume(to);
}

function turnVolume(by) {
  volume = true;
  clearTimeout(passing);
  passing = setTimeout(() => { passing = 0; volume = false; draw(); }, VOLUME_MS);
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

still.addEventListener('change', draw);
api.ready();
