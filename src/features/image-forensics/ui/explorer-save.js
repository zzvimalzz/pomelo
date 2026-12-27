// SPDX-License-Identifier: AGPL-3.0-or-later
// Saving files from the file explorer: a button that shows how far a long save is and stops it, also after another file was looked at meanwhile. Adds
// window.forensicsExplorerSave.
(() => {
  const { button } = window.forensicsLines;
  const LABEL = 'Save as…', PATIENCE_MS = 300, SAVED_MS = 1200;

  function create() {
    // The saves that run, by their file: { stop, since, part, made }. made: the button that shows it now.
    const running = new Map();

    function paint({ made, part }) {
      made.textContent = part === null ? LABEL : `Stop ${Math.floor(part * 100)}%`;
    }

    // pour(signal, told): saves it, tells how much of it is there from 0 to 1, and resolves whether it was saved.
    async function save(file, made, pour) {
      const one = { stop: new AbortController(), since: 0, part: null, made };
      running.set(file, one);
      const saved = await pour(one.stop.signal, (part) => {
        one.since ||= performance.now();
        if (performance.now() - one.since < PATIENCE_MS) return;
        one.part = part;
        paint(one);
      }).catch(() => false);
      running.delete(file);
      one.made.textContent = saved ? 'Saved' : LABEL;
      if (saved) setTimeout(() => { if (!running.has(file)) one.made.textContent = LABEL; }, SAVED_MS);
    }

    return {
      buttonFor(file, pour) {
        const made = button('btn soft keep', '', LABEL, () => {
          const one = running.get(file);
          if (!one) save(file, made, pour); else if (one.part !== null) one.stop.abort();
        }), one = running.get(file);
        if (one) { one.made = made; paint(one); }
        return made;
      },
    };
  }

  window.forensicsExplorerSave = { create };
})();
