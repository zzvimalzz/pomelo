// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes a PNG apart: its parts, and its packed rows, a piece at a time. For the page and for workers: it adds self.forensicsPng.
(() => {
  const PIECE = 4096, LONGEST_MS = 10000, MOST_PARTS = 100000, SIGNATURE = 8;
  // How many values a pixel has in each kind of PNG.
  const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

  function partsOf(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), parts = [];
    for (let at = SIGNATURE; at + 8 <= bytes.length && parts.length < MOST_PARTS;) {
      const size = view.getUint32(at), name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      if (name === 'IEND') break;
      parts.push({ name, data: bytes.subarray(at + 8, at + 8 + size) });
      at += size + 12;
    }
    return parts;
  }

  // Unpacks the rows and hands over each piece of them, until take(piece) returns false. A damaged picture has the rows before the damage.
  async function unpack(parts, take) {
    const pieces = parts.filter(({ name }) => name === 'IDAT').flatMap(({ data }) => Array.from({ length: Math.ceil(data.length / PIECE) }, (_, i) => data.subarray(i * PIECE, (i + 1) * PIECE)));
    let next = 0;
    const source = new ReadableStream({ pull: (to) => { if (next < pieces.length) to.enqueue(pieces[next++]); else to.close(); } });
    const reader = source.pipeThrough(new DecompressionStream('deflate')).getReader(), late = performance.now() + LONGEST_MS;
    try {
      while (performance.now() < late) {
        const { value, done } = await reader.read();
        if (done || take(value) === false) break;
      }
      await reader.cancel();
    } catch { /* What was handed over before the damage stays. */ }
  }

  self.forensicsPng = { SIGNATURE, CHANNELS, partsOf, unpack };
})();
