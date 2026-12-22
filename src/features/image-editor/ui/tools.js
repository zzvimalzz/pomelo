// SPDX-License-Identifier: AGPL-3.0-or-later
// The tool that works on the picture itself: opening it from the pill or with its key, its dock under the picture, and Cancel, Done and
// Reset in the corners. A classic script that adds window.editorTools.
(() => {
  const { bind, fill, label } = window.editorKeys;
  const { el } = window.pomeloUi;
  const $ = (id) => document.getElementById(id);

  // crop: the Crop tool (crop.js). tab(): the tab on show. turn(dir), flip(axis), resetCrop(): the changes the buttons of the crop dock
  // make. closeMenu(): close the More menu.
  function create({ crop, tab, turn, flip, resetCrop, closeMenu }) {
    const view = window.editorView;
    let cropping = false;

    function start() {
      if (cropping || !tab()?.texture) return;
      closeMenu();
      cropping = true;
      crop.begin();
      view.setCropping(true);
    }
    function end(keep) {
      if (!cropping) return;
      if (keep) crop.apply();
      else crop.cancel();
      cropping = false;
      crop.end();
      view.setCropping(false);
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

    fill($('cropbtn'), 'crop', 'Crop', 'crop');
    $('cropbtn').onclick = start;
    $('cropreset').title = 'Reset';
    $('cropreset').onclick = resetCrop;
    $('cropcancel').title = `Cancel (${label('escape')})`;
    $('cropcancel').onclick = () => end(false);
    $('cropdone').title = `Done (${label('apply')})`;
    $('cropdone').onclick = () => end(true);
    bind('crop', () => (cropping ? false : start()));
    bind('escape', () => {
      if (!cropping) return false;
      end(false);
    });
    bind('apply', (e) => {
      if (!cropping || e.target.closest?.('button')) return false;
      end(true);
    });

    // end(keep) leaves the tool, with its changes kept or given up. begin() starts it again for another tab.
    return { end, begin: () => { if (cropping) crop.begin(); } };
  }

  window.editorTools = { create };
})();
