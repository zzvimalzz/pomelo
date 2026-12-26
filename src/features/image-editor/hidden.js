// SPDX-License-Identifier: AGPL-3.0-or-later
// Finds what a picture file carries that no viewer shows: anything after the end of the picture, such as a ZIP or a second picture, and comments.
// It reads only how the file is built. A message mixed into the pixels cannot be told from noise without the program that put it there. No Electron.
const fs = require('fs');
const { gifBlocks } = require('#shared/core/gif');

const MAX_FILE = 512 * 1048576;
const MAX_NAMES = 5, MAX_TEXT = 300;
// Past these a ZIP is not counted to its end and a text is not read as one: a file made for it could hold Pomelo up.
const MAX_COUNTED = 10000, MAX_READ = 1048576;
// How many tags and places of pixels are read in a TIFF, whose lists can point at each other. One of 100 MB in rows of one pixel has fewer.
const MAX_VALUES = 2000000;
// A video behind more than this is taken for a phone's only when Samsung's list accounts for what comes before it.
const MAX_LEAD = 4096;
// Of bytes at random about half are letters in an encoding with one byte for each.
const LETTERS = .7;
// Comments that programs sign every picture with.
const SIGNATURES = /^(CREATOR: gd-jpeg|Lavc\d|LEAD Technologies|Created with (The )?GIMP|File written by Adobe|Optimized by|Compressed by|AppleMark|Intel\(R\) JPEG)/i;

// The kind of a file, what it begins with, and what it has from its ninth byte on.
const STARTS = [
  ['zip', 'PK\x03\x04'], ['zip', 'PK\x05\x06'], ['rar', 'Rar!\x1a\x07'], ['7z', '7z\xbc\xaf\x27\x1c'], ['pdf', '%PDF-'], ['jpg', '\xff\xd8\xff'], ['png', '\x89PNG\r\n'],
  ['gif', 'GIF8'], ['program', 'MZ'], ['gzip', '\x1f\x8b\x08'], ['wav', 'RIFF', 'WAVE'], ['webp', 'RIFF', 'WEBP'], ['mp3', 'ID3'], ['mp3', '\xff\xfb'], ['ogg', 'OggS'], ['flac', 'fLaC'],
  ['bmp', 'BM'], ['tiff', 'II*\0'], ['tiff', 'MM\0*'], ['xz', '\xfd7zXZ\0'], ['bzip2', 'BZh'], ['sqlite', 'SQLite format 3\0'],
];
// What a HEIC or AVIF is made of at its outer level, with what phones add (a moving photo's video, Samsung's own data).
const BOXES = ['ftyp', 'meta', 'mdat', 'moov', 'moof', 'free', 'skip', 'wide', 'uuid', 'idat', 'mpvd', 'sefd'];
// What the pictures that brighten a photo on an HDR screen are marked with, by Android and by Apple.
const GAIN_MAP = ['hdrgm', 'hdrgainmap'];
const starts = (data, at, text) => data.toString('latin1', at, at + text.length) === text;

const tidy = (text) => text.replace(/\p{Cc}+/gu, ' ').trim().slice(0, MAX_TEXT);
const clean = (data) => tidy(data.toString('utf8', 0, MAX_READ));

function textIn(data, encoding) {
  if (data.length > MAX_READ) return null;
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(data);
    return /[^\P{Cc}\r\n\t]/u.test(text) ? null : text;
  } catch { return null; }
}

// Old programs end a comment with zeros, and write their letters in one byte each.
function commentOf(bytes, at) {
  const size = bytes.findLastIndex((byte) => byte !== 0) + 1, words = bytes.subarray(0, size), old = () => textIn(words, 'windows-1252');
  const text = textIn(words, 'utf-8') ?? ((old()?.match(/[\p{L}\p{N}\s]/gu) ?? []).length >= size * LETTERS ? old() : null);
  return text === null ? { at, size: bytes.length } : { text: tidy(text) };
}

