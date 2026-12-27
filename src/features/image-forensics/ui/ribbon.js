// SPDX-License-Identifier: AGPL-3.0-or-later
// The ribbon: the file from its first byte to its last as a wave. While the picture is examined the wave moves and fills up as far as the checks are, and
// then it settles into the colours of its parts. Adds window.forensicsRibbon.
(() => {
  const { el } = window.pomeloUi, { nameOf } = window.forensicsFindings;
  const CHECKS = ['file', 'details', 'carried', 'layout', 'rows', 'strings', 'picture', 'inside', 'unseen', 'files', 'bits'];
  const PARTS = { details: '--wave-text', picture: '--wave', extra: '--accent' }, AFTER = { data: 'Data', text: 'Text', video: 'Video', program: 'Program' };
  const W = 304, H = 40, GAP = 1.2, BARS = 96, LOW = 3, DIM = .3, AHEAD = .45;
  const LEAST_MS = 3000, FOLLOW_MS = 220, RISE_MS = 110, SETTLE_MS = 420, SWELL = 15, WIDE = 4;
  const still = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');

  const isOver = (t) => !!t.complete && !!t.played;

  // How much higher a bar is while its wave is made. away: how many bars it is ahead of what is there already, or less than 0 behind that.
  const ripple = (away, i, now) => SWELL * Math.exp(-((away / WIDE) ** 2)) + (away > 0 ? 4 * (1 + Math.sin(now / 170 - i / 3)) : 0);

  // An empty canvas for bars. They are filled together, one colour at a time: one by one they take longer to draw than a frame lasts without a graphics card.
  function sheet(canvas, w, h) {
    const d = window.devicePixelRatio || 1, ctx = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), kinds = new Map(), ink = (name) => css.getPropertyValue(name).trim();
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);
    function bar(x, middle, wide, tall, round, colour, alpha = 1) {
      const kind = `${colour} ${alpha}`;
      if (!kinds.has(kind)) kinds.set(kind, { colour, alpha, path: new Path2D() });
      kinds.get(kind).path.roundRect(x, middle - tall / 2, wide, tall, round);
    }
    function fill() {
      for (const { colour, alpha, path } of kinds.values()) { ctx.fillStyle = ink(colour); ctx.globalAlpha = alpha; ctx.fill(path); }
      ctx.globalAlpha = 1;
    }
    return { ctx, ink, bar, fill };
  }

  function create() {
    const canvas = el('canvas'), words = el('div'), box = el('div', 'ribbon');
    let tab = null, part = null, front = 0, calm = 0, heights = [], last = 0, frame = 0;

    const doneOf = (now) => (isOver(tab) ? 1 : Math.min(CHECKS.filter((name) => tab[name]).length / CHECKS.length, still.matches ? 1 : (now - (tab.since ?? now)) / LEAST_MS));

    function step(now) {
      const ms = still.matches ? Infinity : now - last, near = (from, to, pace) => (ms === Infinity ? to : from + (to - from) * Math.min(1, ms / pace));
      last = now;
      front = near(front, doneOf(now), FOLLOW_MS);
      if (isOver(tab) && front > .995) calm = Math.min(1, calm + ms / SETTLE_MS);
      const bars = tab.layout?.bars ?? [], many = bars.length || BARS;
      heights = Array.from({ length: many }, (_, i) => {
        // Compressed data is close to 1 everywhere, so the differences are only seen when they are stretched.
        const own = Math.max(LOW, (bars[i]?.height ?? 0) ** 3 * H), away = (i / many - front) * many;
        const moving = still.matches || calm === 1 ? 0 : (1 - calm) * ripple(away, i, now);
        const goal = Math.min(H, own * (away > 0 ? AHEAD : 1) + moving);
        return calm === 1 ? goal : near(heights[i] ?? LOW, goal, RISE_MS);
      });
      draw(bars, many);
      frame = calm < 1 && !still.matches ? requestAnimationFrame(step) : 0;
    }

    function draw(bars, many) {
      const { bar, fill } = sheet(canvas, W, H), wide = W / many, one = (i, colour, alpha) => bar(i * wide, H / 2, wide - GAP, heights[i], 1, colour, alpha);
      for (let i = 0; i < many; i++) {
        if (calm < 1) one(i, i / many < front ? '--accent' : '--wave', (1 - calm) * (i / many < front ? 1 : AHEAD));
        if (calm > 0) one(i, PARTS[bars[i]?.part] ?? '--wave', calm * (part && part !== bars[i]?.part ? DIM : 1));
      }
      fill();
    }

    // t: the tab on show, or null. chosen: the part of the file that the open card is about.
    function paint(t, chosen) {
      if (t !== tab) [tab, front, calm, heights, last] = [t, 0, t && isOver(t) ? 1 : 0, [], performance.now()];
      part = chosen;
      if (!tab) { cancelAnimationFrame(frame); frame = 0; box.removeAttribute('aria-busy'); return; }
      const parts = new Set((tab.layout?.bars ?? []).map((bar) => bar.part)), after = tab.carried?.found?.find((one) => one.kind !== 'comment');
      box.setAttribute('aria-busy', String(!isOver(tab)));
      words.replaceChildren(...[parts.has('details') && el('span', '', 'Details'), parts.has('picture') && el('span', '', 'Picture'), parts.has('extra') && el('span', 'hot', AFTER[after?.kind] ?? (after ? nameOf(after.kind) : 'More'))].filter(Boolean));
      if (!frame) step(performance.now());
    }

    box.title = 'The file, from its first byte to its last';
    box.append(canvas, words);
    dark.addEventListener('change', () => { if (tab && !frame) step(performance.now()); });

    return { el: box, paint };
  }

  window.forensicsRibbon = { LEAST_MS, isOver, ripple, sheet, create };
})();
