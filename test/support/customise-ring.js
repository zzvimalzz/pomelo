// SPDX-License-Identifier: AGPL-3.0-or-later
// The ring of a part of Customise in the real settings window: what stands on it, and dragging round it, off it and back.
const until = require('./until');
const { js, mouse } = require('./customise-window');

const PANE = '.page:not([hidden]) .pane:not([hidden])';
const seg = (id) => `${PANE} .seg[data-id="${id}"]`;
const chip = (id) => `${PANE} .hiddenchip[data-id="${id}"]`;
const clockwise = () => js(`(() => { const box = document.querySelector('${PANE} .dial').getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
  return [...document.querySelectorAll('${PANE} .seg')].map((s) => { const r = s.querySelector('.label').getBoundingClientRect(); return [Math.round(Math.atan2(r.left + r.width / 2 - x, y - r.top) * 180 / Math.PI + 360.5) % 360, s.querySelector('.label').textContent]; })
    .sort((a, b) => a[0] - b[0]).map(([, name]) => name).join(); })()`);
const hidden = () => js(`[...document.querySelectorAll('${PANE} .hiddenchip')].map((c) => c.textContent).join()`);
const state = async () => `${await clockwise()}|${await hidden()}`;
const stands = (want) => until(`the wheel ${want}`, async () => (await state()) === want && js('!document.querySelector(".carried, .gap, .held")'));
const reset = () => js('(() => { const b = document.querySelector(".page:not([hidden]) .reset"); return getComputedStyle(b).visibility === "visible" ? b.textContent : ""; })()');
const said = () => js(`document.querySelector('${PANE} .said').textContent`);
const hot = () => js(`(() => { const s = document.querySelector('${PANE} .seg.hot'), d = document.querySelector('${PANE} .dial'); return s && { name: s.dataset.id, words: d.querySelector('.name').textContent, shown: getComputedStyle(d.querySelector('.name')).opacity, minus: getComputedStyle(s.querySelector('.minus')).opacity, out: getComputedStyle(s).translate, focus: s.matches(':focus-visible') }; })()`);
const middleOfPlace = (n, count) => js(`(() => { const r = document.querySelector('${PANE} .dial').getBoundingClientRect(), a = (${n} * 360 / ${count} - 90) * Math.PI / 180, k = 114 * r.width / 340; return [r.left + r.width / 2 + k * Math.cos(a), r.top + r.height / 2 + k * Math.sin(a)]; })()`);
async function take(from, to) {
  mouse('mouseMove', from);
  mouse('mouseDown', from, { button: 'left', clickCount: 1 });
  mouse('mouseMove', [from[0] + 8, from[1] + 8], { modifiers: ['leftButtonDown'] });
  await until('the chip', () => js('!!document.querySelector(".carried")'));
  mouse('mouseMove', to, { modifiers: ['leftButtonDown'] });
  await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
}
const drop = (at) => mouse('mouseUp', at, { button: 'left', clickCount: 1 });
async function drag(from, to) { await take(from, to); drop(to); }

module.exports = { PANE, seg, chip, clockwise, hidden, state, stands, reset, said, hot, middleOfPlace, take, drop, drag };
