// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that reads what a PNG stores and Chromium does not give: the number each pixel has in the palette, or the lower byte of 16 bits. First
// it gets { bytes, width, height }, then { id }, and answers { id, answer }: { data, channels }, or {}. The file is hostile input.
self.importScripts('png-parts.js');
(() => {
  const { CHANNELS, partsOf, unpack } = self.forensicsPng;
  const HEADER = 13;
  let file;

  // Each value of a row is stored as its difference from the ones before it and over it.
  function unfilter(kind, row, over, step) {
    for (let i = 0; i < row.length; i++) {
      const left = i < step ? 0 : row[i - step], up = over[i], corner = i < step ? 0 : over[i - step];
      if (kind === 1) row[i] += left;
      else if (kind === 2) row[i] += up;
      else if (kind === 3) row[i] += left + up >> 1;
      else if (kind === 4) {
        const a = Math.abs(up - corner), b = Math.abs(left - corner), c = Math.abs(left + up - 2 * corner);
        row[i] += a <= b && a <= c ? left : b <= c ? up : corner;
      }
    }
  }

  async function read({ bytes, width, height }) {
    const parts = partsOf(bytes), header = parts.find(({ name }) => name === 'IHDR')?.data;
    if (header?.length !== HEADER) return {};
    const view = new DataView(header.buffer, header.byteOffset), depth = header[8], listed = header[9] === 3, each = CHANNELS[header[9]];
    if (view.getUint32(0) !== width || view.getUint32(4) !== height || header[12] !== 0 || !(listed ? [1, 2, 4, 8].includes(depth) : each && depth === 16)) return {};
    const channels = each < 3 ? 1 : 3, data = new Uint8Array(width * height * channels), step = Math.max(1, each * depth >> 3);
    let row = new Uint8Array(Math.ceil(width * each * depth / 8)), over = new Uint8Array(row.length), kind = -1, filled = 0, y = 0, most = 0;

    function keep() {
      const first = y * width * channels;
      if (listed) for (let x = 0; x < width; x++) {
        const number = row[x * depth >> 3] >> 8 - depth - (x * depth & 7) & (1 << depth) - 1;
        data[first + x] = number;
        if (number > most) most = number;
      } else for (let x = 0; x < width; x++) for (let c = 0; c < channels; c++) data[first + x * channels + c] = row[(x * each + c) * 2 + 1];
    }

    await unpack(parts, (piece) => {
      for (let at = 0; at < piece.length && y < height;) {
        if (kind < 0) {
          kind = piece[at++];
          if (kind > 4) return false;
          continue;
        }
        const some = piece.subarray(at, at + row.length - filled);
        row.set(some, filled);
        filled += some.length;
        at += some.length;
        if (filled < row.length) continue;
        unfilter(kind, row, over, step);
        keep();
        [row, over, kind, filled] = [over, row, -1, 0];
        y++;
      }
      return y < height;
    });
    if (!y) return {};
    if (most) for (let i = 0; i < data.length; i++) data[i] = Math.round(data[i] * 255 / most);
    return { data, channels };
  }

  self.onmessage = async ({ data }) => {
    if (data.bytes) { file = { ...data, bytes: new Uint8Array(data.bytes) }; return; }
    const answer = await read(file).catch(() => ({}));
    self.postMessage({ id: data.id, answer }, answer.data ? [answer.data.buffer] : []);
  };
})();
