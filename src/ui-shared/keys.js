// SPDX-License-Identifier: AGPL-3.0-or-later
// The keyboard shortcuts of a window, from one table, so a tooltip and the key that does the job cannot drift apart. A classic script that
// adds window.pomeloKeys.
(() => {
  const matches = (e, combo) => {
    const [, modifiers, key] = /^((?:(?:Ctrl|Alt|Shift)\+)*)(.+)$/.exec(combo);
    const wants = (modifier) => modifiers.includes(`${modifier}+`);
    return e.ctrlKey === wants('Ctrl') && e.altKey === wants('Alt') && (!wants('Shift') || e.shiftKey) && !e.metaKey && e.key === key;
  };

  function create(table, allowed) {
    const actions = {};
    const label = (id) => table[id].label;

    function bind(id, fn) {
      (actions[id] ??= []).push(fn);
    }

    function fill(button, glyph, text, id) {
      button.innerHTML = window.pomeloUi.icon(glyph);
      button.title = id ? `${text} (${label(id)})` : text;
      button.setAttribute('aria-label', text);
    }

    // On window, so a card or a field that closes itself on Esc has already used the key by the time it gets here.
    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented) return;
      const id = Object.keys(table).find((k) => table[k].keys.some((combo) => matches(e, combo)));
      if (id && actions[id] && allowed(id, e) && actions[id].some((fn) => fn(e) !== false)) e.preventDefault();
    });

    return { label, bind, fill };
  }

  window.pomeloKeys = { create };
})();
