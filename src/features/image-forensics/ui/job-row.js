// SPDX-License-Identifier: AGPL-3.0-or-later
// The row that says what is running for a picture and for how long, and fills up meanwhile. A classic script that adds window.forensicsJobRow.
(() => {
  const { el } = window.pomeloUi;
  const TICK_MS = 250;

  function create(stop) {
    const row = el('div', 'job'), told = el('div'), name = el('b'), time = el('small');
    let clock = null;
    told.append(name, time);
    row.append(told, ...(stop ? [stop] : []));

    // steps: the names of what runs one after the other. at: the one that runs. least: how long all of them are on show, however soon they are done.
    function show(job) {
      clearInterval(clock);
      row.hidden = !job;
      if (!job) return;
      const tick = () => {
        const { steps, at, done, least } = job, many = steps.length, ms = performance.now() - job.since, s = Math.floor(ms / 1000), part = least ? ms / least : 1;
        const shown = Math.min(at, Math.floor(part * many));
        name.textContent = steps[shown];
        time.textContent = `${many > 1 ? `${shown + 1} of ${many} · ` : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        row.style.setProperty('--done', `${Math.min(done ? 1 : at / many, part) * 100}%`);
      };
      tick();
      clock = setInterval(tick, TICK_MS);
    }
    return { el: row, show };
  }

  window.forensicsJobRow = { create };
})();
