// SPDX-License-Identifier: AGPL-3.0-or-later
// The well: the picture's zoom and pan, the pill with the zoom buttons, Compare, and the view of the Crop tool.
// Zoom is canvas pixels for each picture pixel, so 100 % is one picture pixel for each screen pixel. In the crop view the
// crop frame is fitted in the middle of the well with the rest of the picture darkened round it, and the view glides between the two. The
// marks are on a canvas of their own over the picture. A classic script that adds window.editorView; show(tab) takes a tab
// { width, height, alpha, pixels, mask, edit, view } and keeps its texture while it is on show.
(() => {
  const { bind, fill } = window.editorKeys;
  const panels = window.editorPanel;
  const api = window.editorApi;
  const geometryOf = window.editorGeometry;
  const $ = (id) => document.getElementById(id);
  const well = $('well'), canvas = $('canvas'), marks = $('marks'), snap = $('snap'), stage = $('stage'), checker = $('checker');
  const pill = $('pill'), toolUi = document.getElementsByClassName('toolui');

  const AIR = 32;
  const CROP_AIR = 48;
  // CSS pixels kept free at the bottom of the crop view for the dock of controls that floats over the well.
  const CROP_DOCK = 112;
  // More CSS pixels kept free above and below the picture for the two pills of Markup, which are taller than the one the picture has.
  const MARKUP_ROOM = [16, 104];
  // In a well narrower than this the options of a text take a second row, as high as this.
  const NARROW = 840, ROW = 38;
  // More kept free above and below a page whose sides can be dragged, for its size and for the pill not to cover the lower one.
  const PAGE_ROOM = [14, 40];
  const GLIDE_MS = 450;
  const EDGE = 40;
  const MAX_ZOOM = 8;
  const STEPS = [0.125, 0.25, 1 / 3, 0.5, 2 / 3, 1, 1.5, 2, 3, 4, 6, 8];
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = () => window.devicePixelRatio || 1;

  let renderer = null;
  try { renderer = window.editorRender.create(canvas); } catch { renderer = null; }
  let lost = false;
  let shown = null;
  let frame = 0;
  let tween = 0;
  let comparing = false;
  let tool = null;
  let cropping = false;
  let cropK = 0;
  let roomK = 0;
  let rowK = 0, narrow = false;
  let pageK = 0, pageRoom = false, stopPageRoom = () => {};
  let stopCropGlide = () => {}, stopRoomGlide = () => {}, stopRowGlide = () => {}, stopSettling = () => {};
  let brushing = false;
  let seen = 0, stopSeeing = () => {};
  let held = null;
  let heldPage = null, fromPage = null, stopPageGlide = () => {};
  let settling = null;
  let cropShown = null;
  let placed = null;
  const drawn = [];

  const NEUTRAL = window.editorModel.neutral();
  const { NONE, laid, outlineOf, seeThrough } = window.editorBackdropModel;
  const shownEdit = (tab) => (comparing ? NEUTRAL : tab.edit);
  const geometry = (tab) => shownEdit(tab).geometry;
  const sizeOf = (tab) => geometryOf.outputSize(geometry(tab), tab.width, tab.height);
  // The page the picture is on, with the picture's place on it, in picture pixels.
  const sheetOf = (tab) => laid(shownEdit(tab).backdrop, ...sizeOf(tab)).sheet;
  // The canvas pixels taken from the well's height for the pills, and how far that moves the middle of the picture up.
  const extraRow = () => ROW * ease(rowK);
  const below = () => MARKUP_ROOM[1] + extraRow();
  const above = () => PAGE_ROOM[0] * ease(pageK);
  const taken = () => ((MARKUP_ROOM[0] + below()) * ease(roomK) + (PAGE_ROOM[0] + PAGE_ROOM[1]) * ease(pageK)) * dpr();
  const lift = () => ((below() - MARKUP_ROOM[0]) * ease(roomK) + (PAGE_ROOM[1] - PAGE_ROOM[0]) * ease(pageK)) / 2 * dpr();
  const fitZoom = (tab) => { const { width, height } = sheetOf(tab); return Math.max(0.01, Math.min(1, (canvas.width - 2 * AIR * dpr()) / width, (canvas.height - 2 * AIR * dpr() - taken()) / height)); };
  const zoomOf = (tab) => (tab.view.fit ? fitZoom(tab) : tab.view.zoom);
  // The crop view fills its room with the frame, enlarging a small one.
  const cropRoom = () => [canvas.width - 2 * CROP_AIR * dpr(), canvas.height - (2 * CROP_AIR + CROP_DOCK) * dpr()];
  const cutSize = (tab) => geometryOf.cutSize(geometry(tab), tab.width, tab.height);
  const cropZoom = (tab) => { const [w, h] = cutSize(tab), [rw, rh] = cropRoom(); return Math.max(0.01, Math.min(MAX_ZOOM, rw / w, rh / h)); };
  const viewZoom = (tab) => (cropping ? cropZoom(tab) : zoomOf(tab));
  // The size, in picture pixels, of a frame that fills the room at the largest zoom.
  const cropFloor = () => cropRoom().map((side) => side / MAX_ZOOM);
  const wheelZoom = (e) => Math.exp(-e.deltaY * 0.0015);
  // Starts and ends at rest.
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

  // How far the picture may be pushed from the middle: until its edge is 32 px inside the well on the far side.
  const reach = (extent, space) => Math.max(0, (extent - space) / 2 + AIR * dpr());
  function panRoom(tab, zoom) {
    const { width, height } = sheetOf(tab);
    return [reach(width * zoom, canvas.width), reach(height * zoom, canvas.height - taken())];
  }
  function clampPan(tab, zoom) {
    const [mx, my] = panRoom(tab, zoom);
    tab.view.panX = clamp(tab.view.panX, -mx, mx);
    tab.view.panY = clamp(tab.view.panY, -my, my);
    return mx > 0 || my > 0;
  }

  const want = () => { if (!frame) frame = requestAnimationFrame(draw); };

  // Lays the chequerboard under the page of a picture with clear parts. x, y: the picture's top left corner on the canvas.
  function place(tab, edit, x, y, zoom) {
    const { fill, from } = edit.backdrop, size = sizeOf(tab), { sheet } = laid(edit.backdrop, ...size);
    checker.hidden = (fill && (!from || from.fill)) || !(tab.alpha || seeThrough(edit, ...size) || (from && seeThrough({ ...edit, backdrop: from }, ...size)));
    Object.assign(checker.style, { left: `${(x - sheet.x * zoom) / dpr()}px`, top: `${(y - sheet.y * zoom) / dpr()}px`, width: `${sheet.width * zoom / dpr()}px`, height: `${sheet.height * zoom / dpr()}px` });
  }

  // In the crop view the frame is not rounded to whole pixels, so neither is what the marks are placed by.
  function showMarks(tab, frame, veil, page) {
    const places = geometryOf.places(geometry(tab), tab.width, tab.height, veil ? cutSize(tab) : undefined);
    const ends = veil ? [[0, 0], [tab.width, 0], [tab.width, tab.height], [0, tab.height]].map(places.toShown) : outlineOf(shownEdit(tab), ...sizeOf(tab));
    const outline = ends && ends.map(([x, y]) => [frame.x + x * frame.zoom, frame.y + y * frame.zoom]);
    window.editorMarks.show(marks, [canvas.width, canvas.height], shownEdit(tab).marks, places, frame, veil, outline, page);
  }

  // The frame's place in the turned picture, in picture pixels: its middle and half its size.
  function frameOf(tab) {
    const g = geometry(tab), [boxW, boxH] = geometryOf.turnedSize(g, tab.width, tab.height), c = g.crop;
    return { left: c.x * boxW, top: c.y * boxH, cx: (c.x + c.w / 2) * boxW, cy: (c.y + c.h / 2) * boxH, halfW: c.w * boxW / 2, halfH: c.h * boxH / 2 };
  }

  // Where the crop view looks: at the frame, fitted. While a handle is held the view stays where it was, so the handle follows the
  // pointer, and gives way only as far as it must to keep a growing frame in sight.
  function framed(tab) {
    const f = frameOf(tab), fit = cropZoom(tab);
    if (!held) {
      const target = { zoom: fit, cx: f.cx, cy: f.cy + (CROP_DOCK * dpr()) / 2 / fit };
      return settling ? geometryOf.mix(settling.from, target, ease(settling.t), f.cx, f.cy) : target;
    }
    const zoom = Math.min(held.zoom, fit), [rw, rh] = cropRoom();
    const reachW = rw / 2 / zoom, reachH = rh / 2 / zoom, down = (CROP_DOCK * dpr()) / 2 / zoom;
    return { zoom, cx: clamp(held.cx, f.cx + f.halfW - reachW, f.cx - f.halfW + reachW), cy: clamp(held.cy, f.cy + f.halfH - reachH + down, f.cy - f.halfH + reachH + down) };
  }

  // The crop view and the way to it: `e`, from 0 to 1, is how far the view has glided from the cropped picture at its own zoom and
  // place to the crop view, while the rest of the picture comes into sight round the frame.
  function drawCrop(tab) {
    const f = frameOf(tab), e = ease(cropK), zoom = zoomOf(tab), v = tab.view, sheet = sheetOf(tab), was = shownEdit(tab);
    // The crop is of the picture alone, so its backdrop goes on the way.
    const edit = { ...was, backdrop: e === 1 ? NONE : { ...NONE, from: was.backdrop, share: e } };
    clampPan(tab, zoom);
    cropShown = geometryOf.mix({ zoom, cx: f.left + sheet.width / 2 - sheet.x - v.panX / zoom, cy: f.top + sheet.height / 2 - sheet.y + (lift() - v.panY) / zoom }, framed(tab), e, f.cx, f.cy);
    // Left unrounded, unlike outside the crop view: snapping to whole pixels makes a glide shiver.
    const x = canvas.width / 2 + (f.left - cropShown.cx) * cropShown.zoom, y = canvas.height / 2 + (f.top - cropShown.cy) * cropShown.zoom;
    renderer.draw(tab, { edit, zoom: cropShown.zoom, x, y, veil: e, seen });
    const [w, h] = cutSize(tab).map((side) => side * cropShown.zoom);
    place(tab, edit, x, y, cropShown.zoom);
    showMarks(tab, { x, y, w, h, zoom: cropShown.zoom }, e);
    well.classList.toggle('pan', cropping);
    return { x: x / dpr(), y: y / dpr(), w: w / dpr(), h: h / dpr(), zoom: cropShown.zoom / dpr(), on: cropping && cropK === 1 };
  }

  function stopGlide() {
    stopSettling();
    settling = null;
  }

  // Eases the crop view from `from` to the frame as it is now. A view already there, as after a drag of the picture, starts no glide:
  // one would hold the view back from a frame that moves again while it runs.
  function glideToFrame(from) {
    stopGlide();
    const to = from && shown && framed(shown);
    const there = to && Math.abs(from.zoom / to.zoom - 1) < 0.01 && Math.hypot(from.cx - to.cx, from.cy - to.cy) * to.zoom < 4;
    if (reduced() || !to || there) { want(); return; }
    settling = { from, t: 0 };
    stopSettling = glide(0, 1, (t) => { settling = t < 1 ? { from, t } : null; });
    draw();
  }

  function holdView() {
    if (!shown?.texture || !cropping) return;
    held = framed(shown);
    stopGlide();
  }

  function releaseView() {
    if (!held) return;
    held = null;
    glideToFrame(cropShown);
  }

  // The zoom, and the place of the picture's top left corner on the canvas, outside the crop view.
  function seatOf(tab) {
    const zoom = zoomOf(tab), sheet = sheetOf(tab), left = (canvas.width - Math.round(sheet.width * zoom)) / 2 + tab.view.panX, top = (canvas.height - Math.round(sheet.height * zoom)) / 2 - lift() + tab.view.panY;
    const seat = { zoom, x: Math.round(left + sheet.x * zoom), y: Math.round(top + sheet.y * zoom) };
    if (heldPage) return heldPage = keptIn(tab, heldPage, sheet);
    return fromPage ? mixed(fromPage.seat, seat, ease(fromPage.t), sheet) : seat;
  }
  // While an edge of the page is held the view stays, so the edge follows the pointer. At Fit it gives way as far as it must to keep a growing page in sight, and does
  // not come back until the edge is let go.
  function keptIn(tab, seat, sheet) {
    if (!tab.view.fit) return seat;
    const zoom = Math.min(seat.zoom, fitZoom(tab)), [across, down] = pageEdges();
    const along = (at, middle, before, side, { low, high }) => clamp(middle + (at - middle) * zoom / seat.zoom - before * zoom, low * dpr(), Math.max(low * dpr(), high * dpr() - side * zoom)) + before * zoom;
    return { zoom, x: along(seat.x, canvas.width / 2, sheet.x, sheet.width, across), y: along(seat.y, canvas.height / 2 - lift(), sheet.y, sheet.height, down) };
  }
  function mixed(a, b, t, sheet) {
    const middle = [canvas.width / 2, canvas.height / 2], centred = ({ zoom, x, y }) => ({ zoom, cx: (middle[0] - x) / zoom, cy: (middle[1] - y) / zoom });
    const { zoom, cx, cy } = geometryOf.mix(centred(a), centred(b), t, sheet.width / 2 - sheet.x, sheet.height / 2 - sheet.y);
    return { zoom, x: middle[0] - cx * zoom, y: middle[1] - cy * zoom };
  }

  // Where an edge of the page is kept in the well, as { low, high } for each axis in CSS pixels.
  const pageEdges = () => [{ low: AIR, high: well.clientWidth - AIR }, { low: AIR + above(), high: well.clientHeight - taken() / dpr() + above() - AIR }];
  function holdPage() {
    stopPageGlide();
    heldPage = seatOf(shown);
    fromPage = null;
    return pageEdges();
  }

  function setPageRoom(on) {
    if (on === pageRoom) return;
    pageRoom = on;
    stopPageRoom();
    stopPageRoom = glide(pageK, on ? 1 : 0, (k) => { pageK = k; });
  }

  // Lets the view go to where it would be with the page as it is now. A zoomed one stays where it is.
  function releasePage() {
    if (!heldPage) return;
    const seat = heldPage, v = shown?.view;
    heldPage = null;
    if (!v) return;
    if (!v.fit) {
      const now = seatOf(shown);
      v.panX += seat.x - now.x;
      v.panY += seat.y - now.y;
    }
    fromPage = { seat, t: 0 };
    stopPageGlide = glide(0, 1, (t) => { fromPage = t < 1 ? { seat, t } : null; });
  }

  function draw() {
    frame = 0;
    const tab = shown;
    if (!renderer || lost || !tab?.texture) { checker.hidden = true; marks.width = 0; zoomMenu.paint(); return; }
    let layout;
    if (cropping || cropK > 0) layout = drawCrop(tab);
    else {
      if (!heldPage) well.classList.toggle('pan', clampPan(tab, zoomOf(tab)));
      const { zoom, x, y } = seatOf(tab), [w, h] = sizeOf(tab).map((side) => Math.round(side * zoom)), sheet = sheetOf(tab), edit = shownEdit(tab);
      renderer.draw(tab, { edit, zoom, x, y, seen });
      place(tab, edit, x, y, zoom);
      showMarks(tab, { x, y, w, h, zoom }, 0, { x: x - sheet.x * zoom, y: y - sheet.y * zoom, w: sheet.width * zoom, h: sheet.height * zoom });
      const k = zoom / dpr();
      layout = { on: false, comparing, x: x / dpr(), y: y / dpr(), zoom: k, sheet: { x: x / dpr() - sheet.x * k, y: y / dpr() - sheet.y * k, w: sheet.width * k, h: sheet.height * k } };
    }
    placed = layout;
    for (const listener of drawn) listener(layout);
    zoomMenu.paint();
  }

  function resize() {
    const d = dpr();
    const width = Math.max(1, Math.round(well.clientWidth * d)), height = Math.max(1, Math.round(well.clientHeight * d));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    if (well.clientWidth < NARROW !== narrow) {
      narrow = !narrow;
      stopRowGlide();
      stopRowGlide = glide(rowK, narrow ? 1 : 0, (k) => { rowK = k; });
    }
    draw();
  }
  new ResizeObserver(resize).observe(well);

  function gpuState() {
    const off = !renderer || lost || !!shown?.gpu;
    well.classList.toggle('gpu-off', off);
    $('gpu').hidden = !off;
    pill.classList.toggle('away', off || !!tool);
    pill.inert = off || !!tool;
    for (const part of toolUi) part.inert = part.classList.toggle('away', off || !part.dataset.for.split(' ').includes(tool));
    panels.setOff(off);
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; gpuState(); });

  // The texture lives only while its tab is on show; the pixels stay with the tab to make it again.
  function show(tab, how) {
    if (shown && shown !== tab && shown.texture) { renderer.drop(shown.texture); shown.texture = null; }
    shown = tab;
    comparing = false;
    stopGlide();
    stopPageGlide();
    held = heldPage = fromPage = null;
    if (tab && cropping) Object.assign(tab.view, { fit: true, panX: 0, panY: 0 });
    if (tab && !tab.texture && !tab.gpu) {
      if (renderer && !lost && renderer.fits(tab.width, tab.height)) tab.texture = renderer.upload(tab, tab.edit.redact);
      else tab.gpu = true;
    }
    zoomMenu.close();
    gpuState();
    draw();
    if (how === 'first') stage.classList.add('first');
    else if (how === 'switch' && !reduced()) stage.animate([{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }

  // Takes the picture of a tab from its pixels again, when they have changed.
  function renew(tab) {
    if (tab !== shown || !tab.texture) return;
    renderer.drop(tab.texture);
    tab.texture = renderer.upload(tab, tab.edit.redact);
    want();
  }

  function dispose(tab) {
    if (tab.texture) renderer.drop(tab.texture);
    tab.texture = null;
    if (shown === tab) shown = null;
  }

  // Copies the frame on screen over the picture and fades it out, so the change made next appears to melt in. The frame is drawn again
  // first, because a canvas that has been shown may already be cleared.
  function crossfade(ms) {
    if (reduced() || !shown?.texture) return;
    draw();
    snap.width = canvas.width;
    snap.height = canvas.height;
    for (const layer of [canvas, marks]) if (layer.width) snap.getContext('2d').drawImage(layer, 0, 0);
    snap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'linear' });
  }

  const compare = $('compare');
  function setCompare(on) {
    if (comparing === on || !shown?.texture || tool) return;
    crossfade(120);
    comparing = on;
    compare.classList.toggle('held', on);
    draw();
  }
  compare.addEventListener('pointerdown', (e) => { if (e.button === 0) setCompare(true); });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) compare.addEventListener(type, () => setCompare(false));
  window.addEventListener('blur', () => setCompare(false));

  // Runs `update`, which changes the edit of the tab on show, and shows the result. `how` says what the user did ({ turn: 1 or -1 }, or
  // { flip: 'h' or 'v' }) so the picture can move from where it was to where it is, and a zoomed picture keeps what was in view.
  function change(update, how) {
    if (!shown?.texture) { update(); return; }
    const before = viewZoom(shown), v = shown.view, from = cropShown;
    update();
    if (how?.turn) [v.panX, v.panY] = how.turn > 0 ? [-v.panY, v.panX] : [v.panY, -v.panX];
    if (how?.flip) v[how.flip === 'h' ? 'panX' : 'panY'] *= -1;
    cancelAnimationFrame(tween);
    if (cropping && !how && !held) glideToFrame(from);
    else {
      if (how) stopGlide();
      draw();
    }
    if (reduced() || !how) return;
    const first = how.turn ? { transform: `rotate(${-90 * how.turn}deg) scale(${before / viewZoom(shown)})` } : { transform: how.flip === 'h' ? 'scaleX(-1)' : 'scaleY(-1)' };
    stage.animate([first, { transform: 'none' }], how.turn ? { duration: 320, easing: 'cubic-bezier(.2, .9, .25, 1.12)' } : { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }

  // The view that shows `zoom` ('fit' or a number) with the point (px, py), measured from the middle of the well in canvas pixels, held still.
  function target(zoom, px = 0, py = 0) {
    const fit = fitZoom(shown);
    if (zoom === 'fit' || zoom <= fit * 1.001) return { fit: true, zoom: fit, x: 0, y: 0 };
    const next = clamp(zoom, fit, MAX_ZOOM), k = next / zoomOf(shown);
    return { fit: false, zoom: next, x: (shown.view.panX - px) * k + px, y: (shown.view.panY - py) * k + py };
  }

  function apply(to) {
    Object.assign(shown.view, { fit: to.fit, zoom: to.zoom, panX: to.x, panY: to.y });
    want();
  }

  // Zoom at once, for the mouse wheel, which follows the hand.
  function zoomNow(zoom, px, py) {
    cancelAnimationFrame(tween);
    apply(target(zoom, px, py));
  }

  // Glides the view to { fit, zoom, x, y }. curve(t): how far it has come at the time t; both run from 0 to 1.
  function travel(to, ms, curve) {
    cancelAnimationFrame(tween);
    if (reduced()) { apply(to); return; }
    const v = shown.view, from = { zoom: zoomOf(shown), x: v.panX, y: v.panY }, started = performance.now();
    v.fit = false;
    const step = (now) => {
      const t = Math.min(1, (now - started) / ms), far = curve(t);
      if (t === 1) { apply(to); draw(); return; }
      v.zoom = from.zoom * (to.zoom / from.zoom) ** far;
      v.panX = from.x + (to.x - from.x) * far;
      v.panY = from.y + (to.y - from.y) * far;
      draw();
      tween = requestAnimationFrame(step);
    };
    tween = requestAnimationFrame(step);
  }

  // Zoom with a short glide, for the buttons, the keys and the double-click.
  function zoomTo(zoom, px, py) {
    if (shown?.texture && !cropping) travel(target(zoom, px, py), 220, (t) => 1 - (1 - t) ** 3);
  }

  // Moves a zoomed picture so that a point of it is in the middle, when it is out of sight or close to the edge.
  function showPoint([px, py]) {
    const x = placed.x + px * placed.zoom, y = placed.y + py * placed.zoom, v = shown.view, w = well.clientWidth, h = well.clientHeight;
    if (v.fit || (x > EDGE && x < w - EDGE && y > EDGE && y < h - EDGE)) return;
    const zoom = zoomOf(shown), [mx, my] = panRoom(shown, zoom), d = dpr();
    travel({ fit: false, zoom, x: clamp(v.panX + (w / 2 - x) * d, -mx, mx), y: clamp(v.panY + (h / 2 - y) * d, -my, my) }, GLIDE_MS, ease);
  }

  const here = () => (shown ? zoomOf(shown) : 1);
  const zoomIn = () => zoomTo(STEPS.find((s) => s > here() * 1.01) ?? MAX_ZOOM);
  const zoomOut = () => zoomTo([...STEPS].reverse().find((s) => s < here() * 0.99) ?? 'fit');
  const onCollage = (e) => !!e.target.closest('.cells');
  const aboutPointer = (e) => { const b = well.getBoundingClientRect(), d = dpr(); return [(e.clientX - b.left - b.width / 2) * d, (e.clientY - b.top - b.height / 2) * d + lift()]; };

  well.addEventListener('wheel', (e) => {
    if (!shown?.texture || (!e.ctrlKey && ((!tool && !brushing && !onCollage(e)) || cropping))) return;
    e.preventDefault();
    if (cropping) return;
    if (e.ctrlKey) { zoomNow(here() * wheelZoom(e), ...aboutPointer(e)); return; }
    // Markup, Redact, the brushes of Background and the pictures of a collage take the drag that pans outside them, so there the wheel pans.
    cancelAnimationFrame(tween);
    shown.view.panX -= e.deltaX * dpr();
    shown.view.panY -= e.deltaY * dpr();
    want();
  }, { passive: false });

  well.addEventListener('dblclick', (e) => {
    if (e.target.closest('.pill, .zmenu, .veil, .lines span, .tag, .selbar') || !shown?.texture || tool || brushing || onCollage(e)) return;
    zoomTo(shown.view.fit ? 1 : 'fit', ...aboutPointer(e));
  });

  well.addEventListener('pointerdown', (e) => {
    if (!well.classList.contains('pan') || tool || brushing || onCollage(e) || e.button !== 0 || e.target.closest('.pill, .zmenu, .veil, .lines span, .tag, .selbar, .mover, .h')) return;
    cancelAnimationFrame(tween);
    well.setPointerCapture(e.pointerId);
    well.classList.add('panning');
    const d = dpr(), v = shown.view, from = { x: e.clientX * d - v.panX, y: e.clientY * d - v.panY };
    const move = (m) => { v.panX = m.clientX * d - from.x; v.panY = m.clientY * d - from.y; want(); };
    const up = () => { well.classList.remove('panning'); well.removeEventListener('pointermove', move); well.removeEventListener('pointerup', up); };
    well.addEventListener('pointermove', move);
    well.addEventListener('pointerup', up);
  });

  fill(compare, 'compare', 'Compare', 'compare');
  fill($('zoomout'), 'minus', 'Zoom out', 'zoomOut');
  fill($('zoomin'), 'plus', 'Zoom in', 'zoomIn');
  $('zoomout').onclick = zoomOut;
  $('zoomin').onclick = zoomIn;
  $('gpuicon').innerHTML = window.pomeloUi.icon('image');

  const zoomMenu = window.editorZoomMenu.create({ choose: (zoom) => zoomTo(zoom), state: () => ({ fit: !shown || shown.view.fit, zoom: here(), floor: shown ? fitZoom(shown) : 0 }) });

  bind('fit', () => zoomTo('fit'));
  bind('actualSize', () => zoomTo(1));
  bind('zoomIn', zoomIn);
  bind('zoomOut', zoomOut);
  bind('escape', () => {
    if (zoomMenu.isOpen()) zoomMenu.close();
    else if (tool) return false;
    else if (panels.isFull()) api.fullScreen(false);
    else return false;
    return true;
  });

  // Takes a value evenly from `from` to `to`, giving each step to `use`, and draws it. Returns what stops it.
  function glide(from, to, use) {
    let id = 0;
    const started = performance.now(), still = reduced() || !shown?.texture;
    const step = (now) => {
      const t = still ? 1 : Math.min(1, (now - started) / GLIDE_MS);
      use(from + (to - from) * t);
      draw();
      if (t < 1) id = requestAnimationFrame(step);
    };
    if (still) step();
    else id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }

  // Glides the view to the crop view (on) or back to the cropped picture; the zoom and the pill follow. The view of a zoomed picture is
  // let go when the crop view is reached, and stays at Fit afterwards.
  function setCropping(on) {
    if (cropping === on) return;
    cropping = on;
    stopCropGlide();
    if (!on) held = null;
    stopCropGlide = glide(cropK, on ? 1 : 0, (k) => {
      cropK = k;
      if (k === 1 && shown) Object.assign(shown.view, { fit: true, panX: 0, panY: 0 });
    });
  }

  // Gives the well to a tool ('crop', 'markup', 'redact' or 'image'), or back to the picture with null.
  function setTool(next) {
    const was = tool;
    tool = next;
    well.dataset.tool = next ?? '';
    zoomMenu.close();
    setCropping(next === 'crop');
    gpuState();
    if (next === 'markup' || was === 'markup') { stopRoomGlide(); stopRoomGlide = glide(roomK, next === 'markup' ? 1 : 0, (k) => { roomK = k; }); }
    panels.setTool(next);
  }

  // Whether a drag draws while no tool has the well.
  function setBrushing(on) {
    brushing = on;
    well.classList.toggle('brushing', on);
  }

  // Lets the background that was removed come into sight or go: `to` and `from` are how much of it is seen, from 0 to 1.
  function showRemoved(to, from = seen) {
    stopSeeing();
    seen = from;
    draw();
    stopSeeing = glide(0, 1, (t) => { seen = from + (to - from) * ease(t); });
  }

  // The point of the shown picture under the pointer.
  function pointAt(e) {
    const box = well.getBoundingClientRect();
    return [(e.clientX - box.left - placed.x) / placed.zoom, (e.clientY - box.top - placed.y) / placed.zoom];
  }

  // A small copy of the picture on show as `edit` shows it, for the histogram and the preset tiles; null while there is no picture to
  // read.
  const sample = (edit, size) => (renderer && !lost && shown?.texture ? renderer.sample(shown, edit, size) : null);
  // The same of any tab, drawn from a small copy of its picture { width, height, pixels }.
  function face(tab, small, size) {
    if (!renderer || lost) return null;
    const picture = { ...tab, draft: small };
    picture.texture = renderer.upload(picture, tab.edit.redact);
    const made = renderer.sample(picture, tab.edit, size);
    renderer.drop(picture.texture);
    return made;
  }
  const warm = async () => { if (renderer && !lost) await renderer.warm(); };

  window.editorView = { show, renew, dispose, change, crossfade, sample, face, warm, setCompare, setTool, setBrushing, showRemoved, holdView, releaseView, holdPage, releasePage, setPageRoom, cropFloor, extraRow, wheelZoom, ease, glideMs: GLIDE_MS, redraw: want, pointAt, showPoint, onDraw: (listener) => drawn.push(listener) };
})();
