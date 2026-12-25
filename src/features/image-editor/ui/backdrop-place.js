// SPDX-License-Identifier: AGPL-3.0-or-later
// Moves the picture on its page while the Backdrop tab is open: by dragging it, with the middle of the page to snap to, or with the arrow keys. A classic script that
// adds window.editorBackdropPlace.
(() => {
  const { el } = window.pomeloUi;
  const { pageOf } = window.editorBackdropModel;
  const view = window.editorView;
  // CSS pixels from the middle within which the picture is drawn to it, and how far a key moves it, in pixels of the picture for each 1000 of the page's long side.
  const SNAP = 6, STEP = 10;
  const clamp = (v) => Math.min(1, Math.max(-1, v));
  const tidy = (v) => Math.round(v * 1e4) / 1e4;

  // As in backdrop.js. settle(): ends a change of the tab that is still going on.
  function create({ tab, isOpen, live, commit, settle }) {
    const mover = el('button', 'mover'), stage = document.getElementById('stage'), drag = window.editorDrag.create(tab);
    mover.type = 'button';
    mover.hidden = true;
    mover.setAttribute('aria-label', 'Picture on its page. Move it with the arrow keys');
    const guides = ['x', 'y'].map((axis) => { const line = el('i', `guide ${axis}`); line.hidden = true; return line; });
    stage.append(mover, ...guides);
    let layout = null;

    const size = () => window.editorGeometry.outputSize(tab().edit.geometry, tab().width, tab().height);
    // How far the picture can go each way from the middle of the page, in its pixels.
    function room() {
      const [w, h] = size(), { width, height } = pageOf(tab().edit.backdrop, w, h);
      return [(width - w) / 2, (height - h) / 2];
    }
    const moveTo = (at) => live({ ...tab().edit.backdrop, at: at.map(tidy) });

    mover.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      settle();
      const free = room(), from = tab().edit.backdrop.at, { zoom } = layout, moved = (m) => [m.clientX - e.clientX, m.clientY - e.clientY];
      drag.start(mover, e, (m) => {
        const by = moved(m), at = from.map((v, i) => (free[i] ? clamp(v + by[i] / zoom / free[i]) : 0)).map((v, i) => (Math.abs(v * free[i] * zoom) < SNAP ? 0 : v));
        guides.forEach((line, i) => { line.hidden = !free[i] || at[i] !== 0; });
        moveTo(at);
      }, (still) => {
        for (const line of guides) line.hidden = true;
        if (still) commit(tab().edit.backdrop, null);
      });
    });
    mover.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!by) return;
      e.preventDefault();
      settle();
      const free = room(), step = STEP * Math.max(...size()) / 1000 * (e.shiftKey ? 10 : 1);
      moveTo(tab().edit.backdrop.at.map((v, i) => (free[i] ? clamp(v + by[i] * step / free[i]) : 0)));
      commit(tab().edit.backdrop, 'backdrop-place');
    });

    function paint() {
      const t = tab(), shown = isOpen() && !!t?.texture && !!layout?.sheet && !layout.comparing && room().some((v) => v > 0);
      mover.hidden = !shown;
      if (!shown) return;
      const [w, h] = size().map((side) => side * layout.zoom), { x, y, sheet } = layout;
      Object.assign(mover.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      Object.assign(guides[0].style, { left: `${sheet.x + sheet.w / 2}px`, top: `${sheet.y}px`, height: `${sheet.h}px` });
      Object.assign(guides[1].style, { top: `${sheet.y + sheet.h / 2}px`, left: `${sheet.x}px`, width: `${sheet.w}px` });
    }
    view.onDraw((next) => { layout = next; paint(); });

    return { paint, settle: drag.end };
  }

  window.editorBackdropPlace = { create };
})();
