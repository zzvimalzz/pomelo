// SPDX-License-Identifier: AGPL-3.0-or-later
// The Deep analysis section of the panel: a box for each check that fits the picture, one button that starts and stops them, and what is running.
// The work is in deep.js. A classic script that adds window.forensicsDeepAnalysis.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines;

  function create({ deep, changed }) {
    let tab = null, drawn = '';
    const picks = el('div', 'picks'), row = window.forensicsJobRow.create(), said = el('div', 'said'), act = button('btn sign', 'play', '', press);
    const section = window.pomeloSection.create('Deep analysis');
    section.el.classList.add('deeper');
    section.head.append(act);
    said.setAttribute('role', 'status');
    section.inner.append(picks, row.el, said);

    const skipped = (t) => t.skipped ??= new Set();
    const chosen = (t) => deep.checksOf(t).filter(({ id }) => !skipped(t).has(id)).map(({ id }) => id);

    async function press(e) {
      const t = tab;
      // A double click would start and stop.
      if (e.detail > 1) return;
      if (t.job) { if (t.job.deep) t.job.stop.abort(); return; }
      if (!section.isOpen()) section.toggle.click();
      t.answer = null;
      const { first, say, bad } = await deep.run(t, chosen(t), () => changed(t));
      t.answer = say ? { say, bad } : null;
      if (first) t.shows = first.id;
      changed(t);
    }

    function pickOf({ id, name }) {
      const made = el('label', 'pick'), box = Object.assign(el('input'), { type: 'checkbox', checked: !skipped(tab).has(id) });
      box.onchange = () => {
        if (box.checked) skipped(tab).delete(id); else skipped(tab).add(id);
        paint(tab);
      };
      made.append(box, el('span', '', name));
      return made;
    }

    function paint(t) {
      const other = t !== tab;
      tab = t;
      if (!t) { row.show(null); return; }
      const checks = deep.checksOf(t), runs = !!t.job?.deep, names = checks.map(({ id }) => id).join();
      if (other && section.isOpen() !== runs) section.toggle.click();
      section.el.hidden = !t.complete || !checks.length;
      if (other || names !== drawn) {
        drawn = names;
        picks.replaceChildren(...checks.map(pickOf));
      }
      for (const box of picks.querySelectorAll('input')) box.disabled = !!t.job;
      act.disabled = !runs && (!!t.job || !chosen(t).length);
      act.classList.toggle('primary', !runs);
      act.title = runs ? 'Stop' : 'Start deep analysis';
      act.setAttribute('aria-label', act.title);
      act.innerHTML = icon(runs ? 'stop' : 'play');
      row.show(runs ? t.job : null);
      said.textContent = runs ? '' : t.answer?.say ?? '';
      said.classList.toggle('bad', !!t.answer?.bad);
    }

    return { el: section.el, paint };
  }

  window.forensicsDeepAnalysis = { create };
})();
