// SPDX-License-Identifier: AGPL-3.0-or-later
// The outlines that pictures of a collage are seen through, and where they are on a page of slices or of prints. A classic script that adds window.editorCollageShapes.
(() => {
  const { traced } = window.editorBackdropModel;
  const { boundsOf } = window.editorOutline;
  const TURN = Math.PI * 2;
  const CORNER = 25, SIDE = 18;
  const TILT = [-5, 4, -3, 6, -6, 3, 5, -4, 2];
  const FOOT = 3.2;

  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const bend = (a, c, b, t) => mix(mix(a, c, t), mix(c, b, t), t);
  const series = (count, at) => Array.from({ length: count }, (_, i) => at(i / (count - 1)));
  const between = (at) => series(SIDE, (t) => at((t * (SIDE - 1) + 1) / (SIDE + 1)));
  const corner = (a, c, b) => series(CORNER, (t) => bend(a, c, b, t));

  function sliceOutline([cx, cy], [near, far], [from, to], gap, round, tip) {
    const at = (r, angle) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)], off = (r) => Math.asin(Math.min(0.99, gap / 2 / r));
    const [a, b, c, d] = [from + off(far), to - off(far), to - off(near), from + off(near)], long = far - near;
    const r = Math.min(round, long / 2.2, far * (b - a) / 2.4), s = Math.min(round * 0.6, long / 2.2, Math.max(1, near * (c - d) / 2.4));
    const outer = [...corner(mix(at(far, a), at(near, d), r / long), at(far, a), at(far, a + r / far)), ...between((t) => at(far, a + r / far + (b - a - 2 * r / far) * t)), ...corner(at(far, b - r / far), at(far, b), mix(at(far, b), at(near, c), r / long))];
    if (tip) {
      const half = (to - from) / 2;
      return [...outer, ...series(2 * CORNER + SIDE, (t) => bend(at(near, c), at(gap / 2 / Math.sin(half), from + half), at(near, d), t))];
    }
    return [...outer, ...corner(mix(at(near, c), at(far, b), s / long), at(near, c), at(near, c - s / near)), ...between((t) => at(near, c - s / near - (c - d - 2 * s / near) * t)), ...corner(at(near, d + s / near), at(near, d), mix(at(near, d), at(far, a), s / long))];
  }
  function ring(count, middle, reach, gap, round, tip) {
    return Array.from({ length: count }, (_, i) => sliceOutline(middle, reach, [i, i + 1].map((n) => (n - 0.5) * TURN / count - TURN / 4), gap, round, tip));
  }

  // shade: how much of a shadow it has without a frame, from 0 to 1.
  function placed(outline, turn = 0, shade = 0) {
    const { x, y, w, h } = boundsOf(outline);
    return { x, y, w, h, turn, shade, paper: 0, points: outline.map((point) => [point[0] - x, point[1] - y]) };
  }

  function slices(count, [width, height], { gap, corners }) {
    const apart = Math.max(gap / 1000 * Math.max(width, height), 1), far = Math.min(width, height) / 2 * 0.95, near = Math.max(far * (0.04 + corners / 100 * 0.3), apart * 2);
    return ring(count, [width / 2, height / 2], [near, far], apart, corners / 100 * far * 0.5, true).map((outline) => placed(outline));
  }

  function prints(count, [width, height], { gap, corners }) {
    const sideOf = (columns) => Math.min(width / columns, height / Math.ceil(count / columns));
    let columns = 1;
    for (let n = 2; n <= count; n++) if (sideOf(n) > sideOf(columns) * 1.001) columns = n;
    const rows = Math.ceil(count / columns), side = Math.min(width / (columns + 0.12), height / (rows + 0.12)) * (1.02 - gap / 100), paper = side * 0.045;
    const w = side * 0.9 - 2 * paper, h = side * 0.98 - (1 + FOOT) * paper, across = Math.min(width / (columns + 0.1), side * 1.18), down = Math.min(height / (rows + 0.1), side * 1.1);
    const laid = Array.from({ length: count }, (_, i) => {
      const row = Math.floor(i / columns), inRow = Math.min(columns, count - row * columns);
      const x = width / 2 + (i % columns - (inRow - 1) / 2) * across, y = height / 2 + (row - (rows - 1) / 2) * down + (i % 2 ? 1 : -1) * side * 0.02;
      return { x: x - w / 2, y: y - h / 2, w, h, turn: TILT[i % TILT.length], shade: 0, paper, points: traced(corners * 0.15, w, h) };
    });
    const edges = laid.flatMap(edgeOf), [left, top, right, bottom] = [Math.min, Math.max].flatMap((most) => [0, 1].map((n) => edges.reduce((so, point) => most(so, point[n]), edges[0][n])));
    const k = Math.min(1, width * 0.97 / (right - left), height * 0.97 / (bottom - top));
    return laid.map((place) => resized(place, k, [width / 2 + (place.x + place.w / 2 - (left + right) / 2) * k, height / 2 + (place.y + place.h / 2 - (top + bottom) / 2) * k]));
  }

  function fruit(count, [width, height], across, [hole, gap, round] = [0.47, 0.032, 0.075]) {
    const far = across / 2;
    return ring(count, [width / 2, height / 2], [far * hole, far], far * gap, far * round, false).map((outline) => placed(outline));
  }

  function paperOf({ w, h, paper, points }) {
    const [kx, ky] = [1 + 2 * paper / w, 1 + (1 + FOOT) * paper / h];
    return points.map(([x, y]) => [x * kx - paper, y * ky - paper]);
  }
  // A print without its paper, as large as that was.
  function bared(place) {
    const { x, y, w, h, turn, paper } = place, [wide, high] = [w + 2 * paper, h + (1 + FOOT) * paper], angle = turn * Math.PI / 180, down = (FOOT - 1) / 2 * paper;
    return { ...place, x: x + (w - wide) / 2 - Math.sin(angle) * down, y: y + (h - high) / 2 + Math.cos(angle) * down, w: wide, h: high, paper: 0, points: paperOf(place).map(([px, py]) => [px + paper, py + paper]) };
  }
  function edgeOf(place) {
    const { x, y, w, h, turn } = place, angle = turn * Math.PI / 180, [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return paperOf(place).map(([px, py]) => [x + w / 2 + (px - w / 2) * cos - (py - h / 2) * sin, y + h / 2 + (px - w / 2) * sin + (py - h / 2) * cos]);
  }

  function resized(place, k, [cx, cy] = [place.x + place.w / 2, place.y + place.h / 2]) {
    const { w, h, paper, points } = place;
    return { ...place, x: cx - w * k / 2, y: cy - h * k / 2, w: w * k, h: h * k, paper: paper * k, points: points.map(([x, y]) => [x * k, y * k]) };
  }

  window.editorCollageShapes = { slices, prints, fruit, placed, paperOf, bared, edgeOf, resized };
})();
