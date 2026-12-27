// SPDX-License-Identifier: AGPL-3.0-or-later
// How a PNG, a WebP and a GIF are built: the parts that no standard knows, and pixels that are stored but that the file leaves out of its size,
// so that no viewer shows them, and for how long each frame is shown. The file is hostile input. No Electron.
const { Readable } = require('stream');
const zlib = require('zlib');
const { kindOf } = require('#shared/core/file-kind');
const { gifBlocks } = require('#shared/core/gif');

const KNOWN = {
  // The PNG standard and its registered extensions, then from CgBI on what Apple, Android, Adobe, ImageMagick and Content Credentials add.
  png: /^(IHDR|PLTE|IDAT|IEND|cHRM|cICP|gAMA|iCCP|mDCV|cLLI|sBIT|sRGB|bKGD|hIST|tRNS|eXIf|pHYs|sPLT|tIME|iTXt|tEXt|zTXt|acTL|fcTL|fdAT|oFFs|pCAL|sCAL|gIFg|gIFt|gIFx|sTER|dSIG|CgBI|iDOT|npTc|npLb|npOl|prVW|mkBF|mkTS|mkBS|mkBT|vpAg|caNv|orNT|caBX)$/,
  webp: /^(VP8[ LX]|ALPH|ANIM|ANMF|ICCP|EXIF|XMP |C2PA|PSAI)$/,
  gif: /^(NETSCAPE2\.0|ANIMEXTS1\.0|XMP DataXMP|ICCRGBG1012|ImageMagick|MGK(8BIM|IPTC)0000|C2PA_GIF.*)$/,
};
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

// Each walker gives the parts of a file as { name, data }.
function* pngWalk(data) {
  for (let at = 8; at + 12 <= data.length;) {
    const size = data.readUInt32BE(at), name = data.toString('latin1', at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(name) || at + 12 + size > data.length) return;
    yield { name, data: data.subarray(at + 8, at + 8 + size) };
    if (name === 'IEND') return;
    at += 12 + size;
  }
}
function* webpWalk(data) {
  const end = Math.min(data.length, 8 + (data.length < 12 ? 0 : data.readUInt32LE(4)));
  for (let at = 12; at + 8 <= end;) {
    const size = data.readUInt32LE(at + 4);
    if (at + 8 + size > end) return;
    yield { name: data.toString('latin1', at, at + 4), data: data.subarray(at + 8, at + 8 + size) };
    at += 8 + size + (size & 1);
  }
}
// The blocks that programs add for themselves. The first piece of one is its name.
function* gifWalk(data) {
  for (const { label, bytes } of blocksOf(data)) if (label === 0xff) yield { name: bytes.toString('latin1', 0, 11), data: bytes.subarray(11) };
}
// Those before the place where a damaged file breaks off.
function* blocksOf(data) {
  try {
    yield* gifBlocks(data);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
  }
}
const WALKERS = { png: pngWalk, webp: webpWalk, gif: gifWalk };

// The parts of a file, none for a kind that has no walker. Throws code SLOW when there are too many.
function* partsOf(data, kind) {
  let count = 0;
  for (const part of WALKERS[kind]?.(data) ?? []) {
    if (++count > MAX_PARTS) throw Object.assign(new Error('too many parts'), { code: 'SLOW' });
    yield part;
  }
}

// In a GIF a comment is in pieces, and `at` is where its block begins.
const commentBytes = (data, kind, { at, size }) => (kind === 'gif' ? [...blocksOf(data)].find((block) => block.at === at).bytes : data.subarray(at, at + size));

// What the parts called `name` hold, one after the other.
const partBytes = (data, kind, name) => Buffer.concat([...partsOf(data, kind)].filter((part) => part.name === name).map((part) => part.data));

// How many rows of pixels a PNG holds past those its header speaks of. The rows of an interlaced picture are not stored one after the other and
// are not counted. Throws code SLOW when it takes too long.
async function pngRows(data) {
  const pixels = [...partsOf(data, 'png')].filter(({ name }) => name === 'IDAT').map((part) => part.data);
  if (!pixels.length || data.toString('latin1', 12, 16) !== 'IHDR' || data[28] !== 0) return 0;
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20), row = 1 + Math.ceil(width * data[24] * (CHANNELS[data[25]] ?? 0) / 8), shown = height * row;
  return row > 1 ? Math.max(0, Math.floor((await unpackedSize(pixels, shown + MAX_EXTRA) - shown) / row)) : 0;
}

// The time of each frame of a GIF, and the frame that reaches furthest past the picture, as { times, frame, rows, columns }, counted from 1. The
// first is left out of that: a viewer makes the picture as large as that one.
function gifFrames(data) {
  const times = [];
  let time = 0, most = null;
  for (const { label, bytes, left, top, width, height } of blocksOf(data)) {
    if (label === 0xf9 && bytes.length > 2) time = bytes.readUInt16LE(1) * 10;
    if (width === undefined) continue;
    const frame = times.push(time);
    time = 0;
    const rows = Math.max(0, top + height - data.readUInt16LE(8)), columns = Math.max(0, left + width - data.readUInt16LE(6));
    if (frame > 1 && rows + columns > (most ? most.rows + most.columns : 0)) most = { frame, rows, columns };
  }
  return { times, ...most };
}
// What a part of a PNG or a WebP says about the time of a frame.
const TIMES = {
  png: { name: 'fcTL', size: 26, time: (data) => 1000 * data.readUInt16BE(20) / (data.readUInt16BE(22) || 100) },
  webp: { name: 'ANMF', size: 16, time: (data) => data.readUIntLE(12, 3) },
};

// Resolves { unknown, times, palettes, rows, frame, columns }: the parts that no standard knows, as { name, size, kind }, where only a ZIP has a
// kind, for how many ms each frame of an animated picture is shown, how many palettes a PNG has, and how much picture is left out: rows of a PNG,
// or rows and columns of one frame of a GIF. Of any other kind of file it knows nothing.
async function partsIn(data, kind) {
  const unknown = new Map(), times = [], frame = TIMES[kind];
  let palettes = 0;
  for (const { name, data: part } of partsOf(data, kind)) {
    const { length } = part;
    if (name === frame?.name && length >= frame.size) times.push(frame.time(part));
    if (name === 'PLTE') palettes++;
    if (!KNOWN[kind].test(name) && (unknown.has(name) || unknown.size < MAX_NAMES)) {
      if (!unknown.has(name)) unknown.set(name, { name, size: 0, ...(kindOf(part) === 'zip' && { kind: 'zip' }) });
      unknown.get(name).size += length;
    }
  }
  return { unknown: [...unknown.values()], times, palettes, rows: kind === 'png' ? await pngRows(data) : 0, ...(kind === 'gif' ? gifFrames(data) : null) };
}

module.exports = { partsIn, partBytes, commentBytes };
