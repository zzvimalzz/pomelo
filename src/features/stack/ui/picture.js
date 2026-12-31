// SPDX-License-Identifier: AGPL-3.0-or-later
// A file's picture for the stack's pages: what the main process made of it, or the wheel's own drawing for its kind.
window.pomeloPicture = (() => {
  const { el } = window.pomeloUi;
  const { svg } = window.pomeloWheelShapes;
  const paints = svg('svg', { class: 'paints' }, document.body);
  window.pomeloIcons.addDefs(svg, paints);

  return ({ kind, src, ext, group }) => {
    if (kind === 'drawing') {
      const drawing = svg('svg', { class: 'drawing picon', viewBox: '0 0 64 64' });
      window.pomeloIcons.draw(svg, drawing, { ext, group }, 32, 50);
      return drawing;
    }
    const img = el('img');
    img.alt = '';
    img.draggable = false;
    img.src = src;
    return img;
  };
})();
