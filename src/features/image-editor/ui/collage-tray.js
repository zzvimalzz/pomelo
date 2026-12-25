// SPDX-License-Identifier: AGPL-3.0-or-later
// The tray of the Collage tab: a tile for each picture, in the order they have in the collage. A tile is dragged to another place or moved with the arrow keys, and its
// cross or Delete takes it out. A classic script that adds window.editorCollageTray.
(() => {
  const { el, icon } = window.pomeloUi;
  const MOVE_MS = 220;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // scroller: what scrolls the tray. grab(): a picture is about to be dragged. moved(from, to): it has another place, and drop(took) when it is let go. move(from, to), take(i),
  // add(): what the keys and the buttons ask for. draw(id): resolves what to draw on the tile of a picture, an ImageBitmap or null.
  // Returns { el, paint, settle }: paint(ids, { least, most, busy }) shows these pictures.
  function create({ scroller, grab, moved, drop, move, take, add, draw }) {
    const root = el('div'), grid = el('div', 'tray'), said = el('p', 'said'), plus = el('button', 'addtile');
    grid.setAttribute('role', 'list');
    grid.setAttribute('aria-label', 'Pictures');
    said.setAttribute('role', 'status');
    plus.type = 'button';
    plus.innerHTML = icon('plus');
    plus.title = 'Add or drop pictures';
    plus.setAttribute('aria-label', plus.title);
    plus.onclick = add;
    root.append(grid, said);
    const tiles = new Map();
    let shown = [], stopDrag = null;

    function tileOf(id) {
      const node = el('div', 'thumb'), canvas = el('canvas'), off = el('button', 'off');
      node.setAttribute('role', 'listitem');
      node.tabIndex = 0;
      off.type = 'button';
      off.tabIndex = -1;
      off.innerHTML = icon('close');
      off.title = 'Take out';
      off.setAttribute('aria-label', off.title);
      off.onclick = () => take(shown.indexOf(id));
      node.append(canvas, off);
      node.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        grab();
        stopDrag = window.pomeloReorder.start(e, node, shown.map((other) => tiles.get(other).node), scroller, {
          moved,
          done(at, took) {
            stopDrag = null;
            if (at !== null) drop(took);
          },
        });
      });
      node.addEventListener('keydown', (e) => {
        const at = shown.indexOf(id), to = at + ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key] ?? 0);
        if (e.key === 'Delete' || e.key === 'Backspace') { if (!off.hidden) take(at); }
        else if (to === at) return;
        else if (to >= 0 && to < shown.length) {
          move(at, to);
          said.textContent = `${to + 1} of ${shown.length}`;
        }
        e.preventDefault();
        e.stopPropagation();
      });
      return { node, canvas, off, face: null };
    }

    async function face(id, tile) {
      const image = await draw(id);
      if (!image || tile.face === image) return;
      tile.face = image;
      const { canvas } = tile, side = Math.round(canvas.clientWidth * devicePixelRatio) || image.width, k = Math.max(side / image.width, side / image.height);
      canvas.width = canvas.height = side;
      canvas.getContext('2d').drawImage(image, (side - image.width * k) / 2, (side - image.height * k) / 2, image.width * k, image.height * k);
    }

    function paint(ids, { least, most, busy }) {
      if (stopDrag) return;
      const was = new Map(shown.map((id) => [id, tiles.get(id).node.getBoundingClientRect()])), focused = document.activeElement, at = shown.findIndex((id) => tiles.get(id).node.contains(focused));
      for (const id of shown) {
        tiles.get(id).node.style.transform = '';
        if (!ids.includes(id)) tiles.delete(id);
      }
      for (const id of ids) if (!tiles.has(id)) tiles.set(id, tileOf(id));
      if (ids.join() !== shown.join() || !plus.isConnected) grid.replaceChildren(...ids.map((id) => tiles.get(id).node), plus);
      shown = [...ids];
      plus.hidden = ids.length >= most;
      plus.disabled = busy;
      plus.classList.toggle('busy', busy);
      ids.forEach((id, i) => {
        const tile = tiles.get(id), { node, off } = tile;
        off.hidden = ids.length <= least;
        node.setAttribute('aria-label', `Picture ${i + 1} of ${ids.length}. Move it with the arrow keys${off.hidden ? '' : ', take it out with Delete'}`);
        face(id, tile);
        const from = was.get(id), to = node.getBoundingClientRect();
        if (!from || reduced() || !to.width || (from.x === to.x && from.y === to.y)) return;
        node.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      });
      // Putting the tiles in another order takes the focus from the one that had it.
      if (at >= 0 && document.activeElement !== focused) (focused.isConnected ? focused : tiles.get(ids[Math.min(at, ids.length - 1)])?.node ?? plus).focus({ preventScroll: true });
    }

    return { el: root, paint, settle: () => stopDrag?.() };
  }

  window.editorCollageTray = { create };
})();
