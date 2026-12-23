// SPDX-License-Identifier: AGPL-3.0-or-later
// Saving an edited picture: the page renders the pixels and the main process checks them, encodes them in a temp file and puts that
// where it belongs, over the original or at a path the user picks. No Electron in here.
const fs = require('fs');
const path = require('path');
const { fileIdentity, replaceFile, withTempFile } = require('#shared/node/fs');
const { took } = require('#shared/node/log');
const { WRITABLE, editable } = require('./limits');
const { check } = require('./save-options');

const FREE_MARGIN = 64 * 1048576;
const SPELLINGS = { jpg: ['jpg', 'jpeg'], tiff: ['tiff', 'tif'], heic: ['heic', 'heif'] };

const WHY_NOT_SAVED = {
  locked: ({ name }) => `${name} is open in another program. Close it there, or save a copy.`,
  'read-only': ({ name }) => `${name} is read-only. Save a copy instead.`,
  'no-space': ({ name, drive }) => `There is not enough free space on ${drive} to save ${name}.`,
  redacted: () => 'A redacted picture is saved as a copy, so the original stays as it is. Choose another name.',
  engine: () => 'Saving as HEIC needs the PDF, OCR and HEIC components, which can be installed in Settings.',
};

const driveOf = (file) => path.parse(path.resolve(file)).root.replace(/\$/, '');

// images: the open pictures (images.js). writeImage(rgba, out, format, options) and uniquePath(dir, base, ext) are the conversion
// feature's. chooseSavePath(suggested, format): ask the user where a copy goes, and resolve the path or null. show(file): open a file
// as a tab and resolve whether it is open now. notify({ title, detail }) and log(...) as in index.js.
function createSave({ images, writeImage, uniquePath, chooseSavePath, show, notify, log }) {
  // Resolves { ok: true }, with `copy: 'opened'` when the copy is open as a tab of its own and `copy: 'written'` when it is a format the
  // editor does not open, or { stop } with 'changed' (another program changed the file: the page asks what to do), 'cancelled',
  // 'busy' or 'failed'; a stop that needs saying has been said in the corner of the screen. Throws when the page sent nonsense.
  async function save(token, rgba, raw) {
    const image = images.get(token);
    const options = check(raw);
    if (!(rgba instanceof Uint8Array) || rgba.length !== options.width * options.height * 4) throw new Error('bad pixels');
    const format = options.format === 'same' ? image.ext : options.format;
    const replacing = options.mode === 'replace';
    if ((options.format === 'same' && !WRITABLE.includes(image.ext)) || (replacing && (options.format !== 'same' || options.longEdge || options.redacted))) throw new Error('cannot save that way');
    if (image.saving) return { stop: 'busy' };
    image.saving = true;
    try {
      return await write(image, rgba, options, format, replacing);
    } catch (e) {
      if (e.code === 'NO_ENGINE') return stopped('engine', image.name, image.file);
      log('cannot save image:', e.code || e.message);
      notify({ title: "Can't save", detail: `${image.name} could not be written.` });
      return { stop: 'failed' };
    } finally {
      image.saving = false;
    }
  }

  async function write(image, rgba, options, format, replacing) {
    let target = image.file;
    if (!replacing) {
      const suggested = uniquePath(path.dirname(image.file), `${path.basename(image.file, path.extname(image.file))} (${options.redacted ? 'redacted' : 'edited'})`, format);
      target = await chooseSavePath(suggested, format);
      if (!target) return { stop: 'cancelled' };
      if (!(SPELLINGS[format] ?? [format]).includes(path.extname(target).slice(1).toLowerCase())) target = uniquePath(path.dirname(target), path.basename(target), format);
    }
    const original = path.resolve(target).toLowerCase() === image.key;
    const name = path.basename(target);
    const free = await fs.promises.statfs(path.dirname(target));
    if (free.bavail * free.bsize < rgba.length + FREE_MARGIN) return stopped('no-space', name, target);

    const expected = original ? image.identity : await fileIdentity(target).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
    // The original can also be chosen through another path to the same file.
    if (options.redacted && (original || expected?.ino === image.identity.ino)) return stopped('redacted', name, target);
    const metadataFrom = options.redacted ? undefined : await fs.promises.access(image.file).then(() => image.file, () => undefined);
    const started = Date.now();
    const result = await withTempFile(format, async (temp) => {
      await writeImage(rgba, temp, format, { width: options.width, height: options.height, quality: options.quality ?? undefined, longEdge: options.longEdge, metadataFrom });
      return replaceFile(temp, target, expected, () => true);
    });
    if (result.stop) return stopped(result.stop, name, target);
    log(`image saved in ${took(started)}, drawn in ${options.rendered ?? '?'} ms${options.marked ? `, marks in ${options.marked} ms` : ''}:`, `${options.width}x${options.height} ${format}${options.redacted ? ' redacted' : ''}`);
    if (original) { image.identity = result.identity; return { ok: true }; }
    if (replacing) return { ok: true };
    return { ok: true, copy: editable(format) && await show(target) ? 'opened' : 'written' };
  }

  function stopped(why, name, target) {
    const detail = WHY_NOT_SAVED[why]?.({ name, drive: driveOf(target) });
    if (detail) notify({ title: "Can't save", detail });
    return { stop: why };
  }

  return { save };
}

module.exports = { createSave };
