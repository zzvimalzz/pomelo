// SPDX-License-Identifier: AGPL-3.0-or-later
// The Layers panel: a row for each mark on the picture, the one in front first, and the picture itself under them, which stays where it is.
// A row is dragged to another place, deleted, and chosen, which opens Markup. The order of the marks in the edit is the order they are
// painted in, so the list is that order from the other end and keeps nothing of its own. A classic script that adds window.editorLayers.
(() => {
  const { el, icon } = window.pomeloUi;
  const { paint: paintMarks, bounds, measure, isLine } = window.editorMarks;
  const { boxOf } = window.editorShaping;
  const { nameOf } = window.editorShapes;
  const geo = window.editorGeometry;
  const { NONE } = window.editorBackdropModel;
  const panels = window.editorPanel;
  // The small drawings: their size in pixels, twice that of editor.css, and the most of it a mark fills.
  const PICTURE = [104, 76], ROOM = [84, 56];
  // The grey behind a mark, on which white and black both show, and what is there instead for a highlighter and a colour close to the grey.
  const GREY = '#8a8a92', LIGHT = '#f4f4f6';
  const CLOSE = 45;
  // The thinnest and the thickest a line is drawn, in pixels of the small drawing.
  const THIN = 5, THICK = 16;
  const REDRAW_MS = 300;
  const CURVED = { line: 'curve', arrow: 'curvearrow', double: 'curvedouble' };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function titleOf(mark) {
    if (mark.kind === 'text') return mark.text.trim().split('\n')[0] || 'Text';
    if (mark.kind === 'image') return mark.name;
    if (mark.kind === 'emoji') return window.editorPomelo.list.find(([id]) => id === mark.art)?.[1] ?? 'Emoji';
    return { pen: 'Pen', marker: 'Highlighter' }[mark.kind] ?? nameOf(mark.bend ? CURVED[mark.kind] : mark.kind);
  }

  const channels = (colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  function behind(mark) {
    if (mark.kind === 'image') return GREY;
    const [a, b] = [mark.colour, GREY].map(channels);
    return mark.kind === 'marker' || a.every((v, i) => Math.abs(v - b[i]) < CLOSE) ? LIGHT : GREY;
  }
  // Words would be too small to read, so a text shows two letters in its own font and colour.
  function draw(canvas, mark, places) {
    let shown = mark;
    if (mark.kind === 'text') { shown = { ...mark, text: 'Aa', angle: places.angleToSource(0) }; Object.assign(shown, measure(shown)); }
    const lined = !['text', 'emoji', 'image'].includes(mark.kind), [left, top, right, bottom] = bounds(shown, places);
    const zoom = Math.min(ROOM[0] / (right - left), ROOM[1] / (bottom - top), lined ? THICK / mark.size : Infinity);
    if (lined) shown = { ...mark, size: Math.max(mark.size, THIN / zoom) };
    [canvas.width, canvas.height] = PICTURE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = behind(mark);
    ctx.fillRect(0, 0, ...PICTURE);
    paintMarks(ctx, [shown], places, { x: PICTURE[0] / 2 - (left + right) / 2 * zoom, y: PICTURE[1] / 2 - (top + bottom) / 2 * zoom, zoom });
  }

  // tab(): the tab on show. markup: the Markup tool, which chooses, moves and deletes marks (markup.js). open(): opens Markup. addImages():
  // asks for pictures and puts them on this one, and says whether there are any. sample(edit, size): a small copy of the picture as `edit`
  // shows it, or null. took(what, ms, count, slowest): writes how long something took to the log.
  function create({ tab, markup, open, addImages, sample, took }) {
    const view = document.getElementById('layerview');
    const list = el('div', 'layers'), add = el('button', 'btn'), said = el('span', 'unseen'), peek = el('i', 'peek');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Layers');
    add.type = 'button';
    add.innerHTML = icon('plus');
    add.append('Add');
    add.title = 'Add images from this PC';
    add.onclick = async () => {
      add.disabled = true;
      try { if (await addImages() && !markup.isOpen() && panels.layersOpen()) focus(rows[0].node); } finally { add.disabled = false; }
    };
    said.setAttribute('role', 'status');
    peek.hidden = true;
    view.append(list, add, said);
    document.getElementById('stage').append(peek);

    // The rows on show, the front one first, as { node, canvas, name, bin, json, kind }.
    let rows = [];
    let shown = null, drawn = '', pointed = null, layout = null, stopDrag = null, timer = 0;

    const marks = () => tab()?.edit.marks ?? [];
    const places = () => geo.places(tab().edit.geometry, tab().width, tab().height);
    // The place of a row's mark in the edit, whose list runs the other way.
    const markAt = (row) => marks().length - 1 - rows.indexOf(row);
    const rowAt = (i) => rows[marks().length - 1 - i];
    // Two marks can be exactly alike, so a row that is moved or deleted changes place here first, for match() to give it the right one.
    const shift = (row, to) => { rows = rows.filter((other) => other !== row); if (to !== null) rows.splice(to, 0, row); };
    const nodes = () => [...rows.map((row) => row.node), base];

    const base = el('div', 'layer base'), copy = el('canvas', 'pic'), lock = el('span', 'grip');
    base.setAttribute('role', 'option');
    base.setAttribute('aria-selected', 'false');
    base.setAttribute('aria-disabled', 'true');
    base.title = 'The picture stays at the back';
    lock.innerHTML = icon('lock');
    base.append(copy, el('span', 'name', 'Picture'), lock);
    base.addEventListener('keydown', (e) => go(e, base));

    function paintPeek() {
      const mark = pointed && layout && panels.layersOpen() ? marks()[markAt(pointed)] : null;
      peek.hidden = !mark || markup.chosen() === markAt(pointed);
      if (peek.hidden) return;
      const [left, top, right, bottom] = bounds(mark, places()), { x, y, zoom } = layout;
      const box = isLine(mark) ? { cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top, angle: 0 } : boxOf(mark, places());
      const [w, h] = [box.w * zoom, box.h * zoom];
      Object.assign(peek.style, { left: `${x + box.cx * zoom - w / 2}px`, top: `${y + box.cy * zoom - h / 2}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${box.angle}deg)` });
    }
    const point = (row) => { pointed = row; paintPeek(); };

    // The list has one stop for Tab, the row last in focus.
    list.addEventListener('focusin', (e) => { const now = e.target.closest('.layer'); for (const node of nodes()) node.tabIndex = node === now ? 0 : -1; });
    function focus(node) {
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: 'nearest' });
    }
    // Up and Down on a row; says whether the key was one of them.
    function go(e, node) {
      const way = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!way || e.ctrlKey || e.metaKey) return false;
      e.preventDefault();
      if (!e.altKey) { const next = nodes()[nodes().indexOf(node) + way]; if (next) focus(next); }
      return true;
    }
    function choose(row) {
      markup.settle();
      if (!markup.isOpen()) open();
      markup.choose(markAt(row));
    }
    function remove(row) {
      markup.settle();
      const at = rows.indexOf(row), i = markAt(row), held = row.node.contains(document.activeElement);
      shift(row, null);
      markup.take(i);
      if (held) focus(nodes()[Math.min(at, rows.length)]);
    }
    function lift(e, row) {
      if (e.button !== 0 || e.target.closest('button')) return;
      markup.settle();
      const moving = tab();
      list.classList.add('moving');
      stopDrag = window.pomeloReorder.start(e, row.node, rows.map(({ node }) => node), view, {
        moved: (from, to) => { point(null); const last = marks().length - 1; markup.move(last - from, last - to); },
        done(at, { ms, slowest }) {
          stopDrag = null;
          list.classList.remove('moving');
          if (tab() !== moving) return;
          if (at === null) { choose(row); return; }
          // The rows are still where the drag left them, also when the order is what it was.
          shown.marks = null;
          shift(row, at);
          markup.keep();
          took('layer moved', ms, marks().length, slowest);
          focus(row.node);
        },
      });
    }

    function make() {
      const node = el('div', 'layer'), canvas = el('canvas', 'pic'), name = el('span', 'name'), bin = el('button', 'sm'), grip = el('span', 'grip');
      const row = { node, canvas, name, bin, json: '', kind: '' };
      node.setAttribute('role', 'option');
      node.tabIndex = -1;
      bin.type = 'button';
      bin.tabIndex = -1;
      bin.innerHTML = icon('trash');
      bin.onclick = () => remove(row);
      grip.innerHTML = icon('grip');
      node.append(canvas, name, bin, grip);
      node.onpointerenter = () => point(row);
      node.onpointerleave = () => point(null);
      node.onfocus = () => { if (node.matches(':focus-visible')) point(row); };
      node.onblur = () => { if (pointed === row) point(null); };
      node.onpointerdown = (e) => lift(e, row);
      node.ondblclick = (e) => { const i = markAt(row); if (marks()[i]?.kind === 'text' && !e.target.closest('button')) markup.write(i); };
      node.onkeydown = (e) => {
        if (e.target !== node) return;
        if (go(e, node)) {
          if (!e.altKey) return;
          markup.settle();
          const i = markAt(row), to = i + (e.key === 'ArrowUp' ? 1 : -1);
          if (!marks()[to]) return;
          shift(row, marks().length - 1 - to);
          markup.move(i, to);
          markup.keep();
          focus(node);
          said.textContent = `${marks().length - to} of ${marks().length}`;
        } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(row); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(row); }
      };
      return row;
    }

    // Gives each mark a row: the one it had, or else one of a mark of its kind that is gone, which it is then taken to be a change of.
    function match(list) {
      const jsons = list.map((mark) => JSON.stringify(mark)), left = new Map();
      for (const row of rows) left.set(row.json, [...(left.get(row.json) ?? []), row]);
      const next = jsons.map((json) => left.get(json)?.shift());
      const spare = [...left.values()].flat();
      return next.map((row, i) => {
        if (row) return row;
        const like = spare.findIndex((old) => old.kind === list[i].kind);
        return Object.assign(like < 0 ? make() : spare.splice(like, 1)[0], { json: jsons[i], kind: list[i].kind, stale: true });
      });
    }

    // The rows that change place glide there, and a new one fades in.
    function glide(before) {
      if (reduced()) return;
      for (const { node } of rows) {
        const was = before.get(node), now = node.getBoundingClientRect().top;
        if (was === undefined) node.animate([{ opacity: 0, transform: 'translateY(-8px)' }, {}], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        else if (Math.abs(was - now) >= 1) node.animate([{ transform: `translateY(${was - now}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      }
    }

    function paint() {
      const t = tab();
      if (!t || stopDrag || !panels.layersOpen()) { paintPeek(); return; }
      const started = performance.now(), same = shown?.tab === t;
      const way = JSON.stringify({ ...t.edit.geometry, crop: null });
      if (!same || shown.marks !== t.edit.marks || shown.way !== way) {
        const front = t.edit.marks.toReversed(), before = new Map(rows.map(({ node }) => [node, node.getBoundingClientRect().top]));
        const held = rows.find(({ node }) => node === document.activeElement), where = places();
        if (!same) rows = [];
        rows = match(front);
        for (const { node } of rows) { for (const old of node.getAnimations()) old.cancel(); node.style.transform = ''; }
        const wanted = nodes();
        if (wanted.length !== list.children.length || wanted.some((node, i) => node !== list.children[i])) list.replaceChildren(...wanted);
        rows.forEach((row, i) => {
          const title = titleOf(front[i]);
          if (row.stale || shown?.way !== way) draw(row.canvas, front[i], where);
          row.stale = false;
          row.name.textContent = row.name.title = title;
          row.node.setAttribute('aria-label', `${title}, ${i + 1} of ${front.length}`);
          row.bin.title = `Delete ${title}`;
          row.bin.setAttribute('aria-label', `Delete ${title}`);
        });
        if (same) glide(before);
        if (rows.includes(held)) held.node.focus({ preventScroll: true });
        shown = { tab: t, marks: t.edit.marks, way };
        if (!same) took('layers drawn', performance.now() - started, rows.length);
      }
      const chosen = rowAt(markup.chosen() ?? -1);
      for (const row of rows) {
        const on = row === chosen;
        if (on && !row.node.classList.contains('on')) row.node.scrollIntoView({ block: 'nearest' });
        row.node.classList.toggle('on', on);
        row.node.setAttribute('aria-selected', String(on));
      }
      if (!nodes().some((node) => node.tabIndex === 0)) nodes()[0].tabIndex = 0;
      if (!rows.includes(pointed)) pointed = null;
      paintPeek();
      copied(t);
    }

    // The copy of the picture follows an edit 300 ms after the last change; another picture's is drawn at once.
    function copied(t) {
      const from = `${t.token} ${JSON.stringify({ ...t.edit, marks: 0 })}`;
      clearTimeout(timer);
      if (from === drawn || !t.texture) return;
      timer = setTimeout(() => {
        const picture = tab() === t && t.texture ? sample({ ...t.edit, backdrop: NONE }, PICTURE) : null;
        if (!picture) return;
        [copy.width, copy.height] = PICTURE;
        copy.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(picture.rgba.buffer), ...PICTURE), 0, 0);
        drawn = from;
      }, drawn.startsWith(`${t.token} `) ? REDRAW_MS : 0);
    }

    window.editorView.onDraw((next) => { layout = next; paintPeek(); });

    // settle() ends a drag where the row is, before something else changes the picture or the tab.
    return { paint, settle: () => stopDrag?.() };
  }

  window.editorLayers = { create };
})();
