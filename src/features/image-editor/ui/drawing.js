// SPDX-License-Identifier: AGPL-3.0-or-later
// The drags of the Markup tool that make marks and take them away: a stroke, a shape, and the eraser. Each is shown as the pointer moves and
// is one step of the history when it ends. A classic script that adds window.editorDrawing.
(() => {
  const shaping = window.editorShaping;
  const { isLine, covers } = window.editorMarks;
  const { pointAt } = window.editorView;
  // A shape drawn smaller than this on screen, in CSS pixels, was a click.
  const CLICK = 4;

  // drag: the tool's drag (drag.js). marks(), places(), live(marks), commit(marks, key): as in markup.js. zoom(): CSS pixels for each
  // pixel of the shown picture. reach: how far the eraser reaches, in CSS pixels. put(look, point): a mark of the
  // usual size, for a click. made(i): a shape was drawn, the mark at i.
  // look: the mark a drag makes, without its place.
  function create({ drag, marks, places, live, commit, zoom, reach, put, made }) {
    function stroke(e, look) {
      const before = marks(), where = places(), apart = 1 / zoom();
      const sample = (m) => (look.kind === 'pen' && m.pointerType === 'pen' ? [...pointAt(m), Math.round(m.pressure * 100) / 100] : pointAt(m));
      const points = [sample(e)];
      const show = (line) => live([...before, shaping.stroke(look, line, where)]);
      show(points);
      drag.start(e.target, e, (m) => {
        if (m.shiftKey) { const from = points[0].slice(0, 2); show([from, shaping.straight(from, pointAt(m))]); return; }
        // One message can carry several moves of a fast hand.
        const all = m.getCoalescedEvents();
        for (const move of all.length ? all : [m]) { const point = sample(move), last = points.at(-1); if (Math.hypot(point[0] - last[0], point[1] - last[1]) >= apart) points.push(point); }
        show(points);
      }, (same) => { if (same) commit(marks(), null); });
    }

    function shape(e, look) {
      const before = marks(), where = places(), from = pointAt(e), line = isLine(look);
      let drawn = false;
      drag.start(e.target, e, (m) => {
        const to = m.shiftKey ? shaping[line ? 'straight' : 'square'](from, pointAt(m)) : pointAt(m);
        drawn = Math.hypot(to[0] - from[0], to[1] - from[1]) * zoom() >= CLICK;
        live(drawn ? [...before, (line ? shaping.between : shaping.boxed)(look, from, to, where)] : before);
      }, (same) => {
        if (!same) return;
        commit(drawn ? marks() : [...before, put(look, from)], null);
        made(marks().length - 1);
      });
    }

    // Takes away every mark the pointer goes over, as one step.
    function erase(e) {
      const where = places(), near = reach / zoom();
      let last = pointAt(e);
      const wipe = (m) => {
        const to = pointAt(m), steps = Math.max(1, Math.ceil(Math.hypot(to[0] - last[0], to[1] - last[1]) / near));
        const path = Array.from({ length: steps }, (_, i) => last.map((v, n) => v + (to[n] - v) * (i + 1) / steps));
        last = to;
        const rest = marks().filter((mark) => !path.some((point) => covers(mark, where, point, near)));
        if (rest.length < marks().length) live(rest);
      };
      drag.start(e.target, e, wipe, (same) => { if (same) commit(marks(), null); });
      wipe(e);
    }

    return { stroke, shape, erase };
  }

  window.editorDrawing = { create };
})();
