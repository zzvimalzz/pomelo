// SPDX-License-Identifier: AGPL-3.0-or-later
// The pictures of signatures a person keeps on this PC for next time, in one file of the user-data folder. Each is a PNG as base64. No Electron in here.
const crypto = require('crypto');
const fs = require('fs');

const { isPng } = require('./ops');

const MAX_SAVED = 10;
const MAX_LENGTH = 600000;

const isPicture = (v) => isPng(v, MAX_LENGTH);
const isSaved = (v) => !!v && typeof v.id === 'string' && /^[0-9a-f]{16}$/.test(v.id) && isPicture(v.png);

function createSignatures(file) {
  const list = () => {
    try {
      const { signatures } = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(signatures) ? signatures.filter(isSaved).map(({ id, png }) => ({ id, png })) : [];
    } catch {
      return [];
    }
  };
  const write = (signatures) => {
    fs.writeFileSync(file, JSON.stringify({ signatures }));
    return signatures;
  };
  const add = (png) => {
    if (!isPicture(png)) throw new Error('This is not a picture of a signature');
    const kept = list().filter((saved) => saved.png !== png);
    return write([...kept, { id: crypto.randomBytes(8).toString('hex'), png }].slice(-MAX_SAVED));
  };
  const remove = (id) => write(list().filter((saved) => saved.id !== id));
  return { list, add, remove };
}

module.exports = { createSignatures };
