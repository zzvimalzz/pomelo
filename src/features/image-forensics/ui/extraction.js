// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes a file out of the pixels of a picture with a passphrase, and keeps what came out up to one limit for each picture, in `taken` of its tab.
// No DOM. Adds window.forensicsExtraction.
(() => {
  const { describe } = window.forensicsDescribe;
  const MOST = 16 * 1048576, NUMBERS_MS = 30000;
  const LARGE = 'Too large to take out, over 16 MB', NOTHING = 'Could not extract with this passphrase.', WITHOUT = 'Nothing found without a passphrase.', NONE = 'No hidden content found by this check.';
  // In 655 ordinary pictures Jsteg gave up to 3 bytes that read as text in 8, and never more.
  const LEAST_JSTEG = 8;
  const AUTOMATIC = 'Automatic', STEGHIDE = 'Steghide', JSTEG = 'Jsteg', METHODS = { [STEGHIDE]: ['jpg', 'bmp'], OutGuess: ['jpg'], [JSTEG]: ['jpg'], F5: ['jpg'] };

  // What extract.wasm gives: three words with a zero after each, and the bytes.
  function steghideFile(output) {
    let at = 0;
    const word = () => { const from = at, end = output.indexOf(0, from); at = end + 1; return new TextDecoder().decode(output.subarray(from, end)); };
    return { name: word(), facts: { Encryption: word() || 'None', Packed: word() ? 'Yes' : 'No' }, bytes: output.slice(at) };
  }

  // extract(t, input, signal): see byte-checks.js. bytesOf(t): the bytes of the file, or null. isOpen(t): is its tab there.
  function create({ api, extract, bytesOf, isOpen }) {
    const methods = (t) => (t.file?.failed ? [] : Object.keys(METHODS).filter((name) => METHODS[name].includes(t.details?.kind ?? t.ext)));

    function keep(t, { name, facts, bytes }, sha256, kind, method, chance) {
      const taken = t.taken ??= [], same = taken.find((one) => one.sha256 === sha256);
      if (same) return same;
      if (taken.reduce((sum, one) => sum + one.bytes.length, bytes.length) > MOST) return null;
      const file = { id: `taken ${taken.length}`, bytes, sha256, kind: kind === 'web' ? 'text' : kind, method, place: 'Spread over the picture', name, facts, chance };
      taken.push(file);
      return file;
    }

    function openNumbers(t, signal) {
      const worker = window.forensicsWorker.open('jpg-messages.js', async () => { const bytes = await bytesOf(t); return bytes && [{ bytes: bytes.buffer }, [bytes.buffer]]; }, () => worker.end());
      signal.addEventListener('abort', worker.end);
      return worker;
    }

    async function fromNumbers(worker, method, input) {
      const started = performance.now();
      let slow = false;
      const late = setTimeout(() => { slow = true; worker.end(); }, NUMBERS_MS), answer = await worker.ask({ method, input });
      clearTimeout(late);
      if (answer?.output !== undefined) api.took(method, performance.now() - started, answer.output?.length ?? 0);
      return { ...answer, slow };
    }

    // sure: what can be chance does not count. It can when nothing in the file says that the bytes are there and they are of no known kind.
    async function judge(t, method, { output, marked, slow, flooded, off }, sure) {
      if (slow) return { ran: 'Timed out', say: `${method} did not finish in time.`, bad: true };
      if (flooded) return { say: LARGE, bad: true };
      if (off) return { say: `${method} cannot examine ${off}.` };
      if (!output?.length) return { say: method === JSTEG ? NONE : NOTHING };
      const file = method === STEGHIDE ? steghideFile(output) : { bytes: output, facts: { Integrity: 'Not known' } }, { kind: told, hashes } = await api.identify(file.bytes), { kind } = describe(file.bytes, told);
      const chance = method !== STEGHIDE && !marked && (kind === 'data' || (method === JSTEG && output.length < LEAST_JSTEG));
      return sure && chance ? { say: NOTHING } : { found: () => keep(t, file, hashes.sha256, kind, method, chance) };
    }

    // chosen: AUTOMATIC or one of methods(t). began(method): called as each begins. seen(): called when the last has ended, resolves when the answer may be told.
    async function run(t, chosen, input, signal, began, seen) {
      const stopped = new Promise((resolve) => signal.addEventListener('abort', () => resolve({}))), automatic = chosen === AUTOMATIC, said = [];
      let numbers = null;
      t.ran = null;
      for (const method of automatic ? methods(t) : [chosen]) {
        began(method);
        const work = method === STEGHIDE ? extract(t, input.slice(), signal) : fromNumbers(numbers ??= openNumbers(t, signal), method, input);
        const one = await Promise.race([work.then((found) => judge(t, method, found, automatic)).catch(() => ({ say: NOTHING })), stopped]);
        said.push({ method, ...one });
        if (one.ran) t.ran = { method, result: one.ran };
        if (one.found || signal.aborted) break;
      }
      numbers?.end();
      input.fill(0);
      await Promise.race([seen(), stopped]);
      const { method, found } = said.at(-1);
      if (signal.aborted || !isOpen(t)) {
        t.ran = { method, result: 'Cancelled' };
        return { say: 'Cancelled.' };
      }
      if (found) {
        const first = found();
        return first ? { first } : { say: LARGE, bad: true };
      }
      const told = said.find(({ bad }) => bad) ?? said[0];
      return told.say === NOTHING && !input.length ? { say: WITHOUT } : told;
    }

    return { run, methods };
  }

  window.forensicsExtraction = { create, AUTOMATIC, JSTEG };
})();
