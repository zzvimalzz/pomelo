// SPDX-License-Identifier: AGPL-3.0-or-later
// A row of tiles that is wider than its panel. It is dragged sideways and runs on a little when it is let go, and a click still chooses a tile; the wheel, touch, Tab
// and the arrow keys move it too. An end fades while there is more past it. A classic script that adds window.editorStrip.
(() => {
  const { arrows } = window.pomeloMarkupBar;
  // CSS pixels the pointer moves before a press is a drag, and the ms of a drag that its speed is taken from.
  const DRAG = 5, LATELY = 80;
  // The share of its speed a thrown row keeps each ms, and the speed, in pixels a ms, at which it stops.
  const KEEPS = 0.996, SLOWEST = 0.02;
  // The most CSS pixels of an end that are faded, as in tools.css.
  const FADE = 26;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // name: what a screen reader calls the row.
  function create(name) {
    const row = window.pomeloUi.el('div', 'strip');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    let dragged = false, coast = 0;

    const last = () => row.scrollWidth - row.clientWidth;
    function ends() {
      row.style.setProperty('--from', `${Math.min(FADE, row.scrollLeft)}px`);
      row.style.setProperty('--to', `${Math.min(FADE, Math.max(0, last() - row.scrollLeft))}px`);
    }
    row.addEventListener('scroll', ends);
    new ResizeObserver(ends).observe(row);

    // While the row moves under the pointer its tiles do not light up.
    function rest() {
      cancelAnimationFrame(coast);
      coast = 0;
      row.classList.remove('moving');
    }
    function run(speed) {
      // The browser rounds scrollLeft, so the place is kept here: a slow row would stand still otherwise.
      let then = performance.now(), at = row.scrollLeft;
      const step = (now) => {
        const ms = Math.max(0, now - then);
        at -= speed * ms;
        speed *= KEEPS ** ms;
        then = now;
        row.scrollLeft = at;
        if (Math.abs(speed) > SLOWEST && at > 0 && at < last()) coast = requestAnimationFrame(step);
        else rest();
      };
      coast = requestAnimationFrame(step);
    }

    row.addEventListener('pointerdown', (e) => {
      // A press on a row that still runs only stops it.
      dragged = coast !== 0;
      rest();
      if (e.button !== 0 || e.pointerType === 'touch') return;
      let first = e.clientX, from = row.scrollLeft, held = false;
      const trail = [];
      const move = (m) => {
        if (!held) {
          if (Math.abs(m.clientX - first) < DRAG) return;
          held = dragged = true;
          // From here on, so the row does not jump by the pixels that made it a drag.
          first = m.clientX;
          from = row.scrollLeft;
          row.setPointerCapture(e.pointerId);
          row.classList.add('dragging', 'moving');
        }
        row.scrollLeft = from - (m.clientX - first);
        trail.push([m.timeStamp, m.clientX]);
        while (trail.length > 2 && m.timeStamp - trail[0][0] > LATELY) trail.shift();
      };
      const up = (u) => {
        for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, up);
        window.removeEventListener('pointermove', move);
        row.classList.remove('dragging');
        const [[began, x] = [0, 0]] = trail, ms = u.timeStamp - began;
        if (held && !reduced() && u.type === 'pointerup' && ms > 0 && u.timeStamp - trail.at(-1)[0] < LATELY) run((u.clientX - x) / ms);
        else rest();
      };
      window.addEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, up);
    });
    // The click that ends a drag chooses nothing. One made with a key or by a screen reader has no detail.
    row.addEventListener('click', (e) => {
      if (!dragged || !e.detail) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    row.addEventListener('keydown', (e) => arrows(e, [...row.querySelectorAll('.sty')], 1));
    return row;
  }

  window.editorStrip = { create };
})();
