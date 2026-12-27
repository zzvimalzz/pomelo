// SPDX-License-Identifier: AGPL-3.0-or-later
// Paints the picture of a collage tab from the `collage` of its edit: at once in a small size, so a drag can be followed, as finely as it is seen when it has been left
// alone for a moment, and in full to save it. A classic script that adds window.editorCollagePaint.
(() => {
  const { sizeOf, placesOf, seenIn } = window.editorCollageModel;
  const { paperOf } = window.editorCollageShapes;
  const { draw: drawFramed, reach } = window.editorCollageFrames;
  const { draw: drawPage } = window.editorCollagePatterns;
  const { pictures } = window.editorBackdropDraw;
  const { LONG, sceneOf, moves, run } = window.editorCollageMotion;
  const SMALL = 1280, TINY = 192;
  // The longer side that is painted as long as the view shows no more: nine photos in full take 0.3 s and some 300 MB each time.
  const SCREEN = 2560;
  const SETTLE_MS = 300;
  // How much more than is seen is read of a picture, on each side and in scale, so the next small change needs no reading.
  const SPARE = 0.25;
  // Pictures that are read at a time, which takes two thirds of the time of one after the other.
  const AHEAD = 3;
  // Rows that are read back at a time.
  const BAND = 512;

  const imageOf = ({ width, height, pixels }) => new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length), width, height);

  // A box of a picture, k times as large, as `held` below.
  async function takeFrom(picture, box, k) {
    const x = Math.floor(box.x), y = Math.floor(box.y), w = Math.min(picture.width, Math.ceil(box.x + box.w)) - x, h = Math.min(picture.height, Math.ceil(box.y + box.h)) - y;
    const width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k)), image = await createImageBitmap(imageOf(picture), x, y, w, h, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    image.close();
    return { width, height, pixels: ctx.getImageData(0, 0, width, height).data, of: { x, y, w, h } };
  }

  const wholeOf = ({ width, height }) => ({ x: 0, y: 0, w: width, h: height });
  // A picture that collages can hold: its size; `held`, the pixels at hand, which show the box `of` of it, at first all of it; and two small copies. cut(box, k): reads
  // a box of it k times as large, and is not needed when `held` has every pixel. quick: whether that takes less than half a second.
  async function prepare({ width, height, pixels }, { held = { width, height, pixels, of: wholeOf({ width, height }) }, cut = null, quick = false } = {}) {
    const copy = (from, most) => { const k = Math.min(1, most / Math.max(width, height)), side = (v) => Math.max(1, Math.round(v * k)); return createImageBitmap(from, { resizeWidth: side(width), resizeHeight: side(height), resizeQuality: 'high' }); };
    const small = await copy(imageOf(held), SMALL);
    return { width, height, held, cut, quick, small, tiny: await copy(small, TINY) };
  }

  // What to paint the box `seen` of a picture from, as { image, width, height, of }. What is held is read again when it is too coarse or leaves some of the box out. A
  // file that is gone leaves what there is. exact: read for this alone if that is quick, because scaling what is held a second time costs 3 % of the fine detail.
  async function painted(source, seen, exact) {
    const k = Math.min(1, seen.k), at = source.held.width / source.held.of.w, cut = (box, scale) => source.cut(box, scale).catch(() => null);
    const shows = ({ of }) => of.x <= seen.x + 1 && of.y <= seen.y + 1 && of.x + of.w >= seen.x + seen.w - 1 && of.y + of.h >= seen.y + seen.h - 1;
    if (exact && source.quick && at < 0.999 && Math.abs(at / k - 1) > 0.001) {
      const own = await cut({ x: seen.x, y: seen.y, w: seen.w, h: seen.h }, k);
      if (own) return { ...own, image: imageOf(own) };
    }
    if (!shows(source.held) || at < k * 0.999) {
      const x = Math.max(0, seen.x - seen.w * SPARE), y = Math.max(0, seen.y - seen.h * SPARE);
      const box = { x, y, w: Math.min(source.width, seen.x + seen.w * (1 + SPARE)) - x, h: Math.min(source.height, seen.y + seen.h * (1 + SPARE)) - y };
      source.held = await cut(box, Math.min(1, k * (1 + SPARE))) ?? source.held;
    }
    const { held, small } = source;
    return shows(held) ? { ...held, image: imageOf(held) } : { image: small, width: small.width, height: small.height, of: wholeOf(source) };
  }

  function trace(ctx, points) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
  }
  function fill(ctx, place, image, from, look) {
    const { x, y, w, h, turn, paper, points } = place;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(turn * Math.PI / 180);
    ctx.translate(-w / 2, -h / 2);
    if (paper > 0) {
      // The shadow is not scaled with the canvas.
      const k = paper * Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
      Object.assign(ctx, { shadowColor: 'rgba(30, 20, 10, .34)', shadowBlur: k * 1.1, shadowOffsetY: k * 0.4, fillStyle: '#fff' });
      trace(ctx, paperOf(place));
      ctx.fill();
      ctx.shadowColor = 'transparent';
    }
    const show = () => ctx.drawImage(image, from.x, from.y, from.w, from.h, 0, 0, w, h);
    if ((look.frame !== 'none' && !paper) || place.shade > 0) drawFramed(ctx, place, show, look);
    else { trace(ctx, points); ctx.clip(); show(); }
    ctx.restore();
  }

  // The pictures of the user's for the frame and the page, and small copies of them for drawing while something moves.
  const copies = new Map();
  function smallOf(id) {
    const from = pictures.get(id);
    if (!from || copies.has(id)) return copies.get(id);
    const k = Math.min(1, SMALL / Math.max(from.width, from.height)), copy = new OffscreenCanvas(Math.max(1, Math.round(from.width * k)), Math.max(1, Math.round(from.height * k))), ctx = copy.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, 0, 0, copy.width, copy.height);
    copies.set(id, copy);
    return copy;
  }
  const lookOf = ({ frame, width, tint, ownFrame }, long, of) => ({ frame, width, tint, long, own: frame === 'own' ? of(ownFrame) : null });
  const backOf = ({ pattern, ownPage }, of) => (pattern === 'own' ? of(ownPage) : null);

  // The page of drafts is square and as large as any, and kept: a pattern has too many parts to draw it for each frame.
  const sheet = new OffscreenCanvas(1, 1), sheetInk = sheet.getContext('2d');
  let sheetOf = '';
  function backed(ctx, size, collage) {
    const { pattern, colour } = collage, key = `${pattern} ${colour}`;
    if (pattern === 'plain' || pattern === 'own') { drawPage(ctx, size, collage, backOf(collage, smallOf)); return; }
    if (sheetOf !== key) {
      sheet.width = sheet.height = LONG;
      drawPage(sheetInk, [LONG, LONG], collage);
      sheetOf = key;
    }
    ctx.drawImage(sheet, 0, 0);
  }

  function paint(ctx, { size, page, lead, items, going = items.length }, collage, of) {
    const look = lookOf(collage, Math.max(...size), smallOf);
    ctx.globalAlpha = page;
    backed(ctx, size, collage);
    const rank = (item, i) => (i >= going ? 0 : item.cell?.id === lead ? 2 : 1);
    for (const step of [0, 1, 2]) items.forEach((item, i) => {
      const { cell, place, alpha } = item;
      if (!cell || rank(item, i) !== step) return;
      const image = of(cell.id);
      ctx.globalAlpha = alpha;
      fill(ctx, place, image, seenIn(cell, place, image), look);
    });
  }

  // The graphics card draws frames in half the time and takes more memory for it, so it is left out where there are none.
  const inks = new Map(), inkOf = (card) => inks.get(card) ?? inks.set(card, new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: !card })).get(card);
  function draftOf(scene, collage, sources) {
    const ink = inkOf(collage.frame !== 'none' || collage.layout === 'fan'), { canvas } = ink, [width, height] = scene.size.map(Math.round);
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    else ink.clearRect(0, 0, width, height);
    paint(ink, scene, collage, (id) => sources.get(id).small);
    return { width, height, canvas, get pixels() { return ink.getImageData(0, 0, width, height).data; } };
  }

  // out: how far it reaches past its place.
  function boundsOf({ x, y, w, h, turn }, [width, height], out) {
    if (!turn) { const left = Math.max(0, Math.floor(x - out)), top = Math.max(0, Math.floor(y - out)); return { x: left, y: top, w: Math.min(width, Math.ceil(x + w + out)) - left, h: Math.min(height, Math.ceil(y + h + out)) - top }; }
    const far = Math.hypot(w, h) / 2 + out, left = Math.max(0, Math.floor(x + w / 2 - far)), top = Math.max(0, Math.floor(y + h / 2 - far));
    return { x: left, y: top, w: Math.min(width, Math.ceil(x + w / 2 + far)) - left, h: Math.min(height, Math.ceil(y + h / 2 + far)) - top };
  }

  function rowsOf(pixels, width, { x, y, w }, from, count) {
    const rows = new ImageData(w, count);
    for (let row = 0; row < count; row++) { const at = ((y + from + row) * width + x) * 4; rows.data.set(pixels.subarray(at, at + w * 4), row * w * 4); }
    return rows;
  }

  async function coverPage(pixels, [width, height], collage) {
    const ctx = new OffscreenCanvas(width, Math.min(BAND, height)).getContext('2d', { willReadFrequently: true }), own = backOf(collage, (id) => pictures.get(id));
    for (let top = 0; top < height; top += BAND) {
      ctx.setTransform(1, 0, 0, 1, 0, -top);
      drawPage(ctx, [width, height], collage, own);
      pixels.set(ctx.getImageData(0, 0, width, Math.min(BAND, height - top)).data, top * width * 4);
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
  }

  // The pixels of a collage in this size. exact: see painted. wanted(): whether it is still worth going on; null when it is not.
  async function pageOf(collage, sources, [width, height], wanted, exact = false) {
    const started = performance.now(), pixels = new Uint8Array(width * height * 4);
    const look = lookOf(collage, Math.max(width, height), (id) => pictures.get(id)), plain = collage.pattern === 'plain';
    if (plain) new Uint32Array(pixels.buffer).fill(parseInt(`ff${collage.colour.slice(5, 7)}${collage.colour.slice(3, 5)}${collage.colour.slice(1, 3)}`, 16));
    else await coverPage(pixels, [width, height], collage);
    const places = placesOf(collage, [width, height]).slice(0, collage.cells.length), views = places.map((place, i) => seenIn(collage.cells[i], place, sources.get(collage.cells[i].id))), coming = [];
    for (const [i, place] of places.entries()) {
      if (!wanted()) return null;
      for (let next = coming.length; next < Math.min(places.length, i + AHEAD); next++) coming.push(painted(sources.get(collage.cells[next].id), views[next], exact));
      const seen = views[i], { image: pixelsOf, width: across, height: down, of } = await coming[i];
      coming[i] = null;
      const [[x, w], [y, h]] = [[seen.x - of.x, seen.w, across / of.w, across], [seen.y - of.y, seen.h, down / of.h, down]].map(([from, long, k, most]) => {
        const some = Math.min(most, Math.max(1, Math.round(long * k)));
        return [Math.min(Math.max(0, Math.round(from * k)), most - some), some];
      });
      const image = await createImageBitmap(pixelsOf, x, y, w, h, { resizeWidth: Math.max(1, Math.round(place.w)), resizeHeight: Math.max(1, Math.round(place.h)), resizeQuality: 'high' });
      const box = boundsOf(place, [width, height], place.paper * 6 + reach(place, look)), ctx = new OffscreenCanvas(box.w, box.h).getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = collage.colour;
      ctx.fillRect(0, 0, box.w, box.h);
      if (!collage.boxes || !plain || look.frame !== 'none') for (let row = 0; row < box.h; row += BAND) ctx.putImageData(rowsOf(pixels, width, box, row, Math.min(BAND, box.h - row)), 0, row);
      ctx.translate(-box.x, -box.y);
      fill(ctx, place, image, { x: 0, y: 0, w: image.width, h: image.height }, look);
      image.close();
      for (let top = 0; top < box.h; top += BAND) {
        const { data, height: tall } = ctx.getImageData(0, top, box.w, Math.min(BAND, box.h - top));
        for (let row = 0; row < tall; row++) pixels.set(data.subarray(row * box.w * 4, (row + 1) * box.w * 4), ((box.y + top + row) * width + box.x) * 4);
      }
      // Lets a drag that begins meanwhile have its frames.
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
    window.editorApi.took('collage painted', performance.now() - started, collage.cells.length, Math.max(width, height));
    return pixels;
  }

  // Resolves when the tab shows its newest collage, in all its pixels if the view needs them and otherwise in as many as a screen has.
  async function finish(tab, collage, wait) {
    const run = tab.run = (tab.run ?? 0) + 1, wanted = () => tab.run === run;
    await new Promise((resolve) => { setTimeout(resolve, wait); });
    await tab.motion?.done;
    if (!collage.cells.length) return undefined;
    const size = sizeOf(collage), k = tab.closeUp ? 1 : Math.min(1, SCREEN / Math.max(...size)), [width, height] = size.map((side) => Math.round(side * k));
    const pixels = wanted() ? await pageOf(collage, tab.sources, [width, height], wanted) : null;
    if (!pixels || !wanted()) return tab.painting;
    if (k === 1) tab.pixels = pixels;
    else tab.still = { width, height, pixels };
    rest(tab);
  }
  function rest(tab) {
    if (tab.drawn !== tab.settled || tab.coming || !(tab.pixels || tab.still)) return;
    tab.draft = tab.still;
    window.editorView.renew(tab);
  }

  // Told of each frame that is drawn. zoom: pixels of the screen for each of the picture. Sharpening, noise reduction and grain work on single pixels.
  function look(tab, zoom) {
    if (!tab?.edit.collage) return;
    const { sharpen, noise, grain } = tab.edit;
    tab.closeUp = zoom * Math.max(tab.width, tab.height) > SCREEN || [sharpen, noise, grain].some((v) => v !== 0);
    if (!tab.closeUp || !tab.still || tab.drawn !== tab.settled) return;
    tab.still = null;
    tab.painting = finish(tab, tab.edit.collage, 0);
  }

  // All the pixels of the picture of a tab, which those of a collage are painted for and not kept. exact: see painted.
  async function allOf(tab, exact = false) {
    while (tab.edit.collage && (exact || !tab.pixels)) {
      const { collage } = tab.edit, pixels = await pageOf(collage, tab.sources, sizeOf(collage), () => true, exact);
      if (JSON.stringify(collage) === JSON.stringify(tab.edit.collage)) return pixels;
    }
    return tab.pixels;
  }

  function show(tab, scene) {
    tab.scene = scene;
    tab.draft = draftOf(scene, tab.edit.collage, tab.sources);
    [tab.width, tab.height] = scene.size.map((side) => Math.round(side * scene.long / LONG));
    window.editorView.renew(tab);
  }
  function arrange(tab, atOnce) {
    const { collage } = tab.edit, to = sceneOf(collage, tab.coming?.count ?? 0, tab.across), from = tab.scene;
    const arrive = (scene) => {
      show(tab, scene);
      if (scene !== to) return;
      tab.motion = null;
      [tab.width, tab.height] = sizeOf(collage);
      rest(tab);
    };
    tab.motion?.stop();
    if (atOnce || !from || !tab.texture || !moves(from, to) || matchMedia('(prefers-reduced-motion: reduce)').matches) arrive(to);
    else tab.motion = run(from, to, arrive);
  }
  function expect(tab, coming) {
    const other = coming?.count !== tab.coming?.count;
    tab.coming = coming;
    if (other) arrange(tab);
  }
  function fit(tab, across) {
    if (Math.abs(across * LONG - (tab.across ?? 0)) < 1) return;
    tab.across = across * LONG;
    if (!tab.edit.collage.cells.length && !tab.motion) arrange(tab, true);
  }

  // Brings the picture of a tab in line with its edit, if it is a collage. settled: the edit is a step of the history, and not on its way to one. What was found in
  // the picture as it was before stays with that, for undo.
  function follow(tab, settled) {
    const { collage } = tab.edit, now = JSON.stringify(collage);
    if (!collage) return;
    if (settled && now !== tab.settled) {
      tab.known.set(tab.settled, { mask: tab.mask, found: tab.found });
      Object.assign(tab, { mask: null, found: {}, ...tab.known.get(now), info: null, settled: now, pixels: null, still: null });
      if (tab.cutting !== 'busy') tab.cutting = null;
      [tab.width, tab.height] = sizeOf(collage);
      tab.painting = finish(tab, collage, SETTLE_MS);
    }
    if (now === tab.drawn) return;
    tab.drawn = now;
    arrange(tab, !settled);
  }

  function close({ small, tiny }) {
    small.close();
    tiny.close();
  }
  function forget(tab) {
    tab.run = null;
    tab.painting = null;
    for (const source of tab.sources.values()) close(source);
    tab.sources.clear();
  }

  window.editorCollagePaint = { prepare, takeFrom, trace, paint, smallOf, follow, expect, fit, look, allOf, close, forget };
})();
