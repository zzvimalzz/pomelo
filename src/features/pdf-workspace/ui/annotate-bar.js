// SPDX-License-Identifier: AGPL-3.0-or-later
// The option bar of the marking tools: what it holds for the tool in use. A classic script that adds window.workspaceAnnotateBar.
(() => {
  const { el } = window.pomeloUi;
  const ui = window.pomeloMarkupBar;
  const { group, radio, option, action } = ui;
  const { FONTS } = window.workspaceMarks;
  const WIDTHS = [1, 2, 4];
  const SIZES = { min: 6, max: 72 };

  // `choose(key, value)` gives the function that makes a choice, and `redraw` fills the bar again.
  function parts({ tool, options, choose, redraw }) {
    const colourRow = (set, key, label) => ui.colours({ set, name: tool, label, current: options[key], pick: (value) => choose(key, value)(), redraw });
    const choice = (name, title, key, value) => option(name, title, options[key] === value, choose(key, value));
    const parts = [];
    if (tool === 'highlight') {
      parts.push(choice('highlight', 'Highlight', 'mark', 'highlight'), choice('underline', 'Underline', 'mark', 'underline'), choice('strike', 'Strike through', 'mark', 'strikeout'), el('span', 'sep'), colourRow(ui.HIGHLIGHT, 'highlight', 'Highlight colour'));
    }
    if (tool === 'sign') {
      parts.push(...window.workspaceSignature.bar());
    }
    if (tool === 'comment') {
      const all = option('comment', 'All comments', false, () => window.workspaceSidebar.open('comments'));
      all.removeAttribute('aria-pressed');
      all.title = 'All comments';
      parts.push(colourRow(ui.HIGHLIGHT, 'note', 'Comment colour'), el('span', 'sep'), all);
    }
    if (tool === 'draw') {
      const widths = group('Thickness', 'swatches');
      for (const width of WIDTHS) {
        const b = radio('thick', `${width} pt`, options.width === width, choose('width', width));
        const blob = el('i');
        blob.style.width = blob.style.height = `${width * 2 + 3}px`;
        b.append(blob);
        widths.append(b);
      }
      parts.push(choice('pen', 'Pen', 'kind', 'pen'), choice('marker', 'Marker', 'kind', 'marker'), el('span', 'sep'), colourRow(ui.INK, 'ink', 'Ink colour'), el('span', 'sep'), widths);
    }
    if (tool === 'text') {
      const resize = (by) => choose('size', Math.min(SIZES.max, Math.max(SIZES.min, options.size + by)));
      const faces = group('Font', 'swatches');
      for (const name of FONTS) {
        const b = radio('face', name, options.font === name, choose('font', name));
        b.dataset.font = name;
        b.textContent = 'Aa';
        faces.append(b);
      }
      parts.push(action('minus', 'Smaller', resize(-1)), el('span', 'size', `${options.size} pt`), action('plus', 'Larger', resize(1)), el('span', 'sep'), colourRow(ui.INK, 'ink', 'Text colour'), el('span', 'sep'), faces);
    }
    return parts;
  }

  window.workspaceAnnotateBar = { parts };
})();
