// SPDX-License-Identifier: AGPL-3.0-or-later
// Keeps a worker that answers questions about one picture. A classic script that adds window.forensicsWorker.
(() => {
  // load(): resolves [message, transfer], what the worker has to be told before it can answer, or null when that cannot be read, which the main
  // process tells the user. failed(told): there will be no answers.
  function open(file, load, failed) {
    const worker = new Worker(file), waiting = new Map();
    let asked = 0, ended = false, ready;
    // Resolves the answer, or null once the worker has ended. transfer: what the worker takes over instead of a copy.
    const ask = (what, transfer = []) => new Promise((give) => {
      const id = ++asked;
      if (ended) { give(null); return; }
      waiting.set(id, give);
      ready.then(() => worker.postMessage({ ...what, id }, transfer));
    });
    function end() {
      ended = true;
      worker.terminate();
      for (const give of waiting.values()) give(null);
      waiting.clear();
    }
    // What is asked from now on is about what load() gives now.
    function renew() {
      ready = load().then((found) => {
        if (ended) return;
        if (found) worker.postMessage(...found);
        else failed(true);
      }).catch(() => { if (!ended) failed(false); });
      return ready;
    }
    worker.onerror = () => failed(false);
    worker.onmessage = ({ data }) => {
      if (data.failed) { failed(false); return; }
      waiting.get(data.id)(data.answer);
      waiting.delete(data.id);
    };
    renew();
    return { ask, renew, end };
  }

  window.forensicsWorker = { open };
})();
