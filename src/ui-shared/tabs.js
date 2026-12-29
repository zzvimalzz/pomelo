// SPDX-License-Identifier: AGPL-3.0-or-later
// The row of tabs that takes the place of the file name in the title row once more than one file is open. A tab selects, its cross
// closes, a tab that is held and dragged goes to another place, and Left, Right, Home and End move along the row while Delete closes the
// tab that has the focus. File names are only ever set as text. A classic script that adds window.pomeloTabs; create(strip) takes the
// element that holds the tabs. Load it after reorder.js.
(() => {
  const { el, iconButton } = window.pomeloUi;
  const FADE = 24;

  function create(strip) {
    let on = { select: () => {}, close: () => {}, move: () => {} };
    let last = [[]], stopDrag = null, dragged = false;

    // docs: [{ token, name, dirty }] in order, active: the token on show. The strip is hidden while there is only one. A name is followed
    // by a dot while its document has changes that are not saved. While a tab is dragged the row waits, and is drawn when it is let go.
    function render(docs, active) {
      last = [docs, active];
      if (strip.querySelector('.held')) return;
      stopDrag?.();
      const focused = strip.contains(document.activeElement);
      strip.hidden = docs.length < 2;
      strip.replaceChildren(...docs.map(({ token, name, dirty }) => {
        const tab = el('div', token === active ? 'tab on' : 'tab');
        tab.dataset.token = token;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(token === active));
        tab.tabIndex = token === active ? 0 : -1;
        tab.title = name;
        const cross = iconButton('x', 'close', 'Close');
        cross.tabIndex = -1;
        cross.setAttribute('aria-label', `Close ${name}`);
        tab.append(el('span', '', name));
        if (dirty) {
          const dot = el('i', 'dot');
          dot.title = 'Unsaved changes';
          tab.append(dot);
        }
        tab.append(cross);
        return tab;
      }));
      if (focused) strip.querySelector('.on')?.focus({ preventScroll: true });
      reveal();
    }

    // When the tabs no longer fit at their narrowest the strip scrolls. The tab on show is kept clear of the faded edges, which mark
    // the side that has more.
    function reveal() {
      const tab = strip.querySelector('.on');
      if (tab) {
        const box = strip.getBoundingClientRect();
        const at = tab.getBoundingClientRect();
        if (at.left < box.left + FADE) strip.scrollLeft -= box.left + FADE - at.left;
        else if (at.right > box.right - FADE) strip.scrollLeft += at.right - box.right + FADE;
      }
      edges();
    }

    function edges() {
      strip.classList.toggle('more-left', strip.scrollLeft > 1);
      strip.classList.toggle('more-right', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
    }

    // The window puts its tabs in the new order and draws the row again, which must stay scrolled to where the tab was let go.
    function lift(e) {
      const tab = e.target.closest('.tab');
      dragged = false;
      // A finger scrolls the row.
      if (!tab || e.button !== 0 || e.pointerType === 'touch' || e.target.closest('.x')) return;
      stopDrag = window.pomeloReorder.start(e, tab, [...strip.children], strip, {
        done(to, took) {
          stopDrag = null;
          if (to === null) return;
          dragged = true;
          const was = tab.getBoundingClientRect(), { scrollLeft } = strip, { token } = tab.dataset;
          const from = last[0].findIndex((doc) => doc.token === token);
          if (from >= 0 && from !== to) on.move(from, to, took);
          else render(...last);
          strip.scrollLeft = scrollLeft;
          const placed = [...strip.children].find((t) => t.dataset.token === token);
          if (placed) window.pomeloReorder.land(placed, was);
        },
      });
    }

    const tokenOf = (e) => e.target.closest('.tab')?.dataset.token;

    strip.addEventListener('pointerdown', lift);
    strip.addEventListener('click', (e) => {
      // Letting go of a tab that was dragged is a click too. One made by a script or a screen reader has no detail.
      if (dragged && e.detail) return;
      const token = tokenOf(e);
      if (token) (e.target.closest('.x') ? on.close : on.select)(token);
    });
    // A click on a tab must not take the keys from the document.
    strip.addEventListener('mousedown', (e) => e.preventDefault());
    strip.addEventListener('scroll', edges);
    strip.addEventListener('wheel', (e) => {
      if (strip.scrollWidth <= strip.clientWidth || e.deltaX) return;
      strip.scrollLeft += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    new ResizeObserver(reveal).observe(strip);
    strip.addEventListener('keydown', (e) => {
      const tabs = [...strip.children];
      const here = tabs.findIndex((t) => t === e.target.closest('.tab'));
      if (here < 0) return;
      const to = { ArrowLeft: here - 1, ArrowRight: here + 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (e.key === 'Delete') on.close(tabs[here].dataset.token);
      else if (to !== undefined && tabs[to]) on.select(tabs[to].dataset.token);
      else if (e.key === 'Enter' || e.key === ' ') on.select(tabs[here].dataset.token);
      else return;
      e.preventDefault();
    });

    return { render, bind: (handlers) => { on = handlers; } };
  }

  function leaving(changed, ask, close) {
    let asking = false;
    return async () => {
      if (asking || window.pomeloCard.isOpen()) return;
      asking = true;
      try {
        for (const tab of changed()) if (!(await ask(tab))) return;
      } finally {
        asking = false;
      }
      close();
    };
  }

  window.pomeloTabs = { create, leaving };
})();
