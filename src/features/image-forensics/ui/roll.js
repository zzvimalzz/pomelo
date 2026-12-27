// SPDX-License-Identifier: AGPL-3.0-or-later
// A list of any length in a box that scrolls: only the rows near the part on show are in the page. A classic script that adds
// window.forensicsRoll.
(() => {
  const { el } = window.pomeloUi;
  // Chromium cannot make an element higher than 33 million pixels of the screen, so a longer list moves by more than it is scrolled.
  const HIGHEST = 8e6;
  const SPARE = 200, EDGE = 10;

  // draw(i): a new element for row i. gone(i): it is no longer in the page. drew(): the rows in the page are other ones.
  function create(box, { draw, gone = () => {}, drew = () => {} }) {
    const inner = el('div', 'roll'), rows = new Map();
    let count = 0, total = 0, topOf = () => 0;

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

    function paint() {
      if (!count || !box.clientHeight) return;
      const { scrollTop, clientHeight } = box, by = pace(), y = scrollTop * by, first = rowAt(y - SPARE);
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
        const by = pace(), y = box.scrollTop * by, top = topOf(i);
        if (top < y) box.scrollTop = top / by;
        else if (top + high + EDGE > y + box.clientHeight) box.scrollTop = (top + high + EDGE - box.clientHeight) / by;
        paint();
      },
    };
  }

  window.forensicsRoll = { create };
})();
