// SPDX-License-Identifier: AGPL-3.0-or-later
// The layouts of a collage whose places are no boxes: where each of 2 to 9 pictures is on the page, and its outline. A classic script that adds window.editorCollageLayouts.
(() => {
  const { mix, apart, areaOf, boundsOf, clipped, inset, rounded } = window.editorOutline;
  const { placed, edgeOf } = window.editorCollageShapes;
  const TURN = Math.PI * 2;
  const range = (count, at) => Array.from({ length: count }, (_, i) => at(i));
  const lerp = (a, b, t) => a + (b - a) * t;
  function random(seed) {
    let now = seed;
    return () => { now = now * 16807 % 2147483647; return now / 2147483647; };
  }
  const circle = ([x, y], r, count) => range(count, (k) => [x + r * Math.cos(k / count * TURN), y + r * Math.sin(k / count * TURN)]);
  const page = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
  function rowsOf(n, w, h) {
    const rows = n < 4 ? (w >= h ? 1 : n) : n === 9 ? 3 : Math.max(2, Math.round(Math.sqrt(n * h / w)));
    return range(rows, (i) => Math.floor(n / rows) + (i < n % rows ? 1 : 0));
  }
  function fitted(cells, w, h) {
    const box = boundsOf(cells.flat()), k = Math.min(w / box.w, h / box.h);
    return cells.map((cell) => cell.map(([x, y]) => [w / 2 + (x - box.x - box.w / 2) * k, h / 2 + (y - box.y - box.h / 2) * k]));
  }

  const HONEY = { 2: [2], 3: [2, 1], 4: [2, 2], 5: [3, 2], 6: [3, 3], 7: [2, 3, 2], 8: [3, 2, 3], 9: [3, 3, 3] };
  function lattice(n, w, h, sides) {
    const rows = HONEY[n], [wide, tall] = sides === 6 ? [Math.sqrt(3), 1.5] : [2, 1], even = rows.every((count) => count === rows[0]);
    return fitted(rows.flatMap((count, row) => range(count, (i) => {
      const x = (i - (count - 1) / 2 + (even ? (row % 2 ? 0.25 : -0.25) : 0)) * wide;
      return range(sides, (k) => { const t = -TURN / 4 + k / sides * TURN; return [x + Math.cos(t), row * tall + Math.sin(t)]; });
    })), w, h);
  }

  function slants(n, w, h) {
    const rows = rowsOf(n, w, h), high = h / rows.length;
    return rows.flatMap((count, row) => {
      const lean = high * 0.16 * (row % 2 ? -1 : 1), cut = (i, way) => (i % count ? w * i / count + way * lean : w * i / count);
      return range(count, (i) => [[cut(i, 1), row * high], [cut(i + 1, 1), row * high], [cut(i + 1, -1), (row + 1) * high], [cut(i, -1), (row + 1) * high]]);
    });
  }

  function rays(n, w, h) {
    const middle = [w / 2, h / 2], step = TURN / n, first = -TURN / 4 - step * (n % 2 ? 0.5 : 0.34);
    const edge = (t) => { const [x, y] = [Math.cos(t), Math.sin(t)], k = Math.min(Math.abs(w / 2 / (x || 1e-9)), Math.abs(h / 2 / (y || 1e-9))); return [middle[0] + x * k, middle[1] + y * k]; };
    return range(n, (i) => {
      const from = first + i * step, turnOf = ([x, y]) => ((Math.atan2(y - middle[1], x - middle[0]) - from) % TURN + TURN) % TURN;
      return [middle, edge(from), ...page(w, h).filter((corner) => turnOf(corner) < step).sort((a, b) => turnOf(a) - turnOf(b)), edge(from + step)];
    });
  }

  function waves(n, w, h) {
    const rows = rowsOf(n, w, h), high = Math.min(w, h) * 0.045, calm = (t) => Math.min(1, 9 * t, 9 * (1 - t)), FINE = 26;
    const warp = (u, v) => [u * w + calm(u) * high * Math.sin(v * TURN * 1.5 + u * 5), v * h + calm(v) * high * Math.sin(u * TURN * 1.6 + v * 4)];
    const run = (at) => range(FINE, (k) => at(k / FINE));
    return rows.flatMap((count, row) => range(count, (i) => {
      const [left, right, top, bottom] = [i / count, (i + 1) / count, row / rows.length, (row + 1) / rows.length];
      return [...run((t) => warp(lerp(left, right, t), top)), ...run((t) => warp(right, lerp(top, bottom, t))), ...run((t) => warp(lerp(right, left, t), bottom)), ...run((t) => warp(left, lerp(bottom, top, t)))];
    }));
  }

  // The page split by which of n points is nearest, with the points moved to the middle of their part a few times, so none is a splinter.
  function shards(n, w, h) {
    const dice = random(31 + n * 7), ROUNDS = 9;
    let seeds = range(n, () => [dice() * w, dice() * h]), cells = [];
    for (let round = 0; round < ROUNDS; round++) {
      if (round) seeds = cells.map((cell) => { const { x, y, w: wide, h: high } = boundsOf(cell), mean = [0, 1].map((k) => cell.reduce((sum, p) => sum + p[k], 0) / cell.length); return mix(mean, [x + wide / 2, y + high / 2], 0.5); });
      cells = seeds.map((s, i) => seeds.reduce((cell, o, j) => (i === j ? cell : clipped(cell, [o[0] - s[0], o[1] - s[1], (o[0] ** 2 + o[1] ** 2 - s[0] ** 2 - s[1] ** 2) / 2])), page(w, h)));
    }
    const row = ([, y]) => Math.round(y / h * 2.4);
    return cells.map((cell, i) => [cell, seeds[i]]).sort((a, b) => row(a[1]) - row(b[1]) || a[1][0] - b[1][0]).map(([cell]) => cell);
  }

  const BUBBLES = [1, 0.72, 0.86, 0.6, 0.78, 0.55, 0.68, 0.5, 0.62];
  function bubbles(n, w, h) {
    const dice = random(11 + n), wide = w / h, at = range(n, (i) => [Math.cos(i * 2.4) * i * 0.5 + dice() * 0.1, Math.sin(i * 2.4) * i * 0.4]);
    for (let round = 0; round < 900; round++) {
      for (const p of at) { p[0] *= 1 - 0.004 / wide; p[1] *= 1 - 0.004 * wide; }
      for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
        const [dx, dy] = [at[i][0] - at[j][0], at[i][1] - at[j][1]], far = Math.hypot(dx, dy) || 0.01, push = (BUBBLES[i] + BUBBLES[j] - far) / 2 / far;
        if (push <= 0) continue;
        at[i][0] += dx * push; at[i][1] += dy * push;
        at[j][0] -= dx * push; at[j][1] -= dy * push;
      }
    }
    return fitted(at.map((p, i) => circle(p, BUBBLES[i], 72)), w, h);
  }

  const KNOB = 0.17;
  function puzzle(n, w, h) {
    const rows = rowsOf(n, w, h), high = h / rows.length, r = Math.min(high, w / Math.max(...rows)) * KNOB, [from, sweep] = [215 / 360 * TURN, 250 / 360 * TURN];
    // From a towards b with a knob in the middle, to the left of the way when `way` is 1.
    const side = (a, b, way) => {
      const long = apart(a, b), [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      if (long < r * 3) return [a];
      return [a, ...range(31, (k) => { const t = from - sweep * k / 30, [on, off] = [long / 2 + r * Math.cos(t), r * (Math.sin(t) - Math.sin(from)) * way]; return [a[0] + ux * on + uy * off, a[1] + uy * on - ux * off]; })];
    };
    const cuts = rows.map((count) => range(count + 1, (i) => w * i / count));
    const seam = (row) => [...cuts[row], ...cuts[row + 1]].sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > 0.1);
    const under = (row, left, right) => {
      const all = seam(row), y = (row + 1) * high;
      return all.slice(0, -1).flatMap((x, i) => (x < left - 0.1 || all[i + 1] > right + 0.1 ? [] : side([x, y], [all[i + 1], y], (i + row) % 2 ? 1 : -1)));
    };
    const post = (row, i) => side([cuts[row][i], row * high], [cuts[row][i], (row + 1) * high], (i + row) % 2 ? 1 : -1);
    return rows.flatMap((count, row) => range(count, (i) => {
      const [left, right, top, bottom] = [cuts[row][i], cuts[row][i + 1], row * high, (row + 1) * high];
      return [
        ...(row ? under(row - 1, left, right) : [[left, top]]), ...(i + 1 < count ? post(row, i + 1) : [[right, top]]),
        [right, bottom], ...(row + 1 < rows.length ? under(row, left, right).slice(1).reverse() : []), [left, bottom], ...(i ? post(row, i).slice(1).reverse() : []),
      ];
    }));
  }

  function heart(n, w, h) {
    const FINE = 720, middle = [0, 0.5];
    const edge = range(FINE + 1, (k) => {
      const t = k / FINE * TURN, s = (t - Math.PI) / 0.55;
      return Math.abs(s) < 1 ? [-2.28 * s, 15.55 - 2.63 * Math.abs(s)] : [16 * Math.sin(t) ** 3, 5 * Math.cos(2 * t) + 2 * Math.cos(3 * t) + Math.cos(4 * t) - 13 * Math.cos(t)];
    });
    const sizes = edge.slice(1).map((p, i) => Math.abs(areaOf([middle, edge[i], p]))), total = sizes.reduce((a, b) => a + b), parts = [[edge[0]]];
    let sum = 0;
    sizes.forEach((size, i) => {
      parts.at(-1).push(edge[i + 1]);
      sum += size;
      if (parts.length < n && sum >= total * parts.length / n) parts.push([edge[i + 1]]);
    });
    return fitted(parts.map((part) => [middle, ...part]), w, h);
  }

  function petals(n, w, h) {
    const core = n > 4, count = core ? n - 1 : n, near = core ? 0.35 : 0.03, half = Math.sin(Math.min(TURN / count / 2, 1)), reach = half / (1 + half), OPEN = 0.56;
    const petal = (i) => {
      const turn = -TURN / 4 + i * TURN / count, [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      const outline = [...range(41, (k) => { const t = (k / 40 - 0.5) * TURN * OPEN; return [1 - reach + reach * Math.cos(t), reach * Math.sin(t)]; }), [near, reach * 0.22], [near, -reach * 0.22]];
      return outline.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]);
    };
    return fitted([...(core ? [circle([0, 0], near * 0.88, 72)] : []), ...range(count, petal)], w, h);
  }

  // Each picture takes its share of what is left, from the left, the top, the right and the bottom in turn.
  function spiral(n, w, h) {
    let [x, y, wide, high] = [0, 0, w, h];
    return range(n, (i) => {
      const left = n - i, share = left === 1 ? 1 : Math.min(0.6, 1.55 / left), way = i % 4, [a, b] = way % 2 ? [wide, high * share] : [wide * share, high];
      const [px, py] = [way === 2 ? x + wide - a : x, way === 3 ? y + high - b : y];
      if (way % 2) high -= b; else wide -= a;
      if (way === 0) x += a;
      if (way === 1) y += b;
      return [[px, py], [px + a, py], [px + a, py + b], [px, py + b]];
    });
  }

  // cells(n, width, height): the outlines on a page without gaps. round: the most their corners take, as a share of the smaller side of a place.
  const shaped = (cells, round = 0.5) => (n, [width, height], { gap, corners }) => {
    const edge = gap / 1000 * Math.max(width, height) / 2, [w, h] = [width - 2 * edge, height - 2 * edge];
    return cells(n, w, h).map((cell) => {
      const { w: wide, h: high } = boundsOf(cell);
      return placed(rounded(inset(cell, edge), corners / 100 * round * Math.min(wide, high)).map(([x, y]) => [x + edge, y + edge]));
    });
  };

  function fan(n, [width, height], { corners }) {
    const span = Math.min(66, 15 * (n - 1)), spread = Math.min(1.12, width / height * 0.72), WIDE = 0.74, FULL = 0.92;
    const cards = (high) => {
      const wide = high * WIDE, card = placed(rounded(page(wide, high), corners / 100 * wide * 0.5), 0, 1);
      return range(n, (i) => {
        const turn = lerp(-span / 2, span / 2, i / (n - 1)), angle = turn * Math.PI / 180;
        return { ...card, turn, x: Math.sin(angle) * high * spread, y: -Math.cos(angle) * high };
      });
    };
    const reach = (all) => boundsOf(all.flatMap(edgeOf)), { w, h } = reach(cards(1)), all = cards(Math.min(width / w, height / h) * FULL), over = reach(all);
    return all.map((place) => ({ ...place, x: place.x + (width - over.w) / 2 - over.x, y: place.y + (height - over.h) / 2 - over.y }));
  }

  window.editorCollageLayouts = {
    slants: shaped(slants), rays: shaped(rays), waves: shaped(waves, 0.3), shards: shaped(shards), hexagons: shaped((n, w, h) => lattice(n, w, h, 6)), diamonds: shaped((n, w, h) => lattice(n, w, h, 4)),
    bubbles: shaped(bubbles), puzzle: shaped(puzzle, 0.14), heart: shaped(heart, 0.35), petals: shaped(petals), spiral: shaped(spiral), fan,
  };
})();
