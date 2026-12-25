// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the shadow of a backdrop falls and its colour: a small sheet that casts the shadow as it is set, with a knob to pull it round, beside the two colours. A classic
// script that adds window.editorShadowPad.
(() => {
  const { el } = window.pomeloUi;
  const { radio, group } = window.pomeloMarkupBar;
  const { RANGES, shadows } = window.editorBackdropModel;
  const TURN = 5;
  // The sheet in CSS pixels, as in tools.css, and how much stronger its shadow is drawn than that of a picture of that size, so it can be seen.
  const SHEET = [44, 32], LARGER = 2.5;
  // As in the shader (backdrop-draw.js): the colour of a neutral shadow, and how much of the picture's own colour one takes.
  const NEUTRAL = [14, 15, 28], TAKEN = 0.42;

  // tab(): the tab on show. look(): the backdrop to show. turn(degrees): shows a direction without a history step, and turned() makes it a step. tint(tinted): chooses the
  // colour. colours: a canvas with the picture's own colours, softened.
  function create({ tab, look, turn, turned, tint, colours }) {
    const root = el('div', 'shadowpad'), pad = el('div', 'pad'), sheet = el('i', 'sheet'), value = el('b');
    pad.tabIndex = 0;
    for (const [name, text] of Object.entries({ role: 'slider', 'aria-label': 'Direction', 'aria-valuemin': '0', 'aria-valuemax': '355' })) pad.setAttribute(name, text);
    pad.append(el('i', 'orbit'), sheet, el('i', 'knob'));
    const direction = el('div', 'padname', 'Direction');
    direction.append(value);

    const choices = group('Shadow colour', 'tints');
    const own = el('canvas');
    const tones = [['Neutral', false, el('i')], ['From picture', true, own]].map(([text, tinted, face]) => {
      const button = radio('', text, false, () => tint(tinted));
      button.append(face, text);
      choices.append(button);
      return { tinted, button };
    });
    root.append(direction, el('div', 'padname', 'Colour'), pad, choices);

    const drag = window.editorDrag.create(tab);
    const to = (degrees) => turn((Math.round(degrees / TURN) * TURN + 360) % 360);
    pad.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const box = pad.getBoundingClientRect();
      const follow = (m) => to(Math.atan2(m.clientX - box.left - box.width / 2, box.top + box.height / 2 - m.clientY) * 180 / Math.PI);
      follow(e);
      drag.start(pad, e, follow, (still) => { if (still) turned(); });
    });
    pad.addEventListener('dblclick', () => { drag.end(); turn(RANGES.direction[2]); turned(); });
    pad.addEventListener('keydown', (e) => {
      const by = { ArrowRight: TURN, ArrowUp: TURN, ArrowLeft: -TURN, ArrowDown: -TURN }[e.key];
      if (!by) return;
      e.preventDefault();
      to(look().direction + by);
      turned();
    });

    let taken = NEUTRAL;
    // The picture's colours were drawn again.
    function coloured() {
      own.width = own.height = colours.width;
      const ctx = own.getContext('2d'), one = el('canvas');
      ctx.drawImage(colours, 0, 0);
      one.width = one.height = 1;
      const mean = one.getContext('2d');
      mean.drawImage(colours, 0, 0, 1, 1);
      taken = [...mean.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => Math.round(v * TAKEN));
      paint();
    }

    function paint() {
      const now = look(), colour = (now.tinted ? taken : NEUTRAL).join(' ');
      pad.style.setProperty('--turn', `${now.direction}deg`);
      pad.setAttribute('aria-valuenow', String(now.direction));
      pad.setAttribute('aria-valuetext', `${now.direction} degrees`);
      value.textContent = `${now.direction}°`;
      sheet.style.boxShadow = shadows(now, ...SHEET.map((side) => side * LARGER)).map(({ x, y, sigma, alpha }) => `${x}px ${y}px ${2 * sigma}px rgb(${colour} / ${alpha})`).join();
      for (const { tinted, button } of tones) button.setAttribute('aria-checked', String(tinted === now.tinted));
    }

    return { el: root, paint, coloured, settle: drag.end };
  }

  window.editorShadowPad = { create };
})();
