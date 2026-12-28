// SPDX-License-Identifier: AGPL-3.0-or-later
// The Hidden content section of the panel: the method, one passphrase, and what is running. The work is in extraction.js, and a tab keeps its
// own while another is on show. Adds window.forensicsHiddenContent.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines;
  const PATIENCE_MS = 1000;

  // extraction: what extraction.js makes. changed(t): its job began, ended or moved on.
  function create({ extraction, changed }) {
    let tab = null;
    const pick = el('label', 'pick'), drop = el('span', 'drop'), list = el('select'), field = el('input', 'tfield'), go = button('btn primary wide', '', 'Extract', extract), said = el('div', 'said');
    const stop = button('btn soft', 'stop', 'Stop', () => tab.job.stop.abort()), row = window.forensicsJobRow.create(stop);
    const section = window.pomeloSection.create('Hidden content', { toggled: (on) => { if (on) field.focus(); else field.value = ''; } });
    section.el.classList.add('hiding');
    list.append(...['Automatic', 'Steghide'].map((one) => new Option(one)));
    drop.append(list);
    drop.insertAdjacentHTML('beforeend', icon('down'));
    pick.append(el('span', '', 'Method'), drop);
    Object.assign(field, { type: 'password', autocomplete: 'off', placeholder: 'Passphrase' });
    field.setAttribute('aria-label', 'Passphrase');
    field.oninput = () => { tab.reply = null; said.textContent = ''; };
    field.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); extract(); } };
    said.setAttribute('role', 'status');
    section.inner.append(pick, row.el, field, go, said, el('div', 'fine', 'All processing stays on this device.'));

    async function extract() {
      if (go.disabled) return;
      const t = tab, input = new TextEncoder().encode(field.value);
      field.value = '';
      field.focus();
      t.job = { name: 'Steghide', since: performance.now(), stop: new AbortController(), long: false };
      paint(t);
      const long = setTimeout(() => {
        const held = t === tab && document.activeElement === field;
        t.job.long = true;
        changed(t);
        if (held) stop.focus();
      }, PATIENCE_MS);
      const { first, say, bad } = await extraction.run(t, input, t.job.stop.signal);
      clearTimeout(long);
      const here = t === tab && section.el.contains(document.activeElement);
      t.job = null;
      t.reply = say ? { say, bad } : null;
      if (first) t.shows = first.id;
      changed(t);
      if (first && t === tab && section.isOpen()) section.toggle.click();
      else if (!first && here) field.focus();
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
      section.el.hidden = !(busy || (t.picture && extraction.fits(t)));
      row.show(long ? t.job : null);
      field.hidden = go.hidden = long;
      field.readOnly = list.disabled = busy;
      go.disabled = !t.complete || !!t.job;
      said.classList.toggle('old', busy);
      said.textContent = long ? '' : t.reply?.say ?? '';
      said.classList.toggle('bad', !!t.reply?.bad);
    }

    return { el: section.el, paint };
  }

  window.forensicsHiddenContent = { create };
})();
