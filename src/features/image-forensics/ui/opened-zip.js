// SPDX-License-Identifier: AGPL-3.0-or-later
// One ZIP whose files are looked at: its list, one of its files at a time, and the passphrases for them. No DOM. Adds window.forensicsZip.
(() => {
  const MOST_MS = 30000;

  // load(): resolves the bytes of the ZIP, or null. Every answer is { why } when there is none: part, damaged, kind, large, locked or slow.
  function open(load) {
    // asleep: the bytes and the passphrases of a ZIP whose worker has ended because it is not on show.
    let worker = null, ended = false, turn = Promise.resolve(), asleep = null;

    async function told() {
      const known = asleep ?? { bytes: await load() };
      asleep = null;
      return known.bytes && [known, [known.bytes.buffer]];
    }
    const start = () => window.forensicsWorker.open('unzip.js', told, stop);
    function stop() {
      worker?.end();
      worker = null;
    }

    async function answerTo(question) {
      worker ??= start();
      const { promise, resolve } = Promise.withResolvers(), late = setTimeout(() => resolve({ why: 'slow' }), MOST_MS);
      const answer = await Promise.race([worker.ask(question), promise]) ?? { why: 'damaged' };
      clearTimeout(late);
      if (answer.why === 'slow') stop();
      return answer;
    }

    // One question after the other. Resolves null when nobody waits for the answer any more.
    function ask(question, signal) {
      const gone = () => ended || signal?.aborted;
      const asked = turn.then(async () => {
        if (gone()) return null;
        const answer = await answerTo(question);
        return gone() ? null : answer;
      });
      turn = asked.catch(() => {});
      return asked;
    }

    return {
      list: () => ask({ what: 'list' }),
      take: (n, signal) => ask({ what: 'take', n }, signal),
      piece: (n, at, signal) => ask({ what: 'piece', n, at }, signal),
      rest() {
        turn = turn.then(async () => {
          if (!worker || ended) return;
          const { bytes, keys } = await answerTo({ what: 'back' });
          if (bytes) asleep = { bytes, keys };
          stop();
        }).catch(() => {});
      },
      unlock: (n, passphrase) => ask({ what: 'unlock', n, passphrase }).finally(() => passphrase.fill(0)),
      end() {
        if (ended) return;
        ended = true;
        for (const passphrase of asleep?.keys ?? []) passphrase.fill(0);
        asleep = null;
        worker?.ask({ what: 'forget' }).then(stop);
      },
    };
  }

  window.forensicsZip = { open };
})();
