// SPDX-License-Identifier: AGPL-3.0-or-later
// The pills round the wheel: the key of the other wheel, the key of the next page, and which page is showing.
window.pomeloPills = (() => {
  const KEYS = { convert: 'Ctrl', open: 'Shift' }, NAMES = { convert: 'Convert', open: 'Tools' };
  const EASE_OUT = 'cubic-bezier(0.2, 0.9, 0.25, 1.12)';
  const $ = (id) => document.getElementById(id);
  const other = $('pill'), next = $('next'), count = $('pages');
  let now;

  function fillOther() {
    const name = now.wheel === 'open' ? 'convert' : 'open';
    $('pillKbd').textContent = KEYS[name];
    $('pillName').textContent = NAMES[name];
  }

  function fillPage() {
    const many = now.pages > 1;
    for (const part of [next, count]) part.classList.toggle('off', !many);
    $('tips').classList.toggle('off', !many && other.hidden);
    if (!many) return;
    $('nextKbd').textContent = KEYS[now.wheel];
    $('pageCount').textContent = `${now.page + 1}/${now.pages}`;
  }

  const stop = (pill) => { for (const a of [...pill.getAnimations(), ...pill.firstElementChild.getAnimations()]) a.cancel(); };

  function turn(pressed, changed, fill) {
    stop(changed);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { fill(); return; }
    const key = pressed.querySelector('.key');
    key.classList.add('down');
    setTimeout(() => key.classList.remove('down'), 140);
    const words = changed.firstElementChild, before = changed.offsetWidth;
    words.animate([{ opacity: 0, transform: 'translateY(-9px)' }], { duration: 120, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }).onfinish = () => {
      fill();
      stop(changed);
      changed.animate([{ width: `${before}px` }, { width: `${changed.offsetWidth}px` }], { duration: 320, easing: EASE_OUT });
      words.animate([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE_OUT });
    };
  }

  return {
    show(state, switchable) {
      now = state;
      stop(other);
      stop(count);
      other.hidden = !switchable;
      fillOther();
      fillPage();
    },
    turnWheel(state) { now = state; turn(other, other, fillOther); fillPage(); },
    turnPage(state) { now = state; turn(next, count, fillPage); },
  };
})();
