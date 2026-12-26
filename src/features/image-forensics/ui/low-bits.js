// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that takes out what is hidden in the lowest bits of a picture. First it gets { pixels, width, height }, the exact values, then { id, where }, a place
// as zsteg writes it, and answers { id, answer }: the bytes there, at most 8 MB of them.
(() => {
  const MOST = 8 * 1048576;

  function take({ pixels, width, height }, where) {
    const [bits, names, order, way] = where.split(','), channels = [...names].map((name) => 'rgba'.indexOf(name)), low = order === 'msb';
    const depth = Number(bits.slice(1)), all = new Uint8Array(pixels), out = new Uint8Array(Math.min(MOST, Math.floor(width * height * channels.length * depth / 8)));
    let at = 0, byte = 0, filled = 0;
    for (let row = 0; row < height; row++) {
      const first = (way === 'xY' ? height - 1 - row : row) * width * 4;
      for (let pixel = first; pixel < first + width * 4; pixel += 4) for (const channel of channels) for (let bit = depth - 1; bit >= 0; bit--) {
        byte |= (all[pixel + channel] >> bit & 1) << (low ? filled : 7 - filled);
        if (++filled < 8) continue;
        if (at === out.length) return out;
        out[at++] = byte;
        byte = filled = 0;
      }
    }
    return out;
  }

  let picture;
  self.onmessage = ({ data }) => {
    if (data.pixels) { picture = data; return; }
    self.postMessage({ id: data.id, answer: take(picture, data.where) });
  };
})();
