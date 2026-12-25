// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that has the exact pixels of a picture and draws one channel of them, or one bit of a channel, in black and white. First it gets
// { pixels, width, height, factor }, then { id, view, channel, bit } for each drawing, which it answers with { id, answer }, a bitmap, or with
// { failed: true } when there is no memory for it. The whole picture is drawn `factor` times smaller, or with `thumb` { width, height } in that
// size. An `area` { x, y, w, h, factor } asks for a part of it.
(() => {
  // The bits 0 to 3 of a value, and the bits 4 to 7, each in a byte of its own. Adding these up counts four bits in one pass over the
  // pixels. A count has room for 255, and no box has more than 7 x 7 pixels.
  const SAME = Uint32Array.from({ length: 256 }, (_, value) => value);
  const LOW = SAME.map((value) => (value & 1) | (value & 2) << 7 | (value & 4) << 14 | (value & 8) << 21), HIGH = SAME.map((value) => LOW[value >> 4]);
  let pixels, width, whole, kept = [];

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

  self.onmessage = async ({ data }) => {
    if (data.pixels) {
      ({ width } = data);
      pixels = new Uint8Array(data.pixels);
      kept = [];
      whole = { x: 0, y: 0, w: width, h: data.height, factor: data.factor };
      return;
    }
    const { id, thumb } = data;
    try {
      const bitmap = await createImageBitmap(draw(data), thumb ? { resizeWidth: thumb.width, resizeHeight: thumb.height, resizeQuality: 'medium' } : {});
      self.postMessage({ id, answer: bitmap }, [bitmap]);
    } catch { self.postMessage({ failed: true }); }
  };
})();
