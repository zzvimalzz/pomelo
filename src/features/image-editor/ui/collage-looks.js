// SPDX-License-Identifier: AGPL-3.0-or-later
// The tiles of the Collage tab to choose a layout from, each a small picture of the collage laid out that way. A classic script that adds window.editorCollageLooks.
(() => {
  const { el } = window.pomeloUi;
  const { radio, group } = window.pomeloMarkupBar;
  const { PAGES, LAYOUTS, KINDS, LEAST, laidOut, placesOf } = window.editorCollageModel;
  const { paint: paintScene, trace } = window.editorCollagePaint;
  const NAMES = { slices: 'Slices', prints: 'Prints' };
  const HIGH = 56, WIDE = { 3: 80, 4: 56 };
  const GAP = 12;
  const FREE = 'rgba(120, 112, 106, .35)';

  function create(choose) {
    const root = group('Layout', 'layouts');
    let made = 0;

    function draw(canvas, collage, sources, columns) {
      const ratio = PAGES[collage.page], w = Math.min(WIDE[columns], HIGH * ratio), size = [w, w / ratio].map((side) => Math.round(side * devicePixelRatio));
      [canvas.width, canvas.height] = size;
      Object.assign(canvas.style, { width: `${size[0] / devicePixelRatio}px`, height: `${size[1] / devicePixelRatio}px` });
      const ctx = canvas.getContext('2d'), places = placesOf({ ...collage, gap: Math.max(collage.gap, GAP) }, size);
      ctx.imageSmoothingQuality = 'high';
      paintScene(ctx, { size, page: 1, items: places.map((place, i) => ({ cell: collage.cells[i] ?? null, place, alpha: 1 })) }, collage.colour, (id) => sources.get(id).tiny);
      ctx.fillStyle = FREE;
      for (const { x, y, points } of places.slice(collage.cells.length)) { trace(ctx, points.map(([px, py]) => [x + px, y + py])); ctx.fill(); }
    }

    function paint(collage, sources) {
      const count = Math.max(LEAST, collage.cells.length), all = [...LAYOUTS[count].keys(), ...Object.keys(KINDS)], columns = all.length === 4 ? 4 : 3;
      if (made !== count) {
        made = count;
        root.replaceChildren(...all.map((layout, i) => {
          const tile = radio('lay', NAMES[layout] ?? `Layout ${i + 1}`, false, () => choose(layout));
          tile.append(el('canvas'));
          return tile;
        }));
        root.classList.toggle('four', columns === 4);
      }
      all.forEach((layout, i) => {
        root.children[i].setAttribute('aria-checked', String(layout === collage.layout));
        draw(root.children[i].firstChild, layout === collage.layout ? collage : laidOut(collage, layout), sources, columns);
      });
    }
    return { el: root, paint };
  }

  window.editorCollageLooks = { create };
})();
