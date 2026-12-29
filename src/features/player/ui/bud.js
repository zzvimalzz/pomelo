// SPDX-License-Identifier: AGPL-3.0-or-later
// The black shape that grows out of the edge of the screen, with half a pomelo in it. Its size runs after its goal on a spring.
window.pomeloBud = (() => {
  const TIGHT = [230, 21], SOFT = [130, 15.5], ROUND = 0.552, OUTSIDE = 1, PINCH = 7;
  const TURN = { right: 90, left: -90, top: 0, bottom: 180 };
  const PARTS = ['depth', 'half', 'corner', 'shoulder'];
  const SVG = 'http://www.w3.org/2000/svg';
  const bud = document.getElementById('bud'), slice = document.getElementById('slice');
  const wedges = Array.from({ length: 5 }, () => slice.appendChild(document.createElementNS(SVG, 'path')));

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const now = { depth: 0, half: 20, corner: 20, shoulder: 8 }, speed = { depth: 0, half: 0, corner: 0, shoulder: 0 };
  let goal = now, edge = { side: 'right', x: 0, y: 0 }, levels = [0, 0, 0, 0, 0], running = 0, last = 0, spring = TIGHT, watcher = () => {};

  const clamp = (v, low, high) => Math.max(low, Math.min(v, high));

  function wedge(from, to, inner, outer) {
    const at = (degrees, r) => `${(r * Math.cos(degrees * Math.PI / 180)).toFixed(2)} ${(r * Math.sin(degrees * Math.PI / 180)).toFixed(2)}`;
    return `M${at(from, inner)}L${at(from, outer)}A${outer} ${outer} 0 0 1 ${at(to, outer)}L${at(to, inner)}A${inner} ${inner} 0 0 0 ${at(from, inner)}Z`;
  }

  function at(u, v) {
    const { side, x, y } = edge;
    return { right: [x - v, y + u], left: [x + v, y + u], top: [x + u, y + v], bottom: [x + u, y - v] }[side].map((n) => n.toFixed(1)).join(' ');
  }

  function draw() {
    const w = Math.max(0, now.depth), h = Math.max(1, now.half), s = Math.min(now.shoulder, w / 2), r = clamp(now.corner, 0, Math.min(h, w - s)), q = ROUND;
    const curve = (...p) => `C${at(p[0], p[1])} ${at(p[2], p[3])} ${at(p[4], p[5])}`;
    const side = w - r - s, thin = h - Math.min(PINCH, Math.abs(speed.depth) / 130) * clamp(side / 80, 0, 1), near = s + side * 0.3, far = s + side * 0.7;
    bud.setAttribute('d', w < 0.6 ? '' : `M${at(-h - s, -OUTSIDE)}L${at(-h - s, 0)}${curve(-h - s + s * q, 0, -h, s - s * q, -h, s)}${curve(-thin, near, -thin, far, -h, w - r)}${curve(-h, w - r + r * q, -h + r - r * q, w, -h + r, w)}L${at(h - r, w)}${curve(h - r + r * q, w, h, w - r + r * q, h, w - r)}${curve(thin, far, thin, near, h, s)}${curve(h, s - s * q, h + s - s * q, 0, h + s, 0)}L${at(h + s, -OUTSIDE)}Z`);
    const size = clamp((w - 3) / 25, 0, 1.25);
    slice.setAttribute('transform', `translate(${at(0, -OUTSIDE)}) rotate(${TURN[edge.side]})`);
    wedges.forEach((node, k) => node.setAttribute('d', wedge(k * 34 + 7, k * 34 + 37, 5 * size, (8 + 15 * levels[k]) * size)));
    watcher(now);
  }

  function step(ms) {
    const seconds = Math.min((ms - last) / 1000, 0.032) || 0.016;
    last = ms;
    running = 0;
    const [stiffness, damping] = spring;
    for (const part of PARTS) {
      if (still.matches) { now[part] = goal[part]; speed[part] = 0; continue; }
      speed[part] += ((goal[part] - now[part]) * stiffness - speed[part] * damping) * seconds;
      now[part] += speed[part] * seconds;
      if (Math.abs(goal[part] - now[part]) > 0.1 || Math.abs(speed[part]) > 1) running = 1;
    }
    draw();
    if (running) running = requestAnimationFrame(step);
  }

  function wake() {
    if (running) return;
    last = performance.now();
    running = requestAnimationFrame(step);
  }

  return {
    get now() { return PARTS.map((part) => Math.max(0, now[part])); },
    at,
    watch(tell) { watcher = tell; },
    toward(size, soft) { goal = size; spring = soft ? SOFT : TIGHT; wake(); },
    push(part, by) { speed[part] += by; wake(); },
    move(next) {
      if (next.side !== edge.side) now.depth = 0;
      edge = next;
      wake();
    },
    show(five, fills) {
      levels = five;
      wedges.forEach((node, k) => { node.style.fill = fills[k]; });
      if (!running) draw();
    },
    from(size, outward = 0) { Object.assign(now, size); Object.assign(speed, { depth: outward, half: 0, corner: 0, shoulder: 0 }); },
    wedge,
  };
})();
