// SPDX-License-Identifier: AGPL-3.0-or-later
// Dragging a row of a list, a tab along its strip or a tile of a grid to another place while those between make room for it. They are as
// large as each other, and keep their place in the page until the drag is over. A classic script that adds window.pomeloReorder.
(() => {
  // In CSS pixels: a press that moves less than this is a click, and a row held this near an end of the list scrolls it, this much a frame.
  const THRESHOLD = 4, EDGE = 30, SCROLL = 6;

  // Follows the pointer from the press `e` on `row`, one of `rows`, in the list that `scroller` scrolls. moved(from, to): the row has another
  // place among them. done(at, { ms, slowest }): it was let go there, `at` being null for a press that never became a drag. The numbers are
  // how long it was held and the longest time between two frames. Esc and a pointer that is taken away put it back first.
  // Returns what ends the drag where the row is.
  function start(e, row, rows, scroller, { moved, done }) {
    const spots = rows.map((other) => [other.offsetLeft, other.offsetTop]), from = rows.indexOf(row), scrolled = [scroller.scrollLeft, scroller.scrollTop], began = performance.now();
    const ends = [0, 1].map((n) => { const all = spots.map((spot) => spot[n]); return [Math.min(...all), Math.max(...all)]; });
    let at = from, now = e, held = false, frame = 0, last = 0, slowest = 0;

    const shift = (other, by) => { other.style.transform = by.some(Boolean) ? `translate(${by[0]}px, ${by[1]}px)` : ''; };
    function follow() {
      const by = [now.clientX - e.clientX + scroller.scrollLeft - scrolled[0], now.clientY - e.clientY + scroller.scrollTop - scrolled[1]]
        .map((v, n) => Math.min(Math.max(v, ends[n][0] - spots[from][n]), ends[n][1] - spots[from][n]));
      shift(row, by);
      const far = spots.map(([x, y]) => Math.hypot(x - spots[from][0] - by[0], y - spots[from][1] - by[1]));
      place(far.indexOf(Math.min(...far)));
    }
    function place(to) {
      if (to === at) return;
      const was = at;
      at = to;
      rows.forEach((other, i) => {
        const spot = spots[i > from && i <= at ? i - 1 : i < from && i >= at ? i + 1 : i];
        if (other !== row) shift(other, [spot[0] - spots[i][0], spot[1] - spots[i][1]]);
      });
      moved?.(was, at);
    }
    // A list that cannot be scrolled one way stays where it is.
    function roll(time) {
      if (last) slowest = Math.max(slowest, time - last);
      last = time;
      const box = scroller.getBoundingClientRect(), was = [scroller.scrollLeft, scroller.scrollTop];
      const push = (v, low, high) => (v < low + EDGE ? -SCROLL : v > high - EDGE ? SCROLL : 0);
      scroller.scrollBy(push(now.clientX, box.left, box.right), push(now.clientY, box.top, box.bottom));
      if (scroller.scrollLeft !== was[0] || scroller.scrollTop !== was[1]) follow();
      frame = requestAnimationFrame(roll);
    }
    function move(m) {
      now = m;
      if (!held) {
        if (Math.hypot(...[m.clientX - e.clientX, m.clientY - e.clientY].filter((_, n) => ends[n][1] > ends[n][0])) < THRESHOLD) return;
        held = true;
        row.classList.add('held');
        frame = requestAnimationFrame(roll);
      }
      follow();
    }
    function end() {
      cancelAnimationFrame(frame);
      row.removeEventListener('pointermove', move);
      row.removeEventListener('lostpointercapture', end);
      row.removeEventListener('pointercancel', back);
      window.removeEventListener('keydown', escape, true);
      row.classList.remove('held');
      done(held ? at : null, { ms: performance.now() - began, slowest });
    }
    function back() {
      place(from);
      end();
    }
    function escape(key) {
      if (key.key !== 'Escape' || !held) return;
      key.preventDefault();
      key.stopPropagation();
      back();
    }
    row.setPointerCapture(e.pointerId);
    row.addEventListener('pointermove', move);
    row.addEventListener('lostpointercapture', end);
    row.addEventListener('pointercancel', back);
    window.addEventListener('keydown', escape, true);
    return end;
  }

  function land(row, from) {
    if (window.pomeloUi.reducedMotion()) return;
    const to = row.getBoundingClientRect();
    row.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }

  window.pomeloReorder = { start, land };
})();
