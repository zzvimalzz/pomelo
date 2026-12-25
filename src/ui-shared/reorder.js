// SPDX-License-Identifier: AGPL-3.0-or-later
// Dragging a row of a list, or a tab along its strip, to another place while those between make room for it. The rows are as high as
// each other, or the tabs as wide, and keep their place in the page until the drag is over. A classic script that adds window.pomeloReorder.
(() => {
  // In CSS pixels: a press that moves less than this is a click, and a row held this near an end of the list scrolls it, this much a frame.
  const THRESHOLD = 4, EDGE = 30, SCROLL = 6;

  // Follows the pointer from the press `e` on `row`, one of `rows`, in the list that `scroller` scrolls. across: the rows stand side by
  // side. moved(from, to): the row has another place among them. done(at, { ms, slowest }): it was let go there, `at` being null for a press
  // that never became a drag. The numbers are how long it was held and the longest time between two frames. Esc and a pointer that is taken
  // away put it back first.
  // Returns what ends the drag where the row is.
  function start(e, row, rows, scroller, { across, moved, done }) {
    const pointer = across ? 'clientX' : 'clientY', scroll = across ? 'scrollLeft' : 'scrollTop', shift = (px) => `translate${across ? 'X' : 'Y'}(${px}px)`;
    const from = rows.indexOf(row), step = across ? (rows.at(-1).offsetLeft - rows[0].offsetLeft) / (rows.length - 1) : row.offsetHeight, scrolled = scroller[scroll], began = performance.now();
    let at = from, now = e[pointer], held = false, frame = 0, last = 0, slowest = 0;

    function follow() {
      const by = Math.min(Math.max(now - e[pointer] + scroller[scroll] - scrolled, -from * step), (rows.length - 1 - from) * step);
      row.style.transform = shift(by);
      place(Math.round(from + by / step));
    }
    function place(to) {
      if (to === at) return;
      const was = at;
      at = to;
      rows.forEach((other, i) => {
        if (other !== row) other.style.transform = i > from && i <= at ? shift(-step) : i < from && i >= at ? shift(step) : '';
      });
      moved?.(was, at);
    }
    function roll(time) {
      if (last) slowest = Math.max(slowest, time - last);
      last = time;
      const box = scroller.getBoundingClientRect(), was = scroller[scroll];
      if (now < (across ? box.left : box.top) + EDGE) scroller[scroll] -= SCROLL;
      else if (now > (across ? box.right : box.bottom) - EDGE) scroller[scroll] += SCROLL;
      if (scroller[scroll] !== was) follow();
      frame = requestAnimationFrame(roll);
    }
    function move(m) {
      now = m[pointer];
      if (!held) {
        if (Math.abs(now - e[pointer]) < THRESHOLD) return;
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

  window.pomeloReorder = { start };
})();
