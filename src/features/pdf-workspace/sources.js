// SPDX-License-Identifier: AGPL-3.0-or-later
// The files picked or dropped to be inserted into a document, by the id the page knows them by, with their passwords in memory only. No Electron in here.
const crypto = require('crypto');
const fs = require('fs');
const { passwordBuffer } = require('#shared/node/secrets');

const MAX_SOURCES = 100;

// checkPassword(file, password): resolves whether a Buffer opens a PDF.
function createSources(checkPassword) {
  const sources = new Map();

  // A file picked or dropped to be inserted into a document. The page gets an id for it and never the path; a list of changes names the
  // file by that id. Only the newest ones are kept.
  function add(file, kind) {
    const id = crypto.randomBytes(16).toString('hex');
    sources.set(id, { file, kind, password: null });
    if (sources.size > MAX_SOURCES) forget([sources.keys().next().value]);
    return id;
  }

  function forget(ids) {
    for (const id of ids) {
      sources.get(id)?.password?.fill(0);
      sources.delete(id);
    }
  }

  // Resolves whether the password opens the PDF behind the id, and keeps it in memory for the next list of changes that names it.
  async function unlock(id, password) {
    const source = typeof id === 'string' ? sources.get(id) : null;
    if (!source) throw new Error('unknown file');
    const secret = passwordBuffer(password);
    const right = await checkPassword(source.file, secret).catch(() => false);
    if (!right) { secret.fill(0); return false; }
    source.password?.fill(0);
    source.password = secret;
    return true;
  }

  // The total size of the files named by these ids, which must all still be there.
  async function bytes(ids) {
    const files = ids.map((id) => sources.get(id)?.file);
    if (files.includes(undefined)) throw new Error('A file to insert is no longer available.');
    return (await Promise.all(files.map((file) => fs.promises.stat(file).then((stat) => stat.size)))).reduce((sum, size) => sum + size, 0);
  }

  // `pdfs` holds the PDF each document was made into, which the helper reads in its place.
  const withFiles = (op, pdfs) => (op.sources ? { ...op, sources: op.sources.map((id) => (pdfs.has(id) ? { id, file: pdfs.get(id), kind: 'pdf' } : { id, file: sources.get(id).file, kind: sources.get(id).kind })) } : op);

  // The passwords of those of these files that have one, by id.
  const secrets = (ids) => Object.fromEntries(ids.filter((id) => sources.get(id)?.password).map((id) => [id, sources.get(id).password.toString('utf8')]));

  return { add, unlock, forget, bytes, withFiles, secrets, get: (id) => sources.get(id), forgetAll: () => forget([...sources.keys()]) };
}

module.exports = { createSources };
