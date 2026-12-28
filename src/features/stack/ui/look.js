// SPDX-License-Identifier: AGPL-3.0-or-later
// One file of the stack, large: pictures and videos as Chromium shows them, anything else as Windows' own preview or its icon.
const api = window.look;
const { el, icon } = window.pomeloUi;
const $ = (id) => document.getElementById(id);

for (const [id, name] of [['close', 'close'], ['back', 'left'], ['next', 'right']]) $(id).innerHTML = icon(name);

let shown = null;

async function preview(item) {
  const made = await api.picture();
  if (item !== shown) return;
  if (!made) { $('view').innerHTML = icon('folder'); return; }
  const img = el('img', made.preview ? '' : 'icon');
  img.alt = '';
  img.src = made.src;
  $('view').replaceChildren(img);
}

api.onItem((item) => {
  shown = item;
  $('name').textContent = item.name;
  $('name').title = item.name;
  $('act').textContent = item.action;
  for (const id of ['back', 'next']) $(id).hidden = !item.more;
  $('view').replaceChildren();
  const tag = { image: 'img', video: 'video' }[item.group];
  if (!tag) { preview(item); return; }
  const media = el(tag);
  if (tag === 'video') media.controls = true; else media.alt = '';
  media.addEventListener('error', () => preview(item));
  media.src = item.url;
  $('view').replaceChildren(media);
});

$('act').addEventListener('click', api.act);
$('close').addEventListener('click', api.close);
$('back').addEventListener('click', () => api.step(-1));
$('next').addEventListener('click', () => api.step(1));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.close();
  if (e.target.tagName === 'VIDEO' || $('next').hidden) return;
  if (e.key === 'ArrowLeft') api.step(-1);
  if (e.key === 'ArrowRight') api.step(1);
});
api.ready();
