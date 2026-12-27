// SPDX-License-Identifier: AGPL-3.0-or-later
// The checks that need the file itself: its hashes and bytes, what it says about itself, and what it carries beside the picture. Each runs
// by itself and says when it could not finish, so one that fails does not hold up the others. No Electron.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { setImmediate } = require('timers/promises');
const { kindOf } = require('#shared/core/file-kind');
const { took } = require('#shared/node/log');
const { partsIn, partBytes, commentBytes } = require('./parts');

const MAX_FILE = 100 * 1048576;
const FOUND_BY_PAGE = ['zip', 'rar', '7z', 'gzip', 'bzip2', 'xz', 'tar', 'sqlite', 'pdf', 'program', 'png', 'jpg', 'gif', 'webp', 'bmp', 'tiff', 'avif', 'wav', 'ogg', 'flac', 'mp3', 'text', 'data'];
// The most that is taken out of one picture.
const MAX_HANDED = 16 * 1048576;
const HASHED_AT_ONCE = 1048576;
const HASHES = ['md5', 'sha1', 'sha256'];
// ExifTool's spellings of a format that Pomelo calls something else.
const SPELLINGS = { jpeg: 'jpg', jpe: 'jpg', tif: 'tiff', heif: 'heic', hif: 'heic', dib: 'bmp' };

// Resolves { data, hashes }. The file is read piece by piece, so that hashing a large one does not hold up the wheel.
async function readFile(file, size, names) {
  const hashes = names.map((name) => crypto.createHash(name)), data = Buffer.allocUnsafe(size);
  let at = 0;
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1048576 })) {
    if (at + chunk.length > size) throw Object.assign(new Error('the file changed'), { code: 'CHANGED' });
    for (const hash of hashes) hash.update(chunk);
    at += chunk.copy(data, at);
  }
  return { data: data.subarray(0, at), hashes: Object.fromEntries(names.map((name, i) => [name, hashes[i].digest('hex')])) };
}

// Resolves { kind, hashes } of a file that the page took out: kindOf, and its hashes, made piece by piece for the same reason.
async function identify(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_HANDED) throw new Error('unknown file');
  const hashes = HASHES.map((name) => crypto.createHash(name));
  for (let at = 0; at < bytes.length; at += HASHED_AT_ONCE) {
    for (const hash of hashes) hash.update(bytes.subarray(at, at + HASHED_AT_ONCE));
    await setImmediate();
  }
  return { kind: kindOf(bytes), hashes: Object.fromEntries(HASHES.map((name, i) => [name, hashes[i].digest('hex')])) };
}

