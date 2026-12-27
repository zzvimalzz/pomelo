// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes files out of a picture: opens the ZIPs in it, runs the extractor with a passphrase, and keeps what came out up to one limit for each
// picture. A tab holds the files in `taken` and what came of each ZIP in `zips`. Adds window.forensicsExtraction.
(() => {
  const { list } = window.forensicsFindings;
  const FILES = 16, MOST = 16 * 1048576, ZIP_MS = 30000;
  const READ = 64000;
  const LARGE = 'Too large to take out, over 16 MB', FULL = 'No more files can be taken out of this picture.', WRONG = 'Could not extract with this passphrase.';
  const LATE = 'ZIP did not finish in time.';
  const REFUSED = { damaged: "This ZIP is damaged and can't be opened.", part: 'This is only one part of a ZIP.', kind: "Pomelo can't open this kind of ZIP." };
  const LEFT = { large: LARGE, damaged: 'Damaged', kind: "Pomelo can't open this kind of file", locked: 'Needs a passphrase' };
  const files = (n) => `${n.toLocaleString('en')} file${n === 1 ? '' : 's'}`;

  function textOf(bytes) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, READ), { stream: true });
      return bytes.length && !/[^\P{Cc}\r\n\t]/u.test(text) ? text : null;
    } catch { return null; }
  }

  // bytesOf(t, what): the bytes of something that was found, or null. extract(t, input, signal): see byte-checks.js. isOpen(t): is its tab there.
  // changed(t): something on the tab is different.
  function create({ api, bytesOf, extract, isOpen, changed }) {
    // Resolves the file as the tab holds it, once for the same contents, or why there is no room for it: full or large.
    async function keep(t, { name, bytes, ...way }) {
      const { kind, hashes } = await api.identify(bytes), text = textOf(bytes), taken = t.taken ??= [];
      const same = taken.find((one) => one.bytes.length === bytes.length && one.hashes.sha256 === hashes.sha256);
      if (same) {
        if (!same.ways.some(({ method }) => method === way.method)) same.ways.push(way);
        same.name ||= name;
        return same;
      }
      if (taken.length >= FILES) return 'full';
      if (taken.reduce((sum, one) => sum + one.bytes.length, bytes.length) > MOST) return 'large';
      const file = { id: `taken ${taken.length}`, name, bytes, hashes, text, kind: text !== null && kind !== 'pdf' ? 'text' : kind ?? 'data', ways: [way] };
      taken.push(file);
      return file;
    }

    function unpack(bytes, passphrase, signal) {
      const worker = new Worker('unzip.js'), { promise, resolve } = Promise.withResolvers(), late = setTimeout(() => resolve({ slow: true }), ZIP_MS), stop = () => resolve({ refused: 'damaged' });
      worker.onmessage = ({ data }) => resolve(data.failed ? { refused: 'damaged' } : data);
      worker.onerror = stop;
      signal?.addEventListener('abort', stop);
      worker.postMessage({ bytes, passphrase }, [bytes.buffer, ...(passphrase ? [passphrase.buffer] : [])]);
      return promise.finally(() => { clearTimeout(late); signal?.removeEventListener('abort', stop); worker.terminate(); });
    }

    function saysOf({ refused, count, files: got }, left) {
      if (refused) return [REFUSED[refused]];
      if (!count) return ['This ZIP is empty.'];
      const stuck = left.filter(({ why }) => why !== 'full'), all = !got.length && ['kind', 'damaged'].find((why) => stuck.length && stuck.every((one) => one.why === why));
      if (all) return [REFUSED[all]];
      return [...stuck.map(({ name, why }) => [name, LEFT[why]]), ...(left.length > stuck.length ? [FULL] : [])];
    }

    // Opens a ZIP, as `opens` of a finding has it. Resolves { first, locked, won, say, slow }: the first file that came out, whether one still needs
    // a passphrase, whether this passphrase was right, and what to say when nothing came out.
    async function open(t, { id, what, place }, passphrase, signal) {
      const started = performance.now(), bytes = await bytesOf(t, what).catch(() => null);
      if (!bytes || !isOpen(t) || signal?.aborted) return {};
      const answer = await unpack(bytes, passphrase, signal);
      if (!isOpen(t) || signal?.aborted) return {};
      if (answer.slow) {
        (t.zips ??= {})[id] = { says: [LATE], shut: true };
        changed(t);
        return { slow: true, say: LATE };
      }
      api.took('unzip', performance.now() - started, answer.count ?? 0);
      const { count = 0, files: got = [], left = [] } = answer, out = [], stay = [...left];
      for (const { name, bytes: contents, lock, packed } of got) {
        const kept = await keep(t, { name, bytes: contents, method: 'ZIP', place, lock: lock || 'None', packed: packed ? 'Yes' : 'No' });
        if (typeof kept === 'string') stay.push({ name, why: kept }); else out.push(kept);
      }
      const locked = left.some(({ why }) => why === 'locked'), untouched = locked && !got.length, says = untouched ? [] : saysOf({ ...answer, files: got }, stay);
      const text = out.length ? `${out.length < count ? `${out.length} of ` : ''}${files(count)}${got.some(({ lock }) => lock) ? ', opened with the passphrase' : ''}` : undefined;
      (t.zips ??= {})[id] = { text, says, locked, shut: !locked };
      changed(t);
      return { first: out[0], locked, won: got.some(({ lock }) => lock), say: out.length || !got.length ? undefined : stay.some(({ why }) => why === 'full') ? FULL : LARGE };
    }

    async function steghide(t, input, signal) {
      const { output, slow, flooded } = await extract(t, input, signal);
      if (slow) return { slow, say: 'Steghide did not finish in time.' };
      if (flooded) return { say: LARGE };
      if (!output?.length || !isOpen(t) || signal.aborted) return {};
      const kept = await keep(t, { bytes: output, method: 'Steghide', place: 'Spread over the picture' });
      return kept.ways ? { first: kept, won: true } : { say: kept === 'full' ? FULL : LARGE };
    }

    const fits = (t) => !t.file?.failed && ['jpg', 'bmp'].includes(t.details?.kind ?? t.ext);
    const locked = (t) => list(t).flatMap(({ opens = [] }) => opens).filter((one) => one.locked).sort((a, b) => (b.id === t.asked) - (a.id === t.asked));

    // Tries one passphrase on what `method` stands for, one thing after the other, until it opens one. starting(name): what is tried now. Resolves
    // { first, say, bad }.
    async function run(t, method, input, signal, starting) {
      const zips = method === 'Automatic' ? locked(t).map((zip) => ['ZIP', (words) => open(t, zip, words, signal)]) : [];
      const stopped = new Promise((resolve) => signal.addEventListener('abort', () => resolve({})));
      let last = { say: WRONG };
      t.ran ??= {};
      for (const [name, attempt] of [...zips, ...(fits(t) ? [['Steghide', (words) => steghide(t, words, signal)]] : [])]) {
        delete t.ran[name];
        starting(name);
        const { first, won, say, slow } = await Promise.race([attempt(input.slice()).catch(() => ({})), stopped]);
        if (signal.aborted) { t.ran[name] = 'Cancelled'; last = { say: 'Cancelled.' }; break; }
        if (slow) t.ran[name] = 'Timed out';
        if (say) last = { say, bad: true };
        if (won) { last = { first, say, bad: !!say }; break; }
      }
      input.fill(0);
      return last;
    }

    return { open, run, fits, locked };
  }

  window.forensicsExtraction = { create, READ };
})();
