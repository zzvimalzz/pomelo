// SPDX-License-Identifier: AGPL-3.0-or-later
// The Markup tool: drawing, writing and putting shapes and emoji on the picture, and choosing and changing what is there. The marks are kept
// in the picture's edit in pixels of the source (marks.js says how one is painted, shaping.js how one changes), so they stay on what they
// mark when it is turned, levelled or cropped. A drag changes them with `live`, which is not in the history, and is committed when it ends.
// A classic script that adds window.editorMarkup.
(() => {
  const geo = window.editorGeometry;
  const shaping = window.editorShaping;
  const { isLine, isLetters, peaks, covers } = window.editorMarks;
  const { isBox, lookOf: shapeLook, ratioOf } = window.editorShapes;
  const panels = window.editorPanel;
  const { INK } = window.pomeloMarkupBar;
  const { el } = window.pomeloUi;
  const { bind } = window.editorKeys;
  const { pointAt } = window.editorView;
  const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // The size of a new emoji, as a share of the short side of the shown picture.
  const EMOJI_SIZE = 0.18;
  // How much of the shown picture an added one fills at most, across or down, and how far apart several of them stand.
  const IMAGE_SIZE = 0.5, IMAGE_STEP = 0.04;
  // In CSS pixels on screen: a press takes a mark within GRAB, or a line within LINE_GRAB where there is nothing else, the eraser reaches as
  // far as ERASER, and a mark being moved is drawn to a middle or an edge within SNAP. A line shorter than SHORT has smaller handles, so
  // there is some of it left to take hold of.
  const GRAB = 6, LINE_GRAB = 16, ERASER = 10, SNAP = 6, SHORT = 140;
  const FREEHAND = ['pen', 'marker'];
  const isShape = (mark) => isLine(mark) || isBox(mark.kind);
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // tab(): the tab on show. live(marks): shows the marks for the tab without a history step. commit(marks, key): makes them a step.
  // restore(marks): goes back to the marks there were. painted(): the marks or the chosen one may have changed.
  function create({ tab, live, commit, restore, painted }) {
    const well = document.getElementById('well'), stage = document.getElementById('stage'), clear = document.getElementById('markupclear');
    const drag = window.editorDrag.create(tab);
    const guides = ['x', 'y'].map((axis) => { const line = el('i', `guide ${axis}`); line.hidden = true; stage.append(line); return line; });
    let lined = null, layout = null;
    let active = false;
    let session = 0;
    let entry = [];
    let chosen = null;
    let shapesUp = false;

    const marks = () => tab()?.edit.marks ?? [];
    const places = () => geo.places(tab().edit.geometry, tab().width, tab().height);
    const shownSize = () => geo.outputSize(tab().edit.geometry, tab().width, tab().height);
    const short = () => Math.min(...shownSize());
    const swap = (i, mark) => marks().map((old, n) => (n === i ? mark : old));
    const keyed = (name) => `markup-${name}${session}-${chosen}`;
    const typingKey = () => keyed('typing');

    const { now, of: lookOf, sliders, flush } = window.editorMarkupLook.create({
      mark: () => marks()[chosen],
      short,
      change: (mark) => live(swap(chosen, mark)),
      sizing: (on) => brush.changing(on),
      done() { if (chosen !== null) commit(marks(), typing.isOpen() ? typingKey() : null); typing.focus(); },
    });
    const draws = () => now.tool !== 'select' && now.tool !== 'eraser';
    const look = () => marks()[chosen] ?? (draws() ? lookOf(now.tool) : null);

    const typing = window.editorTyping.create({
      changed(text) {
        const mark = marks()[chosen], where = places(), next = shaping.regrown(mark, { ...mark, text }, where);
        commit(swap(chosen, shaping.kept(next, where, shownSize(), [tab().width, tab().height])), typingKey());
      },
      ended() {
        const mark = marks()[chosen];
        if (!mark) return;
        const empty = !mark.text.trim(), key = typingKey(), rest = empty ? marks().filter((other) => other !== mark) : marks();
        if (empty) { chosen = null; now.tool = 'text'; }
        commit(rest, key);
      },
    });

    const shown = (shapes) => { const next = active && tab() ? look() : null; return next && isShape(next) === shapes ? next : null; };
    const bars = window.editorMarkupBars.create({ tool: () => now.tool, look: () => shown(false), pick, set: setLook, emoji: addEmoji, flip: mirror, size: sliders.size, redraw: () => paint() });
    const shapePanel = window.editorShapePanel.create({
      now: () => shown(true), next: () => (now.tool === 'shapes' ? now.shape : null), pick: pickShape, set: setLook, sliders,
      flip: () => { const mark = marks()[chosen]; return mark && isBox(mark.kind) ? () => { settle(); commit(swap(chosen, { ...mark, flip: !mark.flip }), null); } : null; },
    });
    const brush = window.editorBrushSize.create(() => {
      if (!active || !layout || !tab()) return null;
      if (now.tool === 'eraser') return 2 * ERASER;
      const next = look();
      return next && !isLetters(next) ? next.size * layout.zoom : null;
    }, { colour: () => { const next = look(); return next ? `${next.colour}${next.kind === 'marker' ? '66' : ''}` : ''; }, follows: () => now.tool !== 'select' });
    const { frame, buttons, paint: paintSelection } = window.editorSelection.create({
      tool: 'markup', dockRoom: () => 124 + window.editorView.extraRow(), turns: true,
      actions: [['forward', 'Bring forward', 'forward', () => restack(1)], ['backward', 'Send back', 'backward', () => restack(-1)], ['copy', 'Duplicate', 'duplicate', duplicate], ['trash', 'Delete', 'remove', remove]],
    });

    const bend = el('b', 'bend');
    bend.dataset.bend = '';
    bend.title = 'Bend';
    frame.append(bend);

    function paintFrame() {
      const mark = active && layout && tab()?.texture ? marks()[chosen] : null;
      const box = mark && shaping.boxOf(mark, places());
      if (mark && typing.isOpen()) typing.place(mark, box, layout);
      const line = !!mark && isLine(mark);
      frame.classList.toggle('line', line);
      frame.classList.toggle('short', line && mark.w * layout.zoom < SHORT);
      if (line) { const { mirror } = places(); bend.style.top = `calc(50% - 5.5px + ${mark.bend * mark.w * layout.zoom * mirror[0] * mirror[1]}px)`; }
      paintSelection(typing.isOpen() ? null : box, layout, `Mark ${chosen + 1} of ${marks().length}`, line ? peaks(mark, places()) : null);
      const [w, h] = lined ? shownSize().map((side) => side * layout.zoom) : [];
      guides.forEach((line, i) => {
        const at = lined?.[i];
        line.hidden = at == null;
        if (at != null) Object.assign(line.style, i ? { left: `${layout.x}px`, width: `${w}px`, top: `${layout.y + at * layout.zoom}px` } : { top: `${layout.y}px`, height: `${h}px`, left: `${layout.x + at * layout.zoom}px` });
      });
    }

    function paint() {
      if (active) paintTool();
      paintFrame();
      painted();
    }
    function paintTool() {
      if (!marks()[chosen]) chosen = null;
      well.dataset.markup = now.tool;
      clear.disabled = !marks().length;
      if (chosen !== null) [1, -1].forEach((way, i) => { buttons[i].disabled = !shaping.restacked(marks(), chosen, way, places()); });
      bars.paint();
      shapePanel.paint();
      brush.paint();
    }
    const focus = () => frame.focus({ preventScroll: true });
    function choose(i) {
      chosen = i;
      if (i !== null) now.tool = 'select';
      paint();
    }

    // The panel of shapes is there while one is being drawn or is chosen, and stays until something else is. It never moves while the pointer
    // is down, because the picture moves with it. In a window with room for one panel, choosing a shape leaves Layers where it is.
    function sidebar() {
      const next = look(), up = next ? isShape(next) : shapesUp && now.tool === 'select';
      if (up === shapesUp && !(now.tool === 'shapes' && !panels.shapesOpen())) return;
      shapesUp = up;
      panels.setShapes(up && (now.tool === 'shapes' || panels.roomForShapes()));
    }

    // Ends typing, a drag and a slider moved with the keys.
    function settle() {
      flush();
      typing.end();
      drag.end();
    }

    // The point of the shown picture in the middle of the well, for what is added without a place.
    const middle = () => [[well.clientWidth, layout.x], [well.clientHeight, layout.y]].map(([side, from], i) => clamp((side / 2 - from) / layout.zoom, 0, shownSize()[i]));

    function add(mark) {
      commit([...marks(), mark], null);
      choose(marks().length - 1);
      sidebar();
      focus();
    }
    // Writes in the mark at i of the list.
    function write(i) {
      choose(i);
      typing.begin(marks()[i].text);
      paint();
    }
    function writeAt(look, point) {
      live([...marks(), shaping.lettered(look, point, places())]);
      write(marks().length - 1);
    }
    // one: { text } for an emoji of the font, { art } for one of Pomelo's own.
    function addEmoji(one) {
      settle();
      add(shaping.lettered({ kind: 'emoji', ...one, size: short() * EMOJI_SIZE, colour: INK.defaults[0][1] }, middle(), places()));
    }
    // added: pictures as { token, name, width, height }, whose pixels are in marks.js. They are one step, also while the tool is closed.
    function addImages(added) {
      settle();
      const [width, height] = shownSize(), [x, y] = middle();
      const made = added.map(({ token, name, width: w, height: h }, i) => {
        const k = IMAGE_SIZE * Math.min(width / w, height / h) / 2, by = i * IMAGE_STEP * short();
        const mark = shaping.boxed({ kind: 'image', image: token, name, flipH: false, flipV: false, size: 0 }, [x - k * w, y - k * h], [x + k * w, y + k * h], places());
        return shaping.moved(mark, by, by, places(), [tab().width, tab().height]);
      });
      commit([...marks(), ...made], null);
      if (!active) return;
      choose(marks().length - 1);
      sidebar();
      focus();
    }
    // A shape of the usual size round a point.
    function put(look, [x, y]) {
      const half = short() / 8, wide = Math.sqrt(isBox(look.kind) ? ratioOf(look.kind) : 1);
      return (isLine(look) ? shaping.between : shaping.boxed)(look, [x - half * wide, y + half / wide], [x + half * wide, y - half / wide], places());
    }
    // `again`: Enter or Space on the tool in use puts a shape or text in the middle, so one can be made without a mouse.
    function pick(tool, again) {
      settle();
      now.tool = tool;
      chosen = null;
      paint();
      sidebar();
      if (again && tool === 'text') writeAt(lookOf(tool), middle());
      else if (again && tool === 'shapes') add(put(lookOf(tool), middle()));
    }
    function pickShape(id, byKey) {
      now.shape = id;
      now.bend = shapeLook(id).bend ?? 0;
      pick('shapes', byKey);
    }

    // The look is that of the chosen mark, and of the next one made.
    function setLook(patch) {
      flush();
      const mark = marks()[chosen], kind = mark?.kind ?? now.tool;
      if (patch.colour) now[kind === 'marker' ? 'marker' : 'ink'] = patch.colour;
      else Object.assign(now, patch);
      if (mark) commit(swap(chosen, isLetters(mark) ? shaping.regrown(mark, { ...mark, ...patch }, places()) : { ...mark, ...patch }), typing.isOpen() ? typingKey() : keyed('look'));
      paint();
      typing.focus();
    }

    // Shows the marks in another order or without one of them, with the same one chosen as before while it is there.
    function arrange(show, next) {
      const at = next.indexOf(marks()[chosen]);
      chosen = at < 0 ? null : at;
      show(next, null);
    }
    const take = (i) => arrange(commit, marks().filter((mark, n) => n !== i));
    function remove() {
      settle();
      if (chosen !== null) take(chosen);
    }
    function duplicate() {
      settle();
      if (chosen === null) return;
      const by = short() * 0.04;
      add(shaping.moved(marks()[chosen], by, by, places(), [tab().width, tab().height]));
    }
    function mirror(way) {
      settle();
      commit(swap(chosen, shaping.mirrored(marks()[chosen], way, places())), null);
    }
    function restack(way) {
      settle();
      const next = chosen === null ? null : shaping.restacked(marks(), chosen, way, places());
      if (!next) return;
      chosen = next.at;
      commit(next.marks, null);
    }

    // Changes the chosen mark as the pointer moves: change(m, dx, dy) gives the mark for a pointer at m that far from the press.
    function dragMark(e, change) {
      const at = chosen, from = pointAt(e);
      drag.start(e.target, e, (m) => { const [x, y] = pointAt(m); live(swap(at, change(m, x - from[0], y - from[1]))); }, (same) => {
        lined = null;
        if (same) commit(marks(), null);
        sidebar();
        focus();
      });
    }
    function moveMark(e, mark) {
      const where = places(), source = [tab().width, tab().height], shown = shownSize();
      dragMark(e, (m, dx, dy) => {
        const next = shaping.moved(mark, dx, dy, where, source), pull = shaping.aligned(next, where, shown, SNAP / layout.zoom);
        lined = [pull.x, pull.y];
        return pull.dx || pull.dy ? shaping.moved(next, pull.dx, pull.dy, where, source) : next;
      });
    }
    function turnMark(e, mark) {
      const where = places(), [cx, cy] = where.toShown([mark.cx, mark.cy]);
      dragMark(e, (m) => { const [x, y] = pointAt(m); return shaping.turned(mark, Math.atan2(y - cy, x - cx) * 180 / Math.PI - 90, m.shiftKey, where); });
    }

    const { stroke, shape, erase } = window.editorDrawing.create({ drag, marks, places, live, commit, zoom: () => layout.zoom, reach: ERASER, put, made: (i) => { choose(i); focus(); } });

    const isAt = (mark, point, reach = GRAB) => covers(mark, places(), point, reach / layout.zoom);
    function hitAt(point) {
      const hit = marks().findLastIndex((mark) => isAt(mark, point));
      return hit < 0 ? marks().findLastIndex((mark) => isLine(mark) && isAt(mark, point, LINE_GRAB)) : hit;
    }

    well.addEventListener('pointerdown', (e) => {
      if (!active || !layout || !tab()?.texture || e.button !== 0 || e.target.closest('.toolui, .veil, .gpu, .typing')) return;
      e.preventDefault();
      settle();
      const mark = marks()[chosen], { corner } = e.target.dataset;
      if (mark && corner) { const where = places(); dragMark(e, (m, dx, dy) => shaping.resized(mark, CORNERS[corner], dx, dy, m.shiftKey, where)); return; }
      if (mark && 'bend' in e.target.dataset) { const where = places(); dragMark(e, (m) => shaping.bent(mark, pointAt(m), SNAP / layout.zoom, where)); return; }
      if (mark && 'turn' in e.target.dataset) { turnMark(e, mark); return; }
      const point = pointAt(e), hit = hitAt(point);
      if (mark && ((e.target === frame && hit < 0) || ((e.target === frame || isLine(mark)) && isAt(mark, point)))) { moveMark(e, mark); return; }
      if (now.tool === 'eraser') erase(e);
      else if (FREEHAND.includes(now.tool)) stroke(e, lookOf(now.tool));
      else if (now.tool === 'shapes') { chosen = null; shape(e, lookOf('shapes')); }
      else if (now.tool === 'text') {
        if (marks()[hit]?.kind === 'text') write(hit);
        else writeAt(lookOf('text'), point);
      } else {
        choose(hit < 0 ? null : hit);
        if (hit >= 0) moveMark(e, marks()[hit]);
      }
    });
    well.addEventListener('pointermove', (e) => {
      if (!active || !layout || !tab()?.texture || now.tool !== 'select' || e.buttons) return;
      well.classList.toggle('onmark', hitAt(pointAt(e)) >= 0);
    });
    well.addEventListener('dblclick', (e) => {
      if (!active || !layout || now.tool !== 'select' || e.target.closest('.toolui, .typing')) return;
      const hit = hitAt(pointAt(e));
      if (marks()[hit]?.kind === 'text') { settle(); write(hit); }
    });
    // A press anywhere but on the field or the options ends typing, so nothing typed is lost when a tab is closed or the picture saved.
    document.addEventListener('pointerdown', (e) => { if (typing.isOpen() && !e.target.closest('.typing, #markupopts')) typing.end(); }, true);

    frame.addEventListener('keydown', (e) => {
      const mark = marks()[chosen], by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const writes = e.key === 'Enter' && mark?.kind === 'text';
      if (e.metaKey || !mark || !(by || writes)) return;
      e.preventDefault();
      e.stopPropagation();
      if (writes) { settle(); write(chosen); return; }
      const [dx, dy] = by.map((v) => v * (e.shiftKey ? 10 : 1)), where = places();
      if (e.altKey) { if (dx && !isLine(mark)) commit(swap(chosen, { ...mark, ...shaping.turned(mark, shaping.boxOf(mark, where).angle + (e.shiftKey ? Math.sign(dx) * 15 : dx), e.shiftKey, where) }), keyed('turn')); }
      else if (e.ctrlKey) commit(swap(chosen, shaping.resized(mark, [1, 1], dx, dy, false, where)), keyed('size'));
      else commit(swap(chosen, shaping.moved(mark, dx, dy, where, [tab().width, tab().height])), keyed('move'));
    });

    bind('escape', () => {
      if (!active) return false;
      if (bars.close()) return true;
      if (chosen === null) return false;
      settle();
      choose(null);
      return true;
    });
    for (const [key, run] of [['remove', remove], ['duplicate', duplicate], ['forward', () => restack(1)], ['backward', () => restack(-1)]]) bind(key, () => { if (!active || chosen === null) return false; run(); return true; });
    clear.onclick = () => { settle(); chosen = null; commit([], null); };

    window.editorView.onDraw((next) => { layout = next; if (active) { brush.paint(); paintFrame(); } });

    return {
      paint,
      settle,
      begin() { session++; active = true; chosen = null; shapesUp = false; entry = marks(); paint(); sidebar(); },
      end() { bars.close(); active = false; panels.setShapes(false); delete well.dataset.markup; brush.paint(); paint(); },
      cancel() { settle(); if (tab()) restore(entry); },
      apply: settle,
      // What the Layers panel does, by the place of a mark in the list; moving, taking and adding also while the tool is closed. A move is
      // seen at once and becomes a step with keep().
      isOpen: () => active,
      chosen: () => (active ? chosen : null),
      choose(i) { if (active && marks()[i]) { choose(i); sidebar(); } },
      write(i) { if (active) write(i); },
      move(from, to) { const next = [...marks()]; next.splice(to, 0, ...next.splice(from, 1)); arrange(live, next); paint(); },
      take,
      addImages,
      keep: () => commit(marks(), null),
    };
  }

  window.editorMarkup = { create };
})();
