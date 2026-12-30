// SPDX-License-Identifier: AGPL-3.0-or-later
// The Hidden content section of the panel: the method, one passphrase, and what is running. The work is in extraction.js, and a tab keeps its
// own while another is on show. Adds window.forensicsHiddenContent.
(() => {
  const { el, reducedMotion } = window.pomeloUi, { button } = window.forensicsLines;
  const { AUTOMATIC, JSTEG } = window.forensicsExtraction, PATIENCE_MS = 1000, ASKED = 'Passphrase (optional)';

  // extraction: what extraction.js makes. changed(t): its job began, ended or moved on.
  function create({ extraction, changed }) {
    let tab = null, chosen = AUTOMATIC, offered = [];
    const pick = el('div', 'pick'), method = window.pomeloDropdown.create('Method', choose), field = el('input', 'tfield'), go = button('btn primary wide', '', 'Extract', extract), said = el('div', 'said');
    const stop = button('btn soft', 'stop', 'Stop', () => tab.job.stop.abort()), row = window.forensicsJobRow.create(stop);
    const section = window.pomeloSection.create('Hidden content', { toggled: (on) => { if (on) field.focus(); else field.value = ''; } });
    section.el.classList.add('hiding');
    pick.append(el('span', '', 'Method'), method.el);
    Object.assign(field, { type: 'password', autocomplete: 'off', placeholder: ASKED });
    field.setAttribute('aria-label', ASKED);
    field.oninput = () => { tab.reply = null; said.textContent = ''; };
    field.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); extract(); } };
    said.setAttribute('role', 'status');
    section.inner.append(pick, row.el, field, go, said, el('div', 'fine', 'All processing stays on this device.'));

    function choose(name) {
      chosen = name;
      field.hidden = chosen === JSTEG;
      method.set(offered.map((one) => [one, one]), chosen);
    }
    function offer(names) {
      if (names.join() === offered.join()) return;
      offered = names;
      choose(names.includes(chosen) ? chosen : AUTOMATIC);
    }

    const entry = () => (field.hidden ? go : field);

    async function extract() {
      if (go.disabled) return;
      const t = tab, least = reducedMotion() ? 0 : window.forensicsRibbon.LEAST_MS, look = new Promise((resolve) => setTimeout(resolve, least)), input = new TextEncoder().encode(field.value);
      field.value = '';
      entry().focus();
      t.job = { steps: chosen === AUTOMATIC ? extraction.methods(t) : [chosen], at: 0, least, since: performance.now(), stop: new AbortController(), long: false };
      const moved = (now) => { Object.assign(t.job, now); if (t === tab) paint(t); };
      const long = setTimeout(() => {
        const held = t === tab && document.activeElement === entry();
        t.job.long = true;
        changed(t);
        if (held) stop.focus();
      }, least ? 0 : PATIENCE_MS);
      const { first, say, bad } = await extraction.run(t, chosen, input, t.job.stop.signal, (method) => moved({ at: t.job.steps.indexOf(method) }), () => { moved({ done: true }); return look; });
      clearTimeout(long);
      const here = t === tab && section.el.contains(document.activeElement);
      t.job = null;
      t.reply = say ? { say, bad } : null;
      if (first) t.shows = first.id;
      changed(t);
      if (first && t === tab && section.isOpen()) section.toggle.click();
      else if (!first && here) entry().focus();
    }

    function paint(t) {
      const other = t !== tab;
      tab = t;
      const busy = !!t?.job && !t.job.deep;
      if (other) {
        field.value = '';
        if (section.isOpen() !== busy) section.toggle.click();
      }
      if (!t) { row.show(null); return; }
      const long = busy && t.job.long;
      const methods = extraction.methods(t);
      if (methods.length) offer([AUTOMATIC, ...methods]);
      section.el.hidden = !(busy || (t.picture && methods.length));
      row.show(long ? t.job : null);
      go.hidden = long;
      field.hidden = long || chosen === JSTEG;
      field.readOnly = method.button.disabled = busy;
      go.disabled = !t.complete || !!t.job;
      said.classList.toggle('old', busy);
      said.textContent = long ? '' : t.reply?.say ?? '';
      said.classList.toggle('bad', !!t.reply?.bad);
    }

    return { el: section.el, paint };
  }

  window.forensicsHiddenContent = { create };
})();
