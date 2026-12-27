// SPDX-License-Identifier: AGPL-3.0-or-later
// The board of the Collage tab: a place for each picture that a collage can hold, and a fruit that fills with them. A tile is dragged onto another picture to swap the two or
// moved with the arrow keys, and its cross or Delete takes it out. A classic script that adds window.editorCollageTray.
(() => {
  const { el, icon } = window.pomeloUi;
  const { MOST } = window.editorCollageModel;
  const { traced } = window.editorBackdropModel;
  const { fruit } = window.editorCollageShapes;
  const { MOVE_MS, EASING } = window.editorCollageMotion;
  const RADIUS = 10;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function meter() {
    const root = el('div', 'count'), text = el('span'), segments = fruit(MOST, [48, 48], 46, [0.67, 0.087, 0.1]).map(({ x, y, points }) => `<path d="M${points.map(([px, py]) => `${(x + px).toFixed(2)} ${(y + py).toFixed(2)}`).join('L')}Z"/>`);
    root.setAttribute('role', 'img');
    root.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${segments.join('')}</svg>`;
    root.append(text);
    const paths = root.querySelectorAll('path');
    return {
      el: root,
      paint(has, coming) {
        paths.forEach((path, i) => { path.classList.toggle('on', i < has); path.classList.toggle('lit', i >= has && i < has + coming); });
        text.textContent = `${has + coming}/${MOST}`;
        root.setAttribute('aria-label', `${has} of ${MOST} pictures`);
      },
    };
  }

  // press(e, node, i, face): one is pressed, as in collage-carry.js. move(from, to), take(i), select(i), add(): what the keys and the buttons ask for.
  // Returns { el, paint, mark, release }: paint(ids, sources, coming) shows these pictures, coming being { count, reading } for those about to be put in or null;
  // mark({ from, over, selected }) shows which one is carried, under it or chosen; release(i, { x, y }) lets the next paint move a tile from there.
  function create({ press, move, take, select, add }) {
    const root = el('div'), grid = el('div', 'tray'), said = el('p', 'said'), plus = el('button', 'slot addtile'), rest = [plus, ...Array.from({ length: MOST - 1 }, () => el('div', 'slot'))], count = meter();
    grid.setAttribute('role', 'list');
    grid.setAttribute('aria-label', 'Pictures');
    said.setAttribute('role', 'status');
    plus.type = 'button';
    plus.title = 'Add pictures';
    plus.setAttribute('aria-label', plus.title);
    plus.onclick = add;
    root.append(grid, said);
    const tiles = new Map();
    let shown = [], from = null;

    function tileOf(id, image) {
      const node = el('div', 'thumb'), canvas = el('canvas'), off = el('button', 'off'), at = () => shown.indexOf(id);
      node.setAttribute('role', 'listitem');
      node.tabIndex = 0;
      off.type = 'button';
      off.tabIndex = -1;
      off.innerHTML = icon('close');
      off.title = 'Take out';
      off.setAttribute('aria-label', off.title);
      off.onclick = () => take(at());
      node.append(canvas, off);
      node.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        press(e, node, at(), () => {
          const { left, top, width, height } = node.getBoundingClientRect();
          return { box: { x: left, y: top, w: width, h: height }, outline: traced(RADIUS / width * 200, width, height), draw: (ctx) => ctx.drawImage(canvas, 0, 0, ctx.canvas.width, ctx.canvas.height) };
        });
      });
      node.addEventListener('keydown', (e) => {
        const i = at(), to = i + ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key] ?? 0);
        if (e.key === 'Delete' || e.key === 'Backspace') take(i);
        else if (e.key === 'Enter' || e.key === ' ') select(i);
        else if (to === i) return;
        else if (to >= 0 && to < shown.length) {
          move(i, to);
          said.textContent = `${to + 1} of ${shown.length}`;
        }
        e.preventDefault();
        e.stopPropagation();
      });
      const side = canvas.width = canvas.height = Math.round(48 * devicePixelRatio), k = side / Math.min(image.width, image.height);
      Object.assign(canvas.getContext('2d'), { imageSmoothingQuality: 'high' }).drawImage(image, (side - image.width * k) / 2, (side - image.height * k) / 2, image.width * k, image.height * k);
      return node;
    }

    function paint(ids, sources, coming) {
      const boxOf = (node) => { const { left, top } = node.getBoundingClientRect(); return [left, top]; };
      const was = new Map(shown.map((id) => [id, boxOf(tiles.get(id))])), focused = document.activeElement, at = shown.findIndex((id) => tiles.get(id).contains(focused));
      for (const id of shown) if (!ids.includes(id)) tiles.delete(id);
      for (const id of ids) if (!tiles.has(id)) tiles.set(id, tileOf(id, sources.get(id).tiny));
      if (ids.join() !== shown.join() || !plus.isConnected) grid.replaceChildren(...ids.map((id) => tiles.get(id)), ...rest.slice(0, MOST - ids.length), count.el);
      shown = [...ids];
      plus.disabled = !!coming?.reading;
      plus.innerHTML = coming?.reading ? '<i class="spin"></i>' : icon('plus');
      rest.forEach((slot, i) => slot.classList.toggle('lit', i < (coming?.count ?? 0)));
      count.paint(ids.length, coming?.count ?? 0);
      ids.forEach((id, i) => {
        const node = tiles.get(id), released = from?.id === id;
        node.dataset.at = i;
        node.setAttribute('aria-label', `Picture ${i + 1} of ${ids.length}. Move it with the arrow keys, take it out with Delete`);
        const start = released ? from.at : was.get(id), to = boxOf(node);
        if (reduced() || (start && start[0] === to[0] && start[1] === to[1])) return;
        const frames = start ? [{ transform: `translate(${start[0] - to[0]}px, ${start[1] - to[1]}px)`, zIndex: released ? 2 : 1 }, { transform: 'none', zIndex: released ? 2 : 1 }] : [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }];
        node.animate(frames, { duration: MOVE_MS, easing: EASING });
      });
      from = null;
      // Putting the tiles in another order takes the focus from the one that had it.
      if (at >= 0 && document.activeElement !== focused) (focused.isConnected ? focused : tiles.get(ids[Math.min(at, ids.length - 1)]) ?? plus).focus({ preventScroll: true });
    }
    function mark(marks) {
      shown.forEach((id, i) => { for (const [name, on] of Object.entries({ away: marks.from, over: marks.over, sel: marks.selected })) tiles.get(id).classList.toggle(name, i === on); });
    }
    function release(i, { x, y }) {
      const { offsetWidth: w, offsetHeight: h } = tiles.get(shown[i]);
      from = { id: shown[i], at: [x - w / 2, y - h / 2] };
    }

    return { el: root, paint, mark, release };
  }

  window.editorCollageTray = { create };
})();
