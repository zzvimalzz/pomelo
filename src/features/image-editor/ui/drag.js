// SPDX-License-Identifier: AGPL-3.0-or-later
// A drag on the picture, for the tools that work on it. A classic script that adds window.editorDrag.
(() => {
  // tab(): the tab on show.
  function create(tab) {
    let finish = null;

    // Follows the pointer from the press `e` on `target`. `done` runs once, when the pointer lets go (or its capture is lost some other
    // way) or `end` ends the drag first; it is told whether the same picture is still on show.
    function start(target, e, move, done) {
      const picture = tab();
      const stop = () => {
        finish = null;
        target.removeEventListener('pointermove', move);
        target.removeEventListener('lostpointercapture', stop);
        done(tab() === picture);
      };
      target.setPointerCapture(e.pointerId);
      target.addEventListener('pointermove', move);
      target.addEventListener('lostpointercapture', stop);
      finish = stop;
    }

    return { start, end: () => finish?.() };
  }

  window.editorDrag = { create };
})();
