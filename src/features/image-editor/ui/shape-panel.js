// SPDX-License-Identifier: AGPL-3.0-or-later
// The Shapes panel of the Markup tool: every shape to choose from, and under them the look of the next one or of the chosen one. A classic
// script that adds window.editorShapePanel.
(() => {
  const { el, icon } = window.pomeloUi;
  const bar = window.pomeloMarkupBar;
  const { GROUPS, isBox, hasCorners, nameOf, icon: picture } = window.editorShapes;
  const COLUMNS = 6;
  const STROKES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']];

  // now(): the look the options show, a mark or what the next one will be, or null for neither. next(): the id of the shape the tool draws,
  // or null while it is not in use. pick(id, byKey): a shape was chosen, by a key press or not. set(patch): a part of the look was changed.
  // flip(): turn the chosen one round, or null when none is chosen. sliders: those of markup-look.js.
  function create({ now, next, pick, set, flip, sliders }) {
    const choices = el('div', 'choices slimbar'), options = el('div', 'shapeopts');
    const tiles = GROUPS.flatMap(([caption, ids]) => {
      const group = bar.group(caption, 'tiles');
      const buttons = ids.map((id) => {
        const button = bar.radio('ib', nameOf(id), false, (e) => pick(id, e.detail === 0));
        button.innerHTML = picture(id);
        button.dataset.shape = id;
        return button;
      });
      group.append(...buttons);
      group.addEventListener('keydown', (e) => bar.arrows(e, [...choices.querySelectorAll('.ib')], COLUMNS));
      choices.append(el('div', 'cap', caption), group);
      return buttons;
    });
    document.getElementById('shapes').append(choices, options);
    let drawn = '';

    const colours = (name, label, current, key, none) => bar.colours({ set: bar.INK, name, label, current, none, pick: (value) => { bar.closePanel(); set({ [key]: value }); }, redraw: () => paint() });
    function parts(look) {
      const line = el('div', 'cap', 'Line'), strokes = bar.group('Line style', 'seg3');
      for (const [value, text] of STROKES) { const b = bar.radio('', text, value === look.dash, () => set({ dash: value })); b.textContent = text; strokes.append(b); }
      if (!isBox(look.kind)) return [line, colours('shape-line', 'Line colour', look.colour, 'colour'), strokes, sliders.thickness.el, sliders.bend.el];
      const turn = flip();
      if (turn) {
        const button = el('button', 'ib');
        button.type = 'button';
        button.innerHTML = icon('fliph');
        button.title = 'Flip';
        button.setAttribute('aria-label', 'Flip');
        button.onclick = turn;
        line.append(button);
      }
      const pair = el('div', 'pair');
      pair.append(sliders.thickness.el, ...(hasCorners(look.kind) ? [sliders.corner.el] : []));
      return [line, colours('shape-line', 'Line colour', look.colour, 'colour'), strokes, pair, el('div', 'cap', 'Fill'), colours('shape-fill', 'Fill colour', look.fill, 'fill', 'No fill'), ...(look.fill ? [sliders.strength.el] : [])];
    }

    function paint() {
      const look = now(), id = next();
      for (const tile of tiles) tile.setAttribute('aria-checked', String(tile.dataset.shape === id));
      options.hidden = !look;
      if (!look) return;
      for (const slider of Object.values(sliders)) slider.paint();
      // Built again only when it shows something else, so a slider outlives its own drag.
      const { kind, colour, fill, dash } = look, state = JSON.stringify([kind, colour, fill, dash, !!flip(), bar.panelUp()]);
      if (state === drawn) return;
      drawn = state;
      const at = [...options.querySelectorAll('button')].indexOf(document.activeElement);
      options.replaceChildren(...parts(look));
      if (at >= 0) options.querySelectorAll('button')[at]?.focus({ preventScroll: true });
    }

    return { paint };
  }

  window.editorShapePanel = { create };
})();
