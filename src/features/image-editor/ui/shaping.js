// SPDX-License-Identifier: AGPL-3.0-or-later
// How a mark (marks.js) changes under the hand: made, moved, resized, turned, and drawn to the middle or an edge it comes near. The
// distances are in pixels of the shown picture, so a drag goes where the pointer goes whatever way the picture is turned. A classic script that
// adds window.editorShaping.
(() => {
  const geo = window.editorGeometry;
  const { isStroke, isLine, isLetters, bounds, measure } = window.editorMarks;
  const tidy = (v) => Math.round(v * 100) / 100 || 0;
  const LEAST = 2;
  // The degrees within which a turning mark is drawn to a quarter turn.
  const NEAR_QUARTER = 3;
  const STEP = 15;

  const clean = (mark) => ({ ...mark, cx: tidy(mark.cx), cy: tidy(mark.cy), w: tidy(mark.w), h: tidy(mark.h), angle: tidy(mark.angle % 360), size: tidy(mark.size) });
  // With the box its letters need. The other marks keep theirs.
  const fitted = (mark) => { if (!isLetters(mark)) return mark; const { w, h } = measure(mark); return { ...mark, w, h }; };

  // The two ends of a line or an arrow in the shown picture, the start first.
  function endsOf(mark, places) {
    const turn = mark.angle * Math.PI / 180, dx = Math.cos(turn) * mark.w / 2, dy = Math.sin(turn) * mark.w / 2;
    return [places.toShown([mark.cx - dx, mark.cy - dy]), places.toShown([mark.cx + dx, mark.cy + dy])];
  }
  // The box of a mark as the shown picture has it, { cx, cy, w, h, angle }, and a mark put in such a box.
  function boxOf(mark, places) {
    const [cx, cy] = places.toShown([mark.cx, mark.cy]);
    if (!isLine(mark)) return { cx, cy, w: mark.w, h: mark.h, angle: places.angleToShown(mark.angle) };
    const [[ax, ay], [bx, by]] = endsOf(mark, places);
    return { cx, cy, w: mark.w, h: mark.size, angle: Math.atan2(by - ay, bx - ax) * 180 / Math.PI };
  }
  function inBox(mark, box, places) {
    const [cx, cy] = places.toSource([box.cx, box.cy]);
    return clean({ ...mark, cx, cy, w: box.w, h: box.h, angle: places.angleToSource(box.angle) });
  }

  // The most a line bends, as a share of its length: half a circle, about.
  const MAX_BEND = 0.5;
  // How far the middle of a line has to stand off it for it to go through a point of the shown picture. Near the straight line it is straight.
  function bent(mark, point, near, places) {
    const [x, y] = places.toSource(point), turn = mark.angle * Math.PI / 180;
    const off = (y - mark.cy) * Math.cos(turn) - (x - mark.cx) * Math.sin(turn);
    return { ...mark, bend: Math.abs(off) < near || !mark.w ? 0 : tidy(Math.min(Math.max(off / mark.w, -MAX_BEND), MAX_BEND)) };
  }

  // look: the kind, the size, the colour and the rest of the new mark. The points are of the shown picture.
  function between(look, a, b, places) {
    const [[ax, ay], [bx, by]] = [places.toSource(a), places.toSource(b)];
    return clean({ ...look, cx: (ax + bx) / 2, cy: (ay + by) / 2, w: Math.hypot(bx - ax, by - ay), h: 0, angle: Math.atan2(by - ay, bx - ax) * 180 / Math.PI });
  }
  const boxed = (look, [ax, ay], [bx, by], places) => inBox(look, { cx: (ax + bx) / 2, cy: (ay + by) / 2, w: Math.abs(bx - ax), h: Math.abs(by - ay), angle: 0 }, places);
  const lettered = (look, [cx, cy], places) => { const mark = fitted(look); return inBox(mark, { cx, cy, w: mark.w, h: mark.h, angle: 0 }, places); };
  // points: [x, y] or [x, y, pressure] in the shown picture.
  function stroke(look, points, places) {
    const there = points.map(([x, y, ...pressure]) => [...places.toSource([x, y]), ...pressure]);
    const xs = there.map((p) => p[0]), ys = there.map((p) => p[1]);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const mark = clean({ ...look, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + look.size, h: y1 - y0 + look.size, angle: 0 });
    return { ...mark, points: there.map(([x, y, ...pressure]) => [tidy(x - mark.cx), tidy(y - mark.cy), ...pressure]) };
  }

  // The point (x, y) put on the nearest line from `from` that runs at a whole number of steps, for Shift.
  function straight(from, [x, y]) {
    const dx = x - from[0], dy = y - from[1], turn = Math.round(Math.atan2(dy, dx) * 180 / Math.PI / STEP) * STEP * Math.PI / 180;
    const long = dx * Math.cos(turn) + dy * Math.sin(turn);
    return [from[0] + Math.cos(turn) * long, from[1] + Math.sin(turn) * long];
  }
  // The point moved so the box from `from` to it is a square.
  function square(from, [x, y]) {
    const side = Math.max(Math.abs(x - from[0]), Math.abs(y - from[1]));
    return [from[0] + Math.sign(x - from[0] || 1) * side, from[1] + Math.sign(y - from[1] || 1) * side];
  }

  // Its middle stays inside the source.
  function moved(mark, dx, dy, places, [width, height]) {
    const [x, y] = places.toShown([mark.cx, mark.cy]), [cx, cy] = places.toSource([x + dx, y + dy]);
    return clean({ ...mark, cx: Math.min(Math.max(cx, 0), width), cy: Math.min(Math.max(cy, 0), height) });
  }

  // The mark with the corner [sx, sy] (-1 or 1 each) of its box moved by (dx, dy). `even` keeps its shape; letters and pictures always do.
  // A line has its end sx moved instead, and `even` keeps it to whole steps.
  function resized(mark, corner, dx, dy, even, places) {
    if (isLine(mark)) {
      const ends = endsOf(mark, places), at = corner[0] < 0 ? 0 : 1, to = [ends[at][0] + dx, ends[at][1] + dy];
      ends[at] = even ? straight(ends[1 - at], to) : to;
      return between(mark, ...ends, places);
    }
    const box = boxOf(mark, places), least = isStroke(mark) ? mark.size : LEAST;
    let next = geo.stretch(box, corner, dx, dy, least);
    if (even || isLetters(mark) || mark.kind === 'image') {
      const k = Math.max(...[[next.w, box.w], [next.h, box.h]].map(([to, from]) => (from ? to / from : 0))), turn = box.angle * Math.PI / 180;
      const x = corner[0] * (k - 1) * box.w, y = corner[1] * (k - 1) * box.h;
      next = geo.stretch(box, corner, x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), least);
      if (isLetters(mark)) { const same = fitted({ ...mark, size: Math.max(LEAST, tidy(mark.size * k)) }); return inBox(same, { ...next, w: same.w, h: same.h }, places); }
    }
    if (!isStroke(mark)) return inBox(mark, next, places);
    const share = (to, from) => (from - mark.size > 0.01 ? (to - mark.size) / (from - mark.size) : 1);
    const kx = share(next.w, box.w), ky = share(next.h, box.h);
    return { ...inBox(mark, next, places), points: mark.points.map(([x, y, ...pressure]) => [tidy(x * kx), tidy(y * ky), ...pressure]) };
  }

  // The mark at an angle of the shown picture, in whole steps with `even`.
  function turned(mark, angle, even, places) {
    const quarter = Math.round(angle / 90) * 90;
    const to = even ? Math.round(angle / STEP) * STEP : Math.abs(angle - quarter) < NEAR_QUARTER ? quarter : angle;
    return clean({ ...mark, angle: places.angleToSource(to) });
  }

  // Another picture as a mirror shows it: `way` is 'flipH' across the shown picture or 'flipV' down it. A turned one leans the other way.
  const mirrored = (mark, way, places) => clean({ ...mark, [way]: !mark[way], angle: places.angleToSource(-places.angleToShown(mark.angle)) });

  // With another line width, or letters of another height. A stroke's box holds its line, so it grows with it.
  function sized(mark, size) {
    const grown = isStroke(mark) ? { w: mark.w + size - mark.size, h: mark.h + size - mark.size } : {};
    return clean(fitted({ ...mark, ...grown, size }));
  }
  // Letters changed to `next`, with the side they are aligned to and their first line where they were.
  function regrown(mark, next, places) {
    const to = fitted(next), box = boxOf(mark, places), turn = box.angle * Math.PI / 180;
    const x = { left: 1, center: 0, right: -1 }[to.align ?? 'left'] * (to.w - mark.w) / 2, y = (to.h - mark.h) / 2;
    return inBox(to, { ...box, cx: box.cx + x * Math.cos(turn) - y * Math.sin(turn), cy: box.cy + x * Math.sin(turn) + y * Math.cos(turn), w: to.w, h: to.h }, places);
  }

  // The mark moved back onto the picture when it has grown over its right or bottom edge, as far as its left and top allow.
  function kept(mark, places, [width, height], source) {
    const [left, top, right, bottom] = bounds(mark, places), over = (low, high, side) => Math.max(0, Math.min(high - side, low));
    return moved(mark, -over(left, right, width), -over(top, bottom, height), places, source);
  }

  // What a mark being moved lines up with: how far it is drawn, { dx, dy }, and where the guides go, x and y (null for none). A side or the
  // middle of the mark goes to a side or the middle of the picture when it is within `reach`.
  function aligned(mark, places, [width, height], reach) {
    const [left, top, right, bottom] = bounds(mark, places);
    const nearest = (low, high, extent) => {
      const [by, at] = [0, extent / 2, extent].flatMap((to) => [low, (low + high) / 2, high].map((from) => [to - from, to])).sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))[0];
      return Math.abs(by) <= reach ? [by, at] : [0, null];
    };
    const [dx, x] = nearest(left, right, width), [dy, y] = nearest(top, bottom, height);
    return { dx, dy, x, y };
  }

  // The marks with the one at `i` moved past the next one it touches, towards the front (way 1) or the back (-1), and where it is now; null
  // when nothing it touches is there.
  function restacked(marks, i, way, places) {
    const a = bounds(marks[i], places);
    let to = i + way;
    for (; marks[to]; to += way) { const b = bounds(marks[to], places); if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) break; }
    if (!marks[to]) return null;
    const rest = marks.filter((mark, n) => n !== i);
    rest.splice(to, 0, marks[i]);
    return { marks: rest, at: to };
  }

  window.editorShaping = { MAX_BEND, between, boxed, lettered, stroke, straight, square, boxOf, moved, resized, turned, mirrored, sized, regrown, bent, kept, aligned, restacked };
})();
