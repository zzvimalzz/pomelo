// SPDX-License-Identifier: AGPL-3.0-or-later
// The tiles of the Collage tab to choose a layout, a frame and the pattern of the page from, each a small picture of what it does. A classic script that adds
// window.editorCollageLooks.
(() => {
  const { el, icon } = window.pomeloUi;
  const { radio, group } = window.pomeloMarkupBar;
  const { PAGES, LAYOUTS, KINDS, LEAST, cell, laidOut, placesOf } = window.editorCollageModel;
  const { traced } = window.editorBackdropModel;
  const frames = window.editorCollageFrames, patterns = window.editorCollagePatterns;
  const { paint: paintScene, trace, smallOf } = window.editorCollagePaint;
  const WIDE = 54, HIGH = 42;
  const FEW = 8;
  const GAP = 16;
  // A frame's tile is the corner of a page this many times as large, so its shadow shows. The picture is this far from the edge.
  const CORNER = 9, THICK = 12, ROOM = 5;
  const UNIT = 11;
  const FREE = 'rgba(120, 112, 106, .35)';
  const named = (id) => id[0].toUpperCase() + id.slice(1);

  // A row of tiles. names: { key: name } of the tiles, `own` for the one that asks for a picture of the user's. choose(key).
  function board(label) {
    const root = group(label, 'layouts');
    let made = '', drawn = '';
    return {
      el: root,
      show(names, choose) {
        const keys = Object.keys(names), now = JSON.stringify(names);
        if (made === now) return;
        made = now;
        drawn = '';
        root.replaceChildren(...keys.map((key) => {
          const tile = radio('lay', names[key], false, () => choose(key));
          tile.dataset.key = key;
          tile.append(el('canvas'));
          return tile;
        }));
      },
      // shows: all that the tiles show. They are drawn again when that is different.
      each(chosen, shows, draw) {
        const now = JSON.stringify([shows, devicePixelRatio]), again = now !== drawn;
        drawn = now;
        for (const tile of root.children) {
          const { key } = tile.dataset;
          tile.setAttribute('aria-checked', String(key === String(chosen)));
          if (again) draw(key, tile);
        }
      },
    };
  }
  // The canvas of a tile, made w by h CSS pixels large, as [context, its size in pixels].
  function inkOf(tile, w, h) {
    const canvas = tile.firstChild, size = [w, h].map((side) => Math.round(side * devicePixelRatio));
    [canvas.width, canvas.height] = size;
    Object.assign(canvas.style, { width: `${size[0] / devicePixelRatio}px`, height: `${size[1] / devicePixelRatio}px` });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    return [ctx, size];
  }
  // A tile for a picture of the user's shows a plus until there is one.
  function ownTile(tile, id) {
    const has = !!smallOf(id);
    tile.classList.toggle('add', !has);
    if (!has && !tile.querySelector('.i')) tile.insertAdjacentHTML('beforeend', icon('plus'));
    return has;
  }

  function layouts(choose) {
    const tiles = board('Layout'), all = el('button', 'sm');
    let open = false, last = null;
    all.type = 'button';
    all.innerHTML = icon('down');
    all.onclick = () => { open = !open; paint(...last); };

    function paint(collage, sources) {
      last = [collage, sources];
      const count = Math.max(LEAST, collage.cells.length), keys = [...LAYOUTS[count].keys(), ...Object.keys(KINDS)], few = keys.slice(0, FEW);
      if (!few.includes(collage.layout)) few.splice(-1, 1, collage.layout);
      all.title = open ? 'Fewer layouts' : 'All layouts';
      all.setAttribute('aria-label', all.title);
      all.setAttribute('aria-expanded', String(open));
      const of = (key) => (key in KINDS ? key : Number(key));
      tiles.show(Object.fromEntries((open ? keys : few).map((key, i) => [key, key in KINDS ? named(key) : `Layout ${i + 1}`])), (key) => choose(of(key)));
      const ratio = PAGES[collage.page], w = Math.min(WIDE, HIGH * ratio);
      const { cells, layout, boxes, page, gap, corners, colour } = collage;
      tiles.each(layout, { cells, layout, boxes, page, gap, corners, colour }, (key, tile) => {
        const [ctx, size] = inkOf(tile, w, w / ratio), look = { ...(of(key) === collage.layout ? collage : laidOut(collage, of(key))), frame: 'none', pattern: 'plain' }, places = placesOf({ ...look, gap: Math.max(collage.gap, GAP) }, size);
        paintScene(ctx, { size, page: 1, items: places.map((place, i) => ({ cell: collage.cells[i] ?? null, place, alpha: 1 })) }, look, (id) => sources.get(id).tiny);
        ctx.fillStyle = FREE;
        for (const { x, y, points } of places.slice(collage.cells.length)) { trace(ctx, points.map(([px, py]) => [x + px, y + py])); ctx.fill(); }
      });
    }
    return { el: tiles.el, all, paint };
  }

  function framed(choose) {
    const tiles = board('Frame'), names = Object.fromEntries(frames.NAMES.map((key) => [key, { none: 'No frame', own: 'Your own frame' }[key] ?? named(key)]));
    tiles.show(names, choose);
    return {
      el: tiles.el,
      paint(collage, sources) {
        const [{ id }] = collage.cells, { tint, ownFrame } = collage;
        tiles.each(collage.frame, { id, tint, ownFrame }, (frame, tile) => {
          if (frame === 'own' && !ownTile(tile, collage.ownFrame)) return;
          const [ctx, size] = inkOf(tile, WIDE, HIGH), room = ROOM * devicePixelRatio, [w, h] = size.map((side) => side - 2 * room);
          const place = { x: room, y: room, w, h, turn: 0, shade: 0, paper: 0, points: traced(12, w, h) };
          paintScene(ctx, { size: size.map((side) => side * CORNER), page: 0, items: [{ cell: cell(id), place, alpha: 1 }] }, { ...collage, frame, pattern: 'plain', width: THICK }, () => sources.get(id).tiny);
        });
      },
    };
  }

  function backs(choose) {
    const tiles = board('Pattern'), names = Object.fromEntries(patterns.NAMES.map((key) => [key, key === 'own' ? 'Your own picture' : named(key)]));
    tiles.el.classList.add('slim');
    tiles.show(names, choose);
    return {
      el: tiles.el,
      paint(collage) {
        const { colour, ownPage } = collage;
        tiles.each(collage.pattern, { colour, ownPage }, (pattern, tile) => {
          if (pattern === 'own' && !ownTile(tile, collage.ownPage)) return;
          const [ctx, size] = inkOf(tile, WIDE, 28);
          patterns.draw(ctx, size, { pattern, colour }, pattern === 'own' ? smallOf(ownPage) : null, UNIT * devicePixelRatio);
        });
      },
    };
  }

  window.editorCollageLooks = { layouts, framed, backs };
})();
