// SPDX-License-Identifier: AGPL-3.0-or-later
const api = window.pomelo;
const { CX, CY, R_OUT, R_IN, MOST, svg: el, pt, segmentPath, ringPath } = window.pomeloWheelShapes;
const ICONS = window.pomeloToolIcons;

const stage = document.getElementById('stage');
const segmentsEl = document.getElementById('segments');
const plate = document.getElementById('plate');
const wheelEl = document.getElementById('wheel');
window.pomeloIcons.addDefs(el, wheelEl);

let all = [], page = 0;
let targets = [];
let leaving = [];          // targets turning away while the other wheel turns in
let hot = -1;
let picking = false;       // opened from the right-click menu or without a file: segments are clicked, not dropped on
let wheel = 'convert';     // 'convert', 'open' or 'desktop': which wheel is showing
let sent = false;          // files were dropped or a segment was clicked: the main process is checking them, and the wheel waits for its answer
let segIds = 0;            // the turning wheels overlap for a moment, so each segment's id is new
let busyTimer = 0;

const EASE_OUT = 'cubic-bezier(0.2, 0.9, 0.25, 1.12)';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const CLEAR = 4;
function towardsMiddle(text) {
  const { x, y, width, height } = text.getBBox();
  const [left, right, top, bottom] = [x - CX, x + width - CX, y - CY, y + height - CY];
  const inside = Math.hypot(Math.max(left, -right, 0), Math.max(top, -bottom, 0)) - R_IN;
  const outside = R_OUT - Math.hypot(Math.max(-left, right), Math.max(-top, bottom));
  return Math.min(inside, outside) < CLEAR ? (outside - inside) / 2 : 0;
}

// One segment for each target, each inside a group of its own that the turn animation moves. A single target is the whole ring.
// With an icon, the icon stands above the label.
function addTargets(list) {
  const n = list.length;
  const step = 360 / n;
  return list.map((t, i) => {
    const mid = -90 + i * step;
    const spin = el('g', { class: 'spin' }, segmentsEl);
    const g = el('g', { class: n === 1 ? 'seg ring' : 'seg', id: `seg${++segIds}`, role: 'option', 'aria-selected': 'false', 'aria-label': t.sub ? `${t.label} ${t.sub}` : t.label }, spin);
    el('path', n === 1 ? { 'fill-rule': 'evenodd', d: ringPath() } : { d: segmentPath(mid, step) }, g);
    const [lx, ly] = pt(n === 3 && i && t.icon ? 104 : (R_IN + R_OUT) / 2, mid);
    if (ICONS[t.icon]) {
      const icon = el('g', { class: 'ticon', transform: `translate(${lx - 11} ${ly - 20}) scale(0.92)` }, g);
      for (const d of ICONS[t.icon]) el('path', { d }, icon);
    }
    const [ox, oy] = pt(R_OUT - 9, mid);
    if (wheel === 'desktop') el('circle', { class: 'live', cx: ox, cy: oy, r: 3 }, g);
    const label = el('text', { class: 'label', x: lx, y: ly + (t.icon ? 20 : t.sub ? 0 : 5) }, g);
    label.textContent = t.label;
    if (t.sub) {
      const sub = el('text', { class: 'sub', x: lx, y: ly + 15 }, g);
      sub.textContent = t.sub;
      const by = towardsMiddle(sub), rad = (mid * Math.PI) / 180;
      for (const line of [label, sub]) line.style.translate = `${by * Math.cos(rad)}px ${by * Math.sin(rad)}px`;
    }
    g.style.transitionDelay = `${i * 14}ms, 0ms`;
    const target = { ...t, node: g, spin, labelEl: label, mid, whole: n === 1 };
    if (wheel === 'desktop') showState(target);
    return target;
  });
}

function showState({ node, label, on, disabled }) {
  node.classList.toggle('lit', on);
  node.classList.toggle('off', disabled);
  node.setAttribute('aria-disabled', String(disabled));
  node.setAttribute('aria-label', on ? `${label}, on` : label);
}

const pageNow = () => ({ wheel, page, pages: Math.ceil(all.length / MOST) });
function showPage(list, at) {
  all = list;
  page = at;
  targets = addTargets(all.slice(page * MOST, (page + 1) * MOST));
  const { pages } = pageNow();
  wheelEl.setAttribute('aria-label', `${wheel === 'convert' ? 'Formats' : 'Tools'}${pages > 1 ? `, page ${page + 1} of ${pages}` : ''}`);
}

