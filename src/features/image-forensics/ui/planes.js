// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that has the exact pixels of a picture and draws a view of them: one channel, or one bit of a channel, in black and white, what
// changes when it is saved as a JPG again, its grain, or its spectrum (spectrum.js). First it gets { pixels, width, height, factor }, then
// { id, view, channel, bit } for each drawing, which it answers with { id, answer }, a bitmap, or with { failed: true } when there is no memory
// for it. The whole picture is drawn `factor` times smaller, or with `thumb` { width, height } in that size. An `area` { x, y, w, h, factor } asks
// for a part of it. The spectrum has a size of its own and no parts. { id, kept } gives it what views under More need besides the pixels, and
// { id, compare, keep } the pixels of another picture of the same size, which it answers with how many differ; keep: that difference can be drawn.
self.importScripts('spectrum.js', 'more-planes.js');
(() => {
  // The bits 0 to 3 of a value, and the bits 4 to 7, each in a byte of its own. Adding these up counts four bits in one pass over the
  // pixels. A count has room for 255, and no box has more than 7 x 7 pixels.
  const SAME = Uint32Array.from({ length: 256 }, (_, value) => value);
  const LOW = SAME.map((value) => (value & 1) | (value & 2) << 7 | (value & 4) << 14 | (value & 8) << 21), HIGH = SAME.map((value) => LOW[value >> 4]);
  let pixels, width, whole, more, stored = {}, kept = [];

  // table[value] of a channel, added up over each box of factor x factor pixels.
  function add(channel, table, { x, y, w, h, factor }) {
    const across = Math.ceil(w / factor), sums = new Uint32Array(across * Math.ceil(h / factor));
    for (let row = 0; row < h; row++) {
      const first = Math.floor(row / factor) * across;
      let at = ((y + row) * width + x) * 4 + channel;
      // Close up a box is one pixel, and going from bit to bit has to be done within three frames.
      if (factor === 1) {
        for (let box = 0; box < across; box++, at += 4) sums[first + box] = table[pixels[at]];
        continue;
      }
      for (let box = 0; box < across; box++) {
        let sum = 0;
        for (let left = Math.min(factor, w - box * factor); left > 0; left--, at += 4) sum += table[pixels[at]];
        sums[first + box] += sum;
      }
    }
    return sums;
  }

  // Both halves of the bits of a channel are kept, so going from bit to bit does not read the pixels again.
  function addWhole(channel, table) {
    let found = kept.find((one) => one.channel === channel && one.table === table);
    if (!found) {
      found = { channel, table, sums: add(channel, table, whole) };
      kept = [found, ...kept].slice(0, 2);
    }
    return found.sums;
  }

  // The grey for each sum that a box of `count` pixels can have, when one pixel adds at most `most`. Looking it up is several times faster than
  // working it out for each box.
  const greys = (count, most) => Uint32Array.from({ length: count * most + 1 }, (_, sum) => 0xff000000 | Math.round(sum * 255 / (count * most)) * 0x10101);

  function draw({ view, channel, bit, area }) {
    const bits = view === 'bits', table = !bits ? SAME : bit < 4 ? LOW : HIGH;
    const sums = area ? add(channel, table, area) : addWhole(channel, table), { w, h, factor } = area ?? whole;
    const across = Math.ceil(w / factor), down = Math.ceil(h / factor), out = new Uint32Array(sums.length);
    const shift = bits ? 8 * (bit % 4) : 0, mask = bits ? 0xff : 0xffff, tables = [];
    const greysOf = (count) => (tables[count] ??= greys(count, bits ? 1 : 255));
    for (let y = 0, i = 0; y < down; y++) {
      const high = Math.min(factor, h - y * factor), full = greysOf(factor * high), last = greysOf((w - (across - 1) * factor) * high);
      for (const end = i + across - 1; i < end; i++) out[i] = full[sums[i] >>> shift & mask];
      out[i] = last[sums[i] >>> shift & mask];
      i++;
    }
    return new ImageData(new Uint8ClampedArray(out.buffer), across, down);
  }

  // A saved JPG has quality 90, and what it changes is shown this much stronger. A band of rows is saved at a time, so a second picture is never
  // whole in memory.
  const AGAIN = .9, LEVELS = 20, BAND = 1024;
  // A JPG is saved in squares of up to 16 pixels. A part that starts and ends with whole ones, and has one more round it, changes like the whole.
  const BLOCK = 16;
  const GRAIN = 12;

  // The brightness of a pixel, 256 times as fine as the picture has it, so that rounding adds no grain.
  const light = (at) => pixels[at * 4] * 77 + pixels[at * 4 + 1] * 150 + pixels[at * 4 + 2] * 29;

  // RGBA of the part, each value being how far the same one of the picture is from what it is once saved again.
  async function levels(x, y, w, h) {
    const left = Math.max(0, x - x % BLOCK - BLOCK), top = Math.max(0, y - y % BLOCK - BLOCK), wide = Math.min(whole.w, Math.ceil((x + w) / BLOCK + 1) * BLOCK) - left, high = Math.min(whole.h, Math.ceil((y + h) / BLOCK + 1) * BLOCK) - top;
    const canvas = new OffscreenCanvas(wide, high), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true }), own = new ImageData(wide, high), out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < high; row++) own.data.set(pixels.subarray(((top + row) * width + left) * 4, ((top + row) * width + left + wide) * 4), row * wide * 4);
    ctx.putImageData(own, 0, 0);
    const saved = await createImageBitmap(await canvas.convertToBlob({ type: 'image/jpeg', quality: AGAIN }));
    ctx.drawImage(saved, 0, 0);
    saved.close();
    const { data } = ctx.getImageData(x - left, y - top, w, h);
    for (let row = 0, i = 0; row < h; row++) for (let at = ((y + row) * width + x) * 4, end = at + w * 4; at < end; at++, i++) out[i] = i % 4 === 3 ? 255 : Math.abs(pixels[at] - data[i]) * LEVELS;
    return out;
  }

  // RGBA of the part: how far the brightness of each pixel is from the middle one of the 9 round it.
  function grain(x, y, w, h) {
    const out = new Uint32Array(w * h), inside = (at, size) => Math.max(0, Math.min(size - 1, at)), { min, max, abs } = Math;
    const row = (at) => {
      const first = inside(at, whole.h) * width, made = new Int32Array(w + 2);
      for (let i = 0; i < w + 2; i++) made[i] = light(first + inside(x + i - 1, width));
      return made;
    };
    const middle = (a, b, c) => max(min(a, b), min(max(a, b), c));
    let over = row(y - 1), here = row(y);
    const low = new Int32Array(w + 2), mid = new Int32Array(w + 2), high = new Int32Array(w + 2);
    for (let r = 0, i = 0; r < h; r++) {
      const under = row(y + r + 1);
      for (let c = 0; c < w + 2; c++) {
        low[c] = min(over[c], here[c], under[c]);
        mid[c] = middle(over[c], here[c], under[c]);
        high[c] = max(over[c], here[c], under[c]);
      }
      // The middle of 9 is the middle one of the highest low, the middle mid and the lowest high of three columns.
      for (let c = 1; c <= w; c++, i++) {
        const calm = middle(max(low[c - 1], low[c], low[c + 1]), middle(mid[c - 1], mid[c], mid[c + 1]), min(high[c - 1], high[c], high[c + 1]));
        out[i] = 0xff000000 | min(255, abs(here[c] - calm) * GRAIN >> 8) * 0x10101;
      }
      [over, here] = [here, under];
    }
    return new Uint8ClampedArray(out.buffer);
  }

  // What `make` gives for an area of the picture, each point being the mean of the pixels under it.
  async function drawChange(make, { x, y, w, h, factor }) {
    const across = Math.ceil(w / factor), image = new ImageData(across, Math.ceil(h / factor)), high = Math.floor(BAND / factor) * factor, sums = new Uint32Array(across * 3);
    for (let top = 0; top < h; top += high) {
      const rows = Math.min(high, h - top), made = await make(x, y + top, w, rows);
      if (factor === 1) { image.data.set(made, top * w * 4); continue; }
      for (let from = 0; from < rows; from += factor) {
        const deep = Math.min(factor, rows - from);
        sums.fill(0);
        for (let row = from; row < from + deep; row++) for (let c = 0, i = row * w * 4; c < w; c++, i += 4) {
          const to = Math.floor(c / factor) * 3;
          sums[to] += made[i];
          sums[to + 1] += made[i + 1];
          sums[to + 2] += made[i + 2];
        }
        for (let to = 0, i = (top + from) / factor * across * 4; to < across; to++, i += 4) {
          const count = deep * Math.min(factor, w - to * factor);
          image.data.set([sums[to * 3] / count, sums[to * 3 + 1] / count, sums[to * 3 + 2] / count, 255], i);
        }
      }
    }
    return image;
  }

  const CHANGES = { levels, noise: grain };
  function drawn(look) {
    if (look.view === 'spectrum') return self.forensicsSpectrum.draw(width, whole.h, light);
    if (look.view === 'compare') return more.difference(look.area ?? whole);
    const change = look.view === 'more' ? more.views[look.more] : CHANGES[look.view];
    return change ? drawChange(change, look.area ?? whole) : draw(look);
  }

  self.onmessage = async ({ data }) => {
    if (data.pixels) {
      ({ width } = data);
      pixels = new Uint8Array(data.pixels);
      kept = [];
      whole = { x: 0, y: 0, w: width, h: data.height, factor: data.factor };
      more = self.forensicsMorePlanes.create({ pixels, width, height: data.height }, stored);
      return;
    }
    const { id, thumb } = data;
    try {
      if (data.kept) {
        Object.assign(stored, data.kept);
        self.postMessage({ id, answer: true });
        return;
      }
      if (data.compare) {
        self.postMessage({ id, answer: more.compare(data.compare, data.keep) });
        return;
      }
      const bitmap = await createImageBitmap(await drawn(data), thumb ? { resizeWidth: thumb.width, resizeHeight: thumb.height, resizeQuality: 'medium' } : {});
      self.postMessage({ id, answer: bitmap }, [bitmap]);
    } catch { self.postMessage({ failed: true }); }
  };
})();
