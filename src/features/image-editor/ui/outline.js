// SPDX-License-Identifier: AGPL-3.0-or-later
// Closed outlines, as lists of points that run clockwise on the screen: cut, moved inwards, rounded and walked along. A classic script that adds window.editorOutline.
(() => {
  // How many pieces an outline is looked at in to move it inwards.
  const FINE = 300;
  // Points nearer than this share of a piece are one.
  const SAME = 0.1;
  // Turns, in radians: of a corner at least, of a curve from one point to the next at most, and of a straight line at most.
  const SHARP = 0.42, GENTLE = 0.18, STRAIGHT = 0.002;
  const BEND = 14;
  // The most sides of a loop at a tip.
  const LOOP = 12;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const apart = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const next = (points, i) => points[(i + 1) % points.length];

  const areaOf = (points) => points.reduce((sum, a, i) => { const b = next(points, i); return sum + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
  const lengthOf = (points) => points.reduce((sum, a, i) => sum + apart(a, next(points, i)), 0);
  function boundsOf(points) {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); }
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  // points: a convex outline, cut where a x + b y is more than c.
  function clipped(points, [a, b, c]) {
    const side = ([x, y]) => a * x + b * y - c;
    return points.flatMap((p, i) => {
      const q = next(points, i), [s, t] = [side(p), side(q)];
      return [...(s <= 0 ? [p] : []), ...((s < 0 && t > 0) || (s > 0 && t < 0) ? [mix(p, q, s / (s - t))] : [])];
    });
  }

  // Points at even distances along an outline, as many as fit `step` best.
  function spaced(points, step, least = 8) {
    const long = lengthOf(points), count = Math.max(least, Math.round(long / step)), out = [];
    let i = 0, past = 0, side = apart(points[0], next(points, 0));
    for (let k = 0; k < count; k++) {
      const at = long * k / count;
      while (past + side < at && i < points.length - 1) { past += side; i++; side = apart(points[i], next(points, i)); }
      out.push(mix(points[i], next(points, i), side ? Math.min(1, (at - past) / side) : 0));
    }
    return out;
  }
  // The way an outline runs at its point i, by the points beside it.
  function along(points, i) {
    const a = points.at(i - 1), b = next(points, i), long = apart(a, b) || 1;
    return [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  }
  const waved = (points, depth) => points.map((p, i) => { const [x, y] = along(points, i), d = depth(i); return [p[0] - y * d, p[1] + x * d]; });

  function turnAt(points, i) {
    const a = points.at(i - 1), p = points[i], b = next(points, i), [ux, uy, vx, vy] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
    return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  }
  const plain = (points) => points.filter((_, i) => Math.abs(turnAt(points, i)) > STRAIGHT);
  function near(sides, x, y, d) {
    for (let i = 0; i < sides.length; i += 5) {
      const ax = x - sides[i], ay = y - sides[i + 1], dx = sides[i + 2], dy = sides[i + 3];
      let t = (ax * dx + ay * dy) / sides[i + 4];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax - dx * t, ey = ay - dy * t;
      if (ex * ex + ey * ey < d * d) return true;
    }
    return false;
  }
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  // Where the line from a through b meets the one from d through c.
  function meeting([a, b], [c, d]) {
    const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], c[0] - d[0], c[1] - d[1]], cross = rx * sy - ry * sx;
    return Math.abs(cross) < 1e-9 ? null : mix(a, b, ((d[0] - a[0]) * sy - (d[1] - a[1]) * sx) / cross);
  }

  // Without the small loops that are left at a tip: a side that crosses one of the next few is cut off there.
  function untied(points) {
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = next(points, i), most = Math.min(LOOP, points.length - 2);
      let other = side(a, b, next(points, i + most));
      for (let k = most; k > 1; k--) {
        const c = points[(i + k) % points.length], d = next(points, i + k), one = side(a, b, c), across = one * other < 0, was = other;
        other = one;
        if (!across || side(c, d, a) * side(c, d, b) >= 0) continue;
        const gone = new Set(Array.from({ length: k }, (_, n) => (i + 1 + n) % points.length));
        return untied(points.flatMap((p, n) => (n === (i + 1) % points.length ? [mix(c, d, one / (one - was))] : gone.has(n) ? [] : [p])));
      }
    }
    return points;
  }

  // An outline moved inwards by d, or nothing when it has no such room. Of the moved points only those stay that are d away from all of it, so the line cannot cross itself in a
  // corner or a neck: what would fold over there is left out, and the corner is put back where the lines on both sides of it meet.
  function inset(points, d) {
    if (d <= 0) return points;
    const step = lengthOf(points) / FINE, clean = plain(points.filter((p, i) => apart(p, next(points, i)) > step * SAME));
    const sides = new Float64Array(clean.flatMap((p, i) => { const q = next(clean, i), [dx, dy] = [q[0] - p[0], q[1] - p[1]]; return [p[0], p[1], dx, dy, dx * dx + dy * dy]; }));
    const off = clean.map((p, i) => { const q = next(clean, i), k = d / apart(p, q); return [(p[1] - q[1]) * k, (q[0] - p[0]) * k]; });
    // What each point becomes, from where the side before it ends to where the one after it begins.
    const bends = clean.map(([px, py], i) => {
      const turn = turnAt(clean, i), [x, y] = off[i], [u, v] = off.at(i - 1), bend = turn < 0 ? Math.ceil(-turn / GENTLE) : 1;
      if (Math.abs(turn) < GENTLE) { const k = 2 * Math.cos(turn / 2) ** 2; return [[px + (x + u) / k, py + (y + v) / k]]; }
      return [...Array.from({ length: bend }, (_, k) => { const t = turn * k / bend, [cos, sin] = [Math.cos(t), Math.sin(t)]; return [px + u * cos - v * sin, py + u * sin + v * cos]; }), [px + x, py + y]];
    });
    const moved = bends.flatMap((bend, i) => {
      const [from, [to]] = [bend.at(-1), next(bends, i)], count = Math.ceil(apart(from, to) / step);
      return [...bend, ...Array.from({ length: Math.max(0, count - 1) }, (_, k) => mix(from, to, (k + 1) / count))];
    });
    const size = moved.length, stays = moved.map(([x, y]) => !near(sides, x, y, d * 0.995)), left = moved.map((p, i) => (stays[i] ? p : null));
    stays.forEach((on, i) => {
      if (!on || stays[(i + 1) % size] || !stays.at(i - 1)) return;
      let to = i + 1;
      while (!stays[to % size]) to++;
      const [end, after] = [to % size, (to + 1) % size], corner = stays[after] ? meeting([moved.at(i - 1), moved[i]], [moved[end], moved[after]]) : null;
      if (!corner || Math.max(apart(corner, moved[i]), apart(corner, moved[end])) > 4 * step || near(sides, ...corner, d * 0.98)) return;
      left[i] = corner;
      left[end] = null;
    });
    return untied(plain(left.filter(Boolean)));
  }

  // An outline with its corners cut back by r, or by as much as the sides beside them have room for.
  function rounded(points, r) {
    const size = points.length, corners = points.flatMap((_, i) => (Math.abs(turnAt(points, i)) > SHARP ? [i] : []));
    if (r <= 0 || !corners.length) return points;
    const far = [0];
    for (let i = 0; i < size; i++) far.push(far[i] + apart(points[i], next(points, i)));
    const whole = far[size], at = (v) => {
      const want = (v + whole) % whole;
      let [low, high] = [0, size];
      while (high - low > 1) { const middle = (low + high) >> 1; if (far[middle] <= want) low = middle; else high = middle; }
      return mix(points[low], next(points, low), (want - far[low]) / (far[low + 1] - far[low] || 1));
    };
    const backs = corners.map((i, k) => { const [before, after] = [corners.at(k - 1), corners[(k + 1) % corners.length]].map((j) => far[j]), here = far[i]; return Math.min(r, ...[here - before, after - here].map((v) => (v <= 0 ? v + whole : v) / 2)); });
    return corners.flatMap((i, k) => {
      const here = far[i], [a, b] = [at(here - backs[k]), at(here + backs[k])], to = (k + 1) % corners.length, until = far[corners[to]] - backs[to] + (to <= k ? whole : 0), out = [];
      for (let n = 0; n <= BEND; n++) { const t = n / BEND; out.push(mix(mix(a, points[i], t), mix(points[i], b, t), t)); }
      for (let j = i + 1; j < i + size; j++) { const v = far[j % size] + (j >= size ? whole : 0); if (v >= until) break; if (v > here + backs[k]) out.push(points[j % size]); }
      return out;
    });
  }

  window.editorOutline = { mix, apart, areaOf, lengthOf, boundsOf, clipped, inset, rounded, spaced, along, waved };
})();
