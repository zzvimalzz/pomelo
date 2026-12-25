// SPDX-License-Identifier: AGPL-3.0-or-later
// What is on top of the picture: strokes, lines, shapes, text, emoji and other pictures. One function paints them, for the screen and the saved
// file alike. A mark is { kind, cx, cy, w, h, angle, size, colour }: its middle in pixels of the source, its box and its angle there in
// degrees, and the width of its line or the height of its letters. A stroke ('pen' or 'marker') adds points, [x, y] or
// [x, y, pressure] from its middle. A line ('line', 'arrow' or 'double') runs along its box from left to right and adds bend, how far its
// middle stands off it as a share of its length. The shapes of shapes.js add fill (a colour or null), strength (how solid the fill is),
// corner and flip. Lines and shapes add dash. 'text' adds text, font, bold, align and style; 'emoji' adds text, or art for one of Pomelo's own
// (pomelo-emoji.js). 'image' adds image, the key of its pixels in `images`, name, flipH and flipV. A classic script that adds window.editorMarks.
(() => {
  const FONTS = ['Segoe UI', 'Georgia', 'Bahnschrift', 'Consolas', 'Segoe Print', 'Impact'];
  const STROKES = ['pen', 'marker'], LINES = ['line', 'arrow', 'double'], LETTERS = ['text', 'emoji'];
  const { draw: drawPomelo } = window.editorPomelo;
  const { outline } = window.editorShapes;
  const MARKER_OPACITY = 0.4;
  // The sides of an arrow's head: their length in line widths, their longest share of the arrow, and their angle to it.
  const HEAD = { length: 4.2, share: 0.6, angle: 0.52 };
  // The steps a bent line is drawn in, and the dashes and gaps of a line in line widths. A dot is a dash of no length with round ends.
  const BEND_STEPS = 64;
  const DASHES = { solid: [], dashed: [2.6, 2.4], dotted: [0.001, 2] };
  // The room round the letters, across and down, in letter heights.
  const PAD = [0.3, 0.12];
  // The side of the box of an emoji, and how wide one of Pomelo's own is in it, in letter heights.
  const EMOJI_BOX = 1.2, ART = 1.1;
  const RTL = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
  // A tile this large is drawn at a time when the picture is saved, so a very large picture needs no second canvas of its own size.
  // It is painted with an edge round it that is not used: a curve cut off by the side of a canvas is drawn a little differently near the cut.
  const TILE = 2048, EDGE = 64;

  // The pixels of the pictures put on the picture, each an ImageBitmap. A mark holds only the key, because the history copies marks as JSON.
  const images = new Map();

  const isStroke = (mark) => STROKES.includes(mark.kind);
  const isLine = (mark) => LINES.includes(mark.kind);
  const isLetters = (mark) => LETTERS.includes(mark.kind);
  const fontOf = (mark) => `${mark.bold ? 700 : 400} ${mark.size}px "${mark.font}", "Segoe UI Emoji", sans-serif`;

  // Black or white, whichever is easier to read on or beside the colour.
  function inkOn(colour) {
    const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(colour.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#17171a' : '#ffffff';
  }

  let ruler = null;
  // The size of the letters: { ascent, line, w, h }, the box with the room round it.
  function measure(mark) {
    if (mark.kind === 'emoji') return { w: EMOJI_BOX * mark.size, h: EMOJI_BOX * mark.size };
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

  // The lines a mark is drawn along, as lists of points from its middle, for a stroke and a line: first the line itself, then its heads.
  function spines(mark) {
    if (isStroke(mark)) return [mark.points];
    const half = mark.w / 2, rise = 4 * mark.bend * mark.w, steps = mark.bend ? BEND_STEPS : 1;
    const shaft = Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps; return [t * mark.w - half, rise * t * (1 - t)]; });
    // dir: 1 for the head at the right end, -1 for the one at the left.
    const long = Math.min(HEAD.length * mark.size, HEAD.share * mark.w), head = (dir) => {
      const along = Math.atan2(-rise, dir * mark.w), side = (turn) => [dir * half - Math.cos(along + turn) * long, -Math.sin(along + turn) * long];
      return [side(HEAD.angle), [dir * half, 0], side(-HEAD.angle)];
    };
    return [shaft, ...(mark.kind === 'line' ? [] : [head(1)]), ...(mark.kind === 'double' ? [head(-1)] : [])];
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

  // What a mark is drawn with, as [line width, path, dash] for each part. A mark is never changed, only replaced, so this is made once.
  const shapes = new WeakMap();
  function shapeOf(mark) {
    if (shapes.has(mark)) return shapes.get(mark);
    let parts;
    if (isStroke(mark)) {
      const points = steady(mark.points), path = new Path2D();
      if (points[0].length === 3) parts = ribbon(points, mark.size);
      else { curve(path, points); parts = [[mark.size, path]]; }
    } else if (isLine(mark)) {
      parts = spines(mark).map((points, i) => {
        const path = new Path2D();
        points.forEach(([x, y], n) => (n ? path.lineTo(x, y) : path.moveTo(x, y)));
        return [mark.size, path, i ? 'solid' : mark.dash];
      });
    } else {
      // The line runs inside the box, so the box is its outer edge.
      const width = Math.min(mark.size, mark.w / 2, mark.h / 2), path = new Path2D();
      path.addPath(outline(mark.kind, mark.w - width, mark.h - width, mark.corner), new DOMMatrix([mark.flip ? -1 : 1, 0, 0, 1, 0, 0]));
      parts = [[width, path, mark.dash]];
    }
    shapes.set(mark, parts);
    return parts;
  }

  // The middle of what is seen of an emoji, from where it is written, in letter heights. The font keeps more room above an emoji than under it,
  // and the box it gives for one with a variation selector is not the one it is drawn in, so the pixels are read.
  const middles = new Map();
  function middleOf(text) {
    if (middles.has(text)) return middles.get(text);
    const size = 64, side = 3 * size, ctx = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true });
    ctx.font = `${size}px "Segoe UI Emoji"`;
    ctx.fillText(text, size, 2 * size);
    const { data } = ctx.getImageData(0, 0, side, side);
    let [left, top, right, bottom] = [side, side, 0, 0];
    for (let i = 0; i < side * side; i++) if (data[4 * i + 3] > 40) { const x = i % side, y = Math.floor(i / side); left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
    middles.set(text, [(left + right) / 2 / size - 1, (top + bottom) / 2 / size - 2]);
    return middles.get(text);
  }
  function paintEmoji(ctx, mark) {
    if (mark.art) { drawPomelo(ctx, mark.art, ART * mark.size); return; }
    ctx.font = `${mark.size}px "Segoe UI Emoji"`;
    ctx.fillStyle = mark.colour;
    const [x, y] = middleOf(mark.text);
    ctx.fillText(mark.text, -x * mark.size, -y * mark.size);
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

  function paintImage(ctx, mark) {
    const image = images.get(mark.image);
    if (!image) return;
    ctx.scale(mark.flipH ? -1 : 1, mark.flipV ? -1 : 1);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, -mark.w / 2, -mark.h / 2, mark.w, mark.h);
  }

  // Paints the marks in order. places: from the source to the shown picture (geometry.js). The shown picture's top-left corner is at (x, y)
  // on the canvas and one of its pixels is `zoom` wide there. Letters and other pictures are never mirrored, so they can be read in a flipped
  // picture.
  function paint(ctx, marks, places, { x, y, zoom }) {
    for (const mark of marks) {
      const [cx, cy] = places.toShown([mark.cx, mark.cy]);
      ctx.save();
      ctx.translate(x + cx * zoom, y + cy * zoom);
      ctx.scale(zoom, zoom);
      ctx.rotate(places.angleToShown(mark.angle) * Math.PI / 180);
      ctx.lineCap = ctx.lineJoin = 'round';
      if (mark.kind === 'image') paintImage(ctx, mark);
      else if (mark.kind === 'emoji') paintEmoji(ctx, mark);
      else if (isLetters(mark)) paintLetters(ctx, mark);
      else {
        ctx.scale(...places.mirror);
        if (mark.kind === 'marker') ctx.globalAlpha = MARKER_OPACITY;
        ctx.strokeStyle = mark.colour;
        // The corners of a rectangle are square when they are not rounded; the points of other shapes would stand out of their box.
        if (mark.kind === 'rect' && mark.corner === 'sharp') ctx.lineJoin = 'miter';
        for (const [width, path, dash = 'solid'] of shapeOf(mark)) {
          if (mark.fill) {
            ctx.globalAlpha = mark.strength / 100;
            ctx.fillStyle = mark.fill;
            ctx.fill(path);
            ctx.globalAlpha = 1;
          }
          ctx.lineWidth = width;
          ctx.setLineDash(DASHES[dash].map((v) => v * width));
          ctx.stroke(path);
        }
      }
      ctx.restore();
    }
  }

  // The points a line and its heads are drawn through, in the shown picture.
  function pointsOf(mark, places) {
    const [cx, cy] = places.toShown([mark.cx, mark.cy]), turn = places.angleToShown(mark.angle) * Math.PI / 180;
    const cos = Math.cos(turn), sin = Math.sin(turn), [flipX, flipY] = places.mirror;
    return spines(mark).flat().map(([x, y]) => [cx + flipX * x * cos - flipY * y * sin, cy + flipX * x * sin + flipY * y * cos]);
  }

  // The highest and the lowest point of a line as it is drawn, with its thickness.
  function peaks(mark, places) {
    const points = pointsOf(mark, places).sort((a, b) => a[1] - b[1]), [high, low] = [points[0], points.at(-1)];
    return [[high[0], high[1] - mark.size / 2], [low[0], low[1] + mark.size / 2]];
  }

  // The level box of the shown picture that holds all of a mark, as [left, top, right, bottom].
  function bounds(mark, places) {
    if (isLine(mark)) {
      const points = pointsOf(mark, places), xs = points.map(([x]) => x), ys = points.map(([, y]) => y), half = mark.size / 2;
      return [Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half];
    }
    const [cx, cy] = places.toShown([mark.cx, mark.cy]), turn = places.angleToShown(mark.angle) * Math.PI / 180;
    const w = mark.w / 2, h = mark.h / 2, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
    return [cx - cos * w - sin * h, cy - sin * w - cos * h, cx + cos * w + sin * h, cy + sin * w + cos * h];
  }

  function toSegment(x, y, [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay, along = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - along * dx, y - ay - along * dy);
  }
  let tester = null;
  // Whether the mark is at a point of the shown picture, or less than `slack` pixels from it. An outline is only where its line is.
  function covers(mark, places, [px, py], slack = 0) {
    const [cx, cy] = places.toShown([mark.cx, mark.cy]), turn = places.angleToShown(mark.angle) * Math.PI / 180;
    const cos = Math.cos(turn), sin = Math.sin(turn), whole = isLetters(mark) || mark.kind === 'image', flip = whole ? [1, 1] : places.mirror;
    const x = flip[0] * ((px - cx) * cos + (py - cy) * sin), y = flip[1] * ((py - cy) * cos - (px - cx) * sin);
    if (isStroke(mark) || isLine(mark)) return spines(mark).some((points) => points.some((point, i) => toSegment(x, y, points[Math.max(0, i - 1)], point) <= mark.size / 2 + slack));
    if (whole) return Math.abs(x) <= mark.w / 2 + slack && Math.abs(y) <= mark.h / 2 + slack;
    const [[width, path]] = shapeOf(mark);
    tester ??= new OffscreenCanvas(1, 1).getContext('2d');
    tester.lineWidth = width + 2 * slack;
    return tester.isPointInStroke(path, x, y) || (!!mark.fill && tester.isPointInPath(path, x, y));
  }

  const follow = (path, points) => points.forEach((point, i) => (i ? path.lineTo(...point) : path.moveTo(...point)));

  // The marks over the pixels of the picture to save, which are changed: { width, height, rgba } with the top row first. area: where the shown picture is in them,
  // { x, y, w, h }, and its outline when that is not a rectangle.
  function burnIn({ width, height, rgba }, marks, places, area = { x: 0, y: 0, w: width, h: height, outline: null }) {
    if (!marks.length) return;
    const boxes = marks.map((mark) => bounds(mark, places));
    const side = (n, pick, low, high) => Math.min(high, Math.max(low, pick(...boxes.map((box) => box[n]))));
    const from = [Math.max(0, -area.x), Math.max(0, -area.y)], to = [Math.min(area.w, width - area.x), Math.min(area.h, height - area.y)];
    const left = Math.floor(side(0, Math.min, from[0], to[0])), top = Math.floor(side(1, Math.min, from[1], to[1]));
    const right = Math.ceil(side(2, Math.max, from[0], to[0])), bottom = Math.ceil(side(3, Math.max, from[1], to[1]));
    const canvas = new OffscreenCanvas(TILE + 2 * EDGE, TILE + 2 * EDGE), ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (let y = top; y < bottom; y += TILE) for (let x = left; x < right; x += TILE) {
      const w = Math.min(TILE, right - x), h = Math.min(TILE, bottom - y);
      const here = marks.filter((mark, i) => boxes[i][0] < x + w && boxes[i][2] > x && boxes[i][1] < y + h && boxes[i][3] > y);
      if (!here.length) continue;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      if (area.outline) {
        ctx.beginPath();
        follow(ctx, area.outline.map(([px, py]) => [px + EDGE - x, py + EDGE - y]));
        ctx.clip();
      }
      paint(ctx, here, places, { x: EDGE - x, y: EDGE - y, zoom: 1 });
      ctx.restore();
      const { data } = ctx.getImageData(EDGE, EDGE, w, h);
      for (let row = 0; row < h; row++) for (let from = row * w * 4, to = ((area.y + y + row) * width + area.x + x) * 4, end = from + w * 4; from < end; from += 4, to += 4) {
        const alpha = data[from + 3];
        if (!alpha) continue;
        const under = rgba[to + 3] * (255 - alpha) / 255, whole = alpha + under;
        for (let c = 0; c < 3; c++) rgba[to + c] = Math.round((data[from + c] * alpha + rgba[to + c] * under) / whole);
        rgba[to + 3] = Math.round(whole);
      }
    }
  }

  // Shows the marks on a canvas laid over the picture's own. In the crop view (`veil` above 0) those outside the frame are darkened with the
  // picture there. frame: the shown picture on the canvas, { x, y, w, h, zoom }. outline: the points on it that the marks end at, those of the whole
  // source in the crop view, or null for the frame. page: the part of the canvas that the marks end at too, or null.
  function show(canvas, size, marks, places, frame, veil, outline, page) {
    if (!marks.length) { canvas.width = canvas.height = 0; return; }
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
    const ctx = canvas.getContext('2d'), { x, y, w, h } = frame;
    ctx.clearRect(0, 0, ...size);
    ctx.save();
    ctx.beginPath();
    if (outline) follow(ctx, outline);
    else ctx.rect(x, y, w, h);
    ctx.clip();
    if (page) {
      ctx.beginPath();
      ctx.rect(page.x, page.y, page.w, page.h);
      ctx.clip();
    }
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

  window.editorMarks = { FONTS, PAD, images, isStroke, isLine, isLetters, fontOf, inkOn, measure, paint, peaks, bounds, covers, burnIn, show };
})();
