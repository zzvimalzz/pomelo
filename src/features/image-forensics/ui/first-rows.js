// SPDX-License-Identifier: AGPL-3.0-or-later
// Makes a small picture of the first rows of a PNG or BMP, as many as zsteg looks at, so that it does not have to load the rest.
// A classic script that adds window.forensicsFirstRows.
(() => {
  // zsteg reads 256 bytes of each kind of bits, and at least one bit from each pixel.
  const PIXELS = 256 * 8, PIECE = 4096, LONGEST_MS = 10000, MOST_BYTES = 64 * 1048576, MOST_PARTS = 100000;
  const SIGNATURE = 8, HEADER = 13, CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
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

  function partsOf(bytes) {
    const view = viewOf(bytes), parts = [];
    for (let at = SIGNATURE; at + 8 <= bytes.length && parts.length < MOST_PARTS;) {
      const size = view.getUint32(at), name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      if (name === 'IEND') break;
      parts.push({ name, data: bytes.subarray(at + 8, at + 8 + size) });
      at += size + 12;
    }
    return parts;
  }

  async function unpacked(pieces, ranges) {
    const waiting = pieces.flatMap((data) => Array.from({ length: Math.ceil(data.length / PIECE) }, (_, i) => data.subarray(i * PIECE, (i + 1) * PIECE)));
    const source = new ReadableStream({ pull: (to) => { if (waiting.length) to.enqueue(waiting.shift()); else to.close(); } });
    const reader = source.pipeThrough(new DecompressionStream('deflate')).getReader(), kept = [], late = performance.now() + LONGEST_MS, last = Math.max(...ranges.map(([, to]) => to));
    let at = 0;
    try {
      while (at < last && performance.now() < late) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const [from, to] of ranges) if (from < at + value.length && to > at) kept.push([from, value.slice(Math.max(0, from - at), to - at)]);
        at += value.length;
      }
      await reader.cancel();
    } catch { /* A damaged picture keeps the rows before the damage. */ }
    return kept.map(([, data]) => data);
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
    const kept = await unpacked(parts.filter(({ name }) => name === 'IDAT').map(({ data }) => data), ranges);
    const packed = new Uint8Array(await new Response(new Blob(kept).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    view.setUint32(4, rows);
    // zpng does not look at the checksums, so they stay 0.
    const part = (name, data) => { const start = new DataView(new ArrayBuffer(8)); start.setUint32(0, data.length); for (let i = 0; i < 4; i++) start.setUint8(4 + i, name.charCodeAt(i)); return [start, data, new Uint8Array(4)]; };
    const colours = parts.filter(({ name }) => name === 'PLTE' || name === 'tRNS').flatMap(({ name, data }) => part(name, data));
    return new Uint8Array(await new Blob([bytes.subarray(0, SIGNATURE), ...part('IHDR', header), ...colours, ...part('IDAT', packed), ...part('IEND', new Uint8Array())]).arrayBuffer());
  }

  window.forensicsFirstRows = async (kind, bytes) => (kind === 'bmp' ? bmp(bytes) : png(bytes));
})();
