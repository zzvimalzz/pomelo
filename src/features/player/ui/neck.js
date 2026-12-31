// SPDX-License-Identifier: AGPL-3.0-or-later
// The ink between the edge of the screen and the record in the hand: it stretches, gets thin, breaks with a drop on each end, and joins again.
window.pomeloNeck = (() => {
  const BREAKS = 88, JOINS = 8, BONDS = 80, DROPS = 95, FOOT = 56, INNER = 0.88, CORNERS = 44;
  const node = document.getElementById('neck'), { at } = window.pomeloBud;
  const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
  let tied = false, bond = 0, tail = 0, cone = 0, foot = 0;

  const curve = (...points) => `C${points.map(([u, v]) => at(u, v)).join(' ')}`;

  function drawn([u, v], r, open, high, waist) {
    const far = Math.hypot(u, v) || 1, down = [-u / far, -v / far], along = [-down[1], down[0]];
    const on = (turn, more = 0) => [u + (r + more) * (down[0] * Math.cos(turn) + along[0] * Math.sin(turn)), v + (r + more) * (down[1] * Math.cos(turn) + along[1] * Math.sin(turn))];
    const by = Math.min(high * 0.5, r * waist * Math.tan(Math.min(open, 1.4)));
    const leaves = (way) => { const from = on(way * open); return [0, 1].map((k) => from[k] + by * (down[k] * Math.sin(open) - way * along[k] * Math.cos(open))); };
    const round = Array.from({ length: CORNERS + 1 }, (_, k) => `L${at(...on(-open - (2 * Math.PI - 2 * open) * k / CORNERS))}`).join('');
    return { on, leaves, round };
  }

  return {
    get tied() { return tied; },
    start() { tied = true; bond = 1; },
    let() { tied = false; bond = tail = cone = 0; node.setAttribute('d', ''); },
    step(ms, [u, v], r, deep, still, wide = FOOT) {
      const gap = Math.hypot(u, v) - r, fades = (value, over) => (still ? 0 : value * Math.exp(-ms / over));
      tail = fades(tail, DROPS);
      cone = fades(cone, DROPS);
      if (tied && gap > BREAKS) { tied = false; bond = 0; if (!still) { tail = gap * 0.42; cone = gap * 0.5; } }
      if (!tied && gap - deep < JOINS && Math.abs(u) < r) tied = true;
      if (tied) bond = still ? 1 : bond + (1 - bond) * (1 - Math.exp(-ms / BONDS));
      const pulled = clamp(gap / BREAKS, 0, 1), open = tied ? (1.45 - 0.95 * pulled ** 0.7) * bond : 0.05 + 0.45 * clamp(tail / 24, 0, 1);
      if (tied) foot = (wide - 18 * pulled) * bond;
      let path = '';
      if (tied && open > 0.02) {
        const { on, leaves, round } = drawn([u, v], r, open, Math.max(2, v - r * Math.cos(open)), 0.45 + 0.6 * pulled ** 2), flare = foot * 0.3 * (1 - 1.5 * pulled);
        path = `M${at(-foot, -1)}L${at(-foot, 0)}${curve([-flare, 0], leaves(-1), on(-open))}${round}${curve(leaves(1), [flare, 0], [foot, 0])}L${at(foot, -1)}Z`;
      } else if (tail > 1 || cone > 1) {
        const { on, leaves, round } = drawn([u, v], r * INNER, open, tail, 0.7), end = on(0, tail);
        path = `M${at(...end)}${curve(end, leaves(-1), on(-open))}${round}${curve(leaves(1), end, end)}Z`
          + `M${at(-foot, -1)}L${at(-foot, 0)}${curve([-foot * 0.3, 0], [0, cone * 0.4], [0, cone])}${curve([0, cone * 0.4], [foot * 0.3, 0], [foot, 0])}L${at(foot, -1)}Z`;
      }
      node.setAttribute('d', path);
    },
  };
})();
