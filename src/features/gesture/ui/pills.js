// SPDX-License-Identifier: AGPL-3.0-or-later
// The pills round the wheel: what Shift and Ctrl do now, and which page is showing.
window.pomeloPills = (() => {
  const EDGE = 4;
  const $ = (id) => document.getElementById(id);
  const count = $('pages'), number = $('pageCount');
  const { reducedMotion } = window.pomeloUi;
  const KEYS = [$('shiftTip'), $('ctrlTip')];
  let switchable, tools;
  const opensOf = (tip) => (tip === tools ? 'open' : 'convert');

  function place({ wheel, pages }) {
    const tips = KEYS.map((tip) => {
      const next = wheel === opensOf(tip), on = next ? pages > 1 : switchable;
      tip.classList.toggle('off', !on);
      if (on) tip.classList.toggle('next', next);
      return { tip, on };
    });
    const none = tips.every(({ on }) => !on);
    $('tips').classList.toggle('off', none);
    if (none) return;
    // Reading a size starts the transitions, so both keys have their classes by now.
    const [shift, ctrl] = tips.map(({ tip, on }) => (on ? tip.offsetWidth : 0));
    const half = Math.ceil((shift + ctrl) / 2) + EDGE;
    $('tipsBack').style.width = `${2 * half}px`;
    $('shiftTip').style.transform = `translateX(${EDGE - half}px)`;
    $('ctrlTip').style.transform = `translateX(${EDGE - half + (ctrl && shift)}px)`;
  }

  function press(wheel) {
    if (reducedMotion()) return;
    const key = KEYS.find((tip) => opensOf(tip) === wheel).querySelector('.key');
    key.classList.add('down');
    setTimeout(() => key.classList.remove('down'), 140);
  }

  function write({ page, pages }) {
    count.classList.toggle('off', pages < 2);
    if (pages > 1) number.textContent = `${page + 1}/${pages}`;
  }

  return {
    show(state, other, toolsKey) {
      switchable = other;
      tools = $(toolsKey === 'ctrl' ? 'ctrlTip' : 'shiftTip');
      for (const tip of KEYS) tip.querySelector('.opens').textContent = tip === tools ? 'Tools' : 'Convert';
      place(state);
      write(state);
    },
    turnWheel(state) {
      press(state.wheel);
      place(state);
      write(state);
    },
    turnPage(state) {
      press(state.wheel);
      write(state);
      if (!reducedMotion()) number.animate([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    },
  };
})();
