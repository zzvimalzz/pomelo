// SPDX-License-Identifier: AGPL-3.0-or-later
// Fetches what is large from the main process, piece by piece and one thing at a time for each tab: the bytes of the file, its pixels, the video
// beside it, and something that was found in it. A classic script that adds window.forensicsFetch.
(() => {
  function create({ api, piece }) {
    async function take(t, what, length) {
      const bytes = new Uint8Array(length), size = piece();
      for (let at = 0; at < length; at += size) bytes.set(await api.piece(t.token, what, at, Math.min(at + size, length)), at);
      await api.done(t.token, what);
      return bytes;
    }

    // The tab keeps only the turn: with the answer it would hold all the bytes for as long as it is open.
    function inTurn(t, run) {
      const answer = (t.turn ?? Promise.resolve()).then(run);
      t.turn = answer.then(() => {}, () => {});
      return answer;
    }
    // Each resolves the bytes, or null when they could not be read.
    const fetched = (t, what, ask) => inTurn(t, async () => { const found = await ask(t.token); return found.failed ? null : take(t, what, found.length); });

    return {
      take,
      bytes: (t) => fetched(t, 'bytes', api.file),
      video: (t) => fetched(t, 'video', api.video),
      found: (t, what) => fetched(t, 'found', (token) => api.found(token, what)),
      // What the main process says of the pixels, with the pixels as `data`.
      pixels: (t, exact, page, most) => inTurn(t, async () => {
        const found = await api.pixels(t.token, exact, page, most);
        return found.failed ? found : { ...found, data: await take(t, 'pixels', found.length) };
      }).catch(() => ({ failed: true })),
    };
  }

  window.forensicsFetch = { create };
})();
