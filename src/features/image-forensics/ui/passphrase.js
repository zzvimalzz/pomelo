// SPDX-License-Identifier: AGPL-3.0-or-later
// The Passphrase section of the panel, which asks for one passphrase and runs one extraction. Adds window.forensicsPassphrase.
(() => {
  const { el } = window.pomeloUi, { button } = window.forensicsLines;

  function create(extract, opened) {
    let job;
    const field = el('input', 'tfield'), status = el('div', 'reply'), action = button('btn primary', '', 'Extract', submit);
    const pass = window.pomeloSection.create('Passphrase', { toggled: (on) => { if (on) field.focus(); else reset(); } });
    pass.el.classList.add('passphrase');
    field.type = 'password';
    field.autocomplete = 'off';
    field.placeholder = 'Passphrase';
    field.setAttribute('aria-label', field.placeholder);
    field.oninput = () => { status.textContent = ''; };
    field.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } };
    status.setAttribute('role', 'status');
    pass.inner.append(field, action, status);

    function reset() {
      job?.abort();
      job = null;
      field.value = '';
      field.disabled = false;
      action.textContent = 'Extract';
      status.textContent = '';
    }

    async function submit() {
      if (job) { reset(); field.focus(); return; }
      job = new AbortController();
      const input = new TextEncoder().encode(field.value), { signal } = job;
      field.value = '';
      field.disabled = true;
      action.textContent = 'Stop';
      action.focus();
      status.textContent = 'Extracting…';
      const { output, code, slow } = await extract(input, signal);
      if (signal.aborted) return;
      job = null;
      reset();
      if (!output?.length) {
        status.textContent = slow ? 'Extraction took too long' : code === 1 ? 'No file found with this passphrase' : 'Could not extract a file';
        if (pass.isOpen()) field.focus();
        return;
      }
      opened(output);
    }

    return { el: pass.el, reset: () => { if (pass.isOpen()) pass.toggle.click(); else reset(); } };
  }

  window.forensicsPassphrase = { create };
})();
