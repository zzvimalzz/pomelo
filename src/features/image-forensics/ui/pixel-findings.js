// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that looks through the exact pixels of a picture for what cannot be seen: a pattern in the lowest bits, and colour under what is
// fully clear. First it gets { pixels, width, height, palette }, then { id }, which it answers with { id, answer: { low, clear, last } }. low: the
// { channel, bit } with a pattern, or null, and for a palette, whose neighbouring numbers mean nothing, always null. clear: the { channel } in
// which such a colour is seen most, or null. last: the { type, size } of a file that the last row says is hidden in the bits, or null.
(() => {
  // Bit 0 of each of the four channels of a pixel.
  const ONES = 0x01010101;
  const SIDE = 32, POINTS = SIDE * SIDE, PAIRS = 2 * POINTS;
  // A bit is ordered where neighbours agree this much more often than in the bit over it, which has to be close to noise itself.
  const CALMER = .25 * PAIRS, NOISY = .38 * PAIRS, LEAST = .2 * POINTS, MOST = .8 * POINTS;
  const SQUARES = 8, FEW = 4, SHARE = .1;
  // A soft edge leaves its colours under the clear pixels beside it.
  const AWAY = 8, HIDDEN = 1000;

  // For the square that starts at `from`: in how many pairs of neighbours the bits 0 to 3 differ, and in how many pixels the bits 0 to 2 are set,
  // at bit * 4 + channel. The four channels are counted at once, a byte for each, and no row adds more than 64 to one.
  function count(all, width, from, differ, set) {
    differ.fill(0);
    set.fill(0);
    for (let row = 0; row < SIDE; row++) {
      let apart0 = 0, apart1 = 0, apart2 = 0, apart3 = 0, on0 = 0, on1 = 0, on2 = 0;
      for (let i = from + row * width, end = i + SIDE; i < end; i++) {
        const pixel = all[i], right = pixel ^ all[i + 1], under = pixel ^ all[i + width];
        apart0 += (right & ONES) + (under & ONES);
        apart1 += (right >>> 1 & ONES) + (under >>> 1 & ONES);
        apart2 += (right >>> 2 & ONES) + (under >>> 2 & ONES);
        apart3 += (right >>> 3 & ONES) + (under >>> 3 & ONES);
        on0 += pixel & ONES;
        on1 += pixel >>> 1 & ONES;
        on2 += pixel >>> 2 & ONES;
      }
      for (let channel = 0, shift = 0; channel < 4; channel++, shift += 8) {
        differ[channel] += apart0 >>> shift & 255;
        differ[4 + channel] += apart1 >>> shift & 255;
        differ[8 + channel] += apart2 >>> shift & 255;
        differ[12 + channel] += apart3 >>> shift & 255;
        set[channel] += on0 >>> shift & 255;
        set[4 + channel] += on1 >>> shift & 255;
        set[8 + channel] += on2 >>> shift & 255;
      }
    }
  }

  function lowBits(all, width, height) {
    const across = Math.floor((width - 1) / SIDE), down = Math.floor((height - 1) / SIDE), found = new Uint32Array(12), differ = new Uint32Array(16), set = new Uint32Array(12);
    for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
      count(all, width, (y * width + x) * SIDE, differ, set);
      for (let at = 0; at < 12; at++) if (differ[at + 4] > NOISY && differ[at + 4] - differ[at] >= CALMER && set[at] >= LEAST && set[at] <= MOST) found[at]++;
    }
    const most = Math.max(...found), at = found.indexOf(most);
    return most >= SQUARES || (most >= FEW && most >= SHARE * across * down) ? { channel: at % 4, bit: at >> 2 } : null;
  }

  const isClear = (pixel) => pixel >>> 24 === 0;

  // The colour that more than half of the clear pixels have, when there is one, or null without clear pixels.
  function commonOf(all) {
    let common = null, votes = 0;
    for (const pixel of all) {
      if (!isClear(pixel)) continue;
      if (!votes) common = pixel;
      votes += pixel === common ? 1 : -1;
    }
    return common;
  }

  function clearColour(all, width, height) {
    const common = commonOf(all);
    if (common === null) return null;
    const other = (pixel) => isClear(pixel) && pixel !== common;
    let left = 0;
    for (const pixel of all) if (other(pixel)) left++;
    if (left <= HIDDEN) return null;
    // Whether anything can be seen that close in the same row, then how many of the rows that close have it.
    const beside = new Uint8Array(all.length), near = new Uint8Array(width);
    for (let y = 0; y < height; y++) {
      const first = y * width;
      for (let x = 0, last = -Infinity; x < width; x++) { if (!isClear(all[first + x])) last = x; if (x - last <= AWAY) beside[first + x] = 1; }
      for (let x = width - 1, last = Infinity; x >= 0; x--) { if (!isClear(all[first + x])) last = x; if (last - x <= AWAY) beside[first + x] = 1; }
    }
    const add = (y, by) => { if (y >= 0 && y < height) for (let x = 0; x < width; x++) near[x] += by * beside[y * width + x]; };
    for (let y = 0; y < AWAY; y++) add(y, 1);
    left = 0;
    const apart = [0, 0, 0];
    for (let y = 0; y < height; y++) {
      add(y + AWAY, 1);
      add(y - AWAY - 1, -1);
      for (let x = 0; x < width; x++) {
        const pixel = all[y * width + x];
        if (near[x] || !other(pixel)) continue;
        left++;
        apart.forEach((sum, channel) => { apart[channel] = sum + Math.abs((pixel >>> channel * 8 & 255) - (common >>> channel * 8 & 255)); });
      }
    }
    return left > HIDDEN ? { channel: apart.indexOf(Math.max(...apart)) } : null;
  }

  // Steganography PNG ends the last row with 17, 107, how many bits it used, the size of the file, its type and the length of that type.
  function lastRow(pixels, width) {
    const row = new Uint8Array(pixels).subarray(-width * 4);
    for (const channels of [3, 4, 1]) {
      const all = row.filter((_value, i) => i % 4 < channels), length = all.at(-1), from = all.length - length - 8;
      if (from < 0 || all[from] !== 17 || all[from + 1] !== 107 || all[from + 2] < 1 || all[from + 2] > 8) continue;
      const type = String.fromCharCode(...all.subarray(from + 7, -1)), size = new DataView(all.buffer).getUint32(from + 3);
      if (/^[\w.+-]+\/[\w.+-]+/.test(type) && size) return { type, size };
    }
    return null;
  }

  let picture;
  self.onmessage = ({ data }) => {
    if (data.pixels) { picture = data; return; }
    const { pixels, width, height, palette } = picture, all = new Uint32Array(pixels);
    self.postMessage({ id: data.id, answer: { low: palette ? null : lowBits(all, width, height), clear: clearColour(all, width, height), last: palette ? null : lastRow(pixels, width) } });
  };
})();
