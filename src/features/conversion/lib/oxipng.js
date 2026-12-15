// SPDX-License-Identifier: AGPL-3.0-or-later
// Makes a PNG smaller without changing a pixel, with oxipng (MIT, fetched into native/bin by tools/fetch-tools.js), for the PNG engine and for the
// pictures inside Office files. Runs as a separate process.
const fs = require('fs');
const { run } = require('../engine-kit/run');
const { assertProduced } = require('../engine-kit/outputs');
const { notReally, tooLarge } = require('./image-input');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RAW_LIMIT = 1024 ** 3;                                   // oxipng refuses a PNG that inflates to more than this, writing nothing

// oxipng removes the caBX chunk (content credentials), and it may come after the pixel data, so every chunk header is read up to IEND.
function checkChunks(src) {
  const fd = fs.openSync(src, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const head = Buffer.alloc(8);
    if (fs.readSync(fd, head, 0, 8, 0) < 8 || !head.equals(SIGNATURE)) throw notReally(src);
    for (let pos = 8; pos + 8 <= size;) {
      fs.readSync(fd, head, 0, 8, pos);
      const kind = head.toString('latin1', 4, 8);
      if (kind === 'caBX') throw new Error('This PNG holds content credentials, which compressing would remove');
      if (kind === 'IEND') return;
      pos += 12 + head.readUInt32BE(0);                         // length, type, data, CRC
    }
  } finally { fs.closeSync(fd); }
}

async function optimisePng(exe, src, out) {
  checkChunks(src);
  // --nx keeps a 16-bit picture 16-bit and its sBIT and bKGD chunks; -o 4 saves 0.4 points more for 1.5 times the time.
  await run(exe, ['-o', '2', '--nx', '--max-raw-size', String(RAW_LIMIT), '--out', out, src], { timeout: 600000 })
    .catch((e) => {
      if (/maximum size/i.test(e.message)) throw tooLarge();
      e.message = e.message.replace(`${src}: `, '');             // oxipng starts its messages with the path
      throw e;
    });
  assertProduced(out, 'oxipng');
}

module.exports = { optimisePng };
