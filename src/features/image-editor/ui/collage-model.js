// SPDX-License-Identifier: AGPL-3.0-or-later
// What follows from a collage without drawing it: its layouts, its size, where each picture is on the page and which part of it is seen, and the lines between
// them. A collage is { cells, layout, boxes, page, gap, corners, colour, pattern, frame, width, tint, long, due }, a part of the edit; layout is the number of a grid, whose boxes
// it has, or one of KINDS. frame and pattern are names of collage-frames.js and collage-patterns.js, and ownFrame and ownPage the pictures of the user's for those.
(() => {
  const { traced } = window.editorBackdropModel;
  const { slices, prints, bared } = window.editorCollageShapes;
  // The longer side in pixels: no more than this, and no less.
  const LONGEST = 6000, SHORTEST = 1500;
  const PAGES = { '1:1': 1, '4:5': 4 / 5, '3:2': 3 / 2, '16:9': 16 / 9, '9:16': 9 / 16 };
  // The gap and the width of a frame are in thousandths of the longer side, the corners as in backdrop-model.js.
  const RANGES = { gap: [0, 40], corners: [0, 100], width: [4, 30] };
  const LEAST = 2, CLOSEST = 5;
  // The narrowest a picture can be made by dragging a line, as a share of the page.
  const NARROWEST = 0.1;
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // A box is [left, top, right, bottom] in shares of the page. Boxes that meet have the same number there, which linesOf goes by.
  const rows = (...counts) => counts.flatMap((n, y) => Array.from({ length: n }, (_, x) => [x / n, y / counts.length, (x + 1) / n, (y + 1) / counts.length]));
  const inside = ([left, top, right, bottom], boxes) => boxes.map((box) => box.map((v, i) => (i % 2 ? top * (1 - v) + bottom * v : left * (1 - v) + right * v)));
  const THIRD = 1 / 3, TWO = 2 / 3;
  const LAYOUTS = {
    2: [rows(2), rows(1, 1), [[0, 0, 0.64, 1], [0.64, 0, 1, 1]]],
    3: [[[0, 0, 0.62, 1], ...inside([0.62, 0, 1, 1], rows(1, 1))], [[0, 0, 1, 0.6], ...inside([0, 0.6, 1, 1], rows(2))], rows(3)],
    4: [[[0, 0, 0.6, 0.6], [0.6, 0, 1, 0.6], [0, 0.6, 0.4, 1], [0.4, 0.6, 1, 1]], rows(2, 2), [[0, 0, 0.64, 1], ...inside([0.64, 0, 1, 1], rows(1, 1, 1))]],
    5: [[...inside([0, 0, 1, 0.6], rows(2)), ...inside([0, 0.6, 1, 1], rows(3))], [[0, 0, 0.5, 1], ...inside([0.5, 0, 1, 1], rows(2, 2))]],
    6: [rows(3, 3), [[0, 0, TWO, TWO], [TWO, 0, 1, THIRD], [TWO, THIRD, 1, TWO], ...inside([0, TWO, 1, 1], rows(3))]],
    7: [rows(3, 4), rows(2, 3, 2)],
    8: [rows(4, 4), rows(3, 2, 3)],
    9: [rows(3, 3, 3), rows(4, 5)],
  };
  const KINDS = { slices, prints, ...window.editorCollageLayouts };
  const MOST = Math.max(...Object.keys(LAYOUTS));
  const roomFor = (count) => Math.max(LEAST, count);

  // x, y: which part of the picture is seen, from 0 (its left or top) to 1. zoom: 1 is as large as it takes to fill the box.
  const cell = (id) => ({ id, x: 0.5, y: 0.5, zoom: 1 });
  const laidOut = (collage, layout, count = collage.cells.length) => ({ ...collage, layout, boxes: KINDS[layout] ? null : LAYOUTS[roomFor(count)][layout] });
  const withRoom = (collage, count) => (!collage.boxes || collage.boxes.length === roomFor(count) ? collage : laidOut(collage, 0, count));
  const withCells = (collage, cells) => ({ ...withRoom(collage, cells.length), cells });

  // pictures: [{ id, width, height }]. Small ones make a small collage, for a larger one would only be blurred.
  const longOf = (pictures) => clamp(Math.max(0, ...pictures.flatMap(({ width, height }) => [width, height])) * Math.ceil(Math.sqrt(roomFor(pictures.length))), SHORTEST, LONGEST);
  // due: how many are still being read, when none is there yet. Their places are shown meanwhile.
  function start(pictures, due = 0) {
    return laidOut({ ...(due && { due }), cells: pictures.map(({ id }) => cell(id)), page: '3:2', gap: 14, corners: 18, colour: '#ffffff', pattern: 'plain', frame: 'none', width: 14, tint: '#ffffff', long: longOf(pictures) }, 0, pictures.length || due);
  }

  const hasPage = ({ cells, due }) => cells.length > 0 || !!due;
  function sizeOf({ cells, due, page, long }) {
    const ratio = hasPage({ cells, due }) ? PAGES[page] : 1;
    return ratio > 1 ? [long, Math.round(long / ratio)] : [Math.round(long * ratio), long];
  }

  // Where each picture is on a page of this size; those of a grid in whole pixels.
  function placesOf(collage, [width, height], count = collage.cells.length) {
    const { boxes, layout, gap, corners } = withRoom(collage, count), between = gap / 1000 * Math.max(width, height);
    if (!boxes) {
      const places = KINDS[layout](roomFor(count), [width, height], collage);
      return ['none', 'lifted'].includes(collage.frame) ? places : places.map((place) => (place.paper ? bared(place) : place));
    }
    return boxes.map(([left, top, right, bottom]) => {
      const x = Math.round(between + left * (width - between)), y = Math.round(between + top * (height - between));
      const w = Math.round(right * (width - between)) - x, h = Math.round(bottom * (height - between)) - y;
      return { x, y, w, h, turn: 0, shade: 0, paper: 0, points: traced(corners, w, h) };
    });
  }

  // The part of a picture that is seen in a box of w by h, in the picture's pixels. k: pixels of the box for each of them.
  function seenIn({ x, y, zoom }, { w, h }, picture) {
    const k = Math.max(w / picture.width, h / picture.height) * zoom, seen = [w / k, h / k];
    return { x: (picture.width - seen[0]) * x, y: (picture.height - seen[1]) * y, w: seen[0], h: seen[1], k };
  }
  // The same cell with the part that begins at (x, y) in sight, or as near to it as the picture goes.
  function showing(cell, rect, picture, x, y) {
    const seen = seenIn(cell, rect, picture), share = (from, room, was) => (room > 1e-6 ? clamp(from / room, 0, 1) : was);
    return { ...cell, x: share(x, picture.width - seen.w, cell.x), y: share(y, picture.height - seen.h, cell.y) };
  }
  // The picture moved in its box by (dx, dy) pixels of the page.
  function moved(cell, rect, picture, dx, dy) {
    const seen = seenIn(cell, rect, picture);
    return showing(cell, rect, picture, seen.x - dx / seen.k, seen.y - dy / seen.k);
  }
  // The picture `by` times as large, with what is at (u, v), shares of the box, held there.
  function zoomed(cell, rect, picture, by, u = 0.5, v = 0.5) {
    const was = seenIn(cell, rect, picture), next = { ...cell, zoom: clamp(cell.zoom * by, 1, CLOSEST) }, is = seenIn(next, rect, picture);
    return showing(next, rect, picture, was.x + u * (was.w - is.w), was.y + v * (was.h - is.h));
  }

  const swapped = (cells, a, b) => cells.map((was, i) => (i === a ? cells[b] : i === b ? cells[a] : was));

  // The lines that can be dragged, as { axis, at, from, to, before, after, low, high }: axis 0 for an upright one, whose place is `at` and which runs from `from` to
  // `to`; before and after are the boxes that end and begin there, which move together; low and high are how far it goes.
  function linesOf(boxes) {
    return !boxes ? [] : [0, 1].flatMap((axis) => {
      let lines = [];
      boxes.forEach((box, i) => {
        for (const [at, side] of [[box[axis], 'after'], [box[axis + 2], 'before']]) {
          if (at === 0 || at === 1) continue;
          let line = { axis, at, from: box[1 - axis], to: box[3 - axis], before: [], after: [] };
          line[side].push(i);
          const meets = (other) => other.at === at && other.from <= line.to && line.from <= other.to;
          const [joined, apart] = [lines.filter(meets), lines.filter((other) => !meets(other))];
          for (const other of joined) line = { ...line, from: Math.min(line.from, other.from), to: Math.max(line.to, other.to), before: [...line.before, ...other.before], after: [...line.after, ...other.after] };
          lines = [...apart, line];
        }
      });
      return lines.map((line) => ({ ...line, low: Math.max(...line.before.map((i) => boxes[i][axis])) + NARROWEST, high: Math.min(...line.after.map((i) => boxes[i][axis + 2])) - NARROWEST }));
    });
  }
  function pulled(boxes, { axis, before, after, low, high }, to) {
    const at = clamp(to, low, high);
    return boxes.map((box, i) => box.map((v, side) => ((side === axis + 2 && before.includes(i)) || (side === axis && after.includes(i)) ? at : v)));
  }

  // Marks and redactions on a page whose sides become kx and ky times as long: each keeps its size, and its middle its place on the page.
  function carried(items, kx, ky) {
    return items.map((item) => {
      if (!item.points || Number.isFinite(item.cx)) return { ...item, cx: item.cx * kx, cy: item.cy * ky };
      const [cx, cy] = [0, 1].map((n) => { const all = item.points.map((point) => point[n]); return (Math.min(...all) + Math.max(...all)) / 2; });
      return { ...item, points: item.points.map(([x, y, ...pen]) => [x + cx * (kx - 1), y + cy * (ky - 1), ...pen]) };
    });
  }

  // The edit with another collage. What was cut out was cut from the picture as it was, and on a page of another shape the marks and redactions go along.
  function arranged(edit, collage) {
    const [was, is] = [sizeOf(edit.collage), sizeOf(collage)], [kx, ky] = is.map((side, i) => side / was[i]);
    const carry = (items) => (kx === 1 && ky === 1 ? items : carried(items, kx, ky));
    return { ...edit, collage, cutout: null, redact: carry(edit.redact), marks: carry(edit.marks) };
  }

  window.editorCollageModel = { PAGES, RANGES, LAYOUTS, KINDS, LEAST, MOST, cell, laidOut, withCells, longOf, start, hasPage, sizeOf, placesOf, seenIn, moved, zoomed, swapped, linesOf, pulled, arranged };
})();
