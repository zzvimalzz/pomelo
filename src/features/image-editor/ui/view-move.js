// SPDX-License-Identifier: AGPL-3.0-or-later
// Zooming and panning the picture in the well: the wheel, the double-click, the drag, the buttons of the pill and their keys. A classic script that adds window.editorViewMove.
(() => {
  const { bind, fill } = window.editorKeys;
  const $ = (id) => document.getElementById(id);
  const EDGE = 40;
  const STEPS = [0.125, 0.25, 1 / 3, 0.5, 2 / 3, 1, 1.5, 2, 3, 4, 6, 8];
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
  const { reducedMotion } = window.pomeloUi;
  const dpr = () => window.devicePixelRatio || 1;
  const wheelZoom = (e) => Math.exp(-e.deltaY * 0.0015);

  // `view` is what view.js knows of the picture on show: its tab, its place and what has hold of the well.
  function create(well, view) {
    let tween = 0;

    // The view that shows `zoom` ('fit' or a number) with the point (px, py), measured from the middle of the well in canvas pixels, held still.
    function target(zoom, px = 0, py = 0) {
      const fit = view.fitZoom(view.tab());
      if (zoom === 'fit' || zoom <= fit * 1.001) return { fit: true, zoom: fit, x: 0, y: 0 };
      const next = clamp(zoom, fit, view.maxZoom), k = next / view.zoomOf(view.tab());
      return { fit: false, zoom: next, x: (view.tab().view.panX - px) * k + px, y: (view.tab().view.panY - py) * k + py };
    }

    function apply(to) {
      Object.assign(view.tab().view, { fit: to.fit, zoom: to.zoom, panX: to.x, panY: to.y });
      view.want();
    }

    // Zoom at once, for the mouse wheel, which follows the hand.
    function zoomNow(zoom, px, py) {
      cancelAnimationFrame(tween);
      apply(target(zoom, px, py));
    }

    // Glides the view to { fit, zoom, x, y }. curve(t): how far it has come at the time t; both run from 0 to 1.
    function travel(to, ms, curve) {
      cancelAnimationFrame(tween);
      if (reducedMotion()) { apply(to); return; }
      const v = view.tab().view, from = { zoom: view.zoomOf(view.tab()), x: v.panX, y: v.panY }, started = performance.now();
      v.fit = false;
      const step = (now) => {
        const t = Math.min(1, (now - started) / ms), far = curve(t);
        if (t === 1) { apply(to); view.draw(); return; }
        v.zoom = from.zoom * (to.zoom / from.zoom) ** far;
        v.panX = from.x + (to.x - from.x) * far;
        v.panY = from.y + (to.y - from.y) * far;
        view.draw();
        tween = requestAnimationFrame(step);
      };
      tween = requestAnimationFrame(step);
    }

    // Zoom with a short glide, for the buttons, the keys and the double-click.
    function zoomTo(zoom, px, py) {
      if (view.tab()?.texture && !view.cropping()) travel(target(zoom, px, py), 220, (t) => 1 - (1 - t) ** 3);
    }

    // Moves a zoomed picture so that a point of it is in the middle, when it is out of sight or close to the edge.
    function showPoint([px, py]) {
      const x = view.placed().x + px * view.placed().zoom, y = view.placed().y + py * view.placed().zoom, v = view.tab().view, w = well.clientWidth, h = well.clientHeight;
      if (v.fit || (x > EDGE && x < w - EDGE && y > EDGE && y < h - EDGE)) return;
      const zoom = view.zoomOf(view.tab()), [mx, my] = view.panRoom(view.tab(), zoom), d = dpr();
      travel({ fit: false, zoom, x: clamp(v.panX + (w / 2 - x) * d, -mx, mx), y: clamp(v.panY + (h / 2 - y) * d, -my, my) }, view.glideMs, view.ease);
    }

    const here = () => (view.tab() ? view.zoomOf(view.tab()) : 1);
    const zoomIn = () => zoomTo(STEPS.find((s) => s > here() * 1.01) ?? view.maxZoom);
    const zoomOut = () => zoomTo([...STEPS].reverse().find((s) => s < here() * 0.99) ?? 'fit');
    const onCollage = (e) => !!e.target.closest('.cells');
    const aboutPointer = (e) => { const b = well.getBoundingClientRect(), d = dpr(); return [(e.clientX - b.left - b.width / 2) * d, (e.clientY - b.top - b.height / 2) * d + view.lift()]; };

    well.addEventListener('wheel', (e) => {
      if (!view.tab()?.texture || (!e.ctrlKey && ((!view.tool() && !view.brushing() && !onCollage(e)) || view.cropping()))) return;
      e.preventDefault();
      if (view.cropping()) return;
      if (e.ctrlKey) { zoomNow(here() * wheelZoom(e), ...aboutPointer(e)); return; }
      // Markup, Redact, the brushes of Background and the pictures of a collage take the drag that pans outside them, so there the wheel pans.
      cancelAnimationFrame(tween);
      view.tab().view.panX -= e.deltaX * dpr();
      view.tab().view.panY -= e.deltaY * dpr();
      view.want();
    }, { passive: false });

    well.addEventListener('dblclick', (e) => {
      if (e.target.closest('.pill, .zmenu, .veil, .lines span, .tag, .selbar') || !view.tab()?.texture || view.tool() || view.brushing() || onCollage(e)) return;
      zoomTo(view.tab().view.fit ? 1 : 'fit', ...aboutPointer(e));
    });

    well.addEventListener('pointerdown', (e) => {
      if (!well.classList.contains('pan') || view.tool() || view.brushing() || onCollage(e) || e.button !== 0 || e.target.closest('.pill, .zmenu, .veil, .lines span, .tag, .selbar, .mover, .h')) return;
      cancelAnimationFrame(tween);
      well.setPointerCapture(e.pointerId);
      well.classList.add('panning');
      const d = dpr(), v = view.tab().view, from = { x: e.clientX * d - v.panX, y: e.clientY * d - v.panY };
      const move = (m) => { v.panX = m.clientX * d - from.x; v.panY = m.clientY * d - from.y; view.want(); };
      const up = () => { well.classList.remove('panning'); well.removeEventListener('pointermove', move); well.removeEventListener('pointerup', up); };
      well.addEventListener('pointermove', move);
      well.addEventListener('pointerup', up);
    });

    fill($('zoomout'), 'minus', 'Zoom out', 'zoomOut');
    fill($('zoomin'), 'plus', 'Zoom in', 'zoomIn');
    $('zoomout').onclick = zoomOut;
    $('zoomin').onclick = zoomIn;

    bind('fit', () => zoomTo('fit'));
    bind('actualSize', () => zoomTo(1));
    bind('zoomIn', zoomIn);
    bind('zoomOut', zoomOut);

    return { zoomTo, showPoint, here, stop: () => cancelAnimationFrame(tween) };
  }

  window.editorViewMove = { create, wheelZoom };
})();
