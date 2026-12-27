// SPDX-License-Identifier: AGPL-3.0-or-later
// Carries a picture of a collage: it is lifted off its place as a small card that follows the pointer, and flies home when it is let go where no other picture is. A classic
// script that adds window.editorCollageCarry.
(() => {
  const { el } = window.pomeloUi;
  const { EASING } = window.editorCollageMotion;
  const THRESHOLD = 4, CARD = 128;
  const HOME_MS = 320;

  function lift(e, { box, outline, draw }) {
    const node = el('div', 'carry'), canvas = el('canvas'), k = Math.min(1, CARD / Math.max(box.w, box.h)), from = [e.clientX, e.clientY], held = [from[0] - box.x, from[1] - box.y];
    [canvas.width, canvas.height] = [box.w, box.h].map((side) => Math.max(1, Math.round(side * devicePixelRatio)));
    draw(canvas.getContext('2d'));
    canvas.style.clipPath = `polygon(${outline.map(([x, y]) => `${x}px ${y}px`).join()})`;
    Object.assign(node.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, transformOrigin: `${held[0]}px ${held[1]}px` });
    node.append(canvas);
    document.body.append(node);
    // Without a layout in between there is nothing for the transition to start from.
    node.getBoundingClientRect();
    node.style.scale = k;
    node.classList.add('up');
    return {
      follow(m) { node.style.translate = `${m.clientX - from[0]}px ${m.clientY - from[1]}px`; },
      at: (m) => ({ x: m.clientX + (box.w / 2 - held[0]) * k, y: m.clientY + (box.h / 2 - held[1]) * k, side: Math.max(box.w, box.h) * k }),
      remove: () => node.remove(),
      async home() {
        const { translate, scale } = getComputedStyle(node);
        node.classList.remove('up');
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) await node.animate([{ translate, scale }, { translate: '0 0', scale: 1 }], { duration: HOME_MS, easing: EASING, fill: 'forwards' }).finished;
        node.remove();
      },
    };
  }

  const pictureAt = ({ clientX, clientY }) => Number(document.elementsFromPoint(clientX, clientY).find((node) => node.dataset?.at)?.dataset.at ?? -1);

  function create({ tab, mark, swap, select }) {
    const drag = window.editorDrag.create(tab);
    let holding = null;

    function follow(target, e, move, done) {
      const began = performance.now(), mine = holding = {};
      let last = began, slowest = 0, id = 0;
      const step = (time) => { slowest = Math.max(slowest, time - last); last = time; id = requestAnimationFrame(step); };
      id = requestAnimationFrame(step);
      drag.start(target, e, move, (same) => {
        cancelAnimationFrame(id);
        if (holding === mine) holding = null;
        done(same);
        window.editorApi.took('collage changed', performance.now() - began, tab()?.edit.collage?.cells.length, slowest);
      });
    }

    function press(e, node, i, face, pan) {
      let card = null, moved = false, over = -1, now = e, target = null;
      const escape = (k) => {
        if (k.key !== 'Escape' || !moved) return;
        k.preventDefault();
        k.stopImmediatePropagation();
        over = -1;
        drag.end();
      };
      window.addEventListener('keydown', escape, true);
      follow(node, e, (m) => {
        now = m;
        if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < THRESHOLD) return;
        moved = true;
        if (!card && pan?.move(m)) return;
        if (!card) {
          card = lift(e, face());
          mark({ from: i, selected: -1 });
        }
        card.follow(m);
        const next = pictureAt(m);
        target = document.elementFromPoint(m.clientX, m.clientY);
        if (next === over || (next === i && over < 0)) return;
        over = next === i ? -1 : next;
        mark({ over });
      }, async (same) => {
        window.removeEventListener('keydown', escape, true);
        if (!card) {
          if (moved) pan.done(same);
          else if (same) select(i);
          return;
        }
        if (same && over >= 0) {
          card.remove();
          mark({ from: -1, over: -1 });
          swap(i, over, card.at(now), target);
          return;
        }
        mark({ over: -1 });
        await card.home();
        if (!holding) mark({ from: -1 });
      });
    }

    return { press, follow, holding: () => !!holding, end: drag.end };
  }

  window.editorCollageCarry = { create };
})();
