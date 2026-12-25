// SPDX-License-Identifier: AGPL-3.0-or-later
// How a PNG is built: the parts that no standard knows, and rows of pixels that are stored but that its header leaves
// out, so that no viewer shows them. The file is hostile input. No Electron.
const { Readable } = require('stream');
const zlib = require('zlib');

// The PNG standard and its registered extensions, then what Apple, Android, Adobe, ImageMagick and Content Credentials are known to add.
const KNOWN = new Set(('IHDR PLTE IDAT IEND cHRM cICP gAMA iCCP mDCV cLLI sBIT sRGB bKGD hIST tRNS eXIf pHYs sPLT tIME iTXt tEXt zTXt acTL fcTL fdAT oFFs pCAL sCAL gIFg gIFt gIFx sTER dSIG '
  + 'CgBI iDOT npTc npLb npOl prVW mkBF mkTS mkBS mkBT vpAg caNv orNT caBX').split(' '));
const MAX_NAMES = 20;
// A PNG of 100 MB in the usual pieces of 8 KB has 13,000 parts. Millions of tiny ones would hold up the wheel.
const MAX_PARTS = 200000;
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
// Compressed zeros grow a thousand times, so counting stops this far past the picture.
const MAX_EXTRA = 64 * 1048576;
const MAX_MS = 10000;

// How many bytes `parts` hold once they are unpacked, up to `enough`. What a damaged file holds before the damage counts.
async function unpackedSize(parts, enough) {
  const started = Date.now(), unpacked = Readable.from(parts).on('error', () => {}).pipe(zlib.createInflate());
  let size = 0;
  try {
    for await (const chunk of unpacked) {
      size += chunk.length;
      if (size >= enough) break;
      if (Date.now() - started > MAX_MS) throw Object.assign(new Error('unpacking took too long'), { code: 'SLOW' });
    }
  } catch (e) {
    if (e.code === 'SLOW') throw e;
  }
  return size;
}

// Each part as { name, at, size }, with `at` where its data starts. Throws code SLOW when there are too many.
function* partsOf(data) {
  let count = 0;
  for (let at = 8; at + 12 <= data.length;) {
    if (++count > MAX_PARTS) throw Object.assign(new Error('too many parts'), { code: 'SLOW' });
    const size = data.readUInt32BE(at), name = data.toString('latin1', at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(name) || at + 12 + size > data.length) return;
    yield { name, at: at + 8, size };
    if (name === 'IEND') return;
    at += 12 + size;
  }
}

// What the parts called `name` hold, one after the other.
const partBytes = (data, name) => Buffer.concat([...partsOf(data)].filter((part) => part.name === name).map(({ at, size }) => data.subarray(at, at + size)));

// Resolves { unknown, rows }: the unknown parts as { name, size }, and how many rows are left out. The rows of an interlaced picture are
// not stored one after the other and are not counted. Throws code SLOW when counting takes too long.
async function pngParts(data) {
  const unknown = new Map(), pixels = [];
  for (const { name, at, size } of partsOf(data)) {
    if (name === 'IDAT') pixels.push(data.subarray(at, at + size));
    if (!KNOWN.has(name) && (unknown.has(name) || unknown.size < MAX_NAMES)) unknown.set(name, (unknown.get(name) ?? 0) + size);
  }
  let rows = 0;
  if (pixels.length && data.toString('latin1', 12, 16) === 'IHDR' && data[28] === 0) {
    const width = data.readUInt32BE(16), height = data.readUInt32BE(20), row = 1 + Math.ceil(width * data[24] * (CHANNELS[data[25]] ?? 0) / 8), shown = height * row;
    if (row > 1) rows = Math.max(0, Math.floor((await unpackedSize(pixels, shown + MAX_EXTRA) - shown) / row));
  }
  return { unknown: [...unknown].map(([name, size]) => ({ name, size })), rows };
}

module.exports = { pngParts, partBytes };
