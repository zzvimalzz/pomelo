// SPDX-License-Identifier: AGPL-3.0-or-later
// Finds what a picture file carries that no viewer shows: anything after the end of the picture, such as a ZIP or a second picture, and comments.
// It reads only how the file is built. A message mixed into the pixels cannot be told from noise without the program that put it there. No Electron.
const fs = require('fs');

const MAX_FILE = 512 * 1048576;
const MAX_NAMES = 5, MAX_TEXT = 300;
// Past these a ZIP is not counted to its end and a text is not read as one: a file made for it could hold Pomelo up.
const MAX_COUNTED = 10000, MAX_READ = 1048576;
// A video behind more than this is taken for a phone's only when Samsung's list accounts for what comes before it.
const MAX_LEAD = 4096;
// Comments that programs sign every picture with.
const SIGNATURES = /^(CREATOR: gd-jpeg|Lavc\d|LEAD Technologies|Created with (The )?GIMP|File written by Adobe|Optimized by|Compressed by|AppleMark|Intel\(R\) JPEG)/i;

const STARTS = [
  ['zip', 'PK\x03\x04'], ['zip', 'PK\x05\x06'], ['rar', 'Rar!\x1a\x07'], ['7z', '7z\xbc\xaf\x27\x1c'], ['pdf', '%PDF-'], ['jpg', '\xff\xd8\xff'], ['png', '\x89PNG\r\n'],
  ['gif', 'GIF8'], ['program', 'MZ'], ['gzip', '\x1f\x8b\x08'],
];
// What a HEIC or AVIF is made of at its outer level, with what phones add (a moving photo's video, Samsung's own data).
const BOXES = ['ftyp', 'meta', 'mdat', 'moov', 'moof', 'free', 'skip', 'wide', 'uuid', 'idat', 'mpvd', 'sefd'];
const starts = (data, at, text) => data.toString('latin1', at, at + text.length) === text;

const clean = (data) => data.toString('utf8').replace(/\p{Cc}+/gu, ' ').trim().slice(0, MAX_TEXT);

// How many pictures a JPG says it holds: phones put a gain map or a preview after the first one, and list them in an MPF block.
function listedPictures(block) {
  const little = starts(block, 4, 'II'), u16 = (at) => (little ? block.readUInt16LE(at) : block.readUInt16BE(at)), u32 = (at) => (little ? block.readUInt32LE(at) : block.readUInt32BE(at));
  const directory = 4 + u32(8), count = u16(directory);
  for (let i = 0; i < count; i++) if (u16(directory + 2 + i * 12) === 0xb001) return u32(directory + 2 + i * 12 + 8);
  return 1;
}

// Each walker goes from one part of the file to the next and gives { end }: where the picture ends, with the comments on the way.
function jpgEnd(data, from = 0) {
  const comments = [];
  let pictures = 1;
  for (let at = from + 2; ;) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd9) return { end: at + 2, comments, pictures };
    const next = at + 2 + data.readUInt16BE(at + 2);
    if (marker === 0xfe) comments.push(clean(data.subarray(at + 4, next)));
    if (marker === 0xe2 && starts(data, at + 4, 'MPF\0')) pictures = listedPictures(data.subarray(at + 4, next));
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
    if (type === 'tEXt' && starts(data, at + 8, 'Comment\0')) comments.push(clean(data.subarray(at + 16, at + 8 + size)));
    at = next;
  }
}
function boxesEnd(data) {
  for (let at = 0; ;) {
    if (!BOXES.includes(data.toString('latin1', at + 4, at + 8))) return { end: at };
    const size = data.readUInt32BE(at), whole = size === 1 ? Number(data.readBigUInt64BE(at + 8)) : size || data.length - at;
    if (whole < 8 || at + whole > data.length) return null;
    at += whole;
  }
}
const WALKERS = {
  jpg: jpgEnd, png: pngEnd, heic: boxesEnd, avif: boxesEnd,
  webp: (data) => ({ end: 8 + data.readUInt32LE(4) + (data.readUInt32LE(4) & 1) }),
  // Some programs leave the size in a BMP at 0.
  bmp: (data) => (data.readUInt32LE(2) > data.readUInt32LE(10) ? { end: data.readUInt32LE(2) } : null),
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
  const data = all.subarray(at), size = data.length, kind = STARTS.find(([, start]) => starts(data, 0, start))?.[0];
  if (kind === 'zip') { const { names, locked } = zipParts(data); return { kind, size, at, names: names.slice(0, MAX_NAMES), more: Math.max(0, names.length - MAX_NAMES), locked }; }
  if (kind) return { kind, size, at };
  const samsungs = isSamsungs(all), video = videoAt(all, samsungs);
  if (video >= 0) return { kind: 'video', size: all.length - video, at: video };
  if (samsungs) return null;
  if (size <= MAX_READ) try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    if (!/[^\P{Cc}\r\n\t]/u.test(text)) return text.trim() ? { kind: 'text', size, at, text: clean(data) } : null;
  } catch { /* not text */ }
  return { kind: 'data', size: all.length };
}

// The bytes of the file, with { end, comments } of the picture in it, or null for a format or a damaged file that cannot be followed.
async function follow(file, ext) {
  const walk = WALKERS[ext];
  if (!walk || (await fs.promises.stat(file)).size > MAX_FILE) return null;
  const data = await fs.promises.readFile(file);
  try {
    const picture = walk(data);
    if (!picture) return null;
    let { end, comments = [], pictures = 1 } = picture;
    for (; pictures > 1; pictures--) {
      const next = data.indexOf('\xff\xd8\xff', end, 'latin1');
      const known = next >= 0 && jpgEnd(data, next);
      if (!known) break;
      end = known.end;
    }
    return end > data.length ? null : { data, end, comments };
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

// Resolves { end, found }: where the picture ends and what is hidden in the file, or null when the file cannot be followed.
async function examine(file, ext) {
  const picture = await follow(file, ext);
  if (!picture) return null;
  const after = picture.end < picture.data.length ? describe(picture.data.subarray(picture.end)) : null;
  return { end: picture.end, found: [...(after ? [after] : []), ...picture.comments.filter((text) => text && !SIGNATURES.test(text)).map((text) => ({ kind: 'comment', text }))] };
}

const find = async (file, ext) => (await examine(file, ext))?.found ?? [];

// Ends the file where its picture ends.
async function cut(file, ext) {
  const picture = await follow(file, ext);
  if (picture && picture.end < picture.data.length) await fs.promises.truncate(file, picture.end);
}

module.exports = { examine, find, cut };
