// SPDX-License-Identifier: AGPL-3.0-or-later
// Decodes what the tabs show: a picture, one of its frames or pages, a small copy of one, or its exact values. A classic script that adds
// window.forensicsPictures.
(() => {
  const { shrunk, factorOf } = window.forensicsPicture;
  // The longest side of the copy the histogram counts.
  const SAMPLE = 512;

  const bitmapOf = ({ data, width, height }) => createImageBitmap(new ImageData(new Uint8ClampedArray(data.buffer), width, height));
  const shownOf = async (found) => pictured(await bitmapOf(found), found);

  // What a tab keeps of the picture on show.
  async function pictured(full, { alpha, pages }) {
    const small = await shrunk(full), { width, height } = full;
    const k = Math.min(1, SAMPLE / Math.max(full.width, full.height)), w = Math.max(1, Math.round(full.width * k)), h = Math.max(1, Math.round(full.height * k));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(small, 0, 0, w, h);
    return { width, height, alpha, pages, factor: factorOf(width, height), full, small, sample: ctx.getImageData(0, 0, w, h) };
  }

  function contain(canvas, bitmap) {
    const k = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height), w = bitmap.width * k, h = bitmap.height * k;
    const area = [(canvas.width - w) / 2, (canvas.height - h) / 2, w, h];
    canvas.getContext('2d').drawImage(bitmap, ...area);
    return area;
  }

  function free(picture) {
    if (picture?.small !== picture?.full) picture.small.close();
    picture?.full?.close();
  }

  // pixels, bytesOf: see fetch.js. kindOf(t), timesOf(t): what kind of file a tab has, and the times of its frames or null. say(text): tell the
  // user. took(what, ms, count): for the log.
  function create({ pixels, bytesOf, kindOf, timesOf, say, took }) {
    // To go back, ImageDecoder starts again from the first frame, so the small pictures have a decoder of their own.
    const readers = {};

    async function decode(t, page) {
      const found = await pixels(t, false, page);
      return found.failed ? found : shownOf(found);
    }

    // The frame on show in at most so many pixels, or itself without `most`, for picture.js, or null.
    async function copy(t, most) {
      const found = await pixels(t, false, t.frame, most);
      if (found.failed) return null;
      const full = await bitmapOf(found);
      return { full, small: full, factor: 1, alpha: found.alpha, size: found.size };
    }

    // Resolves what decode gives for a frame of an animated picture, or null.
    async function frameOf(t, frame) {
      const started = performance.now(), found = await read(t, 'shown', { frame });
      if (!found) return null;
      if (!found.bitmap) { say("This frame can't be shown"); return null; }
      const made = await pictured(found.bitmap, t.picture);
      if (!t.stepped) took('frame', performance.now() - started, timesOf(t).length);
      t.stepped = true;
      return made;
    }
    async function smallOf(t, frame, size) {
      if (timesOf(t)) return (await read(t, 'small', { frame, thumb: size }))?.bitmap ?? null;
      const found = await pixels(t, false, frame, size.width * size.height);
      return found.failed ? null : bitmapOf(found);
    }
    // name: which decoder, each of which is for one tab at a time.
    function read(t, name, what) {
      readers[name] ??= window.forensicsWorker.open('frame-reader.js', async () => { const bytes = await bytesOf(t); return bytes && [{ bytes: bytes.buffer, kind: kindOf(t) }, [bytes.buffer]]; }, (told) => {
        end(name);
        if (!told) say("This frame can't be shown");
      });
      return readers[name].ask(what);
    }
    function end(name) {
      readers[name]?.end();
      readers[name] = null;
    }

    // The pixels of the frame on show with the values they have in the file, or null. Chromium changes the colour of pixels that are not solid, so a
    // frame of a WebP that has any comes from the main process. That goes through all the frames before it, 1 s for the hundredth of 1000 x 1000
    // pixels, and it cannot read the frames of a PNG.
    async function exact(t, name = 'shown') {
      if (timesOf(t)) {
        const found = await read(t, name, { frame: t.frame, exact: true });
        if (!found?.data) return null;
        if (kindOf(t) !== 'webp' || new Uint32Array(found.data.buffer).every((pixel) => pixel >>> 24 === 255)) return found;
      }
      const found = await pixels(t, true, t.frame);
      return found.failed ? null : found;
    }

    return { decode, copy, frameOf, smallOf, read, exact, end, endAll: () => { for (const name of Object.keys(readers)) end(name); } };
  }

  window.forensicsPictures = { create, shownOf, free, contain };
})();
