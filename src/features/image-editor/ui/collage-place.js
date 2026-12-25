// SPDX-License-Identifier: AGPL-3.0-or-later
// What is done on the collage itself while its tab is open: a picture dragged onto another takes its place, dragged where it is it shows another part, Ctrl and the wheel
// zoom it, and the lines between them are dragged to share out the room. All of it has keys too. A classic script that adds window.editorCollagePlace.
(() => {
  const { el } = window.pomeloUi;
  const { sizeOf, rectsOf, moved, zoomed, swapped, linesOf, pulled } = window.editorCollageModel;
  const { cornerOf } = window.editorBackdropModel;
  const { places, outputSize } = window.editorGeometry;
  const view = window.editorView;
  // How far a key moves a picture in its box, as a share of the box, and a line, as a share of the page, and how much larger + makes a picture.
  const STEP = 0.02, LINE_STEP = 0.01, LARGER = 1.1;
  const WHEEL_PAUSE_MS = 400;
  // CSS pixels to either side of a line that take hold of it.
  const GRIP = 7;

  // As in collage.js. settle(): ends a change of the tab that is still going on.
  function create({ tab, isOpen, live, commit, settle }) {
    const clip = el('div', 'cells'), sheet = el('div', 'cellsheet'), drag = window.editorDrag.create(tab);
    clip.hidden = true;
    clip.append(sheet);
    document.getElementById('stage').append(clip);
    const cells = [], seams = [];
    let layout = null, pause = 0, holding = false;

    const now = () => tab().edit.collage;
    const pictureOf = (cell) => tab().sources.get(cell.id);
    const rects = () => rectsOf(now(), sizeOf(now()));
    // The point of the collage under the pointer, in its pixels.
    const pointAt = (e) => places(tab().edit.geometry, tab().width, tab().height).toSource(view.pointAt(e));
    const withCell = (collage, i, cell) => ({ ...collage, cells: collage.cells.with(i, cell) });

    // Follows a drag as drag.start does, and logs how it ran.
    function follow(target, e, move, done) {
      const began = performance.now();
      let last = began, slowest = 0, id = 0;
      const step = (time) => { slowest = Math.max(slowest, time - last); last = time; id = requestAnimationFrame(step); };
      id = requestAnimationFrame(step);
      holding = true;
      drag.start(target, e, move, (still) => {
        cancelAnimationFrame(id);
        holding = false;
        done(still);
        window.editorApi.took('collage changed', performance.now() - began, cells.length, slowest);
      });
    }

    function hold(e, i) {
      if (e.button !== 0) return;
      settle();
      const start = now(), all = rects(), from = pointAt(e), picture = pictureOf(start.cells[i]);
      let over = -1;
      const show = (next) => {
        over = next;
        cells.forEach((cell, n) => { cell.classList.toggle('over', n === over); cell.classList.toggle('away', n === i && over >= 0); });
      };
      follow(cells[i], e, (m) => {
        const [x, y] = pointAt(m);
        show(all.findIndex((r, n) => n !== i && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h));
        live(over >= 0 ? start : withCell(start, i, moved(start.cells[i], all[i], picture, x - from[0], y - from[1])));
      }, (still) => {
        const to = over;
        show(-1);
        if (still) commit(to >= 0 ? { ...start, cells: swapped(start.cells, i, to) } : now(), null);
      });
    }

    function zoom(i, by, u, v) {
      const cell = now().cells[i];
      return withCell(now(), i, zoomed(cell, rects()[i], pictureOf(cell), by, u, v));
    }
    function onWheel(e) {
      const i = cells.indexOf(e.target);
      if (!e.ctrlKey || i < 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (holding) return;
      const [x, y] = pointAt(e), r = rects()[i];
      live(zoom(i, view.wheelZoom(e), (x - r.x) / r.w, (y - r.y) / r.h));
      clearTimeout(pause);
      pause = setTimeout(flush, WHEEL_PAUSE_MS);
    }
    function flush() {
      if (!pause) return;
      clearTimeout(pause);
      pause = 0;
      commit(now(), 'collage-zoom');
    }
    clip.addEventListener('wheel', onWheel, { passive: false });

    function onCellKey(e, i) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], larger = { '+': LARGER, '=': LARGER, '-': 1 / LARGER }[e.key];
      if (!by && !larger) return;
      e.preventDefault();
      e.stopPropagation();
      settle();
      const r = rects()[i], cell = now().cells[i];
      if (larger) commit(zoom(i, larger), 'collage-zoom');
      else commit(withCell(now(), i, moved(cell, r, pictureOf(cell), by[0] * STEP * r.w, by[1] * STEP * r.h)), 'collage-move');
    }
    function cellAt(i) {
      const cell = el('button', 'cell');
      cell.type = 'button';
      cell.addEventListener('pointerdown', (e) => hold(e, i));
      cell.addEventListener('keydown', (e) => onCellKey(e, i));
      return cell;
    }

    // The room of the page that the shares of a line are of.
    const across = (axis) => { const size = sizeOf(now()); return size[axis] - now().gap / 1000 * Math.max(...size); };
    function seamAt(n) {
      const seam = el('div', 'seam');
      seam.tabIndex = 0;
      seam.setAttribute('role', 'separator');
      seam.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        settle();
        const start = now(), line = linesOf(start.boxes)[n], from = pointAt(e)[line.axis], room = across(line.axis);
        seam.classList.add('held');
        follow(seam, e, (m) => live({ ...start, boxes: pulled(start.boxes, line, line.at + (pointAt(m)[line.axis] - from) / room) }), (still) => {
          seam.classList.remove('held');
          if (still) commit(now(), null);
        });
      });
      seam.addEventListener('keydown', (e) => {
        const line = linesOf(now().boxes)[n], by = (line.axis ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 })[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        settle();
        commit({ ...now(), boxes: pulled(now().boxes, line, line.at + by * LINE_STEP) }, 'collage-line');
      });
      return seam;
    }

    // As many of a kind as there are to show. They are kept, for a drag holds on to the one it began on.
    function fit(list, count, make) {
      while (list.length < count) { list.push(make(list.length)); sheet.append(list.at(-1)); }
      for (const node of list.splice(count)) node.remove();
    }
    const box = (node, x, y, w, h) => Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

    function position() {
      const t = tab(), shown = isOpen() && !!t?.edit.collage && !!t.texture && !!layout && !layout.on && !layout.comparing;
      clip.hidden = !shown;
      if (!shown) return;
      const { geometry, collage } = t.edit, { x, y, zoom: k } = layout, [w, h] = outputSize(geometry, t.width, t.height), { toShown } = places(geometry, t.width, t.height);
      const o = toShown([0, 0]), [a, b] = [toShown([t.width, 0]).map((v, i) => (v - o[i]) / t.width), toShown([0, t.height]).map((v, i) => (v - o[i]) / t.height)];
      box(clip, x, y, w * k, h * k);
      Object.assign(sheet.style, { width: `${t.width}px`, height: `${t.height}px`, transform: `matrix(${[...a, ...b, ...o].map((v) => v * k).join()})` });
      sheet.style.setProperty('--px', `${1 / k}px`);
      sheet.style.setProperty('--page', collage.colour);

      const all = rects();
      fit(cells, all.length, cellAt);
      all.forEach((r, i) => {
        box(cells[i], r.x, r.y, r.w, r.h);
        const { reach, power } = cornerOf(collage.corners, r.w, r.h);
        Object.assign(cells[i].style, { borderRadius: `${reach}px`, cornerShape: `superellipse(${Math.log2(power)})` });
        cells[i].setAttribute('aria-label', `Picture ${i + 1} of ${all.length}. Arrow keys move it in its frame, plus and minus zoom`);
      });

      const lines = linesOf(collage.boxes), gap = collage.gap / 1000 * collage.long, wide = Math.max(gap, 2 * GRIP / k);
      if (!holding) fit(seams, lines.length, seamAt);
      lines.slice(0, seams.length).forEach(({ axis, at, from, to, low, high }, n) => {
        const middle = gap / 2 + at * across(axis), start = gap + from * across(1 - axis), long = (to - from) * across(1 - axis) - gap;
        if (axis) box(seams[n], start, middle - wide / 2, long, wide);
        else box(seams[n], middle - wide / 2, start, wide, long);
        // A picture on its side has its lines turned with it.
        seams[n].classList.toggle('upright', Math.abs(a[0]) > Math.abs(a[1]) === !axis);
        seams[n].classList.toggle('across', !!axis);
        for (const [name, value] of Object.entries({ label: 'Line between pictures. Move it with the arrow keys', orientation: axis ? 'horizontal' : 'vertical', valuenow: Math.round(at * 100), valuemin: Math.round(low * 100), valuemax: Math.round(high * 100) })) seams[n].setAttribute(`aria-${name}`, value);
      });
    }
    view.onDraw((next) => { layout = next; position(); });

    return { paint: position, settle: () => { flush(); drag.end(); } };
  }

  window.editorCollagePlace = { create };
})();