function buildWheel(data) {
  segmentsEl.replaceChildren();
  leaving = [];
  showPage(data.targets, 0);
  hot = -1;
  window.pomeloCentre.draw(data.info);
}

function setHot(i) {
  if (i === hot) return;
  if (hot >= 0) {
    const old = targets[hot];
    old.node.classList.remove('hot');
    old.node.setAttribute('aria-selected', 'false');
    old.node.style.transform = '';
    old.labelEl.textContent = old.label;
  }
  hot = i;
  const t = hot >= 0 ? targets[hot] : null;
  window.pomeloCentre.say(t && (wheel === 'convert' ? `to ${t.label}` : t.label));
  if (!t) { wheelEl.removeAttribute('aria-activedescendant'); return; }
  t.node.classList.add('hot');
  t.node.setAttribute('aria-selected', 'true');
  wheelEl.setAttribute('aria-activedescendant', t.node.id);
  if (t.whole) { t.node.style.transform = 'scale(1.03)'; return; }
  const rad = (t.mid * Math.PI) / 180;
  t.node.style.transform = `translate(${Math.cos(rad) * 7}px, ${Math.sin(rad) * 7}px)`;
}

function hitTest(x, y) {
  if (!targets.length) return -1;
  const box = stage.getBoundingClientRect();
  const dx = x - box.left - CX, dy = y - box.top - CY;
  const r = Math.hypot(dx, dy);
  if (r < R_IN - 4 || r > R_OUT + 16) return -1;
  const step = 360 / targets.length;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const i = Math.floor((((deg + 90 + step / 2) % 360) + 360) % 360 / step) % targets.length;
  return targets[i].disabled ? -1 : i;
}

// The old segments turn away and fade, one after another, as the new ones turn in; the plate and the file in the centre stay put,
// so it reads as one dial turning. The new segments take drops at once; the turn is only to look at. With reduced motion they cross-fade.
function turn(out, inn, dir) {
  const still = reduced();
  const keep = (t) => { for (const a of t.spin.getAnimations()) { a.commitStyles(); a.cancel(); } };     // a turn pressed during a turn goes on from where it is
  [...leaving, ...out, ...inn].forEach(keep);
  for (const t of leaving) t.spin.remove();
  leaving = out;
  out.forEach((t, i) => {
    const gone = still ? { opacity: 0 } : { opacity: 0, transform: `rotate(${-34 * dir}deg) scale(0.84)` };
    t.spin.animate([gone], { duration: still ? 160 : 200, delay: still ? 0 : i * 8, easing: 'cubic-bezier(0.4, 0, 0.7, 0.2)', fill: 'forwards' }).onfinish = () => t.spin.remove();
  });
  inn.forEach((t, i) => {
    const from = still ? { opacity: 0 } : { opacity: 0, transform: `rotate(${34 * dir}deg) scale(0.84)` };
    const a = t.spin.animate([from, still ? { opacity: 1 } : { opacity: 1, transform: 'none' }], { duration: still ? 160 : 330, delay: still ? 0 : 90 + i * 10, easing: still ? 'linear' : EASE_OUT, fill: 'both' });
    a.onfinish = () => { a.cancel(); t.spin.style.opacity = ''; t.spin.style.transform = ''; };
  });
  if (still) return;
  plate.animate([{ r: 170 }, { r: 163 }, { r: 170 }], { duration: 400, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)' });
  document.querySelector('#center .doc').animate([{ transform: 'scale(1)' }, { transform: 'scale(0.9) rotate(-6deg)' }, { transform: 'scale(1)' }], { duration: 360, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1.2)' });
}

// ---- show / hide -------------------------------------------------------------------------
// The overlay only ever shows the wheel. Progress, results and errors live in the bottom-right toast.
function showWheel(name) {
  wheel = name;
  stage.dataset.wheel = name;
}

api.onOpen((data) => {
  picking = data.pick;
  showWheel(data.wheel || 'convert');
  stage.classList.toggle('picking', picking);
  clearTimeout(busyTimer);
  stage.classList.remove('open', 'closing', 'busy');
  window.pomeloCard.reset();
  sent = false;
  for (const a of plate.getAnimations()) a.cancel();
  buildWheel(data);
  window.pomeloPills.show(pageNow(), data.switchable && !picking);
  requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add('open')));
  if (picking) wheelEl.focus();
});

