// SPDX-License-Identifier: AGPL-3.0-or-later
// The Shapes panel of the Markup tool: every shape to choose from, and under them the look of the next one or of the chosen one. A classic
// script that adds window.editorShapePanel.
(() => {
  const { el, icon } = window.pomeloUi;
  const bar = window.pomeloMarkupBar;
  const { setPanel } = window.editorPanel;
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
    const button = (name, title, run) => {
      const b = el('button', 'ib');
      b.type = 'button';
      b.innerHTML = icon(name);
      b.title = title;
      b.setAttribute('aria-label', title);
      b.onclick = run;
      return b;
    };
    const head = el('div', 'sidehead');
    // The focus goes to the tool that opens the panel again.
    head.append(el('h3', '', 'Shapes'), button('close', 'Hide panel', () => { setPanel(false, { remember: false }); document.querySelector('#markupdock [aria-label="Shapes"]').focus(); }));
    document.getElementById('shapes').append(head, choices, options);
    let drawn = '';

    const colours = (name, label, current, key, none) => bar.colours({ set: bar.INK, name, label, current, none, pick: (value) => { bar.closePanel(); set({ [key]: value }); }, redraw: () => paint() });
    const row = (...parts) => { const line = el('div', 'optrow'); line.append(...parts); return line; };
    function parts(look) {
      const box = isBox(look.kind), turn = flip(), pair = el('div', 'pair'), strokes = bar.group('Line style', 'seg3');
      for (const [value, text] of STROKES) { const b = bar.radio('', text, value === look.dash, () => set({ dash: value })); b.textContent = text; strokes.append(b); }
      pair.append(sliders.thickness.el);
      if (!box) pair.append(sliders.bend.el);
      if (look.fill) pair.append(sliders.strength.el);
      if (hasCorners(look.kind)) pair.append(sliders.corner.el);
      return [
        row('Line', colours('shape-line', 'Line colour', look.colour, 'colour')),
        ...(box ? [row('Fill', colours('shape-fill', 'Fill colour', look.fill, 'fill', 'No fill'))] : []),
        row(strokes, ...(turn ? [button('fliph', 'Flip', turn)] : [])),
        pair,
      ];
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
      // From a colour of the palette that closes, the focus goes back to the button that opened it.
      const held = document.activeElement?.closest('.palette')?.previousElementSibling ?? document.activeElement;
      const at = [...options.querySelectorAll('button')].indexOf(held);
      options.replaceChildren(...parts(look));
      if (at >= 0) options.querySelectorAll('button')[at]?.focus({ preventScroll: true });
    }

    return { paint };
  }

  window.editorShapePanel = { create };
})();
