// SPDX-License-Identifier: AGPL-3.0-or-later
// The checks that need the pixels: pixel-findings.js for a still picture, frame-findings.js for an animated one, jpg-signs.js, and the small picture inside.
// A classic script that adds window.forensicsPixels.
(() => {
  const { nameOf } = window.forensicsFindings;
  const STILL_MS = 10000, MOVING_MS = 30000, SIGNS_MS = 10000;
  const LOSSLESS = ['png', 'bmp', 'tiff'];

  const palette = ({ kind, rows = [] }) => rows.some(({ name, value }) => (/^(Color Type|Photometric Interpretation)$/.test(name) && /palette/i.test(value)) || (kind === 'bmp' && name === 'Bit Depth' && Number(value) <= 8));

  function create({ pixels, bytesOf, took }) {
    async function answerOf(t, file, ms, message, buffer, { ask = {}, signal } = {}) {
      if (signal?.aborted) return { failed: true };
      let slow = false;
      const worker = window.forensicsWorker.open(file, async () => [message, [buffer]], () => worker.end());
      t.looking = worker;
      signal?.addEventListener('abort', worker.end);
      const late = setTimeout(() => { slow = true; worker.end(); }, ms), seen = await worker.ask(ask);
      clearTimeout(late);
      worker.end();
      return seen ?? { failed: true, slow };
    }

    async function still(t, kind, own) {
      if (!LOSSLESS.includes(kind)) return { off: `Not for ${nameOf(kind)}` };
      if (t.picture.failed) return { off: 'Not looked through' };
      const { data, width, height } = await own ?? await pixels(t, true, 0), started = performance.now(), listed = palette(t.details);
      if (!data) return { failed: true };
      const seen = await answerOf(t, 'pixel-findings.js', STILL_MS, { pixels: data.buffer, width, height, palette: listed }, data.buffer);
      if (seen.failed) return seen;
      took('unseen', performance.now() - started, width * height);
      return listed ? { ...seen, off: 'Not for a palette' } : seen;
    }

    async function moving(t, kind, left, { any = false, signal } = {}) {
      const bytes = left ?? await bytesOf(t), started = performance.now();
      if (!bytes) return { failed: true };
      const seen = await answerOf(t, 'frame-findings.js', MOVING_MS, { bytes: bytes.buffer, kind }, bytes.buffer, { ask: { any }, signal });
      if (!seen.failed) took(any ? 'alone' : 'faint', performance.now() - started, t.carried.times.length);
      return seen;
    }

    async function signs(t, signal) {
      const bytes = await bytesOf(t), started = performance.now();
      if (!bytes) return { failed: true };
      const { length } = bytes, seen = await answerOf(t, 'jpg-signs.js', SIGNS_MS, { bytes: bytes.buffer }, bytes.buffer, { signal });
      if (!seen.failed) took('signs', performance.now() - started, length);
      return seen;
    }

    async function inside(small, decoded) {
      if (!small) return { off: 'None' };
      const shown = await decoded, started = performance.now();
      if (shown.failed) return { off: 'Not compared' };
      const found = await window.forensicsInside.compare(small, shown);
      took('inside', performance.now() - started, small.length);
      return found;
    }

    return { still, moving, signs, inside };
  }

  window.forensicsPixels = { create, LOSSLESS };
})();
