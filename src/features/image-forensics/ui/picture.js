// SPDX-License-Identifier: AGPL-3.0-or-later
// The picture in its well: fitted or zoomed, and dragged, with a view of it (views.js) in its place, or only inside the lens. The canvas is
// only as large as the well, whatever the size of the picture. A classic script that adds window.forensicsPicture.
(() => {
  const placing = window.forensicsPlacing;
  const FOOT = 84;
  const GLIDE_MS = 450, IRIS_MS = 700, FADE_MS = 250;
  const LENS = 120;
  const MAX_ZOOM = 32, STEP = 1.4;
  // From here on each pixel of the picture is drawn as a sharp square.
  const CRISP = 1.5;
  // The longest side of the small copy that is drawn when the picture is shown smaller than it is: shrinking 100 megapixels in every frame
  // of a glide would make it stutter.
  const SMALL = 2560;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = (t) => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

  // How many times smaller the small copy of a view is.
  const factorOf = (width, height) => Math.ceil(Math.max(width, height) / SMALL);

  // A small copy of a picture for drawing it smaller, or the picture itself when it is small enough.
  function shrunk(bitmap) {
    const k = SMALL / Math.max(bitmap.width, bitmap.height);
    return k >= 1 ? bitmap : createImageBitmap(bitmap, { resizeWidth: Math.max(1, Math.round(bitmap.width * k)), resizeHeight: Math.max(1, Math.round(bitmap.height * k)), resizeQuality: 'high' });
  }

  // A view is laid over the picture as a layer: { look, small, part, most }. `small` is a bitmap of the whole view, factorOf() times smaller than
  // the picture, `part` is { bitmap, area } for what is in the well, or null, `look` is what views.js draws it by, and `most` says that a point
  // stands for the furthest pixel under it, which would fade if the layer were made smaller on the screen.
  function free(layer) {
    layer?.small.close();
    layer?.part?.bitmap.close();
  }

  // well: the element it stands in, with canvas. frames: the elements laid over the picture's own place. ring: the edge of the lens.
  // zoomed(text): called with the zoom in words. sharpen(look, area): resolves a bitmap of that area of a view, or null.
  // placed({ x, y, w, h }): called with where the picture stands in the well. moved(at): called when it was zoomed or dragged, with what follow()
  // of another one takes.
  function create({ well, canvas, frames, ring, zoomed, sharpen, placed = () => {}, moved = () => {} }) {
    // Chromium keeps up to 300 MB of the bitmaps that the graphics card has drawn, also after the window is closed. An animation would fill that,
    // so a frame that takes the place of another is drawn without the card, on `kept`.
    const screen = canvas.getContext('2d'), kept = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    let ctx = screen, another = false, many = false;
    let shown = null, view = { scale: 1, x: 0, y: 0 }, fitted = true, glide = 0, drag = null, asked = false, led = false, foot = FOOT, rooms = {}, beside = 0;
    let layer = null, iris = null, lens = false, pointed = null, sharpening = false;
    // The picture, and how it was seen, while something with a size of its own stands in its place.
    let behind = null;
    const dpr = () => window.devicePixelRatio || 1;

    const room = () => { const d = dpr(); return { w: well.clientWidth * d, h: well.clientHeight * d, d, foot, whole: beside > 0, ...(beside > 1 && placing.IN_GRID) }; };
    const size = () => shown.size ?? shown.full, fitView = () => placing.fit(size(), room());
    const held = (at) => placing.held(at, size(), room());
    const inWell = () => placing.inWell(view, size(), room());

    // The area to draw a view of for this zoom, with room to drag, or null when its small copy is sharp enough.
    function wanted(most) {
      const factor = Math.max(1, Math[most ? 'ceil' : 'floor'](1 / view.scale)), { x, y, w, h } = inWell(), { width, height } = size();
      if ((!most && factor >= shown.factor) || w < 1 || h < 1) return null;
      const left = Math.max(0, Math.floor((x - w / 4) / factor) * factor), top = Math.max(0, Math.floor((y - h / 4) / factor) * factor);
      return { x: left, y: top, w: Math.min(width, Math.ceil(x + w * 1.25)) - left, h: Math.min(height, Math.ceil(y + h * 1.25)) - top, factor };
    }

    const fillsWell = (area) => placing.covers(area, inWell());

    function sharpenPart() {
      const area = layer && !glide && !sharpening ? wanted(layer.most) : null, has = layer?.part?.area;
      if (!area || (has && (layer.most ? has.factor === area.factor : has.factor <= area.factor) && fillsWell(has))) return;
      const mine = layer;
      sharpening = true;
      sharpen(mine.look, area).then((bitmap) => {
        sharpening = false;
        if (!bitmap) return;
        if (mine === layer) {
          mine.part?.bitmap.close();
          mine.part = { bitmap, area };
        } else bitmap.close();
        drawAnother();
      });
    }

    // Draws what is in the well of a bitmap that covers an area of the picture.
    function put(bitmap, area) {
      const { scale, x, y } = view, across = area.w / bitmap.width, down = area.h / bitmap.height;
      const left = Math.max(0, Math.floor((-x / scale - area.x) / across)), top = Math.max(0, Math.floor((-y / scale - area.y) / down));
      const right = Math.min(bitmap.width, Math.ceil(((canvas.width - x) / scale - area.x) / across)), bottom = Math.min(bitmap.height, Math.ceil(((canvas.height - y) / scale - area.y) / down));
      if (right > left && bottom > top) ctx.drawImage(bitmap, left, top, right - left, bottom - top, x + (area.x + left * across) * scale, y + (area.y + top * down) * scale, (right - left) * across * scale, (bottom - top) * down * scale);
    }

    // The picture itself for null.
    function drawView(one) {
      const { full, small, factor } = shown, { width, height } = size(), whole = { x: 0, y: 0, w: width, h: height };
      if (!one) { put(width * view.scale <= small.width ? small : full, whole); return; }
      const part = one.most || view.scale * factor > 1 ? one.part : null;
      if (!part || !fillsWell(part.area)) put(one.small, whole);
      if (part) put(part.bitmap, part.area);
    }

    function drawInside([x, y], radius) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.clip();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawView(layer);
      ctx.restore();
    }

    // Where the pointer was last, or a place over the picture before it was ever in the well.
    const lensAt = () => pointed ?? [canvas.width / 2, canvas.height * .38];

    function paint() {
      asked = false;
      if (!shown) return;
      const { scale, x, y } = view, d = dpr(), w = size().width * scale, h = size().height * scale, lensed = lens && !!layer, still = another;
      another = false;
      ctx = still ? kept : screen;
      if (still) [kept.canvas.width, kept.canvas.height] = [canvas.width, canvas.height];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = scale < CRISP;
      ctx.imageSmoothingQuality = 'high';
      drawView(lensed ? null : iris ? iris.from : layer);
      if (lensed) drawInside(lensAt(), LENS * d);
      else if (iris) drawInside([x + w / 2, y + h / 2], Math.hypot(w, h) / 2 * iris.open);
      if (still) screen.putImageData(kept.getImageData(0, 0, canvas.width, canvas.height), 0, 0);
      if (ring) ring.hidden = !lensed;
      if (lensed) ring.style.transform = `translate(${lensAt()[0] / d}px, ${lensAt()[1] / d}px)`;
      sharpenPart();
      for (const frame of frames) Object.assign(frame.style, { transform: `translate(${x / d}px, ${y / d}px)`, width: `${w / d}px`, height: `${h / d}px` });
      zoomed(fitted ? 'Fit' : `${Math.round(scale * 100)}%`);
      placed({ x: x / d, y: y / d, w: w / d, h: h / d });
      if (!led) moved({ ...placing.relative(view, size(), room()), fitted, foot, beside });
    }
    function draw() { if (!asked) { asked = true; requestAnimationFrame(paint); } }
    function drawAnother() { another = many; draw(); }

    function stop() { cancelAnimationFrame(glide); glide = 0; }

    // Scale and place move in step, which keeps the point the zoom is about where it is and the way there straight.
    function go(to, smooth) {
      stop();
      if (!smooth || calm.matches) { view = to; draw(); return; }
      const from = view, started = performance.now();
      const frame = (now) => {
        const t = Math.min(1, Math.max(0, now - started) / GLIDE_MS), k = ease(t);
        view = { scale: from.scale + (to.scale - from.scale) * k, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
        glide = t < 1 ? requestAnimationFrame(frame) : 0;
        paint();
      };
      glide = requestAnimationFrame(frame);
    }

    function fit(smooth) { if (!shown) return; fitted = true; go(fitView(), smooth); }

    // px, py: the point that stays where it is, in the pixels of the canvas. By default what is under the lens, or in the middle.
    function zoomTo(scale, [px, py] = lens && layer ? lensAt() : [canvas.width / 2, canvas.height / 2], smooth = true) {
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
      stop();
      view = fitted ? fitView() : held(view);
      paint();
    }
    new ResizeObserver(resize).observe(well);

    const pointer = (e) => { const box = well.getBoundingClientRect(), d = dpr(); return [(e.clientX - box.left) * d, (e.clientY - box.top) * d]; };
    well.addEventListener('pointerdown', (e) => {
      if (!shown || e.button !== 0) return;
      const [px, py] = pointer(e);
      stop();
      drag = { x: px - view.x, y: py - view.y };
      well.setPointerCapture(e.pointerId);
    });
    well.addEventListener('pointermove', (e) => {
      pointed = pointer(e);
      if (lens && layer) draw();
      if (!drag) return;
      const [px, py] = pointer(e), to = held({ scale: view.scale, x: px - drag.x, y: py - drag.y });
      if (fitted && Math.hypot(to.x - view.x, to.y - view.y) < 3 * dpr()) return;
      fitted = false;
      well.classList.add('panning');
      view = to;
      draw();
    });
    for (const event of ['pointerup', 'pointercancel']) well.addEventListener(event, () => { drag = null; well.classList.remove('panning'); });
    well.addEventListener('dblclick', (e) => { if (fitted) zoomTo(Math.max(1, view.scale * 2), pointer(e)); else fit(true); });
    well.addEventListener('wheel', (e) => {
      if (!shown) return;
      e.preventDefault();
      zoomTo(view.scale * Math.exp(-e.deltaY / 500), pointer(e), false);
    }, { passive: false });

    function shutIris() {
      if (!iris) return;
      cancelAnimationFrame(iris.frame);
      free(iris.from);
      iris = null;
    }

    // Shows a bitmap that does not lie over the picture in its place, until the next look().
    function stand(bitmap) {
      if (behind) shown.full.close();
      else {
        look(null, false);
        behind = { shown, view, fitted };
      }
      const again = shown !== behind.shown;
      shown = { full: bitmap, small: bitmap, factor: 1 };
      if (again) { drawAnother(); return; }
      fit(false);
      if (!calm.matches) canvas.animate({ opacity: [0, 1] }, FADE_MS);
    }
    function leave() {
      if (!behind) return;
      const was = behind;
      shown.full.close();
      behind = null;
      ({ shown, fitted } = was);
      go(fitted ? fitView() : held(was.view), false);
    }

    // Puts a layer in the place of the one on show, or for null the picture itself, and frees the old one. smooth: it opens from the middle.
    function look(next, smooth) {
      leave();
      shutIris();
      const from = layer;
      layer = next;
      if (!smooth || lens || calm.matches || from === next) {
        free(from);
        drawAnother();
        return;
      }
      const started = performance.now();
      const frame = (now) => {
        const t = Math.min(1, Math.max(0, now - started) / IRIS_MS);
        iris.open = ease(t);
        if (t < 1) iris.frame = requestAnimationFrame(frame);
        else shutIris();
        paint();
      };
      iris = { from, open: 0, frame: requestAnimationFrame(frame) };
    }

    function setLens(on) {
      shutIris();
      lens = on;
      draw();
    }

    function reserve(what, height) {
      const was = foot;
      rooms[what] = height;
      foot = FOOT + Object.values(rooms).reduce((sum, room) => sum + room);
      if (shown && fitted && foot !== was) go(fitView(), true);
    }

    // picture: { full, small, factor }, or null for none. size: what the picture has when `full` is only a copy.
    function show(picture) {
      look(null, false);
      [shown, lens, rooms, foot] = [picture, false, {}, FOOT];
      if (ring) ring.hidden = true;
      stop();
      screen.clearRect(0, 0, canvas.width, canvas.height);
      if (shown) { resize(); fit(false); }
    }

    // Another frame or page in the place of the one on show, where that is, unless it has another size. The view of the old one stays over it until
    // the next is drawn.
    function swap(picture) {
      const { width, height } = (behind?.shown ?? shown).full, same = picture.full.width === width && picture.full.height === height;
      if (behind) {
        behind.shown = picture;
        behind.fitted ||= !same;
        return;
      }
      if (!same) look(null, false);
      shown = picture;
      if (!same) fit(false);
      drawAnother();
    }

    // The picture on show with rows added at its bottom, or without them again.
    function grow(picture) {
      look(null, false);
      shown = picture;
      fit(true);
    }

    function follow(at) {
      if (!shown) return;
      stop();
      ({ foot, fitted, beside } = at);
      [view, led] = [held(placing.placed(at, size(), room())), true];
      paint();
      led = false;
    }

    return { show, follow, redraw: draw, setBeside: (many) => { if (beside !== many) { beside = many; if (shown) go(fitted ? fitView() : held(view), false); } }, setMany: (on) => { many = on; }, swap, grow, look, stand, setLens, reserve, wanted, fit: () => fit(true), closer: () => zoomTo(view.scale * STEP), further: () => zoomTo(view.scale / STEP), toggle: () => { if (fitted) zoomTo(1); else fit(true); } };
  }

  window.forensicsPicture = { create, shrunk, factorOf, free };
})();
