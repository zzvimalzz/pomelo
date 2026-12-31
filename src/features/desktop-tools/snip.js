// SPDX-License-Identifier: AGPL-3.0-or-later
// Snip: opens the snipping of Windows and waits for the picture it puts on the clipboard.
const { sleep } = require('#shared/node/fs');

const LOOK_MS = 100;
const OPENING_MS = 30 * 1000;       // Windows can take long to bring up the first snipping after a start
const CLOSED_MS = 2000;

let latest = 0;

async function takeSnip({ open, look, readPicture }) {
  const mine = ++latest;
  const { clip: before } = await look();
  await open();
  for (let end = Date.now() + OPENING_MS; Date.now() < end && mine === latest; await sleep(LOOK_MS)) {
    const { clip = before, snipping } = await look();
    if (snipping) end = Date.now() + CLOSED_MS;
    const at = Date.now(), picture = clip !== before && await readPicture();
    if (picture) return { picture, at };
  }
  return null;
}

module.exports = { takeSnip };
