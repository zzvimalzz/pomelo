// SPDX-License-Identifier: AGPL-3.0-or-later
const api = window.pomelo;
const { CX, CY, R_OUT, R_IN, MOST, svg: el, pt, segmentPath, ringPath } = window.pomeloWheelShapes;

const stage = document.getElementById('stage');
const segmentsEl = document.getElementById('segments');
const centerEl = document.getElementById('center');
const plate = document.getElementById('plate');
const wheelEl = document.getElementById('wheel');
window.pomeloIcons.addDefs(el, wheelEl);

let all = [], page = 0;
let targets = [];
let leaving = [];          // targets turning away while the other wheel turns in
let hot = -1;
let picking = false;       // opened from the right-click menu: segments are clicked, not dropped on
let wheel = 'convert';     // 'convert' or 'open': which wheel is showing
let sent = false;          // files were dropped or a segment was clicked: the main process is checking them, and the wheel waits for its answer
let segIds = 0;            // the turning wheels overlap for a moment, so each segment's id is new
let busyTimer = 0;

const ICONS = {
  book: ['M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z', 'M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z'],
  pencil: ['M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z', 'm15 5 4 4'],
  fingerprint: ['M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4', 'M14 13.12c0 2.38 0 6.38-1 8.88', 'M17.29 21.02c.12-.6.43-2.3.5-3.02', 'M2 12a10 10 0 0 1 18-6', 'M2 16h.01', 'M21.8 16c.2-2 .131-5.354 0-6', 'M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2', 'M8.65 22c.21-.66.45-1.32.57-2', 'M9 6.8a6 6 0 0 1 9 5.2v2'],
  collage: ['M4 3h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M4 16h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z'],
  shrink: ['M21 3l-7.5 7.5', 'M13.5 5v5.5H19', 'M3 21l7.5-7.5', 'M10.5 19v-5.5H5'],
};
const EASE_OUT = 'cubic-bezier(0.2, 0.9, 0.25, 1.12)';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const DISC = R_IN - 8, NAME_MAX = 84;
const CLEAR = 4;
let centerName = null, centerText = '';

// Shrinks a name that would reach past the disc at its height. Below 10 px it is hard to read, so a name of wide letters or emoji that
// still does not fit loses more of its middle instead, from the longer side of the cut.
function setName(text) {
  centerName.textContent = text;
  centerName.style.fontSize = '';
  const w = centerName.getComputedTextLength();
  if (w <= NAME_MAX) return;
  centerName.style.fontSize = `${Math.max(10, (11 * NAME_MAX) / w)}px`;
  const chars = [...text];
  while (centerName.getComputedTextLength() > NAME_MAX && chars.length > 5) {
    const cut = chars.indexOf('…');
    if (cut < 0) chars.splice(chars.length >> 1, 1, '…');
    else chars.splice(cut >= chars.length - 1 - cut ? cut - 1 : cut + 1, 1);
    centerName.textContent = chars.join('');
  }
}

// The disc is opaque so the file's icon reads clearly over whatever is behind the wheel.
function drawCenter(info) {
  centerEl.replaceChildren();
  el('circle', { class: 'disc', cx: CX, cy: CY, r: DISC }, centerEl);
  el('circle', { cx: CX, cy: CY, r: DISC }, el('clipPath', { id: 'discClip' }, centerEl));
  const content = el('g', { 'clip-path': 'url(#discClip)' }, centerEl);
  const doc = el('g', { class: 'doc picon' }, content);
  const { x, y } = window.pomeloIcons.draw(el, doc, info, CX, CY);
  if (info.count > 1) {
    el('circle', { class: 'count', cx: x + 4, cy: y + 6, r: 9.5 }, doc);
    el('text', { class: 'countText', x: x + 4, y: y + 9.5 }, doc).textContent = info.count > 99 ? '99+' : info.count;
  }
  centerName = el('text', { class: 'name', x: CX, y: CY + 30 }, content);
  setName(centerText = info.count > 1 ? `${info.count} files` : info.name);      // the main process has already shortened a long name
}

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
    const label = el('text', { class: 'label', x: lx, y: ly + (t.icon ? 20 : t.sub ? 0 : 5) }, g);
    label.textContent = t.label;
    if (t.sub) {
      const sub = el('text', { class: 'sub', x: lx, y: ly + 15 }, g);
      sub.textContent = t.sub;
      const by = towardsMiddle(sub), rad = (mid * Math.PI) / 180;
      for (const line of [label, sub]) line.style.translate = `${by * Math.cos(rad)}px ${by * Math.sin(rad)}px`;
    }
    g.style.transitionDelay = `${i * 14}ms, 0ms`;
    return { ...t, node: g, spin, labelEl: label, mid, whole: n === 1 };
  });
}

const pageNow = () => ({ wheel, page, pages: Math.ceil(all.length / MOST) });
function showPage(list, at) {
  all = list;
  page = at;
  targets = addTargets(all.slice(page * MOST, (page + 1) * MOST));
  const { pages } = pageNow();
  wheelEl.setAttribute('aria-label', `${wheel === 'open' ? 'Tools' : 'Formats'}${pages > 1 ? `, page ${page + 1} of ${pages}` : ''}`);
}

function buildWheel(data) {
  segmentsEl.replaceChildren();
  leaving = [];
  showPage(data.targets, 0);
  hot = -1;
  drawCenter(data.info);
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
  if (centerName) {
    setName(t ? (wheel === 'open' ? t.label : `to ${t.label}`) : centerText);
    centerName.classList.toggle('to', !!t);
  }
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
  return Math.floor((((deg + 90 + step / 2) % 360) + 360) % 360 / step) % targets.length;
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
window.addEventListener('keydown', (e) => {
  if (!picking) return;
  if (e.key === 'Escape') { api.cancel(); return; }
  if (e.key === 'Control' && !e.repeat) { nextPage(); return; }
  const n = targets.length;
  if (sent || !n) return;
  const step = STEP[e.key];
  if (step) setHot(hot < 0 ? (step > 0 ? 0 : n - 1) : (hot + step + n) % n);
  else if (e.key === 'Home' || e.key === 'End') setHot(e.key === 'Home' ? 0 : n - 1);
  else if ((e.key === 'Enter' || e.key === ' ') && hot >= 0) { markSent(); api.pick(targets[hot].id); }
  else return;
  e.preventDefault();
});

window.addEventListener('contextmenu', (e) => e.preventDefault());
api.ready();