api.onSwitch((data) => {
  if (!targets.length) return;        // folding away
  const out = targets;
  setHot(-1);
  showWheel(data.wheel);
  showPage(data.targets, 0);
  turn(out, targets, wheel === 'open' ? 1 : -1);
  window.pomeloPills.turnWheel(pageNow());
});

function nextPage() {
  const { pages } = pageNow();
  if (sent || !targets.length || pages < 2) return;
  const out = targets;
  setHot(-1);
  showPage(all, (page + 1) % pages);
  turn(out, targets, 1);
  window.pomeloPills.turnPage(pageNow());
}
api.onNextPage(nextPage);

api.onPicture(window.pomeloCentre.setPicture);

api.onTargets((list) => {
  clearTimeout(busyTimer);
  setHot(-1);
  list.forEach((t, i) => showState(Object.assign(targets[i], t)));
});

api.onUnlock(({ files }) => {
  picking = false;
  stage.classList.remove('picking');
  setHot(-1);
  window.pomeloCard.show(files);
});

api.onClose(() => {
  clearTimeout(busyTimer);
  window.pomeloCard.close();
  stage.classList.remove('open');
  stage.classList.add('closing');
  targets = [];                       // nothing to hit-test while folding away (stale segments caused phantom drops)
  hot = -1;
});

// Most answers come within milliseconds, so the lit half pulses only when the check is slow (a large PDF can take up to 4 s).
function markSent() {
  sent = true;
  busyTimer = setTimeout(() => stage.classList.add('busy'), 300);
}

// ---- drag & drop target -----------------------------------------------------------------
let loggedOver = false;
window.addEventListener('dragenter', (e) => { e.preventDefault(); api.log('dragenter'); loggedOver = false; });
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (window.pomeloCard.isOpen()) { e.dataTransfer.dropEffect = 'none'; return; }
  const i = hitTest(e.clientX, e.clientY);
  if (!loggedOver) { loggedOver = true; api.log(`dragover segment=${i}`); }
  setHot(i);
  e.dataTransfer.dropEffect = i >= 0 ? 'copy' : 'none';
});
// Inside the page relatedTarget names the element entered next; only a drag that leaves the window has none.
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) setHot(-1); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const paths = [...e.dataTransfer.files].map((f) => api.pathFor(f)).filter(Boolean);
  if (sent) return;
  const i = hitTest(e.clientX, e.clientY);
  api.log(`drop segment=${i} files=${e.dataTransfer.files.length}`);
  if (i >= 0 && paths.length) { markSent(); api.drop(targets[i].id, paths); return; }
  api.cancel();
  setHot(-1);
});

window.addEventListener('mousemove', (e) => { if (picking && !sent) setHot(hitTest(e.clientX, e.clientY)); });
window.addEventListener('click', (e) => {
  if (!picking || sent) return;
  const i = hitTest(e.clientX, e.clientY);
  if (i >= 0) { markSent(); api.pick(targets[i].id); } else api.cancel();
});
document.getElementById('tips').addEventListener('click', (e) => { e.stopPropagation(); if (picking) nextPage(); });
const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
function pressed(key) {
  if (!picking) return false;
  if (key === 'Escape') { api.cancel(); return false; }
  const free = targets.map((t, i) => i).filter((i) => !targets[i].disabled), n = free.length;
  if (sent || !n) return false;
  const step = STEP[key], at = free.indexOf(hot);
  if (step) setHot(free[at < 0 ? (step > 0 ? 0 : n - 1) : (at + step + n) % n]);
  else if (key === 'Home' || key === 'End') setHot(free.at(key === 'Home' ? 0 : -1));
  else if (['Enter', ' ', 'Space'].includes(key) && hot >= 0) { markSent(); api.pick(targets[hot].id); }
  else return false;
  return true;
}
window.addEventListener('keydown', (e) => {
  if (picking && e.key === 'Control' && !e.repeat) nextPage();
  else if (pressed(e.key)) e.preventDefault();
});
api.onKey(pressed);

window.addEventListener('contextmenu', (e) => e.preventDefault());
api.ready();
