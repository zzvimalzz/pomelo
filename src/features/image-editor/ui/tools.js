// SPDX-License-Identifier: AGPL-3.0-or-later
// The tools that work on the picture itself, Crop, Markup, Redact and moving the image behind it, one at a time: opening one from the pill or with its key, and Cancel and
// Done in the corner. It also fills the dock of the Crop tool. A classic script that adds window.editorTools.
(() => {
  const { bind, fill, label } = window.editorKeys;
  const { el } = window.pomeloUi;
  const $ = (id) => document.getElementById(id);

  // crop, markup, redact, image: the tools (crop.js, markup.js, redact.js, backdrop-image.js), each with begin(), end(), apply() and cancel(). tab(): the tab on show. turn(dir),
  // flip(axis), resetCrop(): the changes the buttons of the crop dock make. closeMenu(): close the More menu.
  function create({ crop, markup, redact, image, tab, turn, flip, resetCrop, closeMenu }) {
    const all = { crop, markup, redact, image };
    let open = null;

    function start(id) {
      if (open === id || !tab()?.texture) return;
      end(true);
      closeMenu();
      open = id;
      window.editorView.setTool(id);
      all[id].begin();
    }
    function end(keep) {
      if (!open) return;
      const tool = all[open];
      if (keep) tool.apply();
      else tool.cancel();
      open = null;
      tool.end();
      window.editorView.setTool(null);
    }

    const four = [];
    for (const [glyph, text, keyId, run] of [['rotl', 'Rotate left', 'rotateLeft', () => turn(-1)], ['rotr', 'Rotate right', 'rotateRight', () => turn(1)], ['fliph', 'Flip horizontal', null, () => flip('h')], ['flipv', 'Flip vertical', null, () => flip('v')]]) {
      const button = el('button', 'ib tbtn');
      button.type = 'button';
      fill(button, glyph, text, keyId);
      button.onclick = run;
      four.push(button);
    }
    const group = (...buttons) => { const box = el('div', 'dgroup'); box.append(...buttons); return box; };
    const dockRow = el('div', 'dockrow');
    dockRow.append(group(four[0], four[1]), crop.aspect, group(four[2], four[3]));
    $('cropdock').append(crop.main, dockRow);

    for (const [id, glyph, text] of [['crop', 'crop', 'Crop'], ['markup', 'pen', 'Markup'], ['redact', 'redact', 'Redact']]) {
      fill($(`${id}btn`), glyph, text, id);
      $(`${id}btn`).onclick = () => start(id);
      bind(id, () => (open === id ? false : start(id)));
    }
    $('cropreset').title = 'Reset';
    $('cropreset').onclick = resetCrop;
    $('toolcancel').title = `Cancel (${label('escape')})`;
    $('toolcancel').onclick = () => end(false);
    $('tooldone').title = `Done (${label('apply')})`;
    $('tooldone').onclick = () => end(true);
    bind('escape', () => {
      if (!open) return false;
      end(false);
    });
    bind('apply', (e) => {
      if (!open || e.target.closest?.('button:not(.mover)')) return false;
      end(true);
    });

    // end(keep) leaves the tool, with its changes kept or given up. begin() starts it again for another tab.
    return { start, end, begin: () => { if (open) all[open].begin(); } };
  }

  window.editorTools = { create };
})();
