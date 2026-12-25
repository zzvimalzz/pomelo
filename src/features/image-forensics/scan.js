// SPDX-License-Identifier: AGPL-3.0-or-later
// The checks that need the file itself: its hashes and bytes, what it says about itself, and what it carries beside the picture. Each runs
// by itself and says when it could not finish, so one that fails does not hold up the others. No Electron.
const crypto = require('crypto');
const fs = require('fs');
const { took } = require('#shared/node/log');
const { pngParts, partBytes } = require('./png-parts');

const MAX_FILE = 100 * 1048576;
const HASHES = ['md5', 'sha1', 'sha256'];
// ExifTool's spellings of a format that Pomelo calls something else.
const SPELLINGS = { jpeg: 'jpg', jpe: 'jpg', tif: 'tiff', heif: 'heic', hif: 'heic', dib: 'bmp' };

// Resolves { data, hashes }. The file is read piece by piece, so that hashing a large one does not hold up the wheel.
async function readFile(file, size) {
  const hashes = HASHES.map((name) => crypto.createHash(name)), data = Buffer.allocUnsafe(size);
  let at = 0;
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1048576 })) {
    if (at + chunk.length > size) throw Object.assign(new Error('the file changed'), { code: 'CHANGED' });
    for (const hash of hashes) hash.update(chunk);
    at += chunk.copy(data, at);
  }
  return { data: data.subarray(0, at), hashes: Object.fromEntries(HASHES.map((name, i) => [name, hashes[i].digest('hex')])) };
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

  // The bytes are kept until release(), for the page and for carried().
  const read = (picture) => (picture.reading ??= check('file read', async () => {
    const found = await readFile(picture.file, picture.size);
    picture.sha256 ??= found.hashes.sha256;
    return found;
  }, () => `${picture.size} bytes`));
  const release = (picture) => { picture.reading = null; };

  // Resolves what the image editor's readDetails gives, with `kind`: what the file is, whatever it is called.
  const details = (picture) => (picture.details ??= check('details read', async () => {
    const found = await readDetails(picture.file, ['JPEGQualityEstimate', 'JPEGDigest']);
    const kind = found.rows.find(({ group, name }) => group === 'File' && name === 'File Type Extension')?.value.toLowerCase();
    return { ...found, kind: SPELLINGS[kind] ?? kind ?? null };
  }, ({ rows }) => `${rows.length} values`));

  // Resolves { followed, end, found, unknown, rows }: whether the way the file is built could be followed to the picture's end, where
  // that is, what is hidden in the file, and png-parts.js.
  const carried = (picture) => (picture.carried ??= follow(picture));
  async function follow(picture) {
    const file = read(picture), kind = (await details(picture)).kind ?? picture.ext;
    return check('contents followed', async () => {
      const { data } = await file;
      const [picked, parts] = await Promise.all([findHidden(picture.file, kind), kind === 'png' && data ? pngParts(data) : { unknown: [], rows: 0 }]);
      return { followed: !!picked, end: picked?.end ?? null, found: picked?.found ?? [], ...parts };
    }, ({ found, unknown }) => `${found.length} hidden, ${unknown.length} unknown parts`);
  }

  // Resolves the bytes of an unknown part called `name`, or for null of what follows the picture. The file is read again, and refused with code
  // CHANGED when it is no longer the one that was examined.
  async function extract(picture, name) {
    const { end, found } = await carried(picture), { data, hashes } = await read(picture);
    release(picture);
    if (!data || hashes.sha256 !== picture.sha256) throw Object.assign(new Error('the file changed'), { code: 'CHANGED' });
    if (name !== null) return partBytes(data, name);
    return data.subarray(end + (found.find(({ kind }) => kind !== 'comment').at ?? 0));
  }

  return { read, release, details, carried, extract };
}

module.exports = { MAX_FILE, createScan };
