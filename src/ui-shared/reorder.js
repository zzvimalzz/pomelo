// SPDX-License-Identifier: AGPL-3.0-or-later
// Dragging a row of a list to another place while the rows between make room for it. The rows are as high as each other and keep their
// place in the page until the drag is over. A classic script that adds window.editorReorder.
(() => {
  // In CSS pixels: a press that moves less than this is a click, and a row held this near an end of the list scrolls it, this much a frame.
  const THRESHOLD = 4, EDGE = 30, SCROLL = 6;

  // Follows the pointer from the press `e` on `row`, one of `rows`, in the list that `scroller` scrolls. moved(from, to): the row has another
  // place among them. done(at, { ms, slowest }): it was let go there, `at` being null for a press that never became a drag. The numbers are
  // how long it was held and the longest time between two frames. Esc and a pointer that is taken away put it back first.
  // Returns what ends the drag where the row is.
  function start(e, row, rows, scroller, { moved, done }) {
    const from = rows.indexOf(row), step = row.offsetHeight, top = scroller.scrollTop, began = performance.now();
    let at = from, y = e.clientY, held = false, frame = 0, last = 0, slowest = 0;

    function follow() {
      const by = Math.min(Math.max(y - e.clientY + scroller.scrollTop - top, -from * step), (rows.length - 1 - from) * step);
      row.style.transform = `translateY(${by}px)`;
      place(Math.round(from + by / step));
    }
    function place(to) {
      if (to === at) return;
      const was = at;
      at = to;
      rows.forEach((other, i) => {
        if (other !== row) other.style.transform = i > from && i <= at ? `translateY(${-step}px)` : i < from && i >= at ? `translateY(${step}px)` : '';
      });
      moved(was, at);
    }
    function roll(now) {
      if (last) slowest = Math.max(slowest, now - last);
      last = now;
      const box = scroller.getBoundingClientRect(), was = scroller.scrollTop;
      if (y < box.top + EDGE) scroller.scrollTop -= SCROLL;
      else if (y > box.bottom - EDGE) scroller.scrollTop += SCROLL;
      if (scroller.scrollTop !== was) follow();
      frame = requestAnimationFrame(roll);
    }
    function move(m) {
      y = m.clientY;
      if (!held) {
        if (Math.abs(y - e.clientY) < THRESHOLD) return;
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

  window.editorReorder = { start };
})();