// Reads numbers in the byte order that a TIFF, or a block built like one, says it has.
function numbers(data) {
  const little = starts(data, 0, 'II');
  return { u16: (at) => (little ? data.readUInt16LE(at) : data.readUInt16BE(at)), u32: (at) => (little ? data.readUInt32LE(at) : data.readUInt32BE(at)) };
}

// What each picture is that a JPG says it holds, the first one included, or null where it does not say: phones put a gain map or a preview after
// the first one, and list them in an MPF block.
function listedPictures(block) {
  const { u16, u32 } = numbers(block), directory = u32(4), count = u16(directory), tags = new Map();
  for (let i = 0; i < count; i++) tags.set(u16(directory + 2 + i * 12), u32(directory + 2 + i * 12 + 8));
  const list = tags.get(0xb002) ?? block.length;
  return Array.from({ length: Math.min(MAX_COUNTED, tags.get(0xb001) ?? 1) }, (_, i) => (list + (i + 1) * 16 <= block.length ? u32(list + i * 16) & 0xffffff : null));
}
const isPreview = (type) => type >> 16 === 1;

// Each walker goes from one part of the file to the next and gives { end }: where the picture ends, with the comments on the way. A JPG gives its
// width and height and what it says it holds as well, a HEIC or AVIF the place of its video, and a BMP the room before its pixels.
function jpgEnd(data, from = 0) {
  const comments = [];
  let pictures = [], width = 0, height = 0;
  for (let at = from + 2; ;) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd9) return { end: at + 2, comments, pictures, width, height };
    const next = at + 2 + data.readUInt16BE(at + 2);
    if (marker === 0xfe) comments.push(commentOf(data.subarray(at + 4, next), at + 4));
    if (marker === 0xe2 && starts(data, at + 4, 'MPF\0')) pictures = listedPictures(data.subarray(at + 8, next));
    if (marker >= 0xc0 && marker <= 0xc2) [height, width] = [data.readUInt16BE(at + 5), data.readUInt16BE(at + 7)];
    at = next;
    // After the start of a scan come its pixels, in which an ff is followed by 00 or a restart mark.
    if (marker === 0xda) do { at = data.indexOf(0xff, at); if (at < 0) return null; at++; } while (data[at] === 0 || (data[at] >= 0xd0 && data[at] <= 0xd7));
    if (marker === 0xda) at--;
  }
}
function pngEnd(data) {
  const comments = [];
  for (let at = 8; ;) {
    const size = data.readUInt32BE(at), type = data.toString('latin1', at + 4, at + 8), next = at + 12 + size;
    if (type === 'IEND') return { end: next, comments };
    if (type === 'tEXt' && starts(data, at + 8, 'Comment\0')) comments.push(commentOf(data.subarray(at + 16, at + 8 + size), at + 16));
    at = next;
  }
}
function boxesEnd(data) {
  let video = null;
  for (let at = 0; ;) {
    const type = data.toString('latin1', at + 4, at + 8);
    if (!BOXES.includes(type)) return { end: at, video };
    const size = data.readUInt32BE(at), whole = size === 1 ? Number(data.readBigUInt64BE(at + 8)) : size || data.length - at;
    if (whole < 8 || at + whole > data.length) return null;
    const head = size === 1 ? 16 : 8;
    if (type === 'mpvd' && whole > head) video = { at: at + head, size: whole - head };
    at += whole;
  }
}
function gifEnd(data) {
  const comments = [];
  for (const { at, label, bytes, end } of gifBlocks(data)) {
    if (end) return { end, comments };
    if (label === 0xfe) comments.push(commentOf(bytes, at));
  }
  return null;
}
// The bytes that a value of each TIFF type takes, by its number. Places of the picture in the file, each with the tag that has the sizes. Tags
// that point at another directory.
const TYPES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4], PLACES = [[273, 279], [324, 325], [513, 514]], DIRECTORIES = [330, 34665, 34853, 40965];
// A TIFF has no last part. It ends where the furthest thing ends that its directories point at.
function tiffEnd(data) {
  const { u16, u32 } = numbers(data), waiting = [u32(4)], seen = new Set();
  let end = 8, left = MAX_VALUES;
  if (u16(2) !== 42) return null;
  while (waiting.length) {
    const at = waiting.pop();
    if (!at || seen.has(at)) continue;
    seen.add(at);
    const count = u16(at), lists = new Map();
    for (let entry = at + 2; entry < at + 2 + count * 12; entry += 12) {
      const tag = u16(entry), type = u16(entry + 2), many = u32(entry + 4), size = (TYPES[type] ?? 0) * many, from = size > 4 ? u32(entry + 8) : entry + 8;
      if (size > 4) end = Math.max(end, from + size);
      const listed = DIRECTORIES.includes(tag) || PLACES.some((pair) => pair.includes(tag));
      left -= listed ? many + 1 : 1;
      if (left < 0) return null;
      if (listed) lists.set(tag, Array.from({ length: many }, (_, i) => (type === 3 ? u16(from + i * 2) : u32(from + i * 4))));
    }
    for (const [places, sizes] of PLACES) for (const [i, from] of (lists.get(places) ?? []).entries()) {
      const size = lists.get(sizes)?.[i];
      if (size === undefined) return null;
      end = Math.max(end, from + size);
    }
    for (const tag of DIRECTORIES) for (const next of lists.get(tag) ?? []) waiting.push(next);
    end = Math.max(end, at + 6 + count * 12);
    waiting.push(u32(at + 2 + count * 12));
  }
  return { end };
}
// Some programs leave the size in a BMP at 0.
function bmpEnd(data) {
  const end = data.readUInt32LE(2), pixels = data.readUInt32LE(10), head = data.readUInt32LE(14);
  if (end <= pixels) return null;
  const old = head === 12, bits = data.readUInt16LE(old ? 24 : 28), masks = head === 40 ? { 3: 12, 6: 16 }[data.readUInt32LE(30)] ?? 0 : 0;
  const palette = bits <= 8 ? 2 ** bits : old ? 0 : data.readUInt32LE(46);
  return { end, room: [14 + head + masks + palette * (old ? 3 : 4), pixels] };
}
const WALKERS = {
  jpg: jpgEnd, png: pngEnd, heic: boxesEnd, avif: boxesEnd, gif: gifEnd, tiff: tiffEnd, bmp: bmpEnd,
  webp: (data) => ({ end: 8 + data.readUInt32LE(4) + (data.readUInt32LE(4) & 1) }),
};

