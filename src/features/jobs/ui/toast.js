// SPDX-License-Identifier: AGPL-3.0-or-later
// The page of the notifications: each card is as large as what it says, comes out of its icon and goes back into it.
const api = window.toast, { el: make, icon } = window.pomeloUi, { luminance, channels } = window.pomeloColour;
const stack = document.getElementById('stack'), still = matchMedia('(prefers-reduced-motion: reduce)');

const LINGER = { done: 5500, info: 6000, error: 9000 };     // working cards stay until they finish
const LINGER_BUTTON = 15000;                                // a card with something to click stays a little longer
const LINGER_COLOUR = 3000, LINGER_LEFT = 1500;
const RING = 2 * Math.PI * 16, GAP = 8, OUT_MS = 340, SETTLED_MS = 600;

const cards = new Map();                                    // id -> { el, state, timer, width, height, outPath, clickable }
let settling = 0, room = { width: 0, height: 0 }, goal = room;

const leaves = (el) => el.classList.contains('out');

function build(id) {
  const el = make('div', 'card new'), row = make('div', 'row'), lead = make('button', 'lead'), text = make('div', 'text');
  lead.innerHTML = `<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16"/><circle class="value" cx="18" cy="18" r="16" stroke-dasharray="${RING}"/></svg><i class="disc"></i><i class="sign"></i><i class="x">${icon('close')}</i>`;
  text.append(make('div', 'title'), make('div', 'detail'));
  row.append(lead, text);
  el.append(row);
  el.addEventListener('mouseenter', () => clearTimeout(cards.get(id)?.timer));   // reading it? keep it
  el.addEventListener('mouseleave', () => { const c = cards.get(id); if (c && c.state !== 'working') stay(id, Math.max(c.ends - Date.now(), LINGER_LEFT)); });
  el.addEventListener('click', (e) => {
    const c = cards.get(id);
    if (!c) return;
    if (e.target.closest('.lead')) { if (c.state === 'working') api.cancel(id); else dismiss(id); return; }
    if (c.state === 'done' && c.outPath) { api.reveal(id); dismiss(id); }
    else if (c.clickable) { api.click(id); dismiss(id); }
  });
  return el;
}

function stay(id, ms) {
  const c = cards.get(id);
  clearTimeout(c.timer);
  c.ends = Date.now() + ms;
  c.timer = setTimeout(() => dismiss(id), ms);
}

function leave(c, then) {
  clearTimeout(c.timer);
  c.el.classList.remove('new');
  c.el.classList.add('out');
  Object.assign(c.el.style, { width: '56px', height: 0 });
  setTimeout(() => { c.el.remove(); then?.(); }, still.matches ? 0 : OUT_MS);
}

function dismiss(id) {
  const c = cards.get(id);
  if (!c || leaves(c.el)) return;
  leave(c, () => { cards.delete(id); api.remove(id); });
}

function fit(c, keeps) {
  const row = c.el.firstChild, width = row.offsetWidth + 2;
  c.width = keeps ? Math.max(c.width, width) : width;
  c.height = row.offsetHeight + 2;
  Object.assign(c.el.style, { width: `${c.width}px`, height: `${c.height}px` });
}

function take() {
  const now = [...cards.values()].filter((c) => !leaves(c.el)), size = { width: Math.max(...now.map((c) => c.width)), height: now.reduce((sum, c) => sum + c.height + GAP, -GAP) };
  if (!now.length || size.width === goal.width && size.height === goal.height) return;
  goal = size;
  room = { width: Math.max(room.width, size.width), height: Math.max(room.height, size.height) };
  api.size(room.width, room.height);
  clearTimeout(settling);
  settling = setTimeout(() => { room = size; api.size(size.width, size.height); }, SETTLED_MS);
}

function paint(c, data) {
  const { el } = c, lead = el.querySelector('.lead'), disc = el.querySelector('.disc'), works = data.state === 'working';
  const stateChanged = c.state !== data.state, turned = stateChanged && c.state && !still.matches;
  c.state = data.state;
  c.outPath = data.outPath || '';
  c.clickable = !!data.clickable;
  el.classList.remove('working', 'done', 'error', 'info');
  el.classList.add(data.state);
  el.classList.toggle('clickable', c.clickable || (data.state === 'done' && !!c.outPath));
  el.querySelector('.value').style.strokeDashoffset = RING * (1 - (works ? Math.min(1, Math.max(0, data.progress || 0)) : 1));
  if (stateChanged) el.querySelector('.sign').innerHTML = { done: icon('check'), error: '!', info: data.colour ? '' : 'i' }[data.state] ?? '';
  disc.classList.toggle('swatch', !!data.colour);
  disc.style.background = data.colour ?? '';
  lead.style.color = data.colour ? (luminance(channels(data.colour)) > 0.179 ? '#1c1c1e' : '#fff') : '';
  lead.setAttribute('aria-label', works ? 'Cancel' : 'Dismiss');
  lead.title = works ? 'Cancel' : 'Dismiss';
  el.querySelector('.title').textContent = data.title || '';
  const detail = el.querySelector('.detail');
  detail.textContent = data.detail || '';
  detail.hidden = !data.detail;
  if (turned) el.querySelector('.text').animate([{ opacity: 0, translate: '0 5px' }, {}], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  if (stateChanged && !works) stay(data.id, c.clickable ? LINGER_BUTTON : data.colour ? LINGER_COLOUR : LINGER[c.state]);
  return !stateChanged && works;
}

// The main process sends the full list every time; draw it newest first (top) to oldest (bottom).
api.onView((view) => {
  const ids = new Set(view.cards.map((d) => d.id));
  for (const [id, c] of cards) if (!ids.has(id) && !leaves(c.el)) { cards.delete(id); leave(c); }
  let next = stack.firstChild;
  for (const data of view.cards) {
    let c = cards.get(data.id);
    if (c && leaves(c.el)) continue;                        // already going; main will drop it
    if (!c) {
      c = { el: build(data.id), state: null, timer: null, width: 0, height: 0, outPath: '', clickable: false };
      cards.set(data.id, c);
    }
    while (next && leaves(next)) next = next.nextSibling;
    if (next === c.el) next = next.nextSibling; else stack.insertBefore(c.el, next);
    const keeps = paint(c, data), { el } = c;
    if (!el.classList.contains('here')) {
      el.getBoundingClientRect();
      el.classList.add('here');
      setTimeout(() => el.classList.remove('new'), SETTLED_MS);
    }
    fit(c, keeps);
  }
  take();
});

window.addEventListener('contextmenu', (e) => e.preventDefault());
api.ready();
