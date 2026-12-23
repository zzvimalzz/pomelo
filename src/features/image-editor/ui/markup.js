// SPDX-License-Identifier: AGPL-3.0-or-later
// The Markup tool: drawing, writing and putting shapes and emoji on the picture, and choosing and changing what is there. The marks are kept
// in the picture's edit in pixels of the source (marks.js says how one is painted, shaping.js how one changes), so they stay on what they
// mark when it is turned, levelled or cropped. A drag changes them with `live`, which is not in the history, and is committed when it ends.
// A classic script that adds window.editorMarkup.
(() => {
  const geo = window.editorGeometry;
  const shaping = window.editorShaping;
  const { isLine, isLetters, covers } = window.editorMarks;
  const { HIGHLIGHT, INK } = window.pomeloMarkupBar;
  const { el } = window.pomeloUi;
  const { bind } = window.editorKeys;
  const { pointAt } = window.editorView;
  const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // What Size at 100 is, as a share of the short side of the shown picture. The size of a new emoji is a share of it too.
  const LARGEST = { pen: 0.06, marker: 0.15, shapes: 0.06, text: 0.3 };
  const EMOJI_SIZE = 0.16;
  // In CSS pixels on screen: a press takes a mark within GRAB, the eraser reaches as far as ERASER, and a mark being moved is drawn to a
  // middle or an edge within SNAP.
  const GRAB = 6, ERASER = 10, SNAP = 6;
  const FREEHAND = ['pen', 'marker'];
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // tab(): the tab on show. live(marks): shows the marks for the tab without a history step. commit(marks, key): makes them a step.
  // restore(marks): goes back to the marks there were. emojiPanel(): opens the emoji picker of Windows.
  function create({ tab, live, commit, restore, emojiPanel }) {
    const well = document.getElementById('well'), stage = document.getElementById('stage'), clear = document.getElementById('markupclear');
    const now = { tool: 'pen', shape: 'arrow', filled: false, ink: INK.defaults[1][1], marker: HIGHLIGHT.defaults[0][1], sizes: { pen: 15, marker: 30, shapes: 15, text: 27 }, font: 'Segoe UI', bold: true, align: 'left', style: 'plain' };
    const drag = window.editorDrag.create(tab);
    const guides = ['x', 'y'].map((axis) => { const line = el('i', `guide ${axis}`); line.hidden = true; stage.append(line); return line; });
    let lined = null, layout = null;
    let active = false;
    let session = 0;
    let entry = [];
    let chosen = null;

    const marks = () => tab()?.edit.marks ?? [];
    const places = () => geo.places(tab().edit.geometry, tab().width, tab().height);
    const shownSize = () => geo.outputSize(tab().edit.geometry, tab().width, tab().height);
    const short = () => Math.min(...shownSize());
    const swap = (i, mark) => marks().map((old, n) => (n === i ? mark : old));
    const keyed = (name) => `markup-${name}${session}-${chosen}`;
    const typingKey = () => keyed('typing');

    // Which size a mark or a tool has: every shape shares one.
    const sizeOf = (kind) => (kind in LARGEST ? kind : 'shapes');
    const width = (kind) => Math.max(1, short() * LARGEST[sizeOf(kind)] * now.sizes[sizeOf(kind)] / 100);
    // The mark a tool makes next, without its place.
    function lookOf(tool) {
      const kind = tool === 'shapes' ? now.shape : tool, look = { kind, size: width(kind), colour: kind === 'marker' ? now.marker : now.ink };
      if (kind === 'rect' || kind === 'ellipse') return { ...look, filled: now.filled };
      return kind === 'text' ? { ...look, text: '', font: now.font, bold: now.bold, align: now.align, style: now.style } : look;
    }
    const emojiLook = (text) => ({ kind: 'emoji', text, size: short() * EMOJI_SIZE, colour: INK.all[0][1] });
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
        if (empty) { chosen = null; if (mark.kind === 'text') now.tool = 'text'; }
        commit(rest, key);
      },
    });

    const slider = window.editorSliders.create({
      label: 'Size', min: 1, max: 100, step: 1, neutral: 1, show: String,
      get: () => {
        const mark = marks()[chosen], kind = sizeOf(mark?.kind ?? now.tool);
        return mark && tab() ? clamp(Math.round(mark.size / short() / LARGEST[kind] * 100), 1, 100) : now.sizes[kind];
      },
      set: (v) => {
        const mark = marks()[chosen], kind = sizeOf(mark?.kind ?? now.tool);
        now.sizes[kind] = v;
        if (mark) live(swap(chosen, shaping.sized(mark, width(kind))));
        brush.changing(true);
      },
      done: () => {
        brush.changing(false);
        if (chosen !== null) commit(marks(), typing.isOpen() ? typingKey() : null);
        typing.focus();
      },
    });

    const bars = window.editorMarkupBars.create({ tool: () => now.tool, look: () => (active && tab() ? look() : null), drawing: () => chosen === null, pick, pickShape: (kind) => { now.shape = kind; paint(); }, set: setLook, emoji: addEmoji, size: slider });
    const brush = window.editorBrushSize.create(() => {
      if (!active || !layout || !tab()) return null;
      if (now.tool === 'eraser') return 2 * ERASER;
      const next = look();
      return next && !isLetters(next) ? next.size * layout.zoom : null;
    }, { colour: () => { const next = look(); return next ? `${next.colour}${next.kind === 'marker' ? '66' : ''}` : ''; }, follows: () => now.tool !== 'select' });
    const { frame, buttons, paint: paintSelection } = window.editorSelection.create({
      tool: 'markup', dockRoom: 124, turns: true,
      actions: [['forward', 'Bring forward', 'forward', () => restack(1)], ['backward', 'Send back', 'backward', () => restack(-1)], ['copy', 'Duplicate', 'duplicate', duplicate], ['trash', 'Delete', 'remove', remove]],
    });

    function paintFrame() {
      const mark = active && layout && tab()?.texture ? marks()[chosen] : null;
      const box = mark && shaping.boxOf(mark, places());
      if (mark && typing.isOpen()) typing.place(mark, box, layout);
      frame.classList.toggle('line', !!mark && isLine(mark));
      paintSelection(typing.isOpen() ? null : box, layout, `Mark ${chosen + 1} of ${marks().length}`);
      const [w, h] = lined ? shownSize().map((side) => side * layout.zoom) : [];
      guides.forEach((line, i) => {
        const at = lined?.[i];
        line.hidden = at == null;
        if (at != null) Object.assign(line.style, i ? { left: `${layout.x}px`, width: `${w}px`, top: `${layout.y + at * layout.zoom}px` } : { top: `${layout.y}px`, height: `${h}px`, left: `${layout.x + at * layout.zoom}px` });
      });
    }

    function paint() {
      if (!active) { paintFrame(); return; }
      if (!marks()[chosen]) chosen = null;
      well.dataset.markup = now.tool;
      clear.disabled = !marks().length;
      if (chosen !== null) [1, -1].forEach((way, i) => { buttons[i].disabled = !shaping.restacked(marks(), chosen, way, places()); });
      bars.paint();
      brush.paint();
      paintFrame();
    }
    const focus = () => frame.focus({ preventScroll: true });
    function choose(i) {
      chosen = i;
      if (i !== null) now.tool = 'select';
      paint();
    }

    // Ends typing, a drag and a slider moved with the keys.
    function settle() {
      slider.flush();
      typing.end();
      drag.end();
    }

    // The point of the shown picture in the middle of the well, for what is added without a place.
    const middle = () => [[well.clientWidth, layout.x], [well.clientHeight, layout.y]].map(([side, from], i) => clamp((side / 2 - from) / layout.zoom, 0, shownSize()[i]));

    function add(mark) {
      commit([...marks(), mark], null);
      choose(marks().length - 1);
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
    function addEmoji(text) {
      settle();
      if (text) { add(shaping.lettered(emojiLook(text), middle(), places())); return; }
      writeAt(emojiLook(''), middle());
      emojiPanel();
    }
    // `again`: Enter or Space on the tool in use puts a shape or text in the middle, so one can be made without a mouse.
    function pick(tool, again) {
      settle();
      now.tool = tool;
      chosen = null;
      paint();
      if (!again || (tool !== 'shapes' && tool !== 'text')) return;
      const [x, y] = middle(), half = short() / 8, next = lookOf(tool);
      if (tool === 'text') writeAt(next, [x, y]);
      else add((isLine(next) ? shaping.between : shaping.boxed)(next, [x - half, y + half], [x + half, y - half], places()));
    }

    // The look is that of the chosen mark, and of the next one made.
    function setLook(patch) {
      slider.flush();
      const mark = marks()[chosen], kind = mark?.kind ?? now.tool;
      if (patch.colour) now[kind === 'marker' ? 'marker' : 'ink'] = patch.colour;
      else Object.assign(now, patch);
      if (mark) commit(swap(chosen, isLetters(mark) ? shaping.regrown(mark, { ...mark, ...patch }, places()) : { ...mark, ...patch }), typing.isOpen() ? typingKey() : keyed('look'));
      paint();
      typing.focus();
    }

    function remove() {
      settle();
      if (chosen === null) return;
      const rest = marks().filter((mark, i) => i !== chosen);
      chosen = null;
      commit(rest, null);
    }
    function duplicate() {
      settle();
      if (chosen === null) return;
      const by = short() * 0.04;
      add(shaping.moved(marks()[chosen], by, by, places(), [tab().width, tab().height]));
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

    const { stroke, shape, erase } = window.editorDrawing.create({ drag, marks, places, live, commit, zoom: () => layout.zoom, reach: ERASER, made: (i) => { choose(i); focus(); } });

    const hitAt = (point) => marks().findLastIndex((mark) => covers(mark, places(), point, GRAB / layout.zoom));

    well.addEventListener('pointerdown', (e) => {
      if (!active || !layout || !tab()?.texture || e.button !== 0 || e.target.closest('.toolui, .veil, .gpu, .typing')) return;
      e.preventDefault();
      settle();
      const mark = marks()[chosen], { corner } = e.target.dataset;
      if (mark && corner) { const where = places(); dragMark(e, (m, dx, dy) => shaping.resized(mark, CORNERS[corner], dx, dy, m.shiftKey, where)); return; }
      if (mark && 'turn' in e.target.dataset) { turnMark(e, mark); return; }
      const point = pointAt(e), hit = hitAt(point);
      if (mark && e.target === frame && (hit < 0 || covers(mark, places(), point, GRAB / layout.zoom))) { moveMark(e, mark); return; }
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
    well.addEventListener('dblclick', (e) => {
      if (!active || !layout || now.tool !== 'select' || e.target.closest('.toolui, .typing')) return;
      const hit = hitAt(pointAt(e));
      if (hit >= 0 && isLetters(marks()[hit])) { settle(); write(hit); }
    });
    // A press anywhere but on the field or the options ends typing, so nothing typed is lost when a tab is closed or the picture saved.
    document.addEventListener('pointerdown', (e) => { if (typing.isOpen() && !e.target.closest('.typing, #markupopts')) typing.end(); }, true);

    frame.addEventListener('keydown', (e) => {
      const mark = marks()[chosen], by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      const writes = e.key === 'Enter' && mark && isLetters(mark);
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
      begin() { session++; active = true; chosen = null; entry = marks(); paint(); },
      end() { bars.close(); active = false; delete well.dataset.markup; brush.paint(); paint(); },
      cancel() { settle(); if (tab()) restore(entry); },
      apply: settle,
    };
  }

  window.editorMarkup = { create };
})();
