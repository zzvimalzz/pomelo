// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the dock stands: at the bottom, top, left or right middle of the document area. The grip at its start end is dragged, or moved
// with the arrow keys, and the dock settles on the nearest of the four places. A classic script that adds window.workspaceDockPlace.
(() => {
  const { el } = window.pomeloUi;
  const SIDES = ['bottom', 'top', 'left', 'right'];
  const KEYS = { ArrowDown: 'bottom', ArrowUp: 'top', ArrowLeft: 'left', ArrowRight: 'right' };
  const area = () => document.querySelector('.well');
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // How far the pointer is from the edge of `box` that the dock stands at.
  function edgeDistance(e, box) {
    return { bottom: box.bottom - e.clientY, top: e.clientY - box.top, left: e.clientX - box.left, right: box.right - e.clientX }[area().dataset.dock];
  }

  // The edge the pointer is closest to, wherever it is along that edge. Measured to the middle of the edges, a pointer near the bottom
  // corner still belonged to the side the dock came from. A pointer past an edge counts as at it.
  function nearest(x, y, width, height) {
    const gap = { bottom: height - y, top: y, left: x, right: width - x };
    return SIDES.reduce((best, side) => (gap[side] < gap[best] ? side : best));
  }

  // The dock's size in a row and in a column, so each place marked while dragging is the size of the dock that lands there. Transitions
  // are held off while the layout is switched to measure it, or the labels and the fold button would start to move. The page grid's
  // padding follows the dock, so its scroll is put back in case the switch cut it short.
  function sizes(dock) {
    const was = area().dataset.dock;
    const grid = document.querySelector('.pgrid');
    const scrolled = grid.scrollTop;
    dock.classList.add('measuring');
    const measure = (side) => { area().dataset.dock = side; return [dock.offsetWidth, dock.offsetHeight]; };
    const row = measure('bottom');
    const column = measure('left');
    area().dataset.dock = was;
    grid.scrollTop = scrolled;
    dock.classList.remove('measuring');
    return { bottom: row, top: row, left: column, right: column };
  }

  // Puts the dock at `side` and eases it over from where it was, then tells the main process so the place is kept.
  function settleAt(dock, side) {
    const from = dock.getBoundingClientRect();
    dock.classList.remove('dragging');
    dock.style.left = '';
    dock.style.top = '';
    const changed = side !== area().dataset.dock;
    area().dataset.dock = side;
    const to = dock.getBoundingClientRect();
    if (!calm()) {
      const move = `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px)`;
      const glide = dock.animate([{ transform: move }, { transform: 'none' }], { duration: 480, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      dock.classList.add('placing');
      glide.onfinish = glide.oncancel = () => dock.classList.remove('placing');
    }
    if (changed) window.workspaceApi.setDock(side);
  }

  function attach(dock, grip, start) {
    grip.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      down.preventDefault();
      start();
      const bounds = area().getBoundingClientRect();
      const box = dock.getBoundingClientRect();
      const grabX = down.clientX - box.left;
      const grabY = down.clientY - box.top;
      const size = sizes(dock);
      const spots = SIDES.map((side) => {
        const spot = el('div', `snap ${side}`);
        Object.assign(spot.style, { width: `${size[side][0]}px`, height: `${size[side][1]}px` });
        return [side, spot];
      });
      area().append(...spots.map(([, spot]) => spot));
      grip.setPointerCapture(down.pointerId);
      dock.classList.add('dragging');
      let side = null;

      const follow = (move) => {
        dock.style.left = `${move.clientX - bounds.left - grabX}px`;
        dock.style.top = `${move.clientY - bounds.top - grabY}px`;
        side = nearest(move.clientX - bounds.left, move.clientY - bounds.top, bounds.width, bounds.height);
        for (const [name, spot] of spots) spot.classList.toggle('on', name === side);
      };
      const drop = () => {
        grip.removeEventListener('pointermove', follow);
        grip.removeEventListener('pointerup', drop);
        grip.removeEventListener('pointercancel', drop);
        window.removeEventListener('blur', drop);
        for (const [, spot] of spots) spot.remove();
        settleAt(dock, side);
      };
      grip.addEventListener('pointermove', follow);
      grip.addEventListener('pointerup', drop);
      grip.addEventListener('pointercancel', drop);
      // Alt+Tab or a screenshot tool takes the focus mid-drag and the pointerup never arrives, which left the dock floating and the places marked.
      window.addEventListener('blur', drop);
      follow(down);
    });
    grip.addEventListener('keydown', (e) => {
      const side = KEYS[e.key];
      if (!side) return;
      e.preventDefault();
      if (side !== area().dataset.dock) { start(); settleAt(dock, side); }
    });
  }

  window.workspaceDockPlace = { attach, edgeDistance };
})();
