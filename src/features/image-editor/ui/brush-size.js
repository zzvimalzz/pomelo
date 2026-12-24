// SPDX-License-Identifier: AGPL-3.0-or-later
// How large a brush is, shown at its true size on the picture: a ring that follows the pointer, and a circle in the middle of the well
// while the size is being changed. A classic script that adds window.editorBrushSize.
(() => {
  const { el } = window.pomeloUi;

  // across(): the width of the brush on screen, in CSS pixels, or null while no brush is in use. colour(): what the circle is filled with.
  // follows(): whether the ring is wanted.
  function create(across, { colour = () => '', follows = () => true } = {}) {
    const well = document.getElementById('well');
    const ring = el('i', 'ring'), circle = el('i', 'bigbrush');
    ring.hidden = true;
    document.getElementById('stage').append(circle, ring);
    let at = null;

    const size = (node, px) => { node.style.width = node.style.height = `${px}px`; };
    function paint() {
      const px = across();
      ring.hidden = !at || px === null || !follows();
      if (px === null) { circle.classList.remove('on'); return; }
      size(circle, px);
      circle.style.background = colour();
      if (!at) return;
      size(ring, px);
      ring.style.left = `${at[0]}px`;
      ring.style.top = `${at[1]}px`;
    }
    well.addEventListener('pointermove', (e) => {
      const box = well.getBoundingClientRect();
      at = e.target.closest('.toolui, .pill, .zmenu') ? null : [e.clientX - box.left, e.clientY - box.top];
      paint();
    });
    well.addEventListener('pointerleave', () => { at = null; paint(); });

    // changing(on): whether the size is being changed, which shows the circle.
    return { paint, changing: (on) => { paint(); circle.classList.toggle('on', on); } };
  }

  window.editorBrushSize = { create };
})();
