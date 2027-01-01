// SPDX-License-Identifier: AGPL-3.0-or-later
// One choice from a short list: a button with the choice on it and the list that it opens (.dd in controls.css). A classic script that adds
// window.pomeloDropdown.
(() => {
  const { el } = window.pomeloUi;

  // pick(value): called when the user chooses one, also the one that is chosen already. Returns { el, button, menu, set }: set(choices, value)
  // fills the list with [value, words] pairs, where null draws a line, and puts the words of `value` on the button.
  function create(label, pick) {
    const box = el('span', 'dd'), button = el('button', 'dd-btn'), menu = el('ul', 'dd-menu');
    const options = () => [...menu.querySelectorAll('[role="option"]')];

    function choose(option) {
      shut();
      pick(option.dataset.v);
    }

    function shut() {
      menu.hidePopover();
      button.focus();
    }

    button.type = 'button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.popoverTargetElement = menu;
    button.onkeydown = (e) => {
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      menu.showPopover({ source: button });
    };

    menu.popover = 'auto';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', label);
    menu.ontoggle = ({ newState }) => {
      button.setAttribute('aria-expanded', String(newState === 'open'));
      if (newState === 'open' && !menu.contains(document.activeElement)) (menu.querySelector('[aria-selected="true"]') ?? options()[0]).focus();
    };
    menu.onpointermove = (e) => {
      const option = e.target.closest('[role="option"]');
      if (option && option !== document.activeElement) option.focus({ preventScroll: true, focusVisible: false });
    };
    menu.onclick = (e) => { const option = e.target.closest('[role="option"]'); if (option) choose(option); };
    // A press on the button shuts the list by itself, and would open it again if it were shut here already.
    menu.addEventListener('focusout', (e) => { if (e.relatedTarget !== button && !menu.contains(e.relatedTarget)) menu.hidePopover(); });
    menu.onkeydown = (e) => {
      e.stopPropagation();
      const all = options(), at = all.indexOf(document.activeElement);
      const to = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
      if (to !== undefined) all[to].focus();
      else if (e.key === 'Enter' || e.key === ' ') choose(document.activeElement);
      else if (e.key === 'Escape') shut();
      else return;
      e.preventDefault();
    };

    function set(choices, value) {
      menu.replaceChildren(...choices.map((choice) => {
        const line = el('li', '', choice?.[1]);
        line.setAttribute('role', choice ? 'option' : 'separator');
        if (!choice) return line;
        line.dataset.v = choice[0];
        line.tabIndex = -1;
        line.setAttribute('aria-selected', String(choice[0] === value));
        return line;
      }));
      const words = choices.find((choice) => choice?.[0] === value)[1];
      button.replaceChildren(el('span', '', words));
      button.setAttribute('aria-label', `${label}: ${words}`);
    }

    box.append(button, menu);
    return { el: box, button, menu, set };
  }

  window.pomeloDropdown = { create };
})();
