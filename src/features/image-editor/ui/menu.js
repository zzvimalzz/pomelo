// SPDX-License-Identifier: AGPL-3.0-or-later
// A menu that opens beside a button: the focus goes into it, Up and Down go round it, and Escape, a press or the focus going anywhere else
// closes it. A classic script that adds window.editorMenu.
(() => {
  // menu: the element, hidden, that holds its items (.mi). opened(): called when it has opened, before an item gets the focus.
  // Returns { toggle, close, isOpen }: toggle(button) opens it for that button, or closes it.
  function create(menu, opened) {
    let button = null;

    function close() {
      if (menu.hidden) return;
      if (menu.contains(document.activeElement)) button.focus({ preventScroll: true });
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
    function toggle(from) {
      const shut = !menu.hidden && button === from;
      close();
      if (shut) return;
      button = from;
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      opened?.();
      (menu.querySelector('.on:not(:disabled)') ?? menu.querySelector('.mi:not(:disabled)'))?.focus({ preventScroll: true });
    }
    for (const type of ['pointerdown', 'focusin']) document.addEventListener(type, (e) => { if (!menu.hidden && !menu.contains(e.target) && !button.contains(e.target)) close(); });
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!by) return;
      const items = [...menu.querySelectorAll('.mi:not(:disabled)')];
      items[(items.indexOf(document.activeElement) + by + items.length) % items.length]?.focus({ preventScroll: true });
      e.preventDefault();
    });

    return { toggle, close, isOpen: () => !menu.hidden };
  }

  window.editorMenu = { create };
})();
