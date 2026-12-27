// SPDX-License-Identifier: AGPL-3.0-or-later
// The frames of the pictures in a collage. Each is made from the outline of a place alone, so it fits every layout. A classic script that adds window.editorCollageFrames.
(() => {
  const { areaOf, lengthOf, boundsOf, inset, rounded, spaced, along, waved } = window.editorOutline;
  const TURN = Math.PI * 2;
  // The widest a frame gets, as a share of the area of its place over the length of its outline, which is never more than the room in it.
  const MOST = 0.72;
  // How far a shadow blurs and falls, as shares of the longer side of the page.
  const BLUR = 0.011, DROP = 0.004;
  const UNDER = '#8a8580', INK = '#1c1c1e';
  const GOLD = [[0, '#f8e3a1'], [0.25, '#c1902f'], [0.45, '#fff1bf'], [0.62, '#b07d22'], [0.82, '#f3d583'], [1, '#a87420']];

  const within = (points, d) => { const line = inset(points, d); return line.length > 2 ? line : points; };
  // The same uneven numbers from 0 to 1 every time, smooth from one to the next.
  function noise(seed, count) {
    let now = seed;
    const all = Array.from({ length: count }, () => { now = now * 16807 % 2147483647; return now / 2147483647; });
    return (i) => all[i] * 0.6 + all.at(i - 1) * 0.25 + all.at(i - 2) * 0.15;
  }
  function pathOf(points, path = new Path2D()) {
    points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
    return path;
  }
  function torn(points, b, seed, deep) {
    const fine = spaced(points, b * 0.32), at = noise(seed, fine.length);
    return waved(fine, (i) => at(i) * b * deep);
  }

  function stamped(points, b) {
    const beads = spaced(rounded(points, b * 0.6), b * 1.15), r = b * 0.38;
    return beads.flatMap(([x, y], i) => {
      const [ux, uy] = along(beads, i);
      return Array.from({ length: 9 }, (_, k) => { const [cos, sin] = [Math.cos(k / 16 * TURN) * r, Math.sin(k / 16 * TURN) * r]; return [x - ux * cos - uy * sin, y - uy * cos + ux * sin]; });
    });
  }
  function scalloped(points, b) {
    const line = within(points, b * 0.56), path = pathOf(line);
    for (const [x, y] of spaced(line, b * 0.98)) { path.moveTo(x + b * 0.52, y); path.arc(x, y, b * 0.52, 0, TURN); }
    return path;
  }
  function filmed(points, b) {
    const path = pathOf(points), beads = spaced(within(points, b * 0.62), b * 0.95), cut = [];
    beads.forEach(([x, y], i) => {
      if (cut.some(([u, v]) => Math.hypot(u - x, v - y) < b * 0.8)) return;
      const hole = new Path2D(), [ux, uy] = along(beads, i);
      hole.roundRect(-b * 0.24, -b * 0.3, b * 0.48, b * 0.6, b * 0.12);
      path.addPath(hole, new DOMMatrix([ux, uy, -uy, ux, x, y]));
      cut.push([x, y]);
    });
    return path;
  }
  function scribbled(points, b, seed) {
    const fine = spaced(rounded(within(points, b * 0.45), b), b * 0.4), at = noise(seed, 2), turns = Math.max(3, Math.round(fine.length / 16));
    return waved(fine, (i) => { const t = i / fine.length * TURN; return b * (0.26 * Math.sin(t * turns + at(0) * 6) + 0.14 * Math.sin(t * (2 * turns + 1) + at(1) * 6)); });
  }

  const line = (d, width, colour) => (points, b) => ({ path: pathOf(within(points, b * d)), width: b * width, colour });
  function stitches(points, b) {
    const seam = within(points, b * 0.56), { length } = spaced(seam, b * 0.97), long = lengthOf(seam) / length;
    return { path: pathOf(seam), width: b * 0.14, colour: '#fff', dash: [long * 0.57, long * 0.43] };
  }
  // The middle of the longest straight line along the top of an outline, or of all of its top when that is round.
  function topOf(points, b) {
    const { y } = boundsOf(points), high = ([, v]) => v < y + b * 0.8, near = points.filter(high);
    const lines = points.map((from, i) => [from, points[(i + 1) % points.length]]).filter((ends) => ends.every(high)), long = ([from, to]) => Math.abs(to[0] - from[0]);
    const best = lines.sort((one, other) => long(other) - long(one))[0], over = best && long(best) > b * 3 ? best : near;
    return [over.reduce((sum, point) => sum + point[0], 0) / over.length, y];
  }
  function tape(ctx, points, b) {
    const [x, y] = topOf(points, b);
    ctx.translate(x, y + b * 0.35);
    ctx.rotate(-0.06);
    ctx.globalAlpha *= 0.86;
    ctx.fillStyle = '#f7a8b8';
    ctx.fillRect(-b * 2.6, -b * 0.75, b * 5.2, b * 1.5);
    ctx.fillStyle = 'rgba(255, 255, 255, .45)';
    for (let i = -2; i <= 2; i++) ctx.fillRect(i * b - b * 0.16, -b * 0.75, b * 0.32, b * 1.5);
  }

  // edge: how wide it is round the picture, in widths. sheet: the outline of what lies under the picture, when that is not the place itself. window: the outline the picture
  // is seen through, when that is not an even line. lines: drawn over both. over: drawn last, and may leave the place. colour: its own, or the user's when it has none.
  const FRAMES = {
    lifted: { edge: 0, colour: UNDER },
    edge: { edge: 1 },
    torn: { edge: 1, sheet: (points, b) => pathOf(torn(points, b, 5, 0.5)), window: (points, b) => torn(within(points, b * 0.9), b, 9, 0.4) },
    stamp: { edge: 1.1, sheet: (points, b) => pathOf(stamped(points, b)) },
    scallop: { edge: 1.3, sheet: scalloped },
    film: { edge: 1.3, colour: '#17171a', sheet: filmed },
    tape: { edge: 0.55, over: tape },
    stitch: { edge: 1.15, colour: '#bf2f4f', lines: [stitches] },
    doodle: { edge: 0, flat: true, lines: [3, 8].map((seed) => (points, b) => ({ path: pathOf(scribbled(points, b, seed)), width: b * 0.15, colour: INK })) },
    gold: { edge: 1, colour: GOLD, lines: [line(0.95, 0.09, 'rgba(70, 40, 0, .55)'), line(0.3, 0.09, 'rgba(255, 255, 255, .6)'), line(0.42, 0.09, 'rgba(90, 55, 0, .35)')] },
  };
  const NAMES = ['none', ...Object.keys(FRAMES), 'own'];
  const tinted = (frame) => !!FRAMES[frame] && !FRAMES[frame].colour && !FRAMES[frame].flat;
  const wide = (frame) => !!FRAMES[frame] && frame !== 'lifted';

  const made = new WeakMap();
  function cutOf(frame, points, b) {
    const key = `${frame} ${b.toFixed(2)}`, had = made.get(points);
    if (had?.key === key) return had;
    const { edge, sheet, window: seen, lines = [] } = FRAMES[frame], cut = { key, sheet: sheet?.(points, b) ?? pathOf(points), window: pathOf(seen?.(points, b) ?? within(points, b * edge)), lines: lines.map((of) => of(points, b)) };
    made.set(points, cut);
    return cut;
  }

  function inkOf(ctx, colour, { w, h }) {
    if (typeof colour === 'string') return colour;
    const ink = ctx.createLinearGradient(0, 0, w, h);
    for (const stop of colour) ink.addColorStop(...stop);
    return ink;
  }

  // Draws a place with its frame, or with the shadow it has without one, where the canvas begins at its corner. show(): draws the picture over all of it. look: { frame, width, tint }, as
  // in the collage; `own`, the user's frame; and `long`, the longer side of the page.
  function draw(ctx, place, show, { frame, width, tint, own, long }) {
    const { w, h, points, shade } = place, kind = FRAMES[frame] ?? { edge: 0, colour: UNDER, flat: true }, b = Math.min(width / 1000 * long, MOST * areaOf(points) / lengthOf(points));
    const cut = FRAMES[frame] ? cutOf(frame, points, b) : { sheet: pathOf(points), lines: [] }, dark = kind.flat ? shade : 1;
    if (dark > 0 || kind.edge) {
      // The shadow is not scaled with the canvas.
      const { a, b: skew } = ctx.getTransform(), k = long * Math.hypot(a, skew);
      ctx.save();
      if (dark > 0) Object.assign(ctx, { shadowColor: `rgba(30, 20, 10, ${0.34 * dark})`, shadowBlur: k * BLUR, shadowOffsetY: k * DROP });
      ctx.fillStyle = inkOf(ctx, kind.colour ?? tint, place);
      ctx.fill(cut.sheet, frame === 'film' ? 'evenodd' : 'nonzero');
      ctx.restore();
    }
    ctx.save();
    ctx.clip(cut.window ?? cut.sheet);
    show();
    ctx.restore();
    if (own) ctx.drawImage(own, 0, 0, w, h);
    for (const { path, width: thick, colour, dash = [] } of cut.lines) {
      Object.assign(ctx, { lineWidth: thick, strokeStyle: colour, lineCap: dash.length ? 'round' : 'butt', lineJoin: 'round' });
      ctx.setLineDash(dash);
      ctx.stroke(path);
    }
    if (kind.over) { ctx.save(); kind.over(ctx, points, b); ctx.restore(); }
  }
  // How far the frame of a place reaches past it.
  const reach = (place, { frame, width, long }) => (frame === 'tape' ? width / 1000 * long * 0.7 : 0) + ((FRAMES[frame] && !FRAMES[frame].flat) || place.shade ? long * (BLUR * 1.5 + DROP) : 0);

  window.editorCollageFrames = { NAMES, tinted, wide, draw, reach };
})();
