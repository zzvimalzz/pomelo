// SPDX-License-Identifier: AGPL-3.0-or-later
// Paints the picture of a collage tab from the `collage` of its edit: at once in a smaller size, so a drag can be followed, and in full when it has been left alone for
// a moment. A classic script that adds window.editorCollagePaint.
(() => {
  const { sizeOf, rectsOf, seenIn } = window.editorCollageModel;
  const { roundOf } = window.editorBackdropModel;
  // The longer sides of the smaller size, and of the copy of each picture that it is painted from.
  const DRAFT = 1280, SMALL = 1280;
  const SETTLE_MS = 300;
  // Rows that are read back at a time.
  const BAND = 512;

  const imageOf = ({ width, height, pixels }) => new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length), width, height);

  // A picture that collages can hold: its pixels, and the small copy.
  async function prepare({ width, height, pixels }) {
    const k = Math.min(1, SMALL / Math.max(width, height)), side = (v) => Math.max(1, Math.round(v * k));
    return { width, height, pixels, small: await createImageBitmap(imageOf({ width, height, pixels }), { resizeWidth: side(width), resizeHeight: side(height), resizeQuality: 'high' }) };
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

  // One picture at a time, straight from its own pixels. wanted(): whether it is still worth going on; null when it is not.
  async function fullOf(collage, sources, wanted) {
    const [width, height] = sizeOf(collage), pixels = new Uint8Array(width * height * 4);
    new Uint32Array(pixels.buffer).fill(parseInt(`ff${collage.colour.slice(5, 7)}${collage.colour.slice(3, 5)}${collage.colour.slice(1, 3)}`, 16));
    for (const [i, rect] of rectsOf(collage, [width, height]).entries()) {
      if (!wanted()) return null;
      const cell = collage.cells[i], source = sources.get(cell.id), seen = seenIn(cell, rect, source);
      const x = Math.floor(seen.x), y = Math.floor(seen.y), w = Math.min(source.width - x, Math.max(1, Math.round(seen.w))), h = Math.min(source.height - y, Math.max(1, Math.round(seen.h)));
      const image = await createImageBitmap(imageOf(source), x, y, w, h, { resizeWidth: rect.w, resizeHeight: rect.h, resizeQuality: 'high' });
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
    return pixels;
  }

  // Resolves when the tab has all the pixels of its newest collage.
  async function finish(tab, collage) {
    const run = tab.run = (tab.run ?? 0) + 1, wanted = () => tab.run === run;
    await new Promise((resolve) => { setTimeout(resolve, SETTLE_MS); });
    const started = performance.now(), pixels = wanted() ? await fullOf(collage, tab.sources, wanted) : null;
    if (!pixels || !wanted()) return tab.painting;
    tab.pixels = pixels;
    if (tab.drawn === tab.settled) {
      tab.draft = null;
      window.editorView.renew(tab);
    }
    window.editorApi.took('collage painted', performance.now() - started, collage.cells.length, Math.max(tab.width, tab.height));
  }

  // Brings the picture of a tab in line with its edit, if it is a collage. settled: the edit is a step of the history, and not on its way to one. What was found in
  // the picture as it was before stays with that, for undo.
  function follow(tab, settled) {
    const { collage } = tab.edit, now = JSON.stringify(collage);
    if (!collage) return;
    if (settled && now !== tab.settled) {
      tab.known.set(tab.settled, { mask: tab.mask, found: tab.found });
      Object.assign(tab, { mask: null, found: {}, ...tab.known.get(now), info: null, settled: now, pixels: null });
      if (tab.cutting !== 'busy') tab.cutting = null;
      [tab.width, tab.height] = sizeOf(collage);
      tab.painting = finish(tab, collage);
    }
    if (now === tab.drawn) return;
    tab.drawn = now;
    tab.draft = tab.pixels && now === tab.settled ? null : draftOf(collage, tab.sources);
    window.editorView.renew(tab);
  }

  function forget(tab) {
    tab.run = null;
    tab.painting = null;
    for (const { small } of tab.sources.values()) small.close();
    tab.sources.clear();
  }

  window.editorCollagePaint = { prepare, follow, forget };
})();
