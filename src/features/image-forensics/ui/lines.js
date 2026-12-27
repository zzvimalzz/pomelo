// SPDX-License-Identifier: AGPL-3.0-or-later
// What the lists of the panel are made of: a button, one that copies, a text with the words that were searched for marked in it, and a search
// box. Everything that comes from a file goes in as text. A classic script that adds window.forensicsLines.
(() => {
  const { el, icon } = window.pomeloUi;
  const api = window.forensicsApi;
  const MAX_VALUE = 500, BEFORE = 40, COPIED_MS = 1200;

  function button(cls, glyph, text, run) {
    const made = el('button', cls);
    made.type = 'button';
    if (glyph) { made.innerHTML = icon(glyph); made.title = text; made.setAttribute('aria-label', text); } else made.textContent = text;
    made.onclick = run;
    return made;
  }

  // value: a text, or what gives it when it is wanted.
  const copier = (value, text = 'Copy', cls = 'cp') => {
    const made = button(cls, 'copy', text, () => { api.copy(typeof value === 'function' ? value() : value); made.innerHTML = icon('check'); setTimeout(() => { made.innerHTML = icon('copy'); }, COPIED_MS); });
    return made;
  };
  // A long text is cut, but never before the words that were searched for.
  function marked(text, wanted) {
    const hit = wanted ? text.toLowerCase().indexOf(wanted) : -1, from = hit + wanted.length > MAX_VALUE ? Math.max(0, hit - BEFORE) : 0;
    const shown = `${from ? '…' : ''}${text.slice(from, from + MAX_VALUE)}${text.length > from + MAX_VALUE ? '…' : ''}`, at = wanted ? shown.toLowerCase().indexOf(wanted) : -1, bold = el('b');
    if (at < 0) bold.textContent = shown;
    else bold.append(shown.slice(0, at), el('mark', '', shown.slice(at, at + wanted.length)), shown.slice(at + wanted.length));
    return bold;
  }

  // A search box. changed(): the user typed in it or cleared it. reset() empties it without that call.
  function seek(label, changed) {
    const box = el('div', 'seek'), input = Object.assign(el('input', 'tfield'), { type: 'search', placeholder: 'Search', spellcheck: false });
    const reset = () => { input.value = ''; clearer.hidden = true; }, clear = () => { reset(); changed(); };
    const clearer = button('clear', 'close', 'Clear the search', () => { clear(); input.focus(); });
    box.innerHTML = icon('search');
    input.setAttribute('aria-label', label);
    input.oninput = () => { clearer.hidden = !input.value; changed(); };
    input.onkeydown = (e) => { if (e.key === 'Escape' && input.value) { e.stopPropagation(); clear(); } };
    box.append(input, clearer);
    clearer.hidden = true;
    return { box, reset, wanted: () => input.value.trim().toLowerCase() };
  }

  window.forensicsLines = { button, copier, marked, seek };
})();
