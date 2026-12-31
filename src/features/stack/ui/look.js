// SPDX-License-Identifier: AGPL-3.0-or-later
// One file of the stack, large: a picture, video, sound, PDF or text as it is, anything else as its preview or the drawing for its kind.
const api = window.look;
const { el, icon } = window.pomeloUi;
const $ = (id) => document.getElementById(id);

for (const [id, name] of [['close', 'close'], ['back', 'left'], ['next', 'right']]) $(id).innerHTML = icon(name);

let shown = null;

function put(item, kind, node) {
  if (item !== shown) return;
  document.body.dataset.kind = kind;
  $('view').replaceChildren(node);
}

async function preview(item) {
  const made = await api.picture(item.id);
  if (made) put(item, made.kind, window.pomeloPicture(made));
}

function fillBackground(media) {
  const { width, height } = $('background');
  $('background').getContext('2d').drawImage(media, 0, 0, width, height);
  document.body.classList.add('filled');
}

function media(item) {
  const node = el(item.group === 'image' ? 'img' : item.group);
  if (item.group === 'image') node.alt = ''; else node.controls = true;
  node.addEventListener(item.group === 'image' ? 'load' : 'loadeddata', () => { if (item === shown && item.group !== 'audio') fillBackground(node); });
  node.addEventListener('error', () => preview(item));
  node.src = item.url;
  return node;
}

function sound(item) {
  const both = el('div', 'both');
  both.append(window.pomeloPicture({ kind: 'drawing', ext: item.name.split('.').pop().toLowerCase(), group: 'audio' }), media(item));
  return both;
}

async function text(item) {
  const words = await api.text(item.id);
  if (!words) { preview(item); return; }
  const page = el('pre', 'slimbar', words);
  page.tabIndex = 0;
  put(item, 'text', page);
}

const SHOW = {
  image: (item) => put(item, 'image', media(item)),
  video: (item) => put(item, 'video', media(item)),
  audio: (item) => put(item, 'audio', sound(item)),
  pdf: (item) => window.lookPdf.open(item, (begin, end) => api.read(item.id, begin, end)).then((pages) => { if (pages) put(item, 'pdf', pages); }, () => preview(item)),
  folder: preview,
};

api.onItem((item) => {
  shown = item;
  window.lookPdf.close();
  $('name').textContent = item.name;
  $('name').title = item.name;
  $('act').textContent = item.action;
  for (const id of ['back', 'next']) $(id).hidden = !item.more;
  document.body.classList.remove('filled');
  $('view').replaceChildren();
  (SHOW[item.group] ?? text)(item);
});

$('act').addEventListener('click', api.act);
$('close').addEventListener('click', api.close);
$('back').addEventListener('click', () => api.step(-1));
$('next').addEventListener('click', () => api.step(1));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.close();
  if (['VIDEO', 'AUDIO'].includes(e.target.tagName) || $('next').hidden) return;
  if (e.key === 'ArrowLeft') api.step(-1);
  if (e.key === 'ArrowRight') api.step(1);
});
api.ready();
