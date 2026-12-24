// SPDX-License-Identifier: AGPL-3.0-or-later
// Reading the text and the codes in a picture for the page, and what the page does with them: copying, and opening the address in a code. A code is hostile input,
// so what it holds is only ever text here, and an address is checked before it is offered and again before it is opened. No Electron.
const { linkTarget } = require('#shared/core/links');

const MAX_BYTES = 32 * 1048576;           // a JPG of 4000 x 4000 pixels of noise is 20 MB
const MAX_TEXT = 1048576;

const isJpg = (data) => data instanceof Uint8Array && data.length <= MAX_BYTES && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;

// images: the open pictures (images.js). readPicture(jpg): the text and the codes in a JPG, as python/read_picture.py gives them; it throws code NO_ENGINE when the
// engine is not installed. openExternal(url), copyText(text): the system's. notify, log: as in index.js.
function createReader({ images, readPicture, openExternal, copyText, notify, log }) {
  // Resolves { rows, codes }, or { missing: true } without the engine, or { failed: true }. A code that holds an address has it as `link`.
  async function read(token, jpg) {
    images.get(token);
    if (!isJpg(jpg)) throw new Error('bad picture');
    try {
      const { rows, codes } = await readPicture(jpg);
      return { rows, codes: codes.map((code) => ({ ...code, link: linkTarget(code.text) })) };
    } catch (e) {
      if (e.code === 'NO_ENGINE') return { missing: true };
      log('cannot read the text in a picture:', e.message);
      return { failed: true };
    }
  }

  function open(url) {
    const target = linkTarget(url);
    if (target) openExternal(target).catch(() => notify({ title: "Can't open this link", detail: 'Windows has nothing to open it with.' }));
  }

  function copy(text) {
    if (typeof text === 'string' && text.length <= MAX_TEXT) copyText(text);
  }

  return { read, open, copy };
}

module.exports = { createReader };
