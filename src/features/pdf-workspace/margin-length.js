// SPDX-License-Identifier: AGPL-3.0-or-later
// The length of a PDF that Pomelo saved with its comments drawn in a margin, without that margin, and a copy of that much of it.
const fs = require('fs');
const { pipeline } = require('stream/promises');

const MARGIN_LINE = /\n%PomeloMargin (\d{1,15})\n$/;

// A PDF written with its comments drawn in a margin (python/pdf_margin.py) ends with that update and then a line giving the length of the
// PDF without it. Resolves that length, or null for any other file, which includes one that another program has since added to.
async function lengthWithoutMargin(file) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const endOf = async (length) => {
      const bytes = Buffer.alloc(Math.min(40, length));
      await handle.read(bytes, 0, bytes.length, length - bytes.length);
      return bytes.toString('latin1');
    };
    const plain = Number(MARGIN_LINE.exec(await endOf(size))?.[1]);
    return plain > 0 && plain < size && /%%EOF\s*$/.test(await endOf(plain)) ? plain : null;
  } finally {
    await handle.close();
  }
}

const copyStart = (source, target, length) => pipeline(fs.createReadStream(source, { end: length - 1 }), fs.createWriteStream(target, { flags: 'wx' }));

module.exports = { lengthWithoutMargin, copyStart };
