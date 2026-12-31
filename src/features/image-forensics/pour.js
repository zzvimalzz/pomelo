// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes files from the page one piece at a time, so that a large one is never whole in memory: for its hashes, or to write it down. No Electron.
const crypto = require('crypto');
const fs = require('fs');
const zlib = require('zlib');
const { kindOf } = require('#shared/core/file-kind');

const MOST = 1024 * 1048576, MOST_AT_ONCE = 1048576, MOST_OPEN = 8;

// names: the hashes that are made of each.
function createPours(names) {
  const open = new Map();

  function get(id) {
    const pour = typeof id === 'string' ? open.get(id) : null;
    if (!pour) throw new Error('unknown file');
    return pour;
  }

  // file: where it is written down, or null. most: its largest size. sum: its CRC-32, when that is known. Resolves the id for add and end. done(got,
  // failed): got is { kind, size, hashes }, or null when it did not come whole, and failed why it could not be written. hashed: are its hashes wanted.
  async function begin({ file = null, most = MOST, sum, hashed = true, done }) {
    if (open.size >= MOST_OPEN) throw new Error('too many files');
    const id = crypto.randomUUID(), handle = file && await fs.promises.open(file, 'wx');
    open.set(id, { file, handle, most, sum, done, kind: null, size: 0, made: 0, failed: null, hashes: hashed ? names.map((name) => crypto.createHash(name)) : [] });
    return id;
  }

  async function add(id, bytes) {
    const pour = get(id);
    if (!(bytes instanceof Uint8Array) || bytes.length > MOST_AT_ONCE || pour.size + bytes.length > pour.most) throw new Error('too large');
    if (!pour.size) pour.kind = kindOf(bytes);
    pour.size += bytes.length;
    pour.made = zlib.crc32(bytes, pour.made);
    for (const hash of pour.hashes) hash.update(bytes);
    try { await pour.handle?.writeFile(bytes); } catch (e) { pour.failed = e; throw e; }
  }

  async function end(id, whole, stopped) {
    const { file, handle, done, sum, made, kind, size, hashes, ...pour } = get(id), failed = pour.failed ?? (stopped ? Object.assign(new Error('stopped'), { code: 'STOPPED' }) : null), fine = whole && !failed && (sum ?? made) === made;
    open.delete(id);
    await handle?.close();
    if (!fine && file) await fs.promises.rm(file, { force: true });
    return done(fine ? { kind, size, hashes: Object.fromEntries(hashes.map((hash, i) => [names[i], hash.digest('hex')])) } : null, failed);
  }

  return { begin, add, end, endAll: () => Promise.all([...open.keys()].map((id) => end(id, false))) };
}

module.exports = { createPours };
