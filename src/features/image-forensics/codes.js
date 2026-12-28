// SPDX-License-Identifier: AGPL-3.0-or-later
// Looks for the QR codes and barcodes that the pixels of a picture hide, with the reader of the PDF engine, one search at a time for each picture.
const { took } = require('#shared/node/log');

const CODES_MS = 30000;
const LOW_BITS = 2;

function createCodes({ decoded, giveBack, hiddenCodes, log }) {
  const stop = (picture) => picture?.searching?.abort();

  async function look(picture, lowBits) {
    stop(picture);
    const started = Date.now(), search = picture.searching = new AbortController(), { signal } = search;
    let asked = Infinity;
    try {
      const { data, width, height } = await decoded(picture, { exact: true, page: 0 });
      signal.throwIfAborted();
      asked = Date.now();
      const list = await hiddenCodes(data, { width, height, low: lowBits ? LOW_BITS : 0, timeout: CODES_MS, signal });
      // Only here: a helper that was stopped may still be reading them.
      giveBack(data);
      log(`forensic: codes looked for in ${took(started)}: ${list.length}`);
      return { list };
    } catch (e) {
      log(`forensic: codes not looked for after ${took(started)}:`, e.code || e.name);
      return e.code === 'NO_ENGINE' ? { missing: true } : { failed: true, slow: Date.now() - asked >= CODES_MS };
    } finally {
      if (picture.searching === search) picture.searching = null;
    }
  }

  return { look, stop };
}

module.exports = { createCodes };
