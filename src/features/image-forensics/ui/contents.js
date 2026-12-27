// SPDX-License-Identifier: AGPL-3.0-or-later
// The contents of one file of a ZIP. A small file is all here, of a large one only the pieces that were looked at last. No DOM. Adds
// window.forensicsContents.
(() => {
  const api = window.forensicsApi;
  // As in unzip.js. WHOLE: the largest file that is put together for what cannot be shown in pieces.
  const PIECE = 1048576, WHOLE = 100 * PIECE;
  const KEPT = 8;

  // file, source: see opened-zip.js. taken: what source.take said of the file. signal: it is no longer on show.
  function create({ n, size, sum }, source, { bytes, more }, signal) {
    const kept = new Map(), count = Math.ceil(size / PIECE);
    const now = (k) => (more && k ? kept.get(k) : bytes.subarray(k * PIECE, (k + 1) * PIECE));

    // Resolves piece k, or null when it cannot be read.
    async function load(k) {
      const there = now(k);
      if (there) return there;
      const { bytes: piece = null } = await source.piece(n, k, signal) ?? {};
      if (piece) kept.set(k, piece);
      if (kept.size > KEPT) kept.delete(kept.keys().next().value);
      return piece;
    }

    async function part(from, to) {
      const all = new Uint8Array(Math.min(to, size) - from);
      for (let at = 0; at < all.length;) {
        const k = Math.floor((from + at) / PIECE), piece = await load(k);
        if (!piece) return null;
        const some = piece.subarray(from + at - k * PIECE, from + all.length - k * PIECE);
        all.set(some, at);
        at += some.length;
      }
      return all;
    }

    async function* pieces(until) {
      for (let k = 0; k < count; k++) {
        const piece = more ? (await source.piece(n, k, until))?.bytes : now(k).slice();
        if (!piece) throw new Error('not whole');
        yield piece;
      }
    }

    async function blob(type) {
      if (!more) return new Blob([bytes], { type });
      const parts = [];
      try { for await (const piece of pieces(signal)) parts.push(new Blob([piece])); } catch { return null; }
      return new Blob(parts, { type });
    }

    // Hands all of it to the main process, see `pour` in index.js, and resolves what became of it there. told(part): how much of it is there.
    async function pour(token, purpose, what, until, told) {
      const id = await api.pour(token, purpose, { ...what, sum, size });
      if (!id) return null;
      let whole = true, sent = 0;
      try { for await (const piece of pieces(until)) { await api.pourPiece(id, piece); told?.(++sent / count); } } catch { whole = false; }
      return api.pourEnd(id, whole, !!until?.aborted);
    }

    return { size, all: more ? null : bytes, now, load, part, blob, pour, whole: async () => (more ? (await blob())?.bytes() : bytes.slice()) };
  }

  window.forensicsContents = { PIECE, WHOLE, create };
})();
