// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes a file out of the pixels of a picture with a passphrase, and keeps what came out up to one limit for each picture, in `taken` of its tab.
// No DOM. Adds window.forensicsExtraction.
(() => {
  const { describe } = window.forensicsDescribe;
  const MOST = 16 * 1048576;
  const LARGE = 'Too large to take out, over 16 MB';

  // extract(t, input, signal): see byte-checks.js. isOpen(t): is its tab there.
  function create({ api, extract, isOpen }) {
    async function keep(t, bytes, way) {
      const { kind, hashes } = await api.identify(bytes), taken = t.taken ??= [], same = taken.find((one) => one.sha256 === hashes.sha256);
      if (same) return same;
      if (taken.reduce((sum, one) => sum + one.bytes.length, bytes.length) > MOST) return null;
      const found = describe(bytes, kind), file = { id: `taken ${taken.length}`, bytes, sha256: hashes.sha256, kind: found.kind === 'web' ? 'text' : found.kind, ...way };
      taken.push(file);
      return file;
    }

    async function steghide(t, input, signal) {
      const { output, slow, flooded } = await extract(t, input, signal);
      if (slow) return { ran: 'Timed out', say: 'Steghide did not finish in time.', bad: true };
      if (flooded) return { say: LARGE, bad: true };
      if (!output?.length || !isOpen(t) || signal.aborted) return { say: 'Could not extract with this passphrase.' };
      const first = await keep(t, output, { method: 'Steghide', place: 'Spread over the picture' });
      return first ? { first } : { say: LARGE, bad: true };
    }

    const fits = (t) => !t.file?.failed && ['jpg', 'bmp'].includes(t.details?.kind ?? t.ext);

    async function run(t, input, signal) {
      const stopped = new Promise((resolve) => signal.addEventListener('abort', () => resolve({ ran: 'Cancelled', say: 'Cancelled.' })));
      const { ran = null, ...found } = await Promise.race([steghide(t, input.slice(), signal).catch(() => ({ say: 'Could not extract with this passphrase.' })), stopped]);
      input.fill(0);
      t.ran = ran;
      return found;
    }

    return { run, fits };
  }

  window.forensicsExtraction = { create };
})();
