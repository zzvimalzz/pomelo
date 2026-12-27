// SPDX-License-Identifier: AGPL-3.0-or-later
// Makes a small picture of the first rows of a PNG or BMP, as many as zsteg looks at, so that it does not have to load the rest.
// A classic script that adds window.forensicsFirstRows.
(() => {
  // zsteg reads 256 bytes of each kind of bits, and at least one bit from each pixel.
  const PIXELS = 256 * 8, MOST_BYTES = 64 * 1048576;
  const HEADER = 13, { SIGNATURE, CHANNELS, partsOf, unpack } = window.forensicsPng;
  const WHOLE = [[0, 0, 1, 1]], INTERLACED = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
  const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const steps = (length, from, by) => Math.max(0, Math.ceil((length - from) / by));

  function bmp(bytes) {
    const view = viewOf(bytes), width = view.getInt32(18, true), height = view.getInt32(22, true), stride = Math.floor((view.getUint16(28, true) * width + 31) / 32) * 4;
    if (width <= 0 || stride <= 0) return null;
    const rows = Math.min(Math.abs(height), Math.ceil(PIXELS / Math.min(width, stride))), out = bytes.slice(0, view.getUint32(10, true) + rows * stride);
    viewOf(out).setInt32(22, Math.sign(height) * rows, true);
    return out;
  }

  async function unpacked(parts, ranges) {
    const kept = [], last = Math.max(...ranges.map(([, to]) => to));
    let at = 0;
    await unpack(parts, (piece) => {
      for (const [from, to] of ranges) if (from < at + piece.length && to > at) kept.push(piece.slice(Math.max(0, from - at), to - at));
      at += piece.length;
      return at < last;
    });
    return kept;
  }

  async function png(bytes) {
    const parts = partsOf(bytes), header = parts.find(({ name }) => name === 'IHDR')?.data.slice();
    if (header?.length !== HEADER) return null;
    const view = viewOf(header), width = view.getUint32(0), height = view.getUint32(4), bits = header[8] * CHANNELS[header[9]], interlaced = header[12] !== 0;
    if (!width || !height || !bits) return null;
    const block = interlaced ? 8 : 1, rows = Math.min(height, Math.ceil(PIXELS / width / block) * block), ranges = [];
    let at = 0;
    for (const [x, y, across, down] of interlaced ? INTERLACED : WHOLE) {
      const pixels = steps(width, x, across), stride = pixels && 1 + Math.ceil(pixels * bits / 8);
      ranges.push([at, at + steps(rows, y, down) * stride]);
      at += steps(height, y, down) * stride;
    }
    if (ranges.reduce((sum, [from, to]) => sum + to - from, 0) > MOST_BYTES) return null;
    const kept = await unpacked(parts, ranges);
    const packed = new Uint8Array(await new Response(new Blob(kept).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    view.setUint32(4, rows);
    // zpng does not look at the checksums, so they stay 0.
    const part = (name, data) => { const start = new DataView(new ArrayBuffer(8)); start.setUint32(0, data.length); for (let i = 0; i < 4; i++) start.setUint8(4 + i, name.charCodeAt(i)); return [start, data, new Uint8Array(4)]; };
    const colours = parts.filter(({ name }) => name === 'PLTE' || name === 'tRNS').flatMap(({ name, data }) => part(name, data));
    return new Uint8Array(await new Blob([bytes.subarray(0, SIGNATURE), ...part('IHDR', header), ...colours, ...part('IDAT', packed), ...part('IEND', new Uint8Array())]).arrayBuffer());
  }

  window.forensicsFirstRows = async (kind, bytes) => (kind === 'bmp' ? bmp(bytes) : png(bytes));
})();
