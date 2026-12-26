// SPDX-License-Identifier: AGPL-3.0-or-later
// Waits until fn gives something true, and says what it waited for when it gives up.
const { sleep } = require('../../src/shared/node/fs');

module.exports = async (what, fn, ms = 20000) => {
  for (let waited = 0; waited < ms; waited += 100) { if (await fn()) return true; await sleep(100); }
  console.log(`  (gave up waiting for ${what})`);
  return false;
};
