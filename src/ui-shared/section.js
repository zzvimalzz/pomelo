// SPDX-License-Identifier: AGPL-3.0-or-later
// A section of a panel that folds: a title with an arrow over a body that slides open (.sec in window.css). A classic script that adds
// window.pomeloSection.
(() => {
  const { el, icon } = window.pomeloUi;

  // toggled(on): called when the user opens or shuts it. Returns { el, head, toggle, inner, isOpen }: more buttons go in `head`, more words
  // in `toggle`, and what it holds in `inner`.
  function create(title, { open = false, toggled } = {}) {
    const section = el('div', 'sec'), head = el('div', 'sechead'), toggle = el('button', 'tog'), body = el('div', 'secbody'), clip = el('div'), inner = el('div', 'secin');
    const isOpen = () => section.classList.contains('open');
    function set(on) {
      section.classList.toggle('open', on);
      toggle.setAttribute('aria-expanded', String(on));
      body.inert = !on;
    }
    toggle.type = 'button';
    toggle.innerHTML = icon('right');
    toggle.firstChild.classList.add('chev');
    toggle.append(el('span', '', title));
    toggle.onclick = () => { set(!isOpen()); toggled?.(isOpen()); };
    head.append(toggle);
    clip.append(inner);
    body.append(clip);
    section.append(head, body);
    set(open);
    return { el: section, head, toggle, inner, isOpen };
  }

  window.pomeloSection = { create };
})();
