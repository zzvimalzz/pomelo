// SPDX-License-Identifier: AGPL-3.0-or-later
// The page of the player: the bud, the pill of a new song, the open player with its line and keys, and the ball while it is pulled.
const api = window.player, bud = window.pomeloBud;
const { icon } = window.pomeloUi;
const $ = (id) => document.getElementById(id);
const DRAG_PX = 4, STRETCH_PX = 110, VOLUME_MS = 1200, VOLUME_STEP = 0.05, BALL = 50, BOX = 324;
const SVG = 'http://www.w3.org/2000/svg';
const { body } = document;
const still = matchMedia('(prefers-reduced-motion: reduce)');

let view = { mode: 'rest', side: 'right', box: { x: 0, y: 0 }, now: { kind: 'nothing' } };
let toldAt = 0, over = false, volume = false, passing = 0, listening = false, near = 0, grip = { x: 0, y: 0 }, strength = 0, beat = 0, dragged = null;

const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const flat = () => view.side === 'top' || view.side === 'bottom';

$('sound').innerHTML = icon('sound');
$('previous').innerHTML = icon('previous');
$('next').innerHTML = icon('next');
for (let k = 0; k < 8; k++) {
  const point = (degrees) => `${BALL + 46.5 * Math.cos(degrees * Math.PI / 180)} ${BALL + 46.5 * Math.sin(degrees * Math.PI / 180)}`;
  $('arcs').appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', `M${point(k * 45 - 86)}A46.5 46.5 0 0 1 ${point(k * 45 - 49)}`);
  document.querySelector('.fruit g').appendChild(document.createElementNS(SVG, 'path')).setAttribute('d', bud.wedge(k * 45 + 4, k * 45 + 41, 1.6, 6.2));
}

function size() {
  if (view.mode === 'song') return flat() ? { depth: 48, half: 124, corner: 24, shoulder: 16 } : { depth: 236, half: 24, corner: 24, shoulder: 16 };
  if (view.mode === 'open') return { depth: 0, half: 34, corner: 24, shoulder: 16 };
  if (view.mode === 'held') return { depth: near * 38, half: 20 + near * 34, corner: 30, shoulder: 10 + near * 18 };
  if (over) return { depth: 36, half: 34, corner: 28, shoulder: 18 };
  return view.now.playing ? { depth: 28, half: 30, corner: 24, shoulder: 16 } : { depth: 13, half: 24, corner: 12, shoulder: 10 };
}

function level(k) {
  if (!view.now.playing) return 0.25;
  if (!listening) return 0.7;
  return clamp(0.2 + strength * (0.55 + 0.45 * Math.sin(k * 1.9 + beat * 0.55)), 0.2, 1);
}

function showLevels() {
  bud.show([0, 1, 2, 3, 4].map(level));
  [...$('arcs').children].forEach((arc, k) => { arc.style.opacity = 0.2 + 0.8 * level(k); });
}

let loudest = 0;
api.onLoud((loud) => {
  if (!listening) return;
  loudest = Math.max(loud, loudest * 0.985, 0.02);
  strength += (loud / loudest - strength) * 0.6;
  beat++;
  showLevels();
});

function listen() {
  const wanted = !!view.now.playing && !still.matches && (view.mode !== 'rest' || over);
  if (wanted === listening) return;
  listening = wanted;
  strength = 0.6;
  api.listen(wanted);
  showLevels();
}

const position = () => { const { at, length, playing } = view.now; return Math.min(at + (playing ? (performance.now() - toldAt) / 1000 : 0), length); };
const byVolume = () => view.now.kind === 'sound' || volume;

function drawLine() {
  const { now } = view, shown = dragged ?? (byVolume() ? now.volume : now.length ? position() / now.length : 0);
  $('line').style.setProperty('--at', shown ?? 0);
  const active = $('line').matches(':hover') || dragged !== null || passing;
  const told = byVolume() ? `${Math.round(shown * 100)}%` : `${time(shown * now.length)} of ${time(now.length)}`;
  Object.assign($('line'), { ariaLabel: byVolume() ? 'Volume' : 'Position', ariaValueNow: Math.round(shown * 100), ariaValueText: told });
  $('deck').querySelector('i').textContent = active && (byVolume() || now.length) ? told : now.detail ?? '';
}

function draw() {
  const { mode, side, box, now, ink } = view;
  Object.assign(body.dataset, { mode, side, ink: ink ?? 'light', kind: now.kind });
  body.classList.toggle('paused', !now.playing);
  body.classList.toggle('sounding', byVolume());
  body.classList.toggle('timeless', now.kind === 'song' && !now.length && !byVolume());
  body.classList.toggle('fixed', !byVolume() && !now.seek);
  body.classList.toggle('mute', now.volume === null || now.volume === undefined);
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
  const name = now.playing ? 'pause' : 'play', words = now.playing ? 'Pause' : 'Play';
  if ($('play').title !== words) {
    $('play').innerHTML = icon(name);
    $('play').title = words;
    $('play').setAttribute('aria-label', words);
  }
  $('previous').disabled = !now.previous;
  $('next').disabled = !now.next;
  drawLine();
  bud.toward(size());
  listen();
  showLevels();
}

let ticking = 0;
api.onView((next) => {
  if (body.classList.contains('landing') && next.mode === 'rest') { body.classList.remove('landing'); bud.burst(); }
  if (next.mode !== 'held') { near = 0; bud.move({ side: next.side, x: 0, y: 0 }); }
  if (next.mode !== 'open') { volume = false; clearTimeout(passing); passing = 0; }
  if (view.mode === 'rest' && next.mode !== 'rest') over = false;
  view = next;
  toldAt = performance.now();
  clearInterval(ticking);
  if (view.mode === 'open' && view.now.playing) ticking = setInterval(drawLine, 1000);
  draw();
});

api.onCover(async ({ kind, src }) => {
  const img = document.querySelector('.cover'), small = $('song').querySelector('img');
  img.src = small.src = src;
  body.dataset.art = kind;
  if (!await img.decode().then(() => true, () => false)) return;
  const colours = kind === 'fruit' ? null : window.pomeloCover.coloursOf(img);
  for (const on of ['black', 'dark', 'light']) body.style.setProperty(`--on-${on}`, colours?.[on] ?? '');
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

for (const key of ['previous', 'play', 'next']) $(key).addEventListener('click', () => api.press(key));
$('sound').addEventListener('click', () => { volume = !volume; draw(); });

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
  api.volume(to);
}

window.addEventListener('wheel', (e) => {
  if (view.mode !== 'open' || !Number.isFinite(view.now.volume) || !e.deltaY) return;
  if (!volume || passing) {
    volume = true;
    clearTimeout(passing);
    passing = setTimeout(() => { passing = 0; volume = false; draw(); }, VOLUME_MS);
  }
  setVolume(clamp(view.now.volume - Math.sign(e.deltaY) * VOLUME_STEP, 0, 1));
  draw();
});

still.addEventListener('change', listen);
api.ready();
