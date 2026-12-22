// SPDX-License-Identifier: AGPL-3.0-or-later
// The Redact tool: boxes and brush strokes that cover part of the picture, and the dock with their look. The items are kept in the
// picture's edit in pixels of the source (burn.js says how one is drawn), so they stay on what they cover when the picture is turned,
// levelled or cropped. While a drag runs the items are changed with `live`, which is not in the history; the change is committed when it
// ends. A classic script that adds window.editorRedact.
(() => {
  const geo = window.editorGeometry;
  const { el, icon } = window.pomeloUi;
  const { bind, fill } = window.editorKeys;
  const COLOURS = [['#17171a', 'Black'], ['#ffffff', 'White'], ['#8a8a93', 'Grey'], ['#e84d6f', 'Pomelo']];
  const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // The brush at 100, as a share of the picture's short side.
  const WIDEST = 0.2;
  // A box drawn smaller than this on screen, in CSS pixels, was a click.
  const CLICK = 4;
  // The corners of the well where Cancel and Done sit, and the dock, in CSS pixels from its top and bottom.
  const TOP_ROOM = 48, DOCK_ROOM = 72;
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
  const tidy = (v) => Math.round(v * 100) / 100 || 0;
  const tidyBox = (box) => ({ ...box, cx: tidy(box.cx), cy: tidy(box.cy), w: tidy(box.w), h: tidy(box.h), angle: tidy(box.angle) });

  // tab(): the tab on show. live(items): shows the items for the tab without a history step. commit(items, key): makes them a step.
  // restore(items): goes back to the items there were.
  function create({ tab, live, commit, restore }) {
    const well = document.getElementById('well');
    const now = { brush: false, size: 25, style: 'solid', colour: COLOURS[0][0] };
    const drag = window.editorDrag.create(tab);
    let layout = null;
    let active = false;
    let session = 0;
    let entry = [];
    let chosen = null;

    const items = () => tab()?.edit.redact ?? [];
    const places = () => geo.places(tab().edit.geometry, tab().width, tab().height);
    const brushWidth = () => Math.max(2, Math.min(tab().width, tab().height) * WIDEST * now.size / 100);
    const look = () => ({ style: now.style, colour: now.colour });
    const swap = (i, item) => items().map((old, n) => (n === i ? item : old));
    const keyed = (name) => `redact-${name}${session}-${chosen}`;

    const frame = el('div', 'sel');
    frame.tabIndex = 0;
    frame.setAttribute('role', 'group');
    CORNERS.forEach((corner, n) => { const handle = el('b', `c${n}`); handle.dataset.corner = String(n); frame.append(handle); });
    const bin = el('button', 'ib selbin toolui');
    bin.type = 'button';
    bin.dataset.for = 'redact';
    fill(bin, 'trash', 'Delete', 'remove');
    document.getElementById('stage').append(frame, bin);
    const size = window.editorBrushSize.create(() => (active && now.brush && layout ? brushWidth() * layout.zoom : null));

    // The box round an item, as { cx, cy, w, h, angle } in pixels of the shown picture.
    function outline(item) {
      const { toShown } = places();
      if (item.kind === 'box') return geo.carry(item, toShown);
      const xs = item.points.map((p) => p[0]), ys = item.points.map((p) => p[1]);
      const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      return geo.carry({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + item.size, h: y1 - y0 + item.size, angle: 0 }, toShown);
    }

    function paintFrame() {
      const item = active && layout && tab()?.texture ? items()[chosen] : null;
      frame.hidden = bin.hidden = !item;
      if (!item) return;
      const { cx, cy, w, h, angle } = outline(item), k = layout.zoom, x = layout.x + cx * k, y = layout.y + cy * k;
      Object.assign(frame.style, { left: `${x - w * k / 2}px`, top: `${y - h * k / 2}px`, width: `${w * k}px`, height: `${h * k}px`, transform: `rotate(${angle}deg)` });
      frame.classList.toggle('stroke', item.kind === 'brush');
      frame.setAttribute('aria-label', `Redaction ${chosen + 1} of ${items().length}`);
      const turn = angle * Math.PI / 180, reachX = (Math.abs(Math.cos(turn)) * w + Math.abs(Math.sin(turn)) * h) * k / 2, reachY = (Math.abs(Math.sin(turn)) * w + Math.abs(Math.cos(turn)) * h) * k / 2;
      const above = y - reachY - 42;
      bin.style.left = `${clamp(x + reachX - 15, 8, well.clientWidth - 38)}px`;
      bin.style.top = `${clamp(above < TOP_ROOM ? y + reachY + 12 : above, TOP_ROOM, well.clientHeight - DOCK_ROOM - 30)}px`;
    }

    const choose = (i) => { chosen = i; paint(); };

    function addBox(box) {
      live([...items(), tidyBox({ kind: 'box', ...box, ...look() })]);
    }
    function remove() {
      drag.end();
      if (chosen === null) return;
      const rest = items().filter((item, n) => n !== chosen);
      chosen = null;
      commit(rest, null);
    }

    // The item moved by (dx, dy), in pixels of the shown picture. Its middle stays inside the source.
    function moved(item, dx, dy) {
      const { toSource } = places(), [ox, oy] = toSource([0, 0]), [px, py] = toSource([dx, dy]);
      if (item.kind === 'brush') return { ...item, points: item.points.map(([x, y]) => [tidy(x + px - ox), tidy(y + py - oy)]) };
      return tidyBox({ ...item, cx: clamp(item.cx + px - ox, 0, tab().width), cy: clamp(item.cy + py - oy, 0, tab().height) });
    }
    // The box with one corner moved by (dx, dy), in pixels of the shown picture, and the opposite corner where it was.
    function resized(item, [sx, sy], dx, dy) {
      const { toSource, toShown } = places(), box = geo.carry(item, toShown);
      const turn = box.angle * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
      const w = Math.max(2, box.w + sx * (dx * cos + dy * sin)), h = Math.max(2, box.h + sy * (dy * cos - dx * sin));
      const overX = sx * (w - box.w) / 2, overY = sy * (h - box.h) / 2;
      return tidyBox(geo.carry({ ...box, w, h, cx: box.cx + overX * cos - overY * sin, cy: box.cy + overX * sin + overY * cos }, toSource));
    }

    function pointAt(e) {
      const box = well.getBoundingClientRect();
      return [(e.clientX - box.left - layout.x) / layout.zoom, (e.clientY - box.top - layout.y) / layout.zoom];
    }

    // Changes the item on show as the pointer moves: change(dx, dy) gives the item for a drag that far, in pixels of the shown picture.
    function dragItem(e, change) {
      const at = chosen, from = pointAt(e);
      drag.start(e.target, e, (m) => { const [x, y] = pointAt(m); live(swap(at, change(x - from[0], y - from[1]))); }, (same) => {
        if (same) commit(items(), null);
        frame.focus({ preventScroll: true });
      });
    }

    function drawBox(e) {
      const before = items(), [w, h] = geo.outputSize(tab().edit.geometry, tab().width, tab().height), { toSource } = places();
      const inside = (point) => [clamp(point[0], 0, w), clamp(point[1], 0, h)];
      const [x0, y0] = inside(pointAt(e));
      chosen = null;
      drag.start(e.target, e, (m) => {
        const [x1, y1] = inside(pointAt(m)), wide = Math.abs(x1 - x0), tall = Math.abs(y1 - y0);
        const drawn = Math.min(wide, tall) * layout.zoom >= CLICK;
        chosen = drawn ? before.length : null;
        live(drawn ? [...before, tidyBox({ kind: 'box', ...geo.carry({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: wide, h: tall, angle: 0 }, toSource), ...look() })] : before);
      }, (same) => {
        if (!same) return;
        commit(items(), null);
        paint();
        if (chosen !== null) frame.focus({ preventScroll: true });
      });
    }

    function drawStroke(e) {
      const before = items(), { toSource } = places(), width = tidy(brushWidth()), apart = Math.max(1, width / 12);
      const points = [toSource(pointAt(e)).map(tidy)];
      const show = () => live([...before, { kind: 'brush', points: [...points], size: width, ...look() }]);
      show();
      drag.start(e.target, e, (m) => {
        const point = toSource(pointAt(m)).map(tidy), last = points[points.length - 1];
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) < apart) return;
        points.push(point);
        show();
      }, (same) => { if (same) commit(items(), null); });
    }

    well.addEventListener('pointerdown', (e) => {
      if (!active || !layout || !tab()?.texture || e.button !== 0 || e.target.closest('.toolui, .veil, .gpu')) return;
      e.preventDefault();
      settle();
      if (now.brush) { drawStroke(e); return; }
      const item = items()[chosen];
      if (item && e.target.dataset.corner) { dragItem(e, (dx, dy) => resized(item, CORNERS[e.target.dataset.corner], dx, dy)); return; }
      const [x, y] = places().toSource(pointAt(e)), hit = items().findLastIndex((other) => window.editorBurn.covers(other, x, y));
      if (hit < 0) { drawBox(e); return; }
      const pressed = items()[hit];
      choose(hit);
      dragItem(e, (dx, dy) => moved(pressed, dx, dy));
    });

    frame.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], item = items()[chosen];
      if (!by || !item || e.altKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const [dx, dy] = by.map((v) => v * (e.shiftKey ? 10 : 1));
      if (!e.ctrlKey) commit(swap(chosen, moved(item, dx, dy)), keyed('move'));
      else if (item.kind === 'box') commit(swap(chosen, resized(item, [1, 1], dx, dy)), keyed('size'));
    });
    bin.onclick = remove;
    bind('remove', () => { if (!active || chosen === null) return false; remove(); });

    const radio = (button, name) => { button.type = 'button'; button.setAttribute('role', 'radio'); button.title = name; button.setAttribute('aria-label', name); return button; };
    const group = (cls, name, ...buttons) => { const box = el('div', cls); box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', name); box.append(...buttons); return box; };
    const boxButton = radio(el('button', 'ib'), 'Box'), brushButton = radio(el('button', 'ib'), 'Brush');
    boxButton.innerHTML = icon('rect');
    brushButton.innerHTML = icon('paint');
    // A press of Enter or Space on the Box button that is on already puts a box in the middle, so one can be made without a mouse.
    boxButton.onclick = (e) => {
      if (now.brush || e.detail) { setBrush(false); return; }
      const [w, h] = geo.outputSize(tab().edit.geometry, tab().width, tab().height);
      settle();
      addBox(geo.carry({ cx: w / 2, cy: h / 2, w: w / 4, h: h / 8, angle: 0 }, places().toSource));
      commit(items(), null);
      choose(items().length - 1);
      frame.focus({ preventScroll: true });
    };
    brushButton.onclick = () => setBrush(true);
    function setBrush(on) {
      settle();
      now.brush = on;
      choose(null);
    }

    const slider = window.editorSliders.create({
      label: 'Size', min: 1, max: 100, step: 1, neutral: 1, show: String,
      get: () => now.size, set: (v) => { now.size = v; size.changing(true); }, done: () => size.changing(false),
    });
    const mini = el('div', 'mini');
    mini.append(slider.el);

    // The look is that of the item on show, and of the next one drawn.
    function setLook(patch) {
      settle();
      Object.assign(now, patch);
      const item = items()[chosen];
      if (item) commit(swap(chosen, { ...item, ...patch }), keyed('look'));
      paint();
    }
    const styles = [['solid', 'Solid'], ['frosted', 'Frosted']].map(([style, text]) => {
      const button = radio(el('button', '', text), text);
      button.onclick = () => setLook({ style });
      button.dataset.value = style;
      return button;
    });
    const dots = COLOURS.map(([colour, text]) => {
      const button = radio(el('button', 'sw'), text);
      button.style.background = colour;
      button.onclick = () => setLook({ colour });
      button.dataset.value = colour;
      return button;
    });
    const palette = group('dots', 'Colour', ...dots);
    const clear = el('button', 'pillbtn', 'Clear all');
    clear.type = 'button';
    clear.onclick = () => { settle(); chosen = null; commit([], null); };
    document.getElementById('redactdock').append(group('dgroup', 'Draw with', boxButton, brushButton), mini, el('i', 'sep'), group('seg3', 'Look', ...styles), palette, el('i', 'sep'), clear);

    function paint() {
      if (!active) { paintFrame(); return; }
      if (!items()[chosen]) chosen = null;
      const { style, colour } = items()[chosen] ?? now;
      const check = (button, on) => button.setAttribute('aria-checked', String(on));
      check(boxButton, !now.brush);
      check(brushButton, now.brush);
      for (const button of styles) check(button, button.dataset.value === style);
      for (const button of dots) { check(button, button.dataset.value === colour); button.classList.toggle('on', button.dataset.value === colour); }
      mini.hidden = !now.brush;
      palette.hidden = style !== 'solid';
      clear.disabled = !items().length;
      well.classList.toggle('brush', now.brush);
      slider.paint();
      size.paint();
      paintFrame();
    }

    window.editorView.onDraw((next) => { layout = next; if (active) { size.paint(); paintFrame(); } });

    function settle() {
      slider.flush();
      drag.end();
    }

    return {
      paint,
      settle,
      begin() { session++; active = true; chosen = null; entry = items(); paint(); },
      end() { active = false; well.classList.remove('brush'); size.paint(); paintFrame(); },
      cancel() { settle(); if (tab()) restore(entry); },
      apply: settle,
    };
  }

  window.editorRedact = { create };
})();
