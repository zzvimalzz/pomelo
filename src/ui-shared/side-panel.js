// SPDX-License-Identifier: AGPL-3.0-or-later
// A panel at the side of a window that slides open and shut (.panel in window.css). A classic script that adds window.pomeloSidePanel.
(() => {
  const { icon } = window.pomeloUi;
  // Longer than the slide in window.css. What the panel holds is hidden then, so the keyboard cannot reach it.
  const SLIDE = 350;
  const all = [];

  // panel: the element that slides; its children are what it can show, one at a time. button: the one that opens it. closer: its cross.
  // group: of the panels with the same group one is open at a time. shut(): how the window shuts it, for the cross, Escape and the group.
  // hidden(): called when it has slid shut.
  // Returns { isOpen, set, still, escape }: set(on, part) slides it, showing `part` or its only child. still(run) makes the changes `run`
  // makes to it without the slide. escape(back) is for the window's Escape: it shuts the panel the focus is in, moves the focus to `back`
  // and says whether it did.
  function create(panel, { button, closer, group, shut, hidden } = {}) {
    let open = false;
    let closing = null;

    function set(on, part = panel.firstElementChild) {
      if (on && group) for (const other of all) if (other !== me && other.group === group && other.isOpen()) other.shut();
      open = on;
      clearTimeout(closing);
      if (on) for (const child of panel.children) child.hidden = child !== part;
      else closing = setTimeout(() => { for (const child of panel.children) child.hidden = true; hidden?.(); }, SLIDE);
      panel.classList.toggle('open', on);
      button?.setAttribute('aria-pressed', String(on));
    }

    // Reading the width makes the browser apply the change before the slide is switched back on.
    function still(run) {
      panel.classList.add('still');
      run();
      panel.getBoundingClientRect();
      panel.classList.remove('still');
    }

    function escape(back) {
      if (!open || !panel.contains(document.activeElement)) return false;
      shut();
      back.focus();
      return true;
    }

    if (closer) {
      closer.innerHTML = icon('close');
      closer.title = 'Hide panel';
      closer.setAttribute('aria-label', 'Hide panel');
      closer.onclick = shut;
      closer.addEventListener('mousedown', (e) => e.preventDefault());
    }
    const me = { group, shut, isOpen: () => open };
    all.push(me);
    return { isOpen: me.isOpen, set, still, escape };
  }

  window.pomeloSidePanel = { create };
})();
