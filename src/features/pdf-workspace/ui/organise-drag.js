// SPDX-License-Identifier: AGPL-3.0-or-later
// The pointer in the grid of the Pages tool: the rubber band that selects pages, and pulling pages to another place. A classic script that adds window.workspaceOrganiseDrag.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const EDGE = 28;
  const DRAG = 4;

  const noop = (moved, before) => moved.length === moved.at(-1) - moved[0] + 1 && before >= moved[0] && before <= moved.at(-1) + 1;

  function watch(grid, { busy, drop }) {
    const { list, cells, cell, pageOf, chosen, flip, setSelection } = grid;
    const band = el('div', 'band');
    band.hidden = true;
    list.append(band);
    const hole = el('div', 'cell hole');
    hole.append(el('span', 'sheet', 'Drop here'), el('span', 'num', ' '));
    let drag = null;
    let dropped = false;

    // Follows the pointer from a press to its release, calling update(pointer) as it moves. While `active()` is true and the pointer is past
    // the top or bottom edge the list scrolls on by itself, faster the further out. Returns the function that ends it.
    function track(e, room, { active, update, end }) {
      let pointer = { x: e.clientX, y: e.clientY };
      const drift = setInterval(() => {
        const out = pointer.y < room.top + EDGE ? pointer.y - room.top - EDGE : pointer.y > room.bottom - EDGE ? pointer.y - room.bottom + EDGE : 0;
        if (out && active()) { list.scrollTop += out / 2; update(pointer); }
      }, 30);
      const move = (ev) => { pointer = { x: ev.clientX, y: ev.clientY }; update(pointer); };
      const stop = () => {
        clearInterval(drift);
        list.removeEventListener('pointermove', move);
        list.removeEventListener('pointerup', stop);
        list.removeEventListener('pointercancel', stop);
        end();
      };
      list.addEventListener('pointermove', move);
      list.addEventListener('pointerup', stop);
      list.addEventListener('pointercancel', stop);
      return stop;
    }

    list.addEventListener('pointerdown', (e) => {
      const room = list.getBoundingClientRect();
      if (e.button !== 0 || pageOf(e.target) || e.clientX - room.left >= list.clientWidth || e.clientY - room.top >= list.clientHeight) return;
      e.preventDefault();
      const boxes = grid.nodes.map((c, i) => ({ n: i + 1, left: c.offsetLeft, top: c.offsetTop, right: c.offsetLeft + c.offsetWidth, bottom: c.offsetTop + c.offsetHeight }));
      const keep = e.ctrlKey || e.shiftKey ? grid.selected : new Set();
      const start = { x: e.clientX - room.left + list.scrollLeft, y: e.clientY - room.top + list.scrollTop };
      let moved = false;
      list.setPointerCapture(e.pointerId);
      track(e, room, {
        active: () => moved,
        update(pointer) {
          const x = pointer.x - room.left + list.scrollLeft;
          const y = pointer.y - room.top + list.scrollTop;
          const [left, right, top, bottom] = [Math.min(start.x, x), Math.max(start.x, x), Math.min(start.y, y), Math.max(start.y, y)];
          if (!moved && Math.hypot(x - start.x, y - start.y) < DRAG) return;
          moved = true;
          band.hidden = false;
          Object.assign(band.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
          setSelection(new Set([...keep, ...boxes.filter((b) => b.left < right && b.right > left && b.top < bottom && b.bottom > top).map((b) => b.n)]));
        },
        end() {
          band.hidden = true;
          if (!moved && !keep.size) { setSelection(new Set()); grid.anchor = null; }
          else if (moved) grid.anchor = grid.selected.size ? Math.min(...grid.selected) : null;
        },
      });
    });

    // The picture on the copy is a copy of the one the cell holds, so nothing has to be drawn for it.
    function pickUp(pages, pressed, rect) {
      const ghost = el('div', 'ghost');
      Object.assign(ghost.style, { width: `${rect.width}px`, height: `${rect.height}px` });
      const stack = [pressed, ...pages.filter((p) => p !== pressed)].slice(0, 3).reverse();
      stack.forEach((p, i) => {
        const sheet = el('span', 'gsheet');
        const behind = stack.length - 1 - i;
        sheet.style.transform = `translate(${behind * 7}px, ${behind * 7}px) rotate(${behind * 2}deg)`;
        const source = p === pressed ? cell(p).querySelector('canvas') : null;
        if (source) {
          const copy = document.createElement('canvas');
          copy.width = source.width;
          copy.height = source.height;
          copy.getContext('2d').drawImage(source, 0, 0);
          sheet.append(copy);
        }
        ghost.append(sheet);
      });
      if (pages.length > 1) ghost.append(el('span', 'badge', String(pages.length)));
      hole.style.setProperty('--r', cell(pressed).style.getPropertyValue('--r'));
      list.append(ghost);
      return ghost;
    }

    // The hole stands before the first page from `before` on that is staying, which is where pages moved there end up.
    function gap(pages, before, lift = false) {
      const fresh = !hole.isConnected;
      flip(() => {
        if (lift) for (const p of pages) cell(p).classList.add('lifted');
        cells.insertBefore(hole, grid.nodes.slice(before - 1).find((c) => !c.classList.contains('lifted')) ?? null);
      }, { shake: true });
      if (fresh && !reducedMotion()) hole.animate([{ opacity: 0, scale: '.92' }, { opacity: 1, scale: '1' }], { duration: 200, easing: 'ease-out' });
    }

    function putDown(ghost) {
      if (reducedMotion()) { ghost.remove(); return; }
      ghost.animate([{ opacity: 1 }, { opacity: 0, scale: '.92' }], { duration: 150, fill: 'forwards' }).onfinish = () => ghost.remove();
    }

    // The hole goes before the page the pointer is over, or after it when the pointer is in its right half. The pages being pulled stay
    // in the grid, hidden and keeping their numbers, until the drop, so a cancelled pull only shows them again.
    list.addEventListener('pointerdown', (e) => {
      const n = pageOf(e.target);
      if (!n || e.button !== 0 || e.ctrlKey || e.shiftKey || busy()) return;
      const room = list.getBoundingClientRect();
      const from = { x: e.clientX, y: e.clientY };
      const grab = cell(n).firstChild.getBoundingClientRect();
      let lifted = null;
      let ghost = null;
      let before = null;
      const stop = track(e, room, {
        active: () => !!lifted,
        update(pointer) {
          if (!lifted) {
            if (Math.hypot(pointer.x - from.x, pointer.y - from.y) < DRAG) return;
            if (!grid.selected.has(n)) { setSelection(new Set([n])); grid.anchor = n; }
            lifted = chosen();
            ghost = pickUp(lifted, n, grab);
            before = n;
            list.setPointerCapture(e.pointerId);
            list.classList.add('dragging');
            gap(lifted, before, true);
          }
          const [x, y] = [pointer.x - room.left + list.scrollLeft - (from.x - grab.left), pointer.y - room.top + list.scrollTop - (from.y - grab.top)];
          ghost.style.transform = `translate(${x}px, ${y}px) rotate(2deg)`;
          const over = document.elementFromPoint(pointer.x, pointer.y)?.closest('.cell');
          if (!over || over === hole || over.classList.contains('lifted')) return;
          const box = over.getBoundingClientRect();
          const next = Number(over.dataset.n) + (pointer.x < box.left + box.width / 2 ? 0 : 1);
          if (next !== before) { before = next; gap(lifted, before); }
        },
        end() {
          drag = null;
          list.classList.remove('dragging');
          if (!lifted) return;
          putDown(ghost);
          dropped = true;
          setTimeout(() => { dropped = false; });
          if (before && !noop(lifted, before) && !stop.cancelled) drop(lifted, before);
          else flip(() => { for (const p of lifted) cell(p)?.classList.remove('lifted'); hole.remove(); }, { shake: true });
        },
      });
      drag = stop;
    });

    // The cells that were lifted go where the hole is, which is taken away.
    function settle(moved) {
      flip(() => {
        for (const c of moved) { c.classList.remove('lifted'); cells.insertBefore(c, hole); }
        hole.remove();
        grid.nodes = [...cells.children].filter((c) => c.dataset.n && !c.classList.contains('leaving'));
        grid.renumber();
      }, { shake: true });
    }

    function cancel() {
      if (!drag) return false;
      drag.cancelled = true;
      drag();
      return true;
    }

    return { band, gap, settle, cancel, justDropped: () => dropped };
  }

  window.workspaceOrganiseDrag = { watch, noop };
})();
