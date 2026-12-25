// SPDX-License-Identifier: AGPL-3.0-or-later
// Opening an image with sharp, at any size: sharp's own cap of 268 megapixels is turned off. A vector image is rasterised at 192 dpi
// (twice the screen's 96), so it is not blurry when printed.
const fs = require('fs');
const path = require('path');

function sharpFrom(src, from, options = {}) {
  const sharp = require('sharp');
  // libvips keeps the files it read open in its cache (a WebP stays open for good), and Windows will not delete or move an open file.
  sharp.cache(false);
  return sharp(src, { density: from === 'svg' ? 192 : undefined, limitInputPixels: false, ...options });
}

// What sharp calls the content of each extension. AVIF is a HEIF file whose pictures are AV1.
const CONTENT = { jpg: 'jpeg', webp: 'webp', avif: 'heif', tiff: 'tiff', gif: 'gif' };

const notReally = (src) => new Error(`This file is not really a ${path.extname(src).toLowerCase()} file`);
const tooLarge = () => new Error('This picture is too large to compress');

// The header facts Compress decides on. A file whose content is not the format its extension says is refused, so a renamed file
// never changes format.
async function pictureMetadata(src, from, options) {
  const meta = await sharpFrom(src, from, options).metadata().catch(() => { throw notReally(src); });
  if (meta.format !== CONTENT[from] || (from === 'avif' && meta.compression !== 'av1')) throw notReally(src);
  return meta;
}

// The numbers of the pages of a TIFF. A smaller copy of a page and a mask are stored as pages too, and only the NewSubfileType tag says so,
// which sharp does not hand on. A BigTIFF is taken as it is.
const SUBFILE_TYPE = 254, COPY_OR_MASK = 1 | 4;

async function tiffPages(src) {
  const { pages: count = 1 } = await sharpFrom(src, 'tiff').metadata();
  const all = Array.from({ length: count }, (_, i) => i);
  const fd = fs.openSync(src, 'r');
  try {
    const read = (at, length) => { const bytes = Buffer.alloc(length); fs.readSync(fd, bytes, 0, length, at); return bytes; };
    const head = read(0, 8);
    const little = head.toString('latin1', 0, 2) === 'II';
    const u16 = (bytes, at) => (little ? bytes.readUInt16LE(at) : bytes.readUInt16BE(at));
    const u32 = (bytes, at) => (little ? bytes.readUInt32LE(at) : bytes.readUInt32BE(at));
    if (u16(head, 2) !== 42) return all;
    let next = u32(head, 4);
    const pages = all.filter(() => {
      const size = u16(read(next, 2), 0) * 12;
      const directory = read(next + 2, size + 4);
      next = u32(directory, size);
      for (let at = 0; at < size; at += 12) if (u16(directory, at) === SUBFILE_TYPE) return !(u32(directory, at + 8) & COPY_OR_MASK);
      return true;
    });
    return pages.length ? pages : [0];
  } finally { fs.closeSync(fd); }
}

module.exports = { sharpFrom, tiffPages, pictureMetadata, notReally, tooLarge };
