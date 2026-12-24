// SPDX-License-Identifier: AGPL-3.0-or-later
// Finding the subject of a picture for the page, which takes the background away with it. No Electron in here.
const { isJpg } = require('./limits');

// images: the open pictures (images.js). findSubject(jpg, { signal }): the subject of a JPG, as python/cut_out.py gives it, or null when there is no clear one;
// it throws code NO_ENGINE when background removal is not installed. log: as in index.js.
function createCutter({ images, findSubject, log }) {
  const working = new Map();
  let last = Promise.resolve();

  // Resolves { width, height, data }, or { none: true } without a clear subject, { missing: true } without the engine, { stopped: true } or
  // { failed: true }. One picture at a time, because each needs 1.5 GB of memory.
  function find(token, jpg) {
    images.get(token);
    if (!isJpg(jpg) || working.has(token)) throw new Error('bad picture');
    const stopping = new AbortController();
    working.set(token, stopping);
    const turn = last.then(() => search(jpg, stopping.signal)).finally(() => working.delete(token));
    last = turn.then(() => {});               // without the mask, which would stay in memory
    return turn;
  }

  async function search(jpg, signal) {
    if (signal.aborted) return { stopped: true };
    try {
      return await findSubject(jpg, { signal }) ?? { none: true };
    } catch (e) {
      if (signal.aborted) return { stopped: true };
      if (e.code === 'NO_ENGINE') return { missing: true };
      log('cannot find the subject of a picture:', e.message);
      return { failed: true };
    }
  }

  const stop = (token) => working.get(token)?.abort();
  const stopAll = () => { for (const token of working.keys()) stop(token); };

  return { find, stop, stopAll };
}

module.exports = { createCutter };
