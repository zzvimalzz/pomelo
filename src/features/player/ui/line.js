// SPDX-License-Identifier: AGPL-3.0-or-later
// The line of the song: where it is, and winding it. For a program without a song, or for a moment, it is the volume. window.pomeloLine(node, told) runs it.
window.pomeloLine = (node, { seek, volume, changed }) => {
  const FOLLOWS = 24, GLIDES = 120, LIFTS = 90, CALMS = 260, SOUGHT_MS = 2000, EDGE = 20, JUMP = 3;
  const canvas = node.querySelector('canvas'), fruit = node.querySelector('.fruit'), tip = node.querySelector('.tip');
  const still = matchMedia('(prefers-reduced-motion: reduce)'), waves = window.pomeloWaves;
  const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
  const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  let now = {}, toldAt = 0, loud = false, plain = false, fixed = true, pulled = null, over = null, soughtAt = -Infinity;
  let drawn = 0, lift = 0, held = 0, ripple = 0;

  const position = () => (now.length ? Math.min(now.at + (now.playing ? (performance.now() - toldAt) / 1000 : 0), now.length) : 0);
  const part = () => pulled ?? (loud ? now.volume : now.length ? position() / now.length : 0) ?? 0;
  const words = (at) => (loud ? `${Math.round(at * 100)}%` : time(at * now.length));

  function say() {
    const at = part();
    document.getElementById('at').textContent = time(pulled !== null && !loud ? pulled * now.length : position());
    document.getElementById('length').textContent = time(now.length || 0);
    Object.assign(node, { ariaLabel: loud ? 'Volume' : 'Position', ariaValueNow: Math.round(at * 100), ariaValueText: loud ? `Volume ${words(at)}` : `${words(at)} of ${time(now.length || 0)}` });
    if (over !== null) tip.textContent = words(pulled ?? over);
  }

  function paint(ms, colours) {
    const to = part(), ease = (from, goal, over) => (still.matches ? goal : from + (goal - from) * (1 - Math.exp(-ms / over))), width = node.clientWidth, before = drawn;
    drawn = ease(drawn, to, pulled === null ? GLIDES : FOLLOWS);
    lift = ease(lift, over === null ? 0 : 1, LIFTS);
    held = ease(held, pulled === null ? 0 : 1, LIFTS);
    ripple = still.matches ? 0 : Math.min(1, ripple * Math.exp(-ms / CALMS) + Math.max(0, Math.abs(drawn - before) - 0.004) * 5);
    waves.line(canvas, colours, { part: drawn, ahead: over ?? 0, plain, lift, held, ripple });
    fruit.style.transform = `translateX(${(drawn * width).toFixed(1)}px) rotate(${(drawn * 1080).toFixed(0)}deg) scale(${(1 + 0.2 * lift + 0.25 * held).toFixed(2)})`;
    if (over !== null) tip.style.translate = `${clamp((pulled === null ? over : drawn) * width, EDGE, width - EDGE).toFixed(1)}px 0`;
    return (drawn - before) * width;
  }

  const place = (e) => { const r = node.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  function point(at) {
    over = at;
    node.classList.toggle('over', at !== null);
    say();
    changed();
  }
  function pull(at) {
    pulled = at;
    if (loud) { now.volume = at; volume(at); }
    point(at);
  }

  node.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || fixed) return;
    node.setPointerCapture(e.pointerId);
    pull(place(e));
  });
  node.addEventListener('pointermove', (e) => { if (fixed) return; if (pulled === null) point(place(e)); else pull(place(e)); });
  node.addEventListener('pointerleave', () => { if (pulled === null) point(null); });
  node.addEventListener('lostpointercapture', (e) => {
    if (pulled === null) return;
    if (!loud) {
      now.at = pulled * now.length;
      toldAt = soughtAt = performance.now();
      seek(now.at);
    }
    pulled = null;
    point(node.contains(document.elementFromPoint(e.clientX, e.clientY)) ? place(e) : null);
  });

  return {
    say,
    paint,
    get busy() { return pulled !== null || lift > 0.02 && lift < 0.98 || ripple > 0.02 || Math.abs(part() - drawn) * node.clientWidth > JUMP; },
    // For a moment after winding, a program still tells of the old place.
    show(next) {
      const late = next.id === now.id && performance.now() - soughtAt < SOUGHT_MS && Math.abs(next.at - position()) > 2;
      if (next.id !== now.id) soughtAt = -Infinity;
      now = { ...next, at: late ? position() : next.at };
      toldAt = performance.now();
    },
    as({ byVolume, forMoment, level }) {
      loud = byVolume;
      plain = forMoment;
      now.volume = level;
      fixed = !loud && !now.seek;
      node.classList.toggle('fixed', fixed);
      if (fixed && over !== null) point(null);
      say();
    },
    start() { drawn = 0; },
    clear() { canvas.width = 0; },
  };
};
