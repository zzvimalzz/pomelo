// SPDX-License-Identifier: AGPL-3.0-or-later
// What is drawn on top of the picture: strokes, lines, shapes, text and emoji. One function paints them, for the screen and for the saved
// file alike. A mark is { kind, cx, cy, w, h, angle, size, colour }: its middle in pixels of the source, its box and its angle there in
// degrees, and the width of its line or the height of its letters. A stroke ('pen' or 'marker') adds points, [x, y] or
// [x, y, pressure] from its middle; a line or an arrow runs along its box from left to right; 'rect' and 'ellipse' add filled; 'text' adds
// text, font, bold, align and style; 'emoji' adds text. A classic script that adds window.editorMarks.
(() => {
  const FONTS = ['Segoe UI', 'Georgia', 'Bahnschrift', 'Consolas', 'Segoe Print', 'Impact'];
  const STROKES = ['pen', 'marker'], LINES = ['line', 'arrow'], LETTERS = ['text', 'emoji'];
  const MARKER_OPACITY = 0.4;
  // The sides of an arrow's head: their length in line widths, their longest share of the arrow, and their angle to it.
  const HEAD = { length: 4.2, share: 0.6, angle: 0.52 };
  // The room round the letters, across and down, in letter heights.
  const PAD = [0.3, 0.12];
  const RTL = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
  // A tile this large is drawn at a time when the picture is saved, so a very large picture needs no second canvas of its own size.
  // It is painted with an edge round it that is not used: a curve cut off by the side of a canvas is drawn a little differently near the cut.
  const TILE = 2048, EDGE = 64;

  const isStroke = (mark) => STROKES.includes(mark.kind);
  const isLine = (mark) => LINES.includes(mark.kind);
  const isLetters = (mark) => LETTERS.includes(mark.kind);
  const fontOf = (mark) => (mark.kind === 'emoji' ? `${mark.size}px "Segoe UI Emoji"` : `${mark.bold ? 700 : 400} ${mark.size}px "${mark.font}", "Segoe UI Emoji", sans-serif`);

  // Black or white, whichever is easier to read on or beside the colour.
  function inkOn(colour) {
    const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(colour.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#17171a' : '#ffffff';
  }

  let ruler = null;
  // The size of the letters: { ascent, line, w, h }, the box with the room round it.
  function measure(mark) {
    ruler ??= new OffscreenCanvas(1, 1).getContext('2d');
    ruler.font = fontOf(mark);
    ruler.textRendering = 'geometricPrecision';
    const rows = mark.text.split('\n'), { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ruler.measureText('x');
    const [across, down] = PAD.map((share) => share * mark.size);
    return { ascent, line: ascent + descent, w: Math.max(...rows.map((row) => ruler.measureText(row).width)) + 2 * across, h: rows.length * (ascent + descent) + 2 * down };
  }

  // How wide a stroke is where the pen pressed that hard, in steps too small to see.
  const pressed = (size, pressure) => size * Math.round(60 * (0.2 + 0.8 * Math.sqrt(pressure))) / 60;
  // The points of a stroke with the shake of the hand taken out: each is moved towards its neighbours, the ends stay.
  const steady = (points) => points.map((point, i) => (i === 0 || i === points.length - 1 ? point : point.map((v, n) => (points[i - 1][n] + 2 * v + points[i + 1][n]) / 4)));

  // The lines a mark is drawn along, as lists of points from its middle, for a stroke, a line and an arrow.
  function spines(mark) {
    if (isStroke(mark)) return [mark.points];
    const half = mark.w / 2, shaft = [[-half, 0], [half, 0]];
    if (mark.kind === 'line') return [shaft];
    const long = Math.min(HEAD.length * mark.size, HEAD.share * mark.w), x = half - Math.cos(HEAD.angle) * long, y = Math.sin(HEAD.angle) * long;
    return [shaft, [[x, -y], [half, 0], [x, y]]];
  }

  // A line through the middles of the points, each point pulling it into a curve.
  function curve(path, points) {
    path.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i++) path.quadraticCurveTo(points[i][0], points[i][1], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
    // A dot is a line of no length, which the canvas leaves out.
    path.lineTo(points.at(-1)[0] + (points.length === 1 ? 0.01 : 0), points.at(-1)[1]);
  }
  // A stroke that is wider where the pen pressed harder, as [width, path] for each part of one width. One path for the whole of it, wide and
  // narrow, took 100 ms to fill at 3000 points; this takes 4.
  function ribbon(points, size) {
    const parts = [];
    points.forEach(([x, y, pressure], i) => {
      const [px, py] = points[Math.max(0, i - 1)], width = pressed(size, pressure);
      if (parts.at(-1)?.[0] !== width) {
        parts.push([width, new Path2D()]);
        parts.at(-1)[1].moveTo(px, py);
      }
      parts.at(-1)[1].lineTo(x + (i ? 0 : 0.01), y);
    });
    return parts;
  }

  // What a mark is drawn with, as [line width, path] for each part. A mark is never changed, only replaced, so this is made once.
  const shapes = new WeakMap();
  function shapeOf(mark) {
    if (shapes.has(mark)) return shapes.get(mark);
    const path = new Path2D();
    let parts = [[mark.size, path]];
    if (isStroke(mark)) {
      const points = steady(mark.points);
      if (points[0].length === 3) parts = ribbon(points, mark.size);
      else curve(path, points);
    } else if (isLine(mark)) {
      for (const points of spines(mark)) points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    } else {
      // The line of an outline runs inside the box, so the box is its outer edge.
      const width = Math.min(mark.size, mark.w, mark.h), inset = mark.filled ? 0 : width / 2, w = mark.w - 2 * inset, h = mark.h - 2 * inset;
      if (mark.kind === 'rect') path.roundRect(-w / 2, -h / 2, w, h, Math.min(1.5 * mark.size, w / 2, h / 2));
      else path.ellipse(0, 0, w / 2, h / 2, 0, 0, 2 * Math.PI);
      parts = [[width, path]];
    }
    shapes.set(mark, parts);
    return parts;
  }

  function paintLetters(ctx, mark) {
    const { ascent, line, w, h } = measure(mark), [across, down] = PAD.map((share) => share * mark.size);
    ctx.font = fontOf(mark);
    ctx.textRendering = 'geometricPrecision';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = mark.align ?? 'left';
    ctx.fillStyle = mark.colour;
    if (mark.style === 'label') {
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, 0.32 * mark.size);
      ctx.fill();
      ctx.fillStyle = inkOn(mark.colour);
    }
    const x = { left: across - w / 2, center: 0, right: w / 2 - across }[ctx.textAlign];
    mark.text.split('\n').forEach((row, i) => {
      const y = i * line + ascent + down - h / 2;
      ctx.direction = RTL.test(row) ? 'rtl' : 'ltr';
      if (mark.style === 'outline') {
        ctx.strokeStyle = inkOn(mark.colour);
        ctx.lineWidth = 0.16 * mark.size;
        ctx.strokeText(row, x, y);
      }
      ctx.fillText(row, x, y);
    });
  }

  // Paints the marks in order. places: from the source to the shown picture (geometry.js). The shown picture's top-left corner is at (x, y)
  // on the canvas and one of its pixels is `zoom` wide there. Letters are never mirrored, so they can be read in a flipped picture.
  function paint(ctx, marks, places, { x, y, zoom }) {
    for (const mark of marks) {
      const [cx, cy] = places.toShown([mark.cx, mark.cy]);
      ctx.save();
      ctx.translate(x + cx * zoom, y + cy * zoom);
      ctx.scale(zoom, zoom);
      ctx.rotate(places.angleToShown(mark.angle) * Math.PI / 180);
      ctx.lineCap = ctx.lineJoin = 'round';
      if (isLetters(mark)) paintLetters(ctx, mark);
      else {
        ctx.scale(...places.mirror);
        if (mark.kind === 'marker') ctx.globalAlpha = MARKER_OPACITY;
        ctx.fillStyle = ctx.strokeStyle = mark.colour;
        for (const [width, path] of shapeOf(mark)) {
          ctx.lineWidth = width;
          if (mark.filled) ctx.fill(path);
          else ctx.stroke(path);
        }
      }
      ctx.restore();
    }
  }

  // The level box of the shown picture that holds all of a mark, as [left, top, right, bottom].
  function bounds(mark, places) {
    const [cx, cy] = places.toShown([mark.cx, mark.cy]), turn = places.angleToShown(mark.angle) * Math.PI / 180;
    const more = isLine(mark) ? mark.size * (mark.kind === 'arrow' ? HEAD.length : 1) : 0;
    const w = (mark.w + more) / 2, h = (mark.h + more) / 2, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
    return [cx - cos * w - sin * h, cy - sin * w - cos * h, cx + cos * w + sin * h, cy + sin * w + cos * h];
  }

  function toSegment(x, y, [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay, along = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - along * dx, y - ay - along * dy);
  }
  // Whether the mark is at a point of the shown picture, or less than `slack` pixels from it. An outline is only where its line is.
  function covers(mark, places, [px, py], slack = 0) {
    const [cx, cy] = places.toShown([mark.cx, mark.cy]), turn = places.angleToShown(mark.angle) * Math.PI / 180;
    const cos = Math.cos(turn), sin = Math.sin(turn), flip = isLetters(mark) ? [1, 1] : places.mirror;
    const x = flip[0] * ((px - cx) * cos + (py - cy) * sin), y = flip[1] * ((py - cy) * cos - (px - cx) * sin);
    if (isStroke(mark) || isLine(mark)) return spines(mark).some((points) => points.some((point, i) => toSegment(x, y, points[Math.max(0, i - 1)], point) <= mark.size / 2 + slack));
    const within = (grow) => {
      const w = mark.w / 2 + grow, h = mark.h / 2 + grow;
      if (w <= 0 || h <= 0) return false;
      return mark.kind === 'ellipse' ? (x / w) ** 2 + (y / h) ** 2 <= 1 : Math.abs(x) <= w && Math.abs(y) <= h;
    };
    return within(slack) && (isLetters(mark) || mark.filled || !within(-mark.size - slack));
  }

  // The marks over the pixels of the picture to save, which are changed: { width, height, rgba } with the top row first.
  function burnIn({ width, height, rgba }, marks, places) {
    if (!marks.length) return;
    const boxes = marks.map((mark) => bounds(mark, places));
    const side = (n, pick, low, high) => Math.min(high, Math.max(low, pick(...boxes.map((box) => box[n]))));
    const left = Math.floor(side(0, Math.min, 0, width)), top = Math.floor(side(1, Math.min, 0, height));
    const right = Math.ceil(side(2, Math.max, 0, width)), bottom = Math.ceil(side(3, Math.max, 0, height));
    const canvas = new OffscreenCanvas(TILE + 2 * EDGE, TILE + 2 * EDGE), ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (let y = top; y < bottom; y += TILE) for (let x = left; x < right; x += TILE) {
      const w = Math.min(TILE, right - x), h = Math.min(TILE, bottom - y);
      const here = marks.filter((mark, i) => boxes[i][0] < x + w && boxes[i][2] > x && boxes[i][1] < y + h && boxes[i][3] > y);
      if (!here.length) continue;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      paint(ctx, here, places, { x: EDGE - x, y: EDGE - y, zoom: 1 });
      const { data } = ctx.getImageData(EDGE, EDGE, w, h);
      for (let row = 0; row < h; row++) for (let from = row * w * 4, to = ((y + row) * width + x) * 4, end = from + w * 4; from < end; from += 4, to += 4) {
        const alpha = data[from + 3];
        if (!alpha) continue;
        const under = rgba[to + 3] * (255 - alpha) / 255, whole = alpha + under;
        for (let c = 0; c < 3; c++) rgba[to + c] = Math.round((data[from + c] * alpha + rgba[to + c] * under) / whole);
        rgba[to + 3] = Math.round(whole);
      }
    }
  }

  // Shows the marks on a canvas laid over the picture's own. In the crop view (`veil` above 0) those outside the frame are darkened with the
  // picture there. frame: the shown picture on the canvas, { x, y, w, h, zoom }. outline: the corners of the whole source on it.
  function show(canvas, size, marks, places, frame, veil, outline) {
    if (!marks.length) { canvas.width = canvas.height = 0; return; }
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
    const ctx = canvas.getContext('2d'), { x, y, w, h } = frame;
    ctx.clearRect(0, 0, ...size);
    ctx.save();
    ctx.beginPath();
    if (veil) outline.forEach((point, i) => (i ? ctx.lineTo(...point) : ctx.moveTo(...point)));
    else ctx.rect(x, y, w, h);
    ctx.clip();
    paint(ctx, marks, places, frame);
    if (veil) {
      const around = new Path2D();
      around.rect(0, 0, ...size);
      around.rect(x, y, w, h);
      for (const [mode, alpha] of [['source-atop', 0.55 * veil], ['destination-out', 1 - veil]]) {
        ctx.globalCompositeOperation = mode;
        ctx.globalAlpha = alpha;
        ctx.fill(around, 'evenodd');
      }
    }
    ctx.restore();
  }

  window.editorMarks = { FONTS, PAD, isStroke, isLine, isLetters, fontOf, inkOn, measure, paint, bounds, covers, burnIn, show };
})();
