// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of the markup option bar that do not touch pdf.js: its buttons and groups, and the colours. Each colour row shows three colours
// and a fourth button that opens the card with every other (colour-card.js). A classic script that adds window.pomeloMarkupBar.
(() => {
  const { el, icon } = window.pomeloUi;
  const card = window.pomeloColourCard;

  const HIGHLIGHT_COLOURS = [
    ['Yellow', '#ffee00'], ['Green', '#39ff14'], ['Red', '#ff1744'], ['Pink', '#ff4fd8'], ['Blue', '#1f8bff'], ['Orange', '#ff8a00'],
    ['Purple', '#b44dff'], ['Cyan', '#00f0ff'],
  ];
  // defaults: the three in the row.
  const HIGHLIGHT = { defaults: HIGHLIGHT_COLOURS.slice(0, 3), all: HIGHLIGHT_COLOURS };
  const INK = { defaults: [['Black', '#000000'], ['Red', '#e5202b'], ['Blue', '#1a6dff']] };

  function group(name, kind) {
    const span = el('span', kind);
    span.setAttribute('role', 'radiogroup');
    span.setAttribute('aria-label', name);
    return span;
  }

  function radio(cls, title, checked, pick) {
    const b = el('button', cls);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(checked));
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = pick;
    return b;
  }

  function option(name, title, pressed, pick) {
    const b = el('button', 'opt');
    b.type = 'button';
    b.innerHTML = icon(name);
    b.append(title);
    b.setAttribute('aria-pressed', String(pressed));
    b.onclick = pick;
    return b;
  }

  function action(name, title, run) {
    const b = el('button', 'sm');
    b.type = 'button';
    b.innerHTML = icon(name);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = run;
    return b;
  }

  // Moves the focus among items that stand in rows of `columns` when an arrow key is pressed. The ends hold.
  function arrows(e, items, columns) {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const at = items.indexOf(document.activeElement);
    items[at < 0 ? 0 : Math.min(Math.max(at + by, 0), items.length - 1)].focus();
  }

  const swatch = (title, value, current, pick) => {
    const b = radio('sw', title, current === value, () => pick(value));
    b.style.background = value;
    return b;
  };

  // `name` tells the rows of a window apart, `pick(colour)` is called for a choice, also while one is being tried in the card, and `redraw()` when the card opens or shuts.
  // none: the name of a first button that picks no colour, for a row that has one.
  function colours({ set, name, label, current, none, pick, redraw }) {
    const row = group(label, 'swatches');
    const inDefaults = !current || set.defaults.some(([, value]) => value === current);
    if (none) row.append(radio('sw none', none, !current, () => pick(null)));
    for (const [title, value] of set.defaults) row.append(swatch(title, value, current, pick));
    row.append(more({ name, checked: !inDefaults, value: current, live: pick, shut: redraw, back: () => document.querySelector(`.swatches[aria-label="${label}"] .more`), opened: redraw }));
    return row;
  }

  // The button at the end of a row of colours that opens the card. checked: the colour in use is none of the row.
  function more({ name, checked, value, live, shut, back, opened }) {
    const button = radio('sw more', 'More colours', checked, async (e) => {
      if (card.isOpen(name)) { card.close(); return; }
      await card.open({ anchor: button, id: name, value: value ?? '#ffffff', live, shut, back, byKey: e.detail === 0 });
      opened();
    });
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', String(card.isOpen(name)));
    if (checked) button.style.background = value;
    return button;
  }

  window.pomeloMarkupBar = { HIGHLIGHT, INK, group, radio, option, action, colours, more, arrows };
})();
