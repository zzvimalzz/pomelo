// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of the markup option bar that do not touch pdf.js: its buttons and groups, and the colours. Each colour row shows three colours
// and a fourth button that opens a panel of the whole palette. A classic script that adds window.pomeloMarkupBar.
(() => {
  const { el, icon } = window.pomeloUi;

  const HIGHLIGHT_COLOURS = [
    ['Yellow', '#ffee00'], ['Green', '#39ff14'], ['Red', '#ff1744'], ['Pink', '#ff4fd8'], ['Blue', '#1f8bff'], ['Orange', '#ff8a00'],
    ['Purple', '#b44dff'], ['Cyan', '#00f0ff'], ['Lime', '#c6ff00'], ['Magenta', '#ff00aa'], ['Teal', '#00ffb7'], ['Gold', '#ffc400'],
    ['Coral', '#ff5a3c'], ['Sky', '#4dc3ff'], ['Mint', '#5dffa0'], ['Violet', '#7c4dff'], ['Rose', '#ff6ea8'], ['Indigo', '#536dfe'],
    ['Aqua', '#18ffff'], ['Lemon', '#f4ff30'], ['Tangerine', '#ff6d00'], ['Crimson', '#ff003c'], ['Lilac', '#d77dff'], ['Grey', '#c7c7cf'],
  ];
  const BLACK = ['Black', '#000000'], RED = ['Red', '#e5202b'], BLUE = ['Blue', '#1a6dff'];
  // defaults: the three in the row. groups: what the panel shows, as [caption, colours].
  const HIGHLIGHT = { defaults: HIGHLIGHT_COLOURS.slice(0, 3), groups: [['', HIGHLIGHT_COLOURS]] };
  const INK = {
    defaults: [BLACK, RED, BLUE],
    groups: [
      ['Basic', [
        BLACK, ['White', '#ffffff'], ['Grey', '#8e8e93'], RED, ['Orange', '#fb7a00'], ['Yellow', '#ffd60a'],
        ['Green', '#1fab3f'], ['Teal', '#0fa3a3'], BLUE, ['Purple', '#8e3bd9'], ['Pink', '#ff6fb5'], ['Brown', '#8b5a2b'],
      ]],
      ['Pomelo', [['Pomelo', '#e84d6f'], ['Deep pomelo', '#bf2f4f'], ['Blush', '#f7a8b8'], ['Pith', '#fdeee6'], ['Leaf', '#94a92f'], ['Rind', '#5f7a1f']]],
      ['More', [
        ['Light grey', '#d1d1d6'], ['Dark grey', '#4a4a50'], ['Maroon', '#7d1128'], ['Coral', '#ff6b57'], ['Peach', '#ffb38a'], ['Amber', '#f5a300'],
        ['Beige', '#e8d3b0'], ['Olive', '#7a7a1f'], ['Lime', '#8fd11f'], ['Dark green', '#14532d'], ['Mint', '#6fdcb0'], ['Cyan', '#12b5d6'],
        ['Sky', '#5db7ff'], ['Navy', '#12275c'], ['Indigo', '#4338ca'], ['Violet', '#7c5cff'], ['Lavender', '#c3aef8'], ['Magenta', '#d6249f'],
      ]],
    ],
  };

  let open = null;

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

  // `name` tells the panels of different bars apart, `pick(colour)` is called for a choice, `redraw()` after the panel is opened or shut.
  // none: the name of a first button that picks no colour, for a row that has one.
  function colours({ set, name, label, current, none, pick, redraw }) {
    const row = group(label, 'swatches');
    const inDefaults = !current || set.defaults.some(([, value]) => value === current);
    if (none) row.append(radio('sw none', none, !current, () => pick(null)));
    for (const [title, value] of set.defaults) row.append(swatch(title, value, current, pick));
    const more = radio('sw more', 'More colours', !inDefaults, () => { open = open === name ? null : name; redraw(); });
    more.setAttribute('aria-haspopup', 'true');
    more.setAttribute('aria-expanded', String(open === name));
    if (!inDefaults) more.style.background = current;
    row.append(more);
    if (open === name) {
      const panel = el('div', 'menu palette');
      for (const [caption, choices] of set.groups) {
        const part = group(caption || 'More colours', 'shades');
        part.append(...choices.map(([title, value]) => swatch(title, value, current, pick)));
        if (caption) panel.append(el('div', 'cap', caption));
        panel.append(part);
      }
      panel.addEventListener('keydown', (e) => arrows(e, [...panel.querySelectorAll('.sw')], 6));
      row.append(panel);
    }
    return row;
  }

  window.pomeloMarkupBar = {
    HIGHLIGHT, INK, group, radio, option, action, colours, arrows,
    panelUp: () => open !== null,
    closePanel: () => { open = null; },
  };
})();
