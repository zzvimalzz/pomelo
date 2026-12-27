// SPDX-License-Identifier: AGPL-3.0-or-later
// A list of any length in a box that scrolls: only the rows near the part on show are in the page. A classic script that adds
// window.forensicsRoll.
(() => {
  const { el } = window.pomeloUi;
  // Chromium cannot make an element higher than 33 million pixels of the screen, so a longer list moves by more than it is scrolled.
  const HIGHEST = 8e6;
  const SPARE = 200, EDGE = 10, LINE = 40, PAGE = .875, GLIDE = .3;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // draw(i): a new element for row i. gone(i): it is no longer in the page. drew(): the rows in the page are other ones.
  function create(box, { draw, gone = () => {}, drew = () => {} }) {
    const inner = el('div', 'roll'), rows = new Map();
    let count = 0, total = 0, topOf = () => 0;
    // Where a list that is longer than its scroll bar can tell really is, for the scrollTop that goes with it, and where it is on its way to.
    let fine = { y: 0, top: 0 }, aim = null;

    function rowAt(y) {
      let low = 0, high = count - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (topOf(middle) <= y) low = middle; else high = middle - 1;
      }
      while (low && topOf(low - 1) === topOf(low)) low--;
      return low;
    }
    const pace = () => (total > HIGHEST ? (total - box.clientHeight) / (HIGHEST - box.clientHeight) : 1);

    const place = () => (box.scrollTop === fine.top ? fine.y : box.scrollTop * pace());
    const within = (y) => Math.max(0, Math.min((box.scrollHeight - box.clientHeight) * pace(), y));
    function go(y) {
      const to = within(y);
      box.scrollTop = to / pace();
      fine = { y: to, top: box.scrollTop };
      paint();
    }
    function glide(by) {
      const running = aim !== null;
      aim = within((aim ?? place()) + by);
      if (!running) step();
    }
    function step() {
      const left = aim - place();
      if (still.matches || Math.abs(left) < 1) { go(aim); aim = null; return; }
      go(place() + left * GLIDE);
      requestAnimationFrame(step);
    }

    function paint() {
      if (!count || !box.clientHeight) return;
      const { scrollTop, clientHeight } = box, by = pace(), y = place(), first = rowAt(y - SPARE);
      let last = first, changed = false;
      while (last + 1 < count && topOf(last + 1) < y + clientHeight + SPARE) last++;
      for (const [i, row] of rows) if (i < first || i > last) { row.remove(); rows.delete(i); gone(i); changed = true; }
      for (let i = last; i >= first; i--) {
        const there = rows.get(i), row = there ?? draw(i);
        if (!there || by !== 1) row.style.top = `${topOf(i) - y + scrollTop}px`;
        if (there) continue;
        inner.insertBefore(row, rows.get(i + 1) ?? null);
        rows.set(i, row);
        changed = true;
      }
      if (changed) drew();
    }
    function clear() {
      for (const i of rows.keys()) gone(i);
      rows.clear();
      inner.replaceChildren();
    }

    box.append(inner);
    box.addEventListener('scroll', paint);
    box.addEventListener('wheel', (e) => { if (pace() === 1 || e.ctrlKey || !e.deltaY) return; e.preventDefault(); glide(e.deltaY); }, { passive: false });
    box.addEventListener('keydown', (e) => {
      const by = { ArrowDown: LINE, ArrowUp: -LINE, PageDown: box.clientHeight * PAGE, PageUp: -box.clientHeight * PAGE }[e.key];
      if (pace() === 1 || !by || e.ctrlKey) return;
      e.preventDefault();
      glide(by);
    });
    new ResizeObserver(paint).observe(box);

    return {
      rows,
      // tops(i): how far down row i begins. It draws every row anew.
      show(many, tops, high) {
        clear();
        [count, topOf, total] = [many, tops, high];
        inner.style.height = `${Math.min(high, HIGHEST)}px`;
        paint();
      },
      reveal(i, high) {
        const y = place(), top = topOf(i);
        if (top < y) go(top);
        else if (top + high + EDGE > y + box.clientHeight) go(top + high + EDGE - box.clientHeight);
      },
    };
  }

  window.forensicsRoll = { create };
})();
