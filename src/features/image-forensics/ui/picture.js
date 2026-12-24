// SPDX-License-Identifier: AGPL-3.0-or-later
// The picture in its well: fitted or zoomed, and dragged. The canvas is only as large as the well, whatever the size of the picture. A classic
// script that adds window.forensicsPicture.
(() => {
  const AIR = 28, FOOT = 84;
  const GLIDE_MS = 450;
  const MAX_ZOOM = 32, STEP = 1.4;
  // From here on each pixel of the picture is drawn as a sharp square.
  const CRISP = 1.5;
  // The longest side of the small copy that is drawn when the picture is shown smaller than it is: shrinking 100 megapixels in every frame
  // of a glide would make it stutter.
  const SMALL = 2560;
  const EDGE = 80;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = (t) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

  // A small copy of a picture for drawing it smaller, or the picture itself when it is small enough.
  function shrunk(bitmap) {
    const k = SMALL / Math.max(bitmap.width, bitmap.height);
    return k >= 1 ? bitmap : createImageBitmap(bitmap, { resizeWidth: Math.max(1, Math.round(bitmap.width * k)), resizeHeight: Math.max(1, Math.round(bitmap.height * k)), resizeQuality: 'high' });
  }

  // well: the element it stands in, with canvas. frames: the elements laid over the picture's own place. zoomed(text): called with the zoom in words.
  function create({ well, canvas, frames, zoomed }) {
    const ctx = canvas.getContext('2d');
    let shown = null, view = { scale: 1, x: 0, y: 0 }, fitted = true, glide = 0, drag = null, asked = false;
    const dpr = () => window.devicePixelRatio || 1;

    function fitView() {
      const d = dpr(), w = well.clientWidth * d, h = well.clientHeight * d, { width, height } = shown.full;
      const scale = Math.max(.001, Math.min(1, (w - 2 * AIR * d) / width, (h - (AIR + FOOT) * d) / height));
      return { scale, x: (w - width * scale) / 2, y: AIR * d + (h - (AIR + FOOT) * d - height * scale) / 2 };
    }

    // Some of the picture stays in the well however far it is dragged.
    function held({ scale, x, y }) {
      const d = dpr(), keep = (at, size, room) => Math.min(room - EDGE * d, Math.max(EDGE * d - size, at));
      return { scale, x: keep(x, shown.full.width * scale, well.clientWidth * d), y: keep(y, shown.full.height * scale, well.clientHeight * d) };
    }

    function paint() {
      asked = false;
      if (!shown) return;
      const { full, small } = shown, { scale, x, y } = view, d = dpr(), w = full.width * scale, h = full.height * scale;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = scale < CRISP;
      ctx.imageSmoothingQuality = 'high';
      if (w <= small.width) ctx.drawImage(small, x, y, w, h);
      else {
        const left = Math.max(0, Math.floor(-x / scale)), top = Math.max(0, Math.floor(-y / scale));
        const right = Math.min(full.width, Math.ceil((canvas.width - x) / scale)), bottom = Math.min(full.height, Math.ceil((canvas.height - y) / scale));
        if (right > left && bottom > top) ctx.drawImage(full, left, top, right - left, bottom - top, x + left * scale, y + top * scale, (right - left) * scale, (bottom - top) * scale);
      }
      for (const frame of frames) Object.assign(frame.style, { transform: `translate(${x / d}px, ${y / d}px)`, width: `${w / d}px`, height: `${h / d}px` });
      zoomed(fitted ? 'Fit' : `${Math.round(scale * 100)}%`);
    }
    function draw() { if (!asked) { asked = true; requestAnimationFrame(paint); } }

    // Scale and place move in step, which keeps the point the zoom is about where it is and the way there straight.
    function go(to, smooth) {
      cancelAnimationFrame(glide);
      if (!smooth || calm.matches) { view = to; draw(); return; }
      const from = view, started = performance.now();
      const frame = (now) => {
        const t = Math.min(1, Math.max(0, now - started) / GLIDE_MS), k = ease(t);
        view = { scale: from.scale + (to.scale - from.scale) * k, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
        paint();
        if (t < 1) glide = requestAnimationFrame(frame);
      };
      glide = requestAnimationFrame(frame);
    }

    function fit(smooth) { if (!shown) return; fitted = true; go(fitView(), smooth); }

    // px, py: the point that stays where it is, in the pixels of the canvas.
    function zoomTo(scale, px = canvas.width / 2, py = canvas.height / 2, smooth = true) {
      if (!shown) return;
      const next = Math.min(MAX_ZOOM, Math.max(Math.min(fitView().scale, 1) / 2, scale)), k = next / view.scale;
      fitted = false;
      go(held({ scale: next, x: px - (px - view.x) * k, y: py - (py - view.y) * k }), smooth);
    }

    function resize() {
      const d = dpr();
      canvas.width = Math.max(1, Math.round(well.clientWidth * d));
      canvas.height = Math.max(1, Math.round(well.clientHeight * d));
      if (!shown) return;
      cancelAnimationFrame(glide);
      view = fitted ? fitView() : held(view);
      paint();
    }
    new ResizeObserver(resize).observe(well);

    const pointer = (e) => { const box = well.getBoundingClientRect(), d = dpr(); return [(e.clientX - box.left) * d, (e.clientY - box.top) * d]; };
    const overButtons = (e) => !!e.target.closest('.pill');
    well.addEventListener('pointerdown', (e) => {
      if (!shown || e.button !== 0 || overButtons(e)) return;
      const [px, py] = pointer(e);
      cancelAnimationFrame(glide);
      drag = { x: px - view.x, y: py - view.y };
      well.setPointerCapture(e.pointerId);
    });
    well.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const [px, py] = pointer(e), to = held({ scale: view.scale, x: px - drag.x, y: py - drag.y });
      if (fitted && Math.hypot(to.x - view.x, to.y - view.y) < 3 * dpr()) return;
      fitted = false;
      well.classList.add('panning');
      view = to;
      draw();
    });
    for (const event of ['pointerup', 'pointercancel']) well.addEventListener(event, () => { drag = null; well.classList.remove('panning'); });
    well.addEventListener('dblclick', (e) => { if (overButtons(e)) return; if (fitted) zoomTo(Math.max(1, view.scale * 2), ...pointer(e)); else fit(true); });
    well.addEventListener('wheel', (e) => {
      if (!shown || overButtons(e)) return;
      e.preventDefault();
      zoomTo(view.scale * Math.exp(-e.deltaY / 500), ...pointer(e), false);
    }, { passive: false });

    // picture: { full, small }, or null for none.
    function show(picture) {
      shown = picture;
      cancelAnimationFrame(glide);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (shown) { resize(); fit(false); }
    }

    return { show, fit: () => fit(true), closer: () => zoomTo(view.scale * STEP), further: () => zoomTo(view.scale / STEP), toggle: () => { if (fitted) zoomTo(1); else fit(true); } };
  }

  window.forensicsPicture = { create, shrunk };
})();
