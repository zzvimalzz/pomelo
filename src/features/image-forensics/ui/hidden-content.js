// SPDX-License-Identifier: AGPL-3.0-or-later
// The Hidden content section of the panel: the method, one passphrase, and what is running. The work is in extraction.js, and a tab keeps its
// own while another is on show. Adds window.forensicsHiddenContent.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines;
  const TICK_MS = 250, PATIENCE_MS = 1000;

  // extraction: what extraction.js makes. changed(t): its job began, ended or moved on.
  function create({ extraction, changed }) {
    let tab = null, clock = null;
    const pick = el('label', 'pick'), drop = el('span', 'drop'), list = el('select'), field = el('input', 'tfield'), go = button('btn primary wide', '', 'Extract', extract), said = el('div', 'said');
    const job = el('div', 'job'), name = el('b'), time = el('small'), told = el('div'), stop = button('btn soft', 'stop', 'Stop', () => tab.job.stop.abort());
    const section = window.pomeloSection.create('Hidden content', { toggled: (on) => { if (on) field.focus(); else field.value = ''; } });
    section.el.classList.add('hiding');
    list.append(...['Automatic', 'Steghide'].map((one) => new Option(one)));
    list.onchange = () => { tab.method = list.value; tab.reply = null; paint(tab); };
    drop.append(list);
    drop.insertAdjacentHTML('beforeend', icon('down'));
    pick.append(el('span', '', 'Method'), drop);
    Object.assign(field, { type: 'password', autocomplete: 'off', placeholder: 'Passphrase' });
    field.setAttribute('aria-label', 'Passphrase');
    field.oninput = () => { tab.reply = null; said.textContent = ''; };
    field.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); extract(); } };
    said.setAttribute('role', 'status');
    told.append(name, time);
    job.append(told, stop, el('div', 'scanline busy'));
    section.inner.append(pick, job, field, go, said, el('div', 'fine', 'All processing stays on this device.'));

    function tick() {
      const s = Math.floor((performance.now() - tab.job.since) / 1000);
      time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    async function extract() {
      if (tab.job) return;
      const t = tab, input = new TextEncoder().encode(field.value);
      field.value = '';
      field.focus();
      t.job = { name: '', since: performance.now(), stop: new AbortController(), long: false };
      paint(t);
      const long = setTimeout(() => {
        const held = t === tab && document.activeElement === field;
        t.job.long = true;
        changed(t);
        if (held) stop.focus();
      }, PATIENCE_MS);
      const { first, say, bad } = await extraction.run(t, t.method ?? 'Automatic', input, t.job.stop.signal, (what) => { t.job.name = what; changed(t); });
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
      clearInterval(clock);
      if (other) {
        field.value = '';
        if (section.isOpen() !== !!t?.job) section.toggle.click();
      }
      if (!t) return;
      const busy = !!t.job, long = busy && t.job.long, able = extraction.fits(t);
      section.el.hidden = !(busy || t.asked || (t.complete && (able || extraction.locked(t).length)));
      pick.hidden = !able;
      list.value = t.method ?? 'Automatic';
      list.disabled = busy;
      job.hidden = !long;
      field.hidden = go.hidden = long;
      field.readOnly = go.disabled = busy;
      said.classList.toggle('old', busy);
      said.textContent = long ? '' : t.reply?.say ?? '';
      said.classList.toggle('bad', !!t.reply?.bad);
      if (!long) return;
      name.textContent = t.job.name;
      tick();
      clock = setInterval(tick, TICK_MS);
    }

    function ask(id) {
      tab.asked = id;
      tab.method = 'Automatic';
      tab.reply = null;
      paint(tab);
      if (!section.isOpen()) section.toggle.click();
      field.focus();
      section.el.scrollIntoView({ block: 'nearest' });
    }

    return { el: section.el, paint, ask };
  }

  window.forensicsHiddenContent = { create };
})();
