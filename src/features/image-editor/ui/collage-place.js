// SPDX-License-Identifier: AGPL-3.0-or-later
// What is done on the collage itself while its tab is open: its pictures are dragged onto each other, chosen, moved and zoomed in their places, and free places and the middle of
// the fruit, which an empty one shows, ask for more. A classic script that adds window.editorCollagePlace.
(() => {
  const { el, icon } = window.pomeloUi;
  const { LEAST, hasPage, sizeOf, placesOf, moved, zoomed } = window.editorCollageModel;
  const { edgeOf, resized } = window.editorCollageShapes;
  const { places, outputSize } = window.editorGeometry;
  const view = window.editorView;
  // How far a key moves a picture in its box, as a share of the box, and how much larger + makes it.
  const STEP = 0.02, LARGER = 1.1;
  const WHEEL_PAUSE_MS = 400;
  // The most CSS pixels that the fruit is wide, what it leaves above and below it for the bar of the window, and how much of it the button in its middle takes.
  const FRUIT = 520, FRUIT_AIR = 62, CORE = 0.37;
  const BAR_DOWN = 10, BAR_AIR = 8;
  const SVG = 'http://www.w3.org/2000/svg';
  const outlineOf = (points) => `polygon(${points.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join()})`;

  // As in collage.js. carry: of collage-carry.js. marks: which picture is carried (from), is under that (over), is chosen (selected) and is moved in its place (framed).
  // settle(): ends a change of the tab that is still going on. add(), replace(i), take(i), select(i), reframe(i): what the buttons and the keys ask for.
  function create({ tab, carry, marks, isOpen, live, commit, settle, add, replace, take, select, reframe }) {
    const stage = document.getElementById('stage'), clip = el('div', 'cells'), sheet = el('div', 'cellsheet'), core = el('button', 'core'), bar = el('div', 'selbar cellbar');
    const rings = document.createElementNS(SVG, 'svg'), edges = [0, 1].map(() => document.createElementNS(SVG, 'polygon')), sign = el('span', 'coreicon'), words = el('b');
    rings.classList.add('rings');
    rings.append(...edges);
    sheet.append(rings);
    clip.append(sheet);
    clip.hidden = true;
    core.type = 'button';
    core.append(sign, words, el('span', 'corelink', 'Choose…'));
    core.onclick = add;
    for (const [glyph, name, run] of [['image', 'Replace…', replace], ['trash', 'Take out', take]]) {
      const button = el('button', 'ib');
      button.type = 'button';
      window.editorKeys.fill(button, glyph, name);
      button.onclick = () => run(marks.selected);
      bar.append(button);
    }
    const whole = window.editorCollageReframe.create({ hold: (e) => pan(e), end: () => reframe(-1) });
    stage.append(whole.el, clip, core, bar);
    const cells = [];
    let layout = null, pause = 0;

    const now = () => tab().edit.collage;
    const pictureOf = (cell) => tab().sources.get(cell.id);
    const placeOf = (i) => placesOf(now(), sizeOf(now()))[i];
    const withCell = (collage, i, cell) => ({ ...collage, cells: collage.cells.with(i, cell) });
    const geometry = () => places(tab().edit.geometry, tab().width, tab().height);
    const pointAt = (e) => geometry().toSource(view.pointAt(e));
    const finer = () => tab().width / tab().scene.size[0];
    const toStage = (point) => { const k = finer(), at = geometry().toShown(point.map((v) => v * k)); return [layout.x + at[0] * layout.zoom, layout.y + at[1] * layout.zoom]; };
    const lines = window.editorCollageLines.create({ root: sheet, tab, follow: carry.follow, pointAt, live, commit, settle });

    function boxOf(i) {
      const edge = edgeOf(tab().scene.items[i].place).map(toStage), d = devicePixelRatio, side = (n, most, round) => round(most(...edge.map((point) => point[n])) * d) / d;
      const [x, y] = [0, 1].map((n) => side(n, Math.min, Math.floor));
      return { x, y, w: side(0, Math.max, Math.ceil) - x, h: side(1, Math.max, Math.ceil) - y, edge };
    }
    function faceOf(i) {
      const { x, y, w, h, edge } = boxOf(i), { left, top } = stage.getBoundingClientRect(), d = devicePixelRatio;
      return { box: { x: x + left, y: y + top, w, h }, outline: edge.map((point) => [point[0] - x, point[1] - y]), draw: (ctx) => view.copyTo(ctx, x * d, y * d) };
    }
    function release(i, { x, y, side }) {
      const t = tab(), k = finer(), item = t.scene.items[i], { w, h } = item.place;
      const place = resized(item.place, side / (Math.max(w, h) * k * layout.zoom), pointAt({ clientX: x, clientY: y }).map((v) => v / k));
      t.scene = { ...t.scene, lead: item.cell.id, items: t.scene.items.with(i, { ...item, place }) };
    }

    function movedBy(cell, place, dx, dy) {
      const turn = place.turn * Math.PI / 180, [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      return moved(cell, place, pictureOf(cell), dx * cos + dy * sin, dy * cos - dx * sin);
    }
    function hold(e, i) {
      if (e.button !== 0) return;
      if (marks.framed === i) { pan(e); return; }
      settle();
      carry.press(e, cells[i], i, () => faceOf(i));
    }
    function pan(e) {
      if (e.button !== 0) return;
      settle();
      const i = marks.framed, start = now(), place = placeOf(i), from = pointAt(e);
      carry.follow(e.target, e, (m) => {
        const [x, y] = pointAt(m);
        live(withCell(start, i, movedBy(start.cells[i], place, x - from[0], y - from[1])));
      }, (same) => { if (same && now() !== start) commit(now(), null); });
    }

    function zoom(i, by, u, v) {
      const cell = now().cells[i];
      return withCell(now(), i, zoomed(cell, placeOf(i), pictureOf(cell), by, u, v));
    }
    for (const node of [clip, whole.el]) node.addEventListener('wheel', (e) => {
      const i = marks.framed >= 0 ? marks.framed : e.ctrlKey ? cells.indexOf(e.target) : -1;
      if (!now().cells[i]) return;
      e.preventDefault();
      e.stopPropagation();
      if (carry.holding()) return;
      const [x, y] = pointAt(e), r = placeOf(i);
      live(zoom(i, view.wheelZoom(e), (x - r.x) / r.w, (y - r.y) / r.h));
      clearTimeout(pause);
      pause = setTimeout(flush, WHEEL_PAUSE_MS);
    }, { passive: false });
    function flush() {
      if (!pause) return;
      clearTimeout(pause);
      pause = 0;
      commit(now(), 'collage-zoom');
    }

    function onKey(e, i) {
      if (e.ctrlKey || e.altKey || e.metaKey || !now().cells[i]) return;
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], larger = { '+': LARGER, '=': LARGER, '-': 1 / LARGER }[e.key], off = e.key === 'Delete' || e.key === 'Backspace';
      if (!by && !larger && !off) return;
      e.preventDefault();
      e.stopPropagation();
      settle();
      const place = placeOf(i);
      if (off) take(i);
      else if (larger) commit(zoom(i, larger), 'collage-zoom');
      else commit(withCell(now(), i, moved(now().cells[i], place, pictureOf(now().cells[i]), by[0] * STEP * place.w, by[1] * STEP * place.h)), 'collage-move');
    }
    function cellAt(i) {
      const cell = el('button', 'cell'), plus = el('span', 'plus');
      cell.type = 'button';
      cell.append(plus);
      cell.addEventListener('pointerdown', (e) => { if (now().cells[i]) hold(e, i); });
      cell.addEventListener('click', (e) => { if (!now().cells[i]) add(); else if (e.detail === 0) select(i); });
      cell.addEventListener('dblclick', () => { if (now().cells[i]) reframe(marks.framed === i ? -1 : i); });
      cell.addEventListener('keydown', (e) => onKey(e, i));
      for (const type of ['focus', 'blur']) cell.addEventListener(type, () => paintRing());
      return cell;
    }

    function paintCells({ items, going = items.length }, { cells: { length: count } }, coming) {
      while (cells.length < items.length) { cells.push(cellAt(cells.length)); rings.before(cells.at(-1)); }
      for (const cell of cells.splice(items.length)) cell.remove();
      items.forEach(({ cell, place: { x, y, w, h, turn, paper, points }, alpha }, i) => {
        const node = cells[i], free = !cell, there = i < going && !(free && !count), lit = free && i < count + (coming?.count ?? 0), reading = !!coming?.reading && (lit || i === coming.at);
        Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, rotate: `${turn}deg`, clipPath: paper ? 'none' : outlineOf(points), opacity: free ? alpha : '' });
        node.style.setProperty('--paper', `${paper}px`);
        for (const [name, on] of Object.entries({ free, lit, reading, away: i === marks.from, framed: i === marks.framed })) node.classList.toggle(name, on);
        if (node.dataset.sign !== String(reading)) { node.dataset.sign = reading; node.firstChild.innerHTML = reading ? '<i class="spin"></i>' : icon('plus'); }
        if (cell && i < going) node.dataset.at = i;
        else delete node.dataset.at;
        node.tabIndex = there ? 0 : -1;
        node.setAttribute('aria-hidden', String(!there));
        node.setAttribute('aria-label', free ? 'Add pictures' : `Picture ${i + 1} of ${count}. Arrow keys move it in its frame, plus and minus zoom`);
      });
    }
    function paintRing() {
      const focused = cells.findIndex((cell) => cell.matches(':focus-visible')), on = [marks.over, marks.framed, marks.selected, focused].find((i) => i >= 0), item = tab()?.scene?.items[on];
      rings.classList.toggle('on', !!item);
      rings.classList.toggle('swap', marks.over >= 0);
      if (!item) return;
      const points = edgeOf(on === marks.framed ? { ...item.place, paper: 0 } : item.place).map((point) => point.map((v) => v.toFixed(1)).join()).join(' ');
      edges.forEach((edge) => edge.setAttribute('points', points));
    }
    function paintBar(on) {
      bar.classList.toggle('on', on);
      bar.inert = !on;
      if (!on) return;
      const { x, y, w } = boxOf(marks.selected), room = stage.clientWidth - bar.offsetWidth - BAR_AIR;
      Object.assign(bar.style, { left: `${Math.max(BAR_AIR, Math.min(room, x + (w - bar.offsetWidth) / 2))}px`, top: `${Math.max(BAR_AIR, y + BAR_DOWN)}px` });
    }
    function paintWhole(on, matrix) {
      clip.classList.toggle('framing', on);
      if (!on) { whole.hide(); return; }
      const item = tab().scene.items[marks.framed];
      whole.show(item, pictureOf(item.cell), edgeOf({ ...item.place, paper: 0 }).map(toStage), matrix);
    }
    function paintCore(empty, across, reading) {
      core.classList.toggle('on', empty);
      core.inert = !empty || reading;
      if (sign.dataset.reading !== String(reading)) { sign.dataset.reading = reading; sign.innerHTML = reading ? '<i class="spin"></i>' : icon('picplus'); words.textContent = reading ? 'Adding pictures' : 'Drop pictures'; }
      if (!empty) return;
      const share = Math.min(FRUIT, across, stage.clientHeight - 2 * FRUIT_AIR) / across;
      window.editorCollagePaint.fit(tab(), share);
      Object.assign(core.style, { left: `${layout.x + across / 2}px`, top: `${layout.y + across / 2}px`, width: `${across * share * CORE}px` });
    }

    function position() {
      const t = tab(), collage = t?.edit.collage, empty = !!collage && !hasPage(collage);
      const shown = !!collage && (isOpen() || empty) && !!t.texture && !!layout && !layout.on && !layout.comparing;
      clip.hidden = !shown;
      const { x, y, zoom: k } = layout ?? {}, [w, h] = shown ? outputSize(t.edit.geometry, t.width, t.height) : [];
      paintCore(shown && empty, w * k, !!t?.coming?.reading);
      paintBar(shown && marks.selected >= 0 && !carry.holding() && !t.coming);
      const framing = shown && isOpen() && !t.coming && !!collage.cells[marks.framed];
      if (!framing) paintWhole(false);
      if (!shown) return;
      const { scene } = t, { toShown } = geometry(), o = toShown([0, 0]), [a, b] = [toShown([t.width, 0]).map((v, i) => (v - o[i]) / scene.size[0]), toShown([0, t.height]).map((v, i) => (v - o[i]) / scene.size[1])];
      const px = 1 / (Math.hypot(...a) * k);
      Object.assign(clip.style, { left: `${x}px`, top: `${y}px`, width: `${w * k}px`, height: `${h * k}px` });
      Object.assign(sheet.style, { width: `${scene.size[0]}px`, height: `${scene.size[1]}px`, transform: `matrix(${[...a, ...b, ...o].map((v) => v * k).join()})` });
      if (framing) paintWhole(true, `matrix(${[...a.map((v) => v * k), ...b.map((v) => v * k), o[0] * k + x, o[1] * k + y].join()})`);
      sheet.style.setProperty('--px', `${px}px`);
      sheet.style.setProperty('--scale', px);
      sheet.style.setProperty('--page', collage.colour);
      sheet.classList.toggle('empty', empty);
      sheet.classList.toggle('due', !!collage.due);
      paintCells(scene, collage, t.coming);
      paintRing();
      lines.paint(isOpen() && !framing && collage.cells.length >= LEAST && !t.coming, scene.size, px, Math.abs(a[0]) < Math.abs(a[1]));
    }
    view.onDraw((next) => { layout = next; position(); });

    return { paint: position, release, settle: () => { flush(); carry.end(); } };
  }

  window.editorCollagePlace = { create };
})();
