// SPDX-License-Identifier: AGPL-3.0-or-later
// The emoji picker of the Markup tool: a row of tabs, Pomelo's own first, over a grid that scrolls. A classic script that adds
// window.editorEmojiPicker.
(() => {
  const { el, icon } = window.pomeloUi;
  const { arrows } = window.pomeloMarkupBar;
  const { list, draw } = window.editorPomelo;
  const COLUMNS = 8, ART_SIZE = 28, TAB_SIZE = 20;
  const TABS = [['Pomelo', null, list], ...window.editorEmoji];

  function artwork(id, size) {
    const canvas = el('canvas'), side = Math.round(size * window.devicePixelRatio), ctx = canvas.getContext('2d');
    canvas.width = canvas.height = side;
    ctx.translate(side / 2, side / 2);
    draw(ctx, id, side);
    return canvas;
  }
  function item(entry, pick) {
    const own = Array.isArray(entry), button = el('button', 'face', own ? undefined : entry);
    button.type = 'button';
    button.tabIndex = -1;
    button.onclick = () => pick(own ? { art: entry[0] } : { text: entry });
    if (own) {
      button.title = entry[1];
      button.setAttribute('aria-label', entry[1]);
      button.append(artwork(entry[0], ART_SIZE));
    }
    return button;
  }
  // pick({ text } or { art }): one was chosen. Returns what makes the picker, which opens on the tab it was left on.
  function create(pick) {
    let current = 0;
    return () => {
      const node = el('div', 'menu emoji'), tabs = el('div', 'emojitabs'), grid = el('div', 'emojigrid slimbar');
      node.setAttribute('role', 'dialog');
      node.setAttribute('aria-label', 'Emoji');
      tabs.setAttribute('role', 'tablist');
      tabs.setAttribute('aria-label', 'Groups');
      grid.setAttribute('role', 'tabpanel');
      const buttons = TABS.map(([name, glyph], i) => {
        const tab = el('button', 'ib');
        tab.type = 'button';
        if (glyph) tab.innerHTML = icon(glyph);
        else tab.append(artwork('logo', TAB_SIZE));
        tab.title = name;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-label', name);
        tab.onclick = () => show(i);
        tab.onfocus = () => { if (current !== i) show(i); };
        return tab;
      });
      function show(i) {
        current = i;
        buttons.forEach((tab, n) => { tab.setAttribute('aria-selected', String(n === i)); tab.tabIndex = n === i ? 0 : -1; });
        grid.setAttribute('aria-label', TABS[i][0]);
        grid.replaceChildren(...TABS[i][2].map((entry) => item(entry, pick)));
        grid.firstChild.tabIndex = 0;
        grid.scrollTop = 0;
      }
      node.addEventListener('keydown', (e) => { if (tabs.contains(e.target)) arrows(e, buttons, 1); else arrows(e, [...grid.children], COLUMNS); });
      tabs.append(...buttons);
      node.append(tabs, grid);
      show(current);
      return node;
    };
  }

  window.editorEmojiPicker = { create };
})();
