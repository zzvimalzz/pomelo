// SPDX-License-Identifier: AGPL-3.0-or-later
// Redactions: which pixels of the source each one covers, and what replaces them. Nothing written here is worked out from a covered pixel,
// so what was under a redaction cannot be found again from the result. An item is { kind: 'box', cx, cy, w, h, angle } or { kind: 'brush',
// points, size }, in pixels of the source, with a style ('solid' or 'frosted') and a colour. A classic script that adds window.editorBurn.
(() => {
  // A redaction reaches this far past its shape: the whole of a pixel it touches, and two more. Text leaves a soft edge there, and a JPG
  // smears colour.
  const GROW = 2.5;
  // Frosted: how many places along each side its colours are taken from, and how far outside, in pixels.
  const SAMPLES = 24;
  const DEPTHS = [1, 4, 8];
  const NO_COLOUR = [140, 144, 156];
  const HAZE = [120, 124, 140], HAZE_SHARE = 0.16;
  // Frost is smooth, so it is worked out at points this many to the short side of its box, and mixed between them.
  const POINTS = 24;

  // The values of d for which |d * k + m| < r, as [from, to], or null.
  function within(k, m, r) {
    if (Math.abs(k) < 1e-9) return Math.abs(m) < r ? [-Infinity, Infinity] : null;
    const a = (-r - m) / k, b = (r - m) / k;
    return a < b ? [a, b] : [b, a];
  }

  // Shapes with the rectangle they lie in and row(y): the stretch of x inside the shape at that height, or null.
  function plank(cx, cy, angle, halfW, halfH) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const reachX = Math.abs(cos) * halfW + Math.abs(sin) * halfH, reachY = Math.abs(sin) * halfW + Math.abs(cos) * halfH;
    return {
      left: cx - reachX, right: cx + reachX, top: cy - reachY, bottom: cy + reachY,
      row(y) {
        const a = within(cos, (y - cy) * sin, halfW), b = within(-sin, (y - cy) * cos, halfH);
        if (!a || !b) return null;
        const from = Math.max(a[0], b[0]), to = Math.min(a[1], b[1]);
        return from < to ? [cx + from, cx + to] : null;
      },
    };
  }
  function disc([cx, cy], r) {
    return {
      left: cx - r, right: cx + r, top: cy - r, bottom: cy + r,
      row(y) { const d = r * r - (y - cy) ** 2; return d > 0 ? [cx - Math.sqrt(d), cx + Math.sqrt(d)] : null; },
    };
  }
  function join(shapes) {
    return {
      left: Math.min(...shapes.map((s) => s.left)), right: Math.max(...shapes.map((s) => s.right)), top: Math.min(...shapes.map((s) => s.top)), bottom: Math.max(...shapes.map((s) => s.bottom)),
      row(y) {
        let from = Infinity, to = -Infinity;
        for (const shape of shapes) {
          const span = shape.row(y);
          if (span) { from = Math.min(from, span[0]); to = Math.max(to, span[1]); }
        }
        return from < to ? [from, to] : null;
      },
    };
  }

  function shapesOf(item) {
    if (item.kind === 'box') return [plank(item.cx, item.cy, item.angle * Math.PI / 180, item.w / 2 + GROW, item.h / 2 + GROW)];
    const r = item.size / 2 + GROW;
    if (item.points.length === 1) return [disc(item.points[0], r)];
    return item.points.slice(1).map((q, i) => {
      const p = item.points[i], dx = q[0] - p[0], dy = q[1] - p[1];
      return join([disc(p, r), disc(q, r), plank((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.atan2(dy, dx), Math.hypot(dx, dy) / 2, r)]);
    });
  }

  // The pixels of row y whose middles are inside the shapes and between left and right, as merged [first, end) runs.
  function runsOf(shapes, y, left, right) {
    const runs = [];
    for (const shape of shapes) {
      if (y + 0.5 <= shape.top || y + 0.5 >= shape.bottom) continue;
      const span = shape.row(y + 0.5);
      if (!span) continue;
      const first = Math.max(left, Math.floor(span[0] - 0.5) + 1), end = Math.min(right, Math.ceil(span[1] - 0.5));
      if (first < end) runs.push([first, end]);
    }
    if (runs.length < 2) return runs;
    runs.sort((a, b) => a[0] - b[0]);
    const merged = [runs[0]];
    for (const run of runs) {
      const last = merged[merged.length - 1];
      if (run[0] <= last[1]) last[1] = Math.max(last[1], run[1]);
      else merged.push(run);
    }
    return merged;
  }
  const covers = (shapes, x, y) => runsOf(shapes.filter((s) => x + 1 > s.left && x < s.right), y, x, x + 1).length > 0;

  // Calls use(y, first, end) for each run of pixels an item covers in a picture of this size.
  function eachRun(item, width, height, use) {
    const shapes = shapesOf(item), box = boundsOf(shapes, width, height);
    if (!box) return;
    for (let y = box.y; y < box.y + box.h; y++) for (const [first, end] of runsOf(shapes, y, box.x, box.x + box.w)) use(y, first, end);
  }

  // The whole pixels an item can reach inside a picture, as { x, y, w, h }; null when it lies outside.
  function boundsOf(shapes, width, height) {
    const x = Math.max(0, Math.floor(Math.min(...shapes.map((s) => s.left)))), y = Math.max(0, Math.floor(Math.min(...shapes.map((s) => s.top))));
    const w = Math.min(width, Math.ceil(Math.max(...shapes.map((s) => s.right)))) - x, h = Math.min(height, Math.ceil(Math.max(...shapes.map((s) => s.bottom)))) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  }

  const packed = (r, g, b) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  const solid = (hex) => packed(...[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));

  // A number from 0 to 1 that depends on the place alone.
  function speck(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // The same, eased between points `size` apart.
  function cloud(x, y, size) {
    const gx = Math.floor(x / size), gy = Math.floor(y / size), fx = x / size - gx, fy = y / size - gy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const top = speck(gx, gy) * (1 - u) + speck(gx + 1, gy) * u, bottom = speck(gx, gy + 1) * (1 - u) + speck(gx + 1, gy + 1) * u;
    return top * (1 - v) + bottom * v;
  }

  // The colours along one side, with a place that has none taking the nearest, then eased. Null when no place has any.
  function eased(found) {
    if (!found.some(Boolean)) return null;
    let line = found.map((colour, i) => colour ?? found.reduce((best, other, j) => (other && (best === null || Math.abs(j - i) < Math.abs(best - i)) ? j : best), null)).map((c) => (typeof c === 'number' ? found[c] : c));
    for (let pass = 0; pass < 2; pass++) line = line.map((c, i) => c.map((v, n) => ((line[i - 1] ?? c)[n] + 2 * v + (line[i + 1] ?? c)[n]) / 4));
    return line;
  }

  // Frosted glass over `box`: the colours just outside its four sides run into one another across it, under clouds that depend only on
  // the place. hidden(x, y): whether a redaction covers that pixel, which then gives no colour. Returns fill(out, at, y, first, end), which
  // writes the packed colours of a run of row y into `out`, pixel x at index at + x.
  function frost({ width, height, pixels }, box, hidden) {
    function colourAt(spots) {
      const sum = [0, 0, 0];
      let count = 0;
      for (const [x, y] of spots) {
        if (x < 0 || y < 0 || x >= width || y >= height || hidden(x, y)) continue;
        const at = (y * width + x) * 4;
        if (pixels[at + 3] < 128) continue;
        for (let n = 0; n < 3; n++) sum[n] += pixels[at + n];
        count++;
      }
      return count ? sum.map((v) => v / count) : null;
    }
    const along = (from, length, i) => Math.floor(from + (i + 0.5) / SAMPLES * length);
    const side = (spot) => eased(Array.from({ length: SAMPLES }, (_, i) => colourAt(DEPTHS.map((depth) => spot(i, depth)))));
    const top = side((i, d) => [along(box.x, box.w, i), box.y - d]), bottom = side((i, d) => [along(box.x, box.w, i), box.y + box.h - 1 + d]);
    const left = side((i, d) => [box.x - d, along(box.y, box.h, i)]), right = side((i, d) => [box.x + box.w - 1 + d, along(box.y, box.h, i)]);
    const near = 0.06 * Math.min(box.w, box.h) + 1, size = Math.max(8, 0.45 * Math.min(box.w, box.h));

    // Adds the colour a share `t` of the way along a side to `sum`, weighed by how close the side is.
    function add(sum, colours, t, distance) {
      if (!colours) return;
      const p = Math.min(Math.max(t * SAMPLES - 0.5, 0), SAMPLES - 1), i = Math.min(Math.floor(p), SAMPLES - 2), weight = 1 / (Math.max(distance, 0) + near);
      for (let n = 0; n < 3; n++) sum[n] += (colours[i][n] + (colours[i + 1][n] - colours[i][n]) * (p - i)) * weight;
      sum[3] += weight;
    }
    function colourOf(x, y) {
      const sum = [0, 0, 0, 0], over = (x - box.x) / box.w, down = (y - box.y) / box.h;
      add(sum, top, over, y - box.y);
      add(sum, bottom, over, box.y + box.h - y);
      add(sum, left, down, x - box.x);
      add(sum, right, down, box.x + box.w - x);
      const lift = (cloud(x, y, size) - 0.5) * 34 + (cloud(x + 977, y + 331, size / 2.6) - 0.5) * 16;
      return [0, 1, 2].map((n) => Math.min(Math.max((sum[3] ? sum[n] / sum[3] : NO_COLOUR[n]) * (1 - HAZE_SHARE) + HAZE[n] * HAZE_SHARE + lift, 0), 255));
    }

    const apart = Math.max(1, Math.min(box.w, box.h) / POINTS), across = Math.ceil(box.w / apart) + 2;
    const lines = new Map();
    function lineAt(n) {
      if (!lines.has(n)) lines.set(n, Float32Array.from(Array.from({ length: across }, (_, i) => colourOf(box.x + i * apart, box.y + n * apart)).flat()));
      return lines.get(n);
    }

    return function fill(out, at, y, first, end) {
      const v = (y - box.y) / apart, n = Math.floor(v), a = lineAt(n), b = lineAt(n + 1), down = v - n;
      let i = -1, r = 0, g = 0, l = 0, dr = 0, dg = 0, dl = 0;
      for (let x = first; x < end; x++) {
        const u = (x - box.x) / apart, now = Math.floor(u);
        if (now !== i) {
          i = now;
          const p = i * 3;
          r = a[p] + (b[p] - a[p]) * down; g = a[p + 1] + (b[p + 1] - a[p + 1]) * down; l = a[p + 2] + (b[p + 2] - a[p + 2]) * down;
          dr = a[p + 3] + (b[p + 3] - a[p + 3]) * down - r; dg = a[p + 4] + (b[p + 4] - a[p + 4]) * down - g; dl = a[p + 5] + (b[p + 5] - a[p + 5]) * down - l;
        }
        const f = u - i;
        out[at + x] = packed(r + dr * f, g + dg * f, l + dl * f);
      }
    };
  }

  // picture: { width, height, pixels }, the source as RGBA. Returns { patch(box) }: the pixels of that part of the picture with the items
  // drawn over them, in order.
  function create(picture, items) {
    const { width, pixels } = picture;
    const made = items.map((item) => { const shapes = shapesOf(item); return { item, shapes, box: boundsOf(shapes, picture.width, picture.height) }; }).filter((m) => m.box);
    const hidden = (x, y) => made.some(({ shapes, box }) => x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h && covers(shapes, x, y));
    for (const m of made) {
      if (m.item.style === 'solid') m.colour = solid(m.item.colour);
      else m.frost = frost(picture, m.box, hidden);
    }

    function patch({ x, y, w, h }) {
      const rgba = new Uint8Array(w * h * 4), out = new Uint32Array(rgba.buffer);
      const here = made.filter(({ box }) => box.x < x + w && box.x + box.w > x && box.y < y + h && box.y + box.h > y)
        .map((m) => ({ ...m, shapes: m.shapes.filter((s) => s.left < x + w && s.right > x && s.top < y + h && s.bottom > y) }));
      for (let row = y; row < y + h; row++) {
        rgba.set(pixels.subarray((row * width + x) * 4, (row * width + x + w) * 4), (row - y) * w * 4);
        for (const { shapes, box, colour, frost } of here) {
          if (row < box.y || row >= box.y + box.h) continue;
          const at = (row - y) * w - x;
          for (const [first, end] of runsOf(shapes, row, Math.max(x, box.x), Math.min(x + w, box.x + box.w))) {
            if (frost) frost(out, at, row, first, end);
            else out.fill(colour, at + first, at + end);
          }
        }
      }
      return rgba;
    }
    return { patch };
  }

  // A solid stroke that has only got longer changes where its new points are.
  const added = (was, is) => is.kind === 'brush' && was?.kind === 'brush' && is.style === 'solid' && was.style === 'solid' && was.colour === is.colour && was.size === is.size
    && was.points.length < is.points.length && was.points.every(([x, y], i) => x === is.points[i][0] && y === is.points[i][1]) ? { ...is, points: is.points.slice(was.points.length - 1) } : null;

  // The parts of a picture that change when its items go from `before` to `after`. A frosted item can change with any other one, because
  // it takes no colour from a covered pixel.
  function changed(before, after, width, height) {
    const texts = (items) => items.map((item) => JSON.stringify(item));
    const [was, is] = [texts(before), texts(after)];
    if (was.length === is.length && was.every((text, i) => text === is[i])) return [];
    const ends = after.map((item, i) => added(before[i], item));
    const parts = [
      ...before.filter((item, i) => !is.includes(was[i]) && !ends[i]),
      ...after.map((item, i) => ends[i] ?? item).filter((item, i) => !was.includes(is[i]) || item.style === 'frosted'),
    ];
    return parts.map((item) => boundsOf(shapesOf(item), width, height)).filter(Boolean);
  }

  // An item on a copy of the picture that is k times as large.
  const scaled = (item, k) => (item.kind === 'box' ? { ...item, cx: item.cx * k, cy: item.cy * k, w: item.w * k, h: item.h * k } : { ...item, size: item.size * k, points: item.points.map(([x, y]) => [x * k, y * k]) });

  // Whether a redaction covers any part of a box { cx, cy, w, h, angle }.
  function meets(item, box) {
    const area = plank(box.cx, box.cy, box.angle * Math.PI / 180, box.w / 2, box.h / 2);
    const near = shapesOf(item).filter((s) => s.left < area.right && s.right > area.left && s.top < area.bottom && s.bottom > area.top);
    for (let y = Math.floor(area.top); near.length && y < area.bottom; y++) {
      const span = area.row(y + 0.5);
      if (span && runsOf(near, y, Math.floor(span[0]), Math.ceil(span[1])).length) return true;
    }
    return false;
  }

  window.editorBurn = { GROW, create, changed, scaled, meets, eachRun, covers: (item, x, y) => covers(shapesOf(item), Math.floor(x), Math.floor(y)) };
})();
