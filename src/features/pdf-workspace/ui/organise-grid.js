// SPDX-License-Identifier: AGPL-3.0-or-later
// The grid of the Pages tool: a cell for each page with its picture and number, which pages are selected and which has the focus. A classic script that adds window.workspaceOrganiseGrid.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const GLIDE = { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' };
  const WIGGLE = [{ transform: 'none' }, { transform: 'translateX(-3px) rotate(-.7deg)' }, { transform: 'translateX(3px) rotate(.7deg)' }, { transform: 'translateX(-2px) rotate(-.4deg)' }, { transform: 'translateX(2px) rotate(.4deg)' }, { transform: 'none' }];

  const span = (a, b) => Array.from({ length: Math.abs(a - b) + 1 }, (_, i) => Math.min(a, b) + i);
  const named = (c) => c.setAttribute('aria-label', `Page ${c.dataset.n}${c.classList.contains('added') ? ', added' : ''}`);

  function create(viewer, { waiting, changed, added }) {
    const list = el('div', 'pgrid scrolly');
    const cells = el('div', 'cells');
    list.hidden = true;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-multiselectable', 'true');
    list.setAttribute('aria-label', 'Pages');
    list.append(cells);
    window.workspaceViewer.restScrollbar(list);

    let thumbs = null;
    const visible = new Set();
    const grid = { list, cells, nodes: [], selected: new Set(), anchor: null, focused: null };
    const cell = (n) => grid.nodes[n - 1];
    const pageOf = (target) => { const c = target.closest('.cell'); return c ? Number(c.dataset.n) : null; };
    const chosen = () => [...grid.selected].sort((a, b) => a - b);

    // The pictures follow their pages while a change is being made, so a page that is not on show keeps its picture until the new
    // version has been read and the cells are painted again from it.
    const seen = new IntersectionObserver((changes) => {
      for (const { target, isIntersecting } of changes) {
        if (isIntersecting) visible.add(target);
        else visible.delete(target);
        if (!thumbs || waiting()) continue;
        if (isIntersecting) paint(target);
        else if (!target.classList.contains('lifted')) {
          thumbs.drop(Number(target.dataset.n));
          target.firstChild.replaceChildren();
        }
      }
    }, { root: list, rootMargin: '400px 0px' });

    function paint(c) {
      thumbs.want(Number(c.dataset.n), (image) => {
        if (!c.isConnected) return;
        const draw = () => {
          c.style.setProperty('--r', String(image.ratio));
          c.firstChild.replaceChildren(window.workspaceThumbs.picture(image));
          c.spin?.cancel();
          c.spin = null;
        };
        if (Math.abs(image.ratio - Number(c.style.getPropertyValue('--r'))) > 0.001) flip(draw);
        else draw();
      });
    }

    // Cells far out of view are not animated, so a file of thousands of pages does not start thousands of animations.
    function flip(change, { shake = false } = {}) {
      const first = new Map();
      if (!reducedMotion()) for (const c of cells.children) if (c.offsetParent) first.set(c, [c.offsetLeft, c.offsetTop]);
      change();
      const [low, high] = [list.scrollTop - 300, list.scrollTop + list.clientHeight + 300];
      for (const [c, [x, y]] of first) {
        const [dx, dy] = [x - c.offsetLeft, y - c.offsetTop];
        if (!c.offsetParent || (!dx && !dy) || (y < low && c.offsetTop < low) || (y > high && c.offsetTop > high)) continue;
        c.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], GLIDE);
        if (shake && c.firstChild) c.firstChild.animate(WIGGLE, { duration: 380, easing: 'ease-in-out' });
      }
    }

    function setSelection(next) {
      for (const n of grid.selected) if (!next.has(n)) { cell(n).classList.remove('sel'); cell(n).setAttribute('aria-selected', 'false'); }
      for (const n of next) if (!grid.selected.has(n)) { cell(n).classList.add('sel'); cell(n).setAttribute('aria-selected', 'true'); }
      grid.selected = next;
      changed();
    }

    function unfocus() {
      if (grid.focused) cell(grid.focused).tabIndex = -1;
      grid.focused = null;
    }

    function focusCell(n) {
      unfocus();
      grid.focused = n;
      cell(n).tabIndex = 0;
      cell(n).focus();
      window.workspaceDock.showPage(n);
    }

    function pick(n, e) {
      const { selected, anchor } = grid;
      if (e.shiftKey && anchor) setSelection(new Set(e.ctrlKey ? [...selected, ...span(anchor, n)] : span(anchor, n)));
      else if (e.ctrlKey) {
        const next = new Set(selected);
        if (!next.delete(n)) next.add(n);
        setSelection(next);
        grid.anchor = n;
      } else {
        setSelection(new Set([n]));
        grid.anchor = n;
      }
      focusCell(n);
    }

    const columns = () => {
      const top = grid.nodes[0].offsetTop;
      let n = 0;
      for (const c of grid.nodes) { if (c.offsetTop !== top) break; n++; }
      return n;
    };

    // The pages that were not in the file when it was opened wear a tag, whatever has been done to the cells since.
    function markAdded() {
      const fresh = new Set(added());
      grid.nodes.forEach((c, i) => {
        c.classList.toggle('added', fresh.has(i + 1));
        named(c);
      });
    }

    const ratioOf = (n) => { const { width, height } = viewer.getPageView(n - 1).viewport; return String(height / width); };

    function makeCell(n) {
      const c = el('div', 'cell');
      c.dataset.n = String(n);
      c.tabIndex = -1;
      c.setAttribute('role', 'option');
      c.setAttribute('aria-selected', 'false');
      named(c);
      c.style.setProperty('--r', ratioOf(n));
      c.append(el('span', 'sheet'), el('span', 'num', String(n)));
      grid.nodes.push(c);
      cells.append(c);
      seen.observe(c);
    }

    function renumber() {
      grid.nodes.forEach((c, i) => {
        const n = String(i + 1);
        if (c.dataset.n === n) return;
        c.dataset.n = n;
        named(c);
        c.lastChild.textContent = n;
      });
    }

    function empty() {
      seen.disconnect();
      visible.clear();
      cells.replaceChildren();
      grid.nodes = [];
      grid.selected = new Set();
      grid.anchor = grid.focused = null;
    }

    function fill() {
      empty();
      for (let n = 1; n <= viewer.pagesCount; n++) makeCell(n);
      markAdded();
    }

    function release() {
      thumbs?.release();
      thumbs = null;
    }

    function build(size) {
      thumbs = window.workspaceThumbs.create(viewer.pdfDocument, size);
      fill();
    }

    // The new version has been read: the cells the grid already has are kept and drawn again from it, each picture staying until its
    // replacement is ready.
    function reconcile(size) {
      thumbs = window.workspaceThumbs.create(viewer.pdfDocument, size);
      const { nodes } = grid, total = viewer.pagesCount;
      while (nodes.length > total) { const c = nodes.pop(); seen.unobserve(c); visible.delete(c); c.remove(); }
      while (nodes.length < total) makeCell(nodes.length + 1);
      renumber();
      markAdded();
      nodes.forEach((c, i) => {
        if (visible.has(c)) { paint(c); return; }
        c.firstChild.replaceChildren();
        c.spin?.cancel();
        c.spin = null;
        c.style.setProperty('--r', ratioOf(i + 1));
      });
    }

    // Each page turns on the spot, shrunk so that it still fits its cell, until the picture of it turned is drawn.
    function spin(pages, by) {
      if (reducedMotion()) return;
      for (const p of pages) {
        const c = cell(p);
        if (!visible.has(c)) continue;
        const sheet = c.firstChild;
        const fit = by === 180 ? 1 : Math.min(sheet.offsetWidth / sheet.offsetHeight, sheet.offsetHeight / sheet.offsetWidth);
        c.spin?.cancel();
        c.spin = sheet.animate([{ transform: 'none' }, { transform: `rotate(${by === 270 ? -90 : by}deg) scale(${fit})` }], { ...GLIDE, fill: 'forwards' });
      }
    }

    function vanish(pages) {
      const gone = new Set(pages);
      flip(() => {
        for (const p of pages) {
          const c = cell(p);
          seen.unobserve(c);
          if (!visible.delete(c) || reducedMotion()) { c.remove(); continue; }
          const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = c;
          c.classList.add('leaving');
          Object.assign(c.style, { position: 'absolute', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
          c.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.85' }], { duration: 200, fill: 'forwards' }).onfinish = () => c.remove();
        }
        grid.nodes = grid.nodes.filter((_, i) => !gone.has(i + 1));
        renumber();
      });
    }

    function resize(size) {
      cells.style.setProperty('--size', `${size}px`);
      if (thumbs) {
        thumbs.setWidth(size);
        for (const c of visible) paint(c);
      }
      if (grid.focused) cell(grid.focused).scrollIntoView({ block: 'nearest' });
    }

    return Object.assign(grid, {
      cell, pageOf, chosen, flip, setSelection, unfocus, focusCell, pick, columns, markAdded, renumber, empty, fill, release, build, reconcile, spin, vanish, resize,
    });
  }

  window.workspaceOrganiseGrid = { create, span };
})();
