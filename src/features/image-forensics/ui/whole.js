// SPDX-License-Identifier: AGPL-3.0-or-later
// Decodes a picture with the pixels that its file leaves out of its size: the size is put right in a copy of the bytes, and Chromium does the
// rest. A classic script that adds window.forensicsWhole.
(() => {
  // As high as a picture may be that is shown, the same as in index.js.
  const MAX_EDGE = 16384;

  // The checksum that ends a part of a PNG.
  function checksum(bytes) {
    let sum = -1;
    for (const byte of bytes) {
      sum ^= byte;
      for (let bit = 0; bit < 8; bit++) sum = sum >>> 1 ^ (sum & 1 && 0xedb88320);
    }
    return ~sum >>> 0;
  }

  const bitmapOf = (bytes) => createImageBitmap(new Blob([bytes]));
  const DECODERS = {
    png(bytes, view, { rows }) {
      view.setUint32(20, Math.min(MAX_EDGE, view.getUint32(20) + rows));
      view.setUint32(29, checksum(bytes.subarray(12, 29)));
      return bitmapOf(bytes);
    },
    jpg(bytes, view, { rows, at }) {
      view.setUint16(at, Math.min(MAX_EDGE, view.getUint16(at) + rows));
      return bitmapOf(bytes);
    },
    async gif(bytes, view, { rows, columns, frame }) {
      view.setUint16(6, Math.min(MAX_EDGE, view.getUint16(6, true) + columns), true);
      view.setUint16(8, Math.min(MAX_EDGE, view.getUint16(8, true) + rows), true);
      const decoder = new ImageDecoder({ data: bytes, type: 'image/gif' });
      try {
        const { image } = await decoder.decode({ frameIndex: frame - 1 }), bitmap = await createImageBitmap(image);
        image.close();
        return bitmap;
      } finally { decoder.close(); }
    },
  };

  // Resolves a bitmap. The bytes are changed. left: what is left out, as { rows }, with { at } for a JPG and { columns, frame } for a GIF.
  const decode = async (bytes, kind, left) => DECODERS[kind](bytes, new DataView(bytes.buffer), left);

  window.forensicsWhole = { decode };
})();
