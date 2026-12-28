// SPDX-License-Identifier: AGPL-3.0-or-later
// What the large view reads of a file: a part of its bytes, or its first text when it is a text file.
const fs = require('fs');
const { decodeText } = require('#shared/node/fs');

const MOST_BYTES = 4 * 1024 * 1024;
const MOST_TEXT = 256 * 1024;

async function readPart(file, begin, end) {
  if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end <= begin || end - begin > MOST_BYTES) throw new Error('bad range');
  const handle = await fs.promises.open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(end - begin), 0, end - begin, begin);
    return buffer.subarray(0, bytesRead);
  } finally { await handle.close(); }
}

const isWide = (bytes) => (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);

async function readStart(file) {
  const bytes = await readPart(file, 0, MOST_TEXT);
  if (!isWide(bytes) && bytes.includes(0)) return null;
  return decodeText(isWide(bytes) ? bytes.subarray(0, bytes.length & ~1) : bytes, bytes.length === MOST_TEXT);
}

module.exports = { readPart, readStart };
