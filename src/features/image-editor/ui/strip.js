// SPDX-License-Identifier: AGPL-3.0-or-later
// A row of tiles that is wider than its panel. It is dragged sideways and runs on a little when it is let go, and a click still chooses a tile; the wheel, touch, Tab
// and the arrow keys move it too. An end fades while there is more past it. A classic script that adds window.editorStrip.
(() => {
  const { arrows } = window.pomeloMarkupBar;
  // CSS pixels the pointer moves before a press is a drag, and the ms after the last move in which letting go still throws the row.
  const DRAG = 5, THROW_MS = 60;
  // The share of its speed a thrown row keeps each ms, and the speed, in pixels a ms, at which it stops.
  const KEEPS = 0.995, SLOWEST = 0.02;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // name: what a screen reader calls the row.
  function create(name) {
    const row = window.pomeloUi.el('div', 'strip');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    let dragged = false, coast = 0;

    function ends() {
      row.classList.toggle('from', row.scrollLeft > 2);
      row.classList.toggle('to', row.scrollLeft < row.scrollWidth - row.clientWidth - 2);
    }
    row.addEventListener('scroll', ends);
    new ResizeObserver(ends).observe(row);

    row.addEventListener('pointerdown', (e) => {
      cancelAnimationFrame(coast);
      dragged = false;
      if (e.button !== 0 || e.pointerType === 'touch') return;
      const first = e.clientX, from = row.scrollLeft;
      let last = first, speed = 0, when = performance.now();
      const move = (m) => {
        if (!dragged && Math.abs(m.clientX - first) < DRAG) return;
        dragged = true;
        row.classList.add('dragging');
        row.scrollLeft = from - (m.clientX - first);
        const now = performance.now();
        speed = 0.7 * speed + 0.3 * (m.clientX - last) / Math.max(1, now - when);
        last = m.clientX;
        when = now;
      };
      const up = () => {
        for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, up);
        window.removeEventListener('pointermove', move);
        row.classList.remove('dragging');
        if (!dragged || reduced() || performance.now() - when > THROW_MS) return;
        let then = performance.now();
        const run = (now) => {
          row.scrollLeft -= speed * (now - then);
          speed *= KEEPS ** (now - then);
          then = now;
          if (Math.abs(speed) > SLOWEST) coast = requestAnimationFrame(run);
        };
        coast = requestAnimationFrame(run);
      };
      window.addEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, up);
    });
    // The click that ends a drag chooses nothing.
    row.addEventListener('click', (e) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    row.addEventListener('keydown', (e) => arrows(e, [...row.children], 1));
    return row;
  }

  window.editorStrip = { create };
})();
