// SPDX-License-Identifier: AGPL-3.0-or-later
// The row that says what is running for a picture and for how long. A classic script that adds window.forensicsJobRow.
(() => {
  const { el } = window.pomeloUi;
  const TICK_MS = 250;

  function create(stop) {
    const row = el('div', 'job'), told = el('div'), name = el('b'), time = el('small');
    let clock = null;
    told.append(name, time);
    row.append(told, ...(stop ? [stop] : []), el('div', 'scanline busy'));

    function show(job) {
      clearInterval(clock);
      row.hidden = !job;
      if (!job) return;
      const tick = () => {
        const s = Math.floor((performance.now() - job.since) / 1000);
        time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };
      name.textContent = job.name;
      tick();
      clock = setInterval(tick, TICK_MS);
    }
    return { el: row, show };
  }

  window.forensicsJobRow = { create };
})();
