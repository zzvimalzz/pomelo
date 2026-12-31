// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that reads the pixels of a picture in any order that zsteg has a name for. First it gets { pixels, width, height }, the exact values, then
// { id, where } for the bytes in the lowest bits there, at most 8 MB, or { id, ways, many } for the first pixels in each of those orders.
(() => {
  const MOST = 8 * 1048576;

  function each({ width, height }, way, use) {
    const flat = way[0].toLowerCase() === 'x', across = way.includes('X') ? -1 : 1, down = way.includes('Y') ? -width : width;
    const [fast, slow, long, many] = flat ? [across, down, width, height] : [down, across, height, width];
    let start = (across < 0 ? width - 1 : 0) + (down < 0 ? (height - 1) * width : 0);
    for (let line = 0; line < many; line++, start += slow) for (let i = 0, at = start; i < long; i++, at += fast) if (use(at)) return;
  }

  function take(picture, where) {
    const [bits, names, order, way] = where.split(','), channels = [...names].map((name) => 'rgba'.indexOf(name)), low = order === 'msb';
    const depth = Number(bits.slice(1)), all = new Uint8Array(picture.pixels), out = new Uint8Array(Math.min(MOST, Math.floor(picture.width * picture.height * channels.length * depth / 8)));
    let at = 0, byte = 0, filled = 0;
    each(picture, way, (pixel) => {
      for (const channel of channels) for (let bit = depth - 1; bit >= 0; bit--) {
        byte |= (all[pixel * 4 + channel] >> bit & 1) << (low ? filled : 7 - filled);
        if (++filled < 8) continue;
        if (at === out.length) return true;
        out[at++] = byte;
        byte = filled = 0;
      }
      return false;
    });
    return out;
  }

  function first(picture, ways, many) {
    const all = new Uint32Array(picture.pixels), length = Math.min(many, all.length), out = new Uint32Array(length * ways.length);
    ways.forEach((way, i) => {
      const row = out.subarray(i * length, (i + 1) * length);
      let at = 0;
      each(picture, way, (pixel) => { row[at++] = all[pixel]; return at === length; });
    });
    return new Uint8Array(out.buffer);
  }

  let picture;
  self.onmessage = ({ data }) => {
    if (data.pixels) { picture = data; return; }
    self.postMessage({ id: data.id, answer: data.where ? take(picture, data.where) : first(picture, data.ways, data.many) });
  };
})();
