// SPDX-License-Identifier: AGPL-3.0-or-later
// Paints the picture of a collage tab from the `collage` of its edit: at once in a small size, so a drag can be followed, as finely as it is seen when it has been left
// alone for a moment, and in full to save it. A classic script that adds window.editorCollagePaint.
(() => {
  const { sizeOf, rectsOf, seenIn } = window.editorCollageModel;
  const { roundOf } = window.editorBackdropModel;
  // The longer sides of the smaller size, and of the copy of each picture that it is painted from.
  const DRAFT = 1280, SMALL = 1280;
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
  // A picture that collages can hold: its size; `held`, the pixels at hand, which show the box `of` of it, at first all of it; and the small copy. cut(box, k): reads
  // a box of it k times as large, and is not needed when `held` has every pixel. quick: whether that takes less than half a second.
  async function prepare({ width, height, pixels }, { held = { width, height, pixels, of: wholeOf({ width, height }) }, cut = null, quick = false } = {}) {
    const k = Math.min(1, SMALL / Math.max(width, height)), side = (v) => Math.max(1, Math.round(v * k));
    return { width, height, held, cut, quick, small: await createImageBitmap(imageOf(held), { resizeWidth: side(width), resizeHeight: side(height), resizeQuality: 'high' }) };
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

  function fill(ctx, { x, y, w, h }, corners, image, from) {
    const round = roundOf(corners, w, h);
    ctx.save();
    if (round) {
      ctx.beginPath();
      round.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py)));
      ctx.clip();
    }
    ctx.drawImage(image, from.x, from.y, from.w, from.h, x, y, w, h);
    ctx.restore();
  }

  const canvas = new OffscreenCanvas(1, 1), draftInk = canvas.getContext('2d', { willReadFrequently: true });
  function draftOf(collage, sources) {
    const size = sizeOf(collage), k = Math.min(1, DRAFT / Math.max(...size)), [width, height] = size.map((side) => Math.round(side * k));
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    draftInk.fillStyle = collage.colour;
    draftInk.fillRect(0, 0, width, height);
    rectsOf(collage, [width, height]).forEach((rect, i) => {
      const cell = collage.cells[i], { small } = sources.get(cell.id);
      fill(draftInk, rect, collage.corners, small, seenIn(cell, rect, small));
    });
    return { width, height, pixels: draftInk.getImageData(0, 0, width, height).data };
  }

  // The pixels of a collage in this size. exact: see painted. wanted(): whether it is still worth going on; null when it is not.
  async function pageOf(collage, sources, [width, height], wanted, exact = false) {
    const started = performance.now(), pixels = new Uint8Array(width * height * 4);
    new Uint32Array(pixels.buffer).fill(parseInt(`ff${collage.colour.slice(5, 7)}${collage.colour.slice(3, 5)}${collage.colour.slice(1, 3)}`, 16));
    const rects = rectsOf(collage, [width, height]), views = rects.map((rect, i) => seenIn(collage.cells[i], rect, sources.get(collage.cells[i].id))), coming = [];
    for (const [i, rect] of rects.entries()) {
      if (!wanted()) return null;
      for (let next = coming.length; next < Math.min(rects.length, i + AHEAD); next++) coming.push(painted(sources.get(collage.cells[next].id), views[next], exact));
      const seen = views[i], { image: pixelsOf, width: across, height: down, of } = await coming[i];
      coming[i] = null;
      const [[x, w], [y, h]] = [[seen.x - of.x, seen.w, across / of.w, across], [seen.y - of.y, seen.h, down / of.h, down]].map(([from, long, k, most]) => {
        const some = Math.min(most, Math.max(1, Math.round(long * k)));
        return [Math.min(Math.max(0, Math.round(from * k)), most - some), some];
      });
      const image = await createImageBitmap(pixelsOf, x, y, w, h, { resizeWidth: rect.w, resizeHeight: rect.h, resizeQuality: 'high' });
      const ctx = new OffscreenCanvas(rect.w, rect.h).getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = collage.colour;
      ctx.fillRect(0, 0, rect.w, rect.h);
      fill(ctx, { x: 0, y: 0, w: rect.w, h: rect.h }, collage.corners, image, { x: 0, y: 0, w: rect.w, h: rect.h });
      image.close();
      for (let top = 0; top < rect.h; top += BAND) {
        const { data, height: tall } = ctx.getImageData(0, top, rect.w, Math.min(BAND, rect.h - top));
        for (let row = 0; row < tall; row++) pixels.set(data.subarray(row * rect.w * 4, (row + 1) * rect.w * 4), ((rect.y + top + row) * width + rect.x) * 4);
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
    const size = sizeOf(collage), k = tab.closeUp ? 1 : Math.min(1, SCREEN / Math.max(...size)), [width, height] = size.map((side) => Math.round(side * k));
    const pixels = wanted() ? await pageOf(collage, tab.sources, [width, height], wanted) : null;
    if (!pixels || !wanted()) return tab.painting;
    if (k === 1) tab.pixels = pixels;
    else tab.still = { width, height, pixels };
    if (tab.drawn === tab.settled) {
      tab.draft = tab.still;
      window.editorView.renew(tab);
    }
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
    tab.draft = now === tab.settled && (tab.pixels || tab.still) ? tab.still : draftOf(collage, tab.sources);
    window.editorView.renew(tab);
  }

  function forget(tab) {
    tab.run = null;
    tab.painting = null;
    for (const { small } of tab.sources.values()) small.close();
    tab.sources.clear();
  }

  window.editorCollagePaint = { prepare, takeFrom, follow, look, allOf, forget };
})();
