// SPDX-License-Identifier: AGPL-3.0-or-later
// The size of a free crop or a free page over its top edge, as it will be saved. A click changes the unit. A classic script that adds window.editorSizeTag.
(() => {
  const { el } = window.pomeloUi;
  const { outputSize } = window.editorGeometry;
  const { pageOf } = window.editorBackdropModel;
  // How many of each go into an inch, and the digits shown after the point. A pixel has the size that the picture's resolution gives it.
  const UNITS = { px: [null, 0], mm: [25.4, 1], cm: [2.54, 2], in: [1, 2] };
  // CSS pixels from the top of the tag to the edge, from the top of the well, and from the sides of the well to its middle, where the buttons in the corners are.
  const UP = 33, TOP = 8, SIDE = 230;

  // tab(): the tab on show. freePage(): whether the sides of the page can be dragged. unit: the remembered one. remember(unit).
  function create({ tab, freePage, unit = 'px', remember }) {
    const well = document.getElementById('well'), tag = el('button', 'sizetag'), size = el('span'), name = el('b');
    tag.type = 'button';
    tag.append(size, name);
    well.append(tag);
    let sides = null;

    function write() {
      const { density } = tab(), [each, digits] = UNITS[unit];
      size.textContent = sides.map((side) => (each ? side / density * each : side).toFixed(digits)).join(' × ');
      name.textContent = unit;
      tag.title = each ? `At ${density} dpi. Click to change the unit` : 'Click to change the unit';
    }
    tag.onclick = () => {
      const all = Object.keys(UNITS);
      unit = all[(all.indexOf(unit) + 1) % all.length];
      write();
      remember(unit);
    };
    // A press here neither moves the picture nor zooms it.
    for (const type of ['pointerdown', 'dblclick']) tag.addEventListener(type, (e) => e.stopPropagation());

    window.editorView.onDraw((layout) => {
      const t = tab(), g = t?.edit.geometry, cropped = layout.on && g?.aspect === 'free', shown = cropped || (!!layout.sheet && !layout.comparing && !!t && freePage());
      tag.classList.toggle('on', shown);
      if (!shown) return;
      const inner = outputSize(g, t.width, t.height), page = pageOf(t.edit.backdrop, ...inner), box = cropped ? layout : layout.sheet;
      sides = cropped ? inner : [page.width, page.height];
      write();
      tag.style.left = `${Math.min(Math.max(box.x + box.w / 2, SIDE), well.clientWidth - SIDE)}px`;
      tag.style.top = `${Math.max(box.y - UP, TOP)}px`;
    });
  }

  window.editorSizeTag = { create };
})();
