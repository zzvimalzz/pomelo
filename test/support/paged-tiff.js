// SPDX-License-Identifier: AGPL-3.0-or-later
// A TIFF with several pages, which sharp cannot write.

// pages: each as { width, height, data }, with three bytes for each pixel.
function pagedTiff(pages) {
  const parts = [Buffer.from('II*\0\0\0\0\0', 'latin1')];
  let at = 8, link = [parts[0], 4];
  for (const { width, height, data } of pages) {
    const tags = [[256, 3, 1, width], [257, 3, 1, height], [258, 3, 1, 8], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, at], [277, 3, 1, 3], [278, 3, 1, height], [279, 4, 1, data.length], [284, 3, 1, 1]];
    const pad = data.length % 2, head = Buffer.alloc(2 + tags.length * 12 + 4);
    link[0].writeUInt32LE(at + data.length + pad, link[1]);
    head.writeUInt16LE(tags.length, 0);
    tags.forEach(([tag, type, count, value], i) => { head.writeUInt16LE(tag, 2 + i * 12); head.writeUInt16LE(type, 4 + i * 12); head.writeUInt32LE(count, 6 + i * 12); head.writeUInt32LE(value, 10 + i * 12); });
    link = [head, head.length - 4];
    parts.push(data, Buffer.alloc(pad), head);
    at += data.length + pad + head.length;
  }
  return Buffer.concat(parts);
}

module.exports = { pagedTiff };
