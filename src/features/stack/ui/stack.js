// SPDX-License-Identifier: AGPL-3.0-or-later
// The pile and the card it opens into.
const api = window.stack;
const { el, icon } = window.pomeloUi;
const $ = (id) => document.getElementById(id);
const TURNED = [-9, 8, 0];

let items = [];
let carrying = false;
const chosen = new Set();

const pins = document.querySelectorAll('.pin');
for (const pin of pins) { pin.innerHTML = icon('pushpin'); pin.addEventListener('click', api.pin); }
$('clear').innerHTML = icon('trash');
$('fold').innerHTML = icon('close');

const countOf = () => (items.length === 1 ? '1 file' : `${items.length} files`);

function fill(node, id) {
  const place = node.appendChild(el('span'));
  api.picture(id).then((made) => {
    if (!made) { place.outerHTML = icon('file'); return; }
    node.classList.add(made.kind);
    place.replaceWith(window.pomeloPicture(made));
  });
}

function carries(node, ids) {
  node.draggable = true;
  node.addEventListener('pointerdown', () => { if (ids().length) api.press(ids().at(-1)); });
  node.addEventListener('dragstart', async (e) => {
    e.preventDefault();
    carrying = true;
    await api.drag(ids());
    carrying = false;
  });
}

carries($('sheets'), () => items.filter((item) => !item.gone).map((item) => item.id));
$('sheets').addEventListener('click', api.open);

function drawPile() {
  const top = items.slice(-3);
  const kept = new Map([...$('sheets').children].map((sheet) => [+sheet.dataset.id, sheet]));
  $('sheets').replaceChildren(...top.map((item, i) => {
    let sheet = kept.get(item.id);
    if (!sheet) { sheet = el('div', 'sheet'); sheet.dataset.id = item.id; fill(sheet, item.id); }
    sheet.style.setProperty('--turn', `${TURNED[i + TURNED.length - top.length]}deg`);
    sheet.classList.toggle('gone', item.gone);
    return sheet;
  }));
  $('sheets').hidden = !items.length;
  $('hole').hidden = items.length > 0;
  $('number').hidden = !items.length;
  $('number').textContent = items.length;
  $('grip').textContent = items.length ? countOf() : 'Drop files';
}

const tiles = new Map();
const inView = new IntersectionObserver((seen) => {
  for (const { target, isIntersecting } of seen) {
    const picture = target.querySelector('.picture');
    if (!isIntersecting) { picture.replaceChildren(); picture.className = 'picture'; }
    else if (!picture.firstChild) fill(picture, +target.dataset.id);
  }
}, { root: $('tiles') });

function makeTile({ id, name }, place) {
  const tile = el('div', 'tile'), open = el('button', 'show'), off = el('button', 'off corner');
  tile.dataset.id = id;
  if (place < 9) { tile.classList.add('dealt'); tile.style.setProperty('--nth', place); }
  open.append(el('span', 'picture'), el('span', 'name', name));
  open.title = name;
  off.innerHTML = icon('close');
  off.title = 'Remove';
  off.setAttribute('aria-label', `Remove ${name}`);
  tile.append(open, off);
  carries(open, () => { const ids = chosen.has(id) ? [...chosen] : [id]; return ids.filter((one) => !items.find((item) => item.id === one)?.gone); });
  open.addEventListener('click', (e) => {
    if (!e.ctrlKey) { api.look(id); return; }
    if (!chosen.delete(id)) chosen.add(id);
    mark();
  });
  off.addEventListener('click', () => api.remove(id));
  inView.observe(tile);
  return tile;
}

function mark() {
  for (const [id, tile] of tiles) {
    tile.classList.toggle('on', chosen.has(id));
    tile.querySelector('.show').setAttribute('aria-pressed', chosen.has(id));
  }
}

function drawCard() {
  $('count').textContent = countOf();
  for (const [id, tile] of tiles) {
    if (items.some((item) => item.id === id)) continue;
    inView.unobserve(tile);
    tile.remove();
    tiles.delete(id);
    chosen.delete(id);
  }
  for (const item of items) {
    if (!tiles.has(item.id)) { tiles.set(item.id, makeTile(item, tiles.size)); $('tiles').append(tiles.get(item.id)); }
    const tile = tiles.get(item.id), show = tile.querySelector('.show');
    tile.classList.toggle('gone', item.gone);
    show.disabled = item.gone;
    tile.querySelector('.name').textContent = item.gone ? 'Not found' : item.name;
  }
  mark();
}

function emptyCard() {
  inView.disconnect();
  tiles.clear();
  chosen.clear();
  $('tiles').replaceChildren();
}

$('clear').addEventListener('click', api.clear);
$('fold').addEventListener('click', api.fold);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('card').hidden) api.fold(); });

for (const handle of [$('grip'), $('hole'), document.querySelector('header')]) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    handle.setPointerCapture(e.pointerId);
    api.hold();
  });
  handle.addEventListener('pointermove', (e) => { if (handle.hasPointerCapture(e.pointerId)) api.move(); });
  handle.addEventListener('lostpointercapture', api.letGo);
}

api.onView((view) => {
  items = view.items;
  $('pile').hidden = view.opened;
  $('pile').className = `pile look-${view.look} ${view.size}`;
  $('hole').innerHTML = `${icon(view.look === 'tray' ? 'arrow-down' : 'layers')}<span>Drop files</span>`;
  $('card').hidden = !view.opened;
  for (const pin of pins) pin.setAttribute('aria-pressed', view.pinned);
  if (view.opened) drawCard(); else { emptyCard(); document.body.classList.remove('glass'); drawPile(); }
  if (!view.landed) return;
  document.body.classList.remove('landed');
  void document.body.offsetWidth;
  document.body.classList.add('landed');
});
api.onGlass((on) => document.body.classList.toggle('glass', on));

let quiet = 0;
const over = (on) => document.body.classList.toggle('over', on);
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  const takes = !carrying && e.dataTransfer.types.includes('Files');
  e.dataTransfer.dropEffect = takes ? 'copy' : 'none';
  over(takes);
  clearTimeout(quiet);
  quiet = setTimeout(() => over(false), 1000);       // Esc ends a drag without a dragleave
});
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) over(false); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  over(false);
  if (!carrying) window.pomeloIncoming.take(e.dataTransfer);
});
window.addEventListener('paste', (e) => window.pomeloIncoming.take(e.clipboardData));
api.ready();
