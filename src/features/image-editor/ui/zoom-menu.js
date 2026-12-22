// SPDX-License-Identifier: AGPL-3.0-or-later
// The zoom value in the pill and the menu it opens: Fit and six zooms, with the one in use ticked. A classic script that adds
// window.editorZoomMenu.
(() => {
  const { el } = window.pomeloUi;
  const { label } = window.editorKeys;
  const PRESETS = [0.25, 0.5, 1, 2, 4, 8];

  // choose(zoom): show 'fit' or a zoom. state(): { fit, zoom, floor }: whether Fit is on, the zoom now and the zoom of Fit.
  // Returns { paint, close, isOpen }.
  function create({ choose, state }) {
    const menu = document.getElementById('zmenu'), value = document.getElementById('zoomval');

    function item(text, key, zoom) {
      const b = el('button', 'mi');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.dataset.zoom = zoom;
      b.append(el('span', '', text));
      if (key) b.append(el('kbd', '', key));
      b.onclick = () => { close(); choose(zoom); };
      return b;
    }
    menu.append(item('Fit', label('fit'), 'fit'), ...PRESETS.map((z) => item(`${z * 100}%`, z === 1 ? label('actualSize') : '', z)));

    // A preset below Fit is greyed out, because the zoom never goes under Fit.
    function paint() {
      const { fit, zoom, floor } = state();
      value.textContent = fit ? 'Fit' : `${Math.round(zoom * 100)}%`;
      if (menu.hidden) return;
      for (const b of menu.children) {
        const z = b.dataset.zoom === 'fit' ? null : Number(b.dataset.zoom);
        b.classList.toggle('on', z === null ? fit : !fit && Math.abs(zoom - z) < 0.005);
        b.disabled = z !== null && z < floor * 0.999;
      }
    }

    function close() {
      if (menu.contains(document.activeElement)) value.focus({ preventScroll: true });
      menu.hidden = true;
      value.classList.remove('on');
      value.setAttribute('aria-expanded', 'false');
    }
    value.onclick = () => {
      if (!menu.hidden) { close(); return; }
      menu.hidden = false;
      value.classList.add('on');
      value.setAttribute('aria-expanded', 'true');
      paint();
      (menu.querySelector('.on:not(:disabled)') ?? menu.querySelector('.mi:not(:disabled)'))?.focus({ preventScroll: true });
    };
    // Focus moving elsewhere closes the menu too, which is what happens when a card opens.
    for (const type of ['pointerdown', 'focusin']) document.addEventListener(type, (e) => { if (!menu.hidden && !e.target.closest('#zmenu, #zoomval')) close(); });
    menu.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      const items = [...menu.querySelectorAll('.mi:not(:disabled)')];
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length]?.focus({ preventScroll: true });
      e.preventDefault();
    });

    return { paint, close, isOpen: () => !menu.hidden };
  }

  window.editorZoomMenu = { create };
})();
