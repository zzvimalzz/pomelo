// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for Word, Excel, PowerPoint, OpenDocument and EPUB files (zip files): every part is written again at the best deflate level, the JPEG and
// PNG pictures inside are made smaller, and every other part is byte for byte what it was. The file is read and written one part at a time.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { uniquePath } = require('../../engine-kit/outputs');
const { currentContext, CancelledError } = require('../../engine-kit/context');
const { notReally } = require('../../lib/image-input');
const { DAMAGED, openZip, closeZip, readPart, copyPacked, deflateBest, createWriter } = require('../../lib/zip-parts');
const { pictureSizes } = require('../../lib/office-pictures');
const { shrinkInDocument } = require('./images');

const FORMATS = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub'];
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const INSIDE = { docx: /^word\//, xlsx: /^xl\//, pptx: /^ppt\// };
const MIMETYPE = { odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation', epub: 'application/epub+zip' };
const PICTURE = /\.(jpe?g|png)$/i;
const THUMBNAIL = /^(docProps\/thumbnail\.|Thumbnails\/)/i;
// Already compressed: deflating these again gains about 1% for much time, and a video can be gigabytes.
const PACKED = /\.(jpe?g|png|gif|webp|mp[34]|m4[av]|mov|mkv|webm|avi|wmv|og[ga]|opus|flac|aac|zip|7z|gz|woff2?)$/i;
const MIN_PICTURE = 20000;

// A part is unpacked in memory with its new copy beside it and, for a picture, the decoded pixels, so a part may use an eighth of the free memory.
// A bigger part is copied as it is.
const partLimit = () => Math.min(2 * 1073741824, Math.max(67108864, Math.floor(os.freemem() / 8)));

const protectedFile = () => new Error('This file is protected. Pomelo does not compress protected files');

function startsWithOle(src) {
  const fd = fs.openSync(src, 'r');
  try {
    const head = Buffer.alloc(8);
    return fs.readSync(fd, head, 0, 8, 0) === 8 && head.equals(OLE);
  } finally { fs.closeSync(fd); }
}

async function check(zip, from, src, text) {
  const names = zip.entries.map((e) => e.name);
  const real = INSIDE[from] ? names.some((n) => INSIDE[from].test(n)) : zip.entries[0]?.name === 'mimetype' && (await text('mimetype')).startsWith(MIMETYPE[from]);
  if (!real) throw notReally(src);
  if (zip.entries.some((e) => e.flags & 1) || (names.includes('META-INF/manifest.xml') && /encryption-data/.test(await text('META-INF/manifest.xml')))) throw protectedFile();
  if (names.some((n) => /^_xmlsignatures\//.test(n) || /^META-INF\/(document)?signatures\.xml$/.test(n))) throw new Error('This file is signed, and compressing it would break the signature');
  if (names.some((n) => /(^|\/)vbaProject\.bin$/i.test(n) || /^Basic\//.test(n))) throw new Error('Files with macros are left as they are');
}

async function compress({ src, from, dir, base, engines, onProgress }) {
  if (startsWithOle(src)) throw protectedFile();
  const ctx = currentContext();
  const limit = partLimit();
  let zip;
  const text = async (name) => (await readPart(zip, zip.entries.find((e) => e.name === name), limit)).toString('utf8');
  try {
    zip = openZip(src);
    await check(zip, from, src, text);
    const names = zip.entries.map((e) => e.name);
    const wanted = (e) => PICTURE.test(e.name) && !THUMBNAIL.test(e.name) && e.size >= MIN_PICTURE && Math.max(e.size, e.packed) <= limit;
    const sizes = from !== 'epub' && zip.entries.some(wanted) ? await pictureSizes(names, text, from.startsWith('od')) : new Map();
    const out = uniquePath(dir, base, path.extname(src).slice(1));
    const writer = createWriter(out);
    try {
      const keep = (entry) => writer.add(entry, entry, (write) => copyPacked(zip, entry, write));
      const replace = async (entry, data, packed = null) => {
        packed ||= await deflateBest(data);
        const stored = packed.length >= data.length;
        const bytes = stored ? data : packed;
        return writer.add(entry, { method: stored ? 0 : 8, crc: zlib.crc32(data), size: data.length, packed: bytes.length }, (write) => write(bytes));
      };
      const total = zip.entries.reduce((sum, e) => sum + e.packed + 1, 0);
      let done = 0;
      for (const entry of zip.entries) {
        if (ctx?.signal?.aborted) throw new CancelledError();
        const small = Math.max(entry.size, entry.packed) <= limit;
        if (entry.name.endsWith('/') || entry.name === 'mimetype' || entry.size === 0) await keep(entry);
        else if (wanted(entry)) {
          const data = await readPart(zip, entry, limit);
          const shrunk = await shrinkInDocument(data, /png$/i.test(entry.name) ? 'png' : 'jpg', { level: ctx.level, shown: sizes.get(entry.name), engines }).catch((e) => { if (e instanceof CancelledError) throw e; return null; });
          if (shrunk) await replace(entry, shrunk); else await keep(entry);
        } else if (PACKED.test(entry.name) || !small) await keep(entry);
        else {
          const data = await readPart(zip, entry, limit);
          const packed = await deflateBest(data);
          if (packed.length < entry.packed) await replace(entry, data, packed); else await keep(entry);
        }
        done += entry.packed + 1;
        onProgress?.(done / total);
      }
      writer.finish();
    } finally { writer.close(); }
    const result = openZip(out);
    const same = result.entries.length === names.length && result.entries.every((e, i) => e.name === names[i]);
    closeZip(result);
    if (!same) throw new Error('Pomelo could not rebuild this file');
    return [out];
  } catch (e) {
    throw e.code === DAMAGED ? notReally(src) : e;
  } finally { if (zip) closeZip(zip); }
}

module.exports = { reads: (from) => FORMATS.includes(from), writes: () => ['compress'], run: compress };