// The names in a ZIP, and whether a password is needed, from the list at its end. A zip that is cut off has none.
function zipParts(data) {
  const names = [];
  let locked = false;
  const end = data.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0 || end + 22 > data.length) return { names, locked };
  for (let at = end - data.readUInt32LE(end + 12); names.length < MAX_COUNTED && at >= 0 && at + 46 <= end && starts(data, at, 'PK\x01\x02');) {
    const length = data.readUInt16LE(at + 28);
    names.push(clean(data.subarray(at + 46, at + 46 + length)));
    locked ||= (data.readUInt16LE(at + 8) & 1) === 1;
    at += 46 + length + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  return { names, locked };
}

// Samsung ends a photo with a list of the parts it put after it. Whether that list accounts for every byte.
function isSamsungs(data) {
  if (data.length < 20 || !starts(data, data.length - 4, 'SEFT')) return false;
  const end = data.length - 8, list = end - data.readUInt32LE(end);
  if (list < 0 || !starts(data, list, 'SEFH')) return false;
  let listed = 0;
  for (let at = list + 12; at + 12 <= end; at += 12) listed += data.readUInt32LE(at + 8);
  return listed === list;
}

// Where the video of a moving photo begins, or -1. The word alone is not enough: any bytes can hold it, so another part of a video has to follow.
function videoAt(data, samsungs) {
  const at = data.indexOf('ftyp', 0, 'latin1') - 4;
  if (at < 0 || (at > MAX_LEAD && !samsungs)) return -1;
  const next = at + data.readUInt32BE(at);
  return BOXES.includes(data.toString('latin1', next + 4, next + 8)) ? at : -1;
}

