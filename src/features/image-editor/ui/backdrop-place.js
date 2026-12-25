// SPDX-License-Identifier: AGPL-3.0-or-later
// What is dragged on the picture while the Backdrop tab is open: the picture on its page, with the middle of the page to snap to, or with the arrow keys, and the
// sides and corners of a free page. A classic script that adds window.editorBackdropPlace.
(() => {
  const { el } = window.pomeloUi;
  const { pageOf, movedTo, pulled, hasRoom } = window.editorBackdropModel;
  const view = window.editorView;
  // CSS pixels from the middle within which the picture is drawn to it, and how far a key moves it, in pixels of the picture for each 1000 of its long side.
  const SNAP = 6, STEP = 10;
  // The CSS pixels a ms that an edge of the page can be pulled past where the view keeps it. The view gives way to it, so the page goes on growing while the pointer is
  // held there.
  const PUSH = 0.35;

  // As in backdrop.js. settle(): ends a change of the tab that is still going on. adjusting(): whether a drag moves the image behind the picture instead.
  function create({ tab, isOpen, live, commit, settle, adjusting }) {
    const mover = el('button', 'mover'), stage = document.getElementById('stage'), drag = window.editorDrag.create(tab);
    mover.type = 'button';
    mover.hidden = true;
    const guides = ['x', 'y'].map((axis) => { const line = el('i', `guide ${axis}`); line.hidden = true; return line; });
    const frame = el('div', 'frame pageframe');
    for (const handle of ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e']) { const grip = el('b', `h ${handle}`); grip.dataset.h = handle; frame.append(grip); }
    stage.append(mover, ...guides, frame);
    let layout = null;

    const now = () => tab().edit.backdrop;
    const size = () => window.editorGeometry.outputSize(tab().edit.geometry, tab().width, tab().height);
    const page = () => pageOf(now(), ...size());

    mover.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      settle();
      const start = now(), sides = size(), { x, y, width, height } = page(), middle = [(width - sides[0]) / 2, (height - sides[1]) / 2], { zoom } = layout;
      drag.start(mover, e, (m) => {
        const at = [x + (m.clientX - e.clientX) / zoom, y + (m.clientY - e.clientY) / zoom].map((v, i) => (Math.abs(v - middle[i]) * zoom < SNAP ? middle[i] : v));
        guides.forEach((line, i) => { line.hidden = !middle[i] || at[i] !== middle[i]; });
        live(movedTo(start, ...sides, ...at));
      }, (still) => {
        for (const line of guides) line.hidden = true;
        if (still) commit(now(), null);
      });
    });
    mover.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!by) return;
      e.preventDefault();
      settle();
      const from = page(), step = Math.max(1, STEP * Math.max(...size()) / 1000) * (e.shiftKey ? 10 : 1), [dx, dy] = by.map((v) => v * step);
      if (!e.ctrlKey) commit(movedTo(now(), ...size(), from.x + dx, from.y + dy), 'backdrop-place');
      else if (now().page === 'free') commit(pulled(now(), ...size(), from, dx ? 'e' : 's', dx, dy, null), 'backdrop-place');
    });

    frame.addEventListener('pointerdown', (e) => {
      const handle = e.target.dataset.h;
      if (!handle || e.button !== 0) return;
      settle();
      const start = now(), sides = size(), from = page(), began = performance.now();
      const edge = [[layout.sheet.x, layout.sheet.w], [layout.sheet.y, layout.sheet.h]].map(([low, long], i) => low + (handle.includes('es'[i]) ? long : 0));
      const seen = [(edge[0] - layout.x) / layout.zoom, (edge[1] - layout.y) / layout.zoom];
      const room = view.holdPage();
      let pointer = e, id = 0, last = began, slowest = 0;
      const follow = (time) => {
        const took = Math.max(0, time - last), push = PUSH * took;
        slowest = Math.max(slowest, took);
        last = time;
        const by = [[pointer.clientX - e.clientX, layout.x], [pointer.clientY - e.clientY, layout.y]].map(([moved, origin], i) => {
          const at = Math.min(Math.max(edge[i] + moved, Math.min(room[i].low, edge[i]) - push), Math.max(room[i].high, edge[i]) + push);
          return (at - origin) / layout.zoom - seen[i];
        });
        live(pulled(start, ...sides, from, handle, ...by, pointer.shiftKey ? from.width / from.height : null));
      };
      const step = (time) => { follow(time); id = requestAnimationFrame(step); };
      frame.classList.add('dragging');
      id = requestAnimationFrame(step);
      drag.start(e.target, e, (m) => { pointer = m; }, (still) => {
        cancelAnimationFrame(id);
        frame.classList.remove('dragging');
        // The pointer may have moved since the last frame.
        if (still) { follow(performance.now()); commit(now(), null); }
        view.releasePage();
        window.editorApi.took('page resized', performance.now() - began, slowest);
      });
    });

    function position() {
      const t = tab(), free = t?.edit.backdrop.page === 'free', shown = isOpen() && !!t?.texture && !!layout?.sheet && !layout.comparing && !adjusting();
      mover.hidden = !shown || !(free || hasRoom(t.edit.backdrop, ...size()));
      frame.classList.toggle('on', shown && free);
      mover.setAttribute('aria-label', `Picture on its page. Move it with the arrow keys${free ? ', and size the page with Ctrl and the arrow keys' : ''}`);
      if (!shown) return;
      const [w, h] = size().map((side) => side * layout.zoom), { x, y, sheet } = layout;
      Object.assign(mover.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      Object.assign(frame.style, { left: `${sheet.x}px`, top: `${sheet.y}px`, width: `${sheet.w}px`, height: `${sheet.h}px` });
      Object.assign(guides[0].style, { left: `${sheet.x + sheet.w / 2}px`, top: `${sheet.y}px`, height: `${sheet.h}px` });
      Object.assign(guides[1].style, { top: `${sheet.y + sheet.h / 2}px`, left: `${sheet.x}px`, width: `${sheet.w}px` });
    }
    view.onDraw((next) => { layout = next; position(); });
    function paint() {
      view.setPageRoom(isOpen() && tab()?.edit.backdrop.page === 'free');
      position();
    }

    return { paint, settle: drag.end };
  }

  window.editorBackdropPlace = { create };
})();
