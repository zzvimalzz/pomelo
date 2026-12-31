// SPDX-License-Identifier: AGPL-3.0-or-later
// Deep analysis without its section: which of its checks fit a picture, how they run one after the other, and what each one said, in `deep` of the tab.
// No DOM. A classic script that adds window.forensicsDeep.
(() => {
  const { fromDeep, list } = window.forensicsFindings, { WITH_BITS } = window.forensicsBytes;
  const NOTHING = 'hidden content found by these checks.', NO_ENGINE = 'Hidden codes needs the PDF engine.';

  function create({ api, byteChecks, pixelChecks, kindOf, timesOf }) {
    const CHECKS = [
      { id: 'signs', name: 'JPEG steganography', fits: (t) => kindOf(t) === 'jpg', run: async (t, signal) => { const { even, ...said } = await pixelChecks.signs(t, signal); return { ...said, list: even ? [even] : [] }; } },
      { id: 'ways', name: 'Extended pixel analysis', fits: (t) => WITH_BITS.includes(kindOf(t)) && !t.picture.failed, run: byteChecks.ways },
      { id: 'codes', name: 'Hidden codes', fits: (t) => !t.picture.failed, run: codes },
      { id: 'frames', name: 'Frame comparison', fits: timesOf, run: frames },
    ];
    const checksOf = (t) => (t.picture && !t.file?.failed ? CHECKS.filter(({ fits }) => fits(t)) : []);

    async function codes(t, signal) {
      const stop = () => api.stopCodes(t.token);
      signal.addEventListener('abort', stop);
      const found = await api.codes(t.token, WITH_BITS.includes(kindOf(t)));
      signal.removeEventListener('abort', stop);
      return found;
    }

    async function frames(t, signal) {
      const { alone, ...said } = await pixelChecks.moving(t, kindOf(t), null, { any: true, signal });
      return { ...said, list: alone && alone.frame !== t.unseen?.faint?.frame ? [alone] : [] };
    }

    function replyOf(t, done) {
      if (done.some(({ cancelled }) => cancelled)) return { say: 'Cancelled.' };
      if (done.some(({ failed }) => failed)) return { say: 'Not every check finished.', bad: true };
      const further = list(t).some(({ level }) => level !== 'note') ? 'further ' : '', missing = done.some((one) => one.missing);
      if (missing && done.length === 1) return { say: NO_ENGINE };
      if (done.every(({ off }) => off)) return { say: `${done[0].off}.` };
      return { say: `No ${further}${NOTHING}${missing ? ` ${NO_ENGINE}` : ''}` };
    }

    async function run(t, ids, changed) {
      const stop = new AbortController(), stopped = new Promise((resolve) => stop.signal.addEventListener('abort', () => resolve({ cancelled: true })));
      const done = [];
      t.deep ??= {};
      const checks = checksOf(t).filter((one) => ids.includes(one.id)), steps = checks.map(({ name }) => name);
      for (const [at, { id, run: look }] of checks.entries()) {
        t.job = { deep: true, id, steps, at, stop, since: performance.now() };
        changed();
        const said = await Promise.race([look(t, stop.signal).catch(() => ({ failed: true })), stopped]);
        done.push(said);
        if (said.list || !t.deep[id]?.list?.length) t.deep[id] = said;
        if (said.cancelled) break;
      }
      t.job = null;
      const [first] = fromDeep({ ...t, deep: Object.fromEntries(Object.entries(t.deep).filter(([id]) => ids.includes(id))) });
      return first && !stop.signal.aborted ? { first } : replyOf(t, done);
    }

    function sayOf(t, id) {
      const said = t.deep?.[id];
      if (t.job?.id === id) return { state: 'wait', result: 'Running' };
      if (!said) return { state: 'later', result: 'Not run yet' };
      if (said.cancelled) return { state: 'off', result: 'Cancelled' };
      if (said.missing) return { state: 'off', result: 'Needs the PDF engine' };
      if (said.off) return { state: 'off', result: said.off };
      if (said.failed) return { state: 'bad', result: said.slow ? 'Timed out' : 'Could not be read' };
      return { state: 'ok', result: said.list.length ? `${said.list.length} found` : 'Nothing' };
    }

    return { run, checksOf, rows: (t) => checksOf(t).map(({ id, name }) => ({ name, ...sayOf(t, id) })) };
  }

  window.forensicsDeep = { create };
})();