// { kind, size, at } of what follows the picture, with the names in a ZIP or the words of a text, or null when it is nothing. at: how many
// bytes come before it, which are empty or a phone's own. Unknown data has none.
function describe(all) {
  const at = all.findIndex((byte) => byte !== 0);
  if (at < 0) return null;
  const data = all.subarray(at), size = data.length, kind = STARTS.find(([, start, inside = '']) => starts(data, 0, start) && starts(data, 8, inside))?.[0];
  if (kind === 'zip') { const { names, locked } = zipParts(data); return { kind, size, at, names: names.slice(0, MAX_NAMES), more: Math.max(0, names.length - MAX_NAMES), locked }; }
  if (kind) return { kind, size, at };
  const samsungs = isSamsungs(all), video = videoAt(all, samsungs);
  if (video >= 0) return { kind: 'video', size: all.length - video, at: video };
  if (samsungs) return null;
  const text = textIn(data, 'utf-8');
  if (text !== null) return text.trim() ? { kind: 'text', size, at, text: tidy(text) } : null;
  return { kind: 'data', size: all.length };
}

// The bytes of the file, with { end, comments, room, stored, video } of the picture in it, or null for a format or a damaged file that cannot be
// followed.
// stored: the pictures that a JPG lists beside its own and that are neither a gain map nor a preview.
async function follow(file, ext) {
  const walk = WALKERS[ext];
  if (!walk || (await fs.promises.stat(file)).size > MAX_FILE) return null;
  const data = await fs.promises.readFile(file);
  try {
    const picture = walk(data);
    if (!picture) return null;
    const { comments = [], pictures = [], room = [0, 0], video = null } = picture, stored = [];
    let { end } = picture;
    for (const type of pictures.slice(1)) {
      const at = data.indexOf('\xff\xd8\xff', end, 'latin1'), known = at >= 0 && jpgEnd(data, at);
      if (!known) break;
      end = known.end;
      if (!isPreview(type) && !GAIN_MAP.some((name) => data.subarray(at, end).includes(name))) stored.push({ at, size: end - at, width: known.width, height: known.height });
    }
    return end > data.length ? null : { data, end, comments, room, stored, video };
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

// Resolves { end, found, before, stored, video }: where the picture ends, what is hidden in the file, what stands before the pixels of a BMP (as
// describe gives it, with `from`: where its room begins) or null, the other pictures that a JPG lists, as { at, size, width, height }, and the
// place of the video of a moving photo, as { at, size }, or null. Resolves null when the file cannot be followed.
async function examine(file, ext) {
  const picture = await follow(file, ext);
  if (!picture) return null;
  const { data, end, comments, room: [from, to], stored, video } = picture, after = end < data.length ? describe(data.subarray(end)) : null, before = from < to ? describe(data.subarray(from, to)) : null;
  return { end, found: [...(after ? [after] : []), ...comments.filter(({ text }) => text === undefined || (text && !SIGNATURES.test(text))).map((comment) => ({ kind: 'comment', ...comment }))], before: before && { ...before, from }, stored, video: after?.kind === 'video' ? { at: end + after.at, size: after.size } : video };
}

// A TIFF can point at data in tags that only one program knows, so what seems to follow its picture can be a part of it. The editor offers to take
// away what is found, and leaves a TIFF alone.
const cuttable = (ext) => ext !== 'tiff';

const find = async (file, ext) => (cuttable(ext) && (await examine(file, ext))?.found) || [];

// Ends the file where its picture ends.
async function cut(file, ext) {
  const picture = cuttable(ext) ? await follow(file, ext) : null;
  if (picture && picture.end < picture.data.length) await fs.promises.truncate(file, picture.end);
}

module.exports = { examine, find, cut };
