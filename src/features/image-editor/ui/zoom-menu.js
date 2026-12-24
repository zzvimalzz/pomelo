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
    const popup = window.editorMenu.create(menu, () => paint());

    function item(text, key, zoom) {
      const b = el('button', 'mi');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.dataset.zoom = zoom;
      b.append(el('span', '', text));
      if (key) b.append(el('kbd', '', key));
      b.onclick = () => { popup.close(); choose(zoom); };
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

    value.onclick = () => popup.toggle(value);

    return { paint, close: popup.close, isOpen: popup.isOpen };
  }

  window.editorZoomMenu = { create };
})();