// readDetails(file, more) and findHidden(file, format): what the image editor reads of a file, handed in by the app. log(...).
// A picture here is { file, ext, size }.
function createScan({ readDetails, findHidden, log }) {
  async function check(name, run, count) {
    const started = Date.now();
    try {
      const found = await run();
      log(`forensic: ${name} in ${took(started)}${count ? `: ${count(found)}` : ''}`);
      return found;
    } catch (e) {
      log(`forensic: ${name} failed after ${took(started)}:`, e.code || e.name);
      return { failed: true, slow: e.code === 'SLOW' };
    }
  }

  // The bytes are kept until release(), for the page and for carried(). Read again after that, a file that is no longer the same is a failure.
  const read = (picture) => (picture.reading ??= check('file read', async () => {
    const found = await readFile(picture.file, picture.size, picture.sha256 ? ['sha256'] : HASHES);
    picture.sha256 ??= found.hashes.sha256;
    if (found.hashes.sha256 !== picture.sha256) throw Object.assign(new Error('the file changed'), { code: 'CHANGED' });
    return found;
  }, () => `${picture.size} bytes`));
  const release = (picture) => { picture.reading = null; };

  // Resolves what the image editor's readDetails gives, with `kind`: what the file is, whatever it is called.
  const details = (picture) => (picture.details ??= check('details read', async () => {
    const found = await readDetails(picture.file, ['JPEGQualityEstimate', 'JPEGDigest']);
    const kind = found.rows.find(({ group, name }) => group === 'File' && name === 'File Type Extension')?.value.toLowerCase();
    return { ...found, kind: SPELLINGS[kind] ?? kind ?? null };
  }, ({ rows }) => `${rows.length} values`));

  // Where the small picture in the EXIF data is, as { at, size }, or null.
  function thumbnailIn({ rows = [] }, data) {
    const [at, size] = ['Thumbnail Offset', 'Thumbnail Length'].map((name) => Number(rows.find((row) => row.group === 'IFD1' && row.name === name)?.value));
    return size > 0 && at + size <= data.length && data.readUInt16BE(at) === 0xffd8 ? { at, size } : null;
  }

  // Apple keeps the video of a Live Photo in a file beside it, with the same name and the same identifier in both.
  async function liveOf(picture, { rows = [] }) {
    const idIn = (from, group) => from.find((row) => row.group === group && row.name === 'Content Identifier')?.value, id = idIn(rows, 'Apple');
    if (!id) return null;
    const { dir, name } = path.parse(picture.file), beside = path.join(dir, `${name}.mov`), told = await readDetails(beside, []).catch(() => null);
    picture.beside = told && idIn(told.rows, 'Keys') === id ? beside : null;
    return { name: picture.beside && path.basename(beside) };
  }

  // Resolves { followed, end, found, before, stored, video, live, thumbnail } and what partsIn gives: whether the way the file is built could be
  // followed to the picture's end, then what findHidden says, what liveOf does, and the small picture inside.
  const carried = (picture) => (picture.carried ??= follow(picture));
  async function follow(picture) {
    const file = read(picture), told = await details(picture), kind = told.kind ?? picture.ext;
    return check('contents followed', async () => {
      const { data } = await file;
      const [picked, live, parts] = await Promise.all([findHidden(picture.file, kind), liveOf(picture, told), data ? partsIn(data, kind) : { unknown: [], times: [], rows: 0 }]);
      return { followed: !!picked, end: null, found: [], before: null, stored: [], video: null, ...picked, ...parts, live, thumbnail: data ? thumbnailIn(told, data) : null };
    }, ({ found, unknown }) => `${found.length} hidden, ${unknown.length} unknown parts`);
  }

  // Resolves what can be taken out of a picture, by the id that the page asks for it with: { kind, label, bytes(data) }. label: what tells it
  // from the picture in the name of a saved file.
  async function offers(picture) {
    const { failed, end, found, before, stored, video, unknown, thumbnail } = await carried(picture), all = new Map();
    if (failed) return all;
    const { kind } = await details(picture), after = found.find((one) => one.kind !== 'comment'), raw = found.filter((one) => one.kind === 'comment' && one.size);
    const add = (id, type, label, at, size) => all.set(id, { kind: type, label, bytes: (data) => data.subarray(at, at + size) });
    if (after) add('after', after.kind, 'hidden', end + (after.at ?? 0), after.size);
    else if (video) add('video', 'video', 'hidden', video.at, video.size);
    if (before) add('before', before.kind, 'hidden', before.from + (before.at ?? 0), before.size);
    stored.forEach(({ at, size }, i) => add(`stored ${i}`, 'jpg', 'stored', at, size));
    if (thumbnail) add('thumbnail', 'jpg', 'inside', thumbnail.at, thumbnail.size);
    if (raw.length) all.set('comment', { kind: 'data', label: 'comment', bytes: (data) => Buffer.concat(raw.map((one) => commentBytes(data, kind, one))) });
    for (const { name, kind: type = 'data' } of unknown) all.set(`part ${name}`, { kind: type, label: name.replace(/[^\w-]/g, '_'), bytes: (data) => partBytes(data, kind, name) });
    return all;
  }

  function handed({ size: most }, { kind, at, size, bytes, name }) {
    if (!FOUND_BY_PAGE.includes(kind) || !['string', 'undefined'].includes(typeof name)) return null;
    if (bytes instanceof Uint8Array && bytes.length <= MAX_HANDED) return { kind, label: 'hidden', name, bytes: () => bytes };
    const inside = Number.isInteger(at) && Number.isInteger(size) && at >= 0 && size > 0 && at + size <= most;
    return inside ? { kind, label: 'inside', bytes: (data) => data.subarray(at, at + size) } : null;
  }

  // Resolves the bytes of one of the offers. The file is read again, and refused with code CHANGED when it is no longer the one that was examined.
  async function extract(picture, offer) {
    const { data } = await read(picture);
    release(picture);
    if (!data) throw Object.assign(new Error('the file changed'), { code: 'CHANGED' });
    return offer.bytes(data);
  }

  async function video(picture) {
    const { video: place } = await carried(picture);
    if (place) return extract(picture, { bytes: (data) => data.subarray(place.at, place.at + place.size) });
    if (!picture.beside || (await fs.promises.stat(picture.beside)).size > MAX_FILE) throw new Error('no video');
    return fs.promises.readFile(picture.beside);
  }

  return { read, release, details, carried, offers, handed, extract, video };
}

module.exports = { MAX_FILE, MAX_HANDED, HASHES, createScan, identify };
