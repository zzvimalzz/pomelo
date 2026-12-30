// SPDX-License-Identifier: AGPL-3.0-or-later
// Closing a window whose page first asks about changes that are not saved.

function createLeaving({ unsaved, ask }) {
  let win = null, leaving = false;

  function watch(opened) {
    win = opened;
    leaving = false;
    opened.on('close', (e) => {
      if (leaving || !unsaved()) return;
      e.preventDefault();
      ask(opened);
    });
    opened.on('closed', () => { win = null; });
  }

  function leave() {
    leaving = true;
    win?.close();
  }

  function leaveIfSaved() {
    if (!win || win.isDestroyed()) return Promise.resolve(true);
    if (unsaved()) return Promise.resolve(false);
    return new Promise((resolve) => { win.once('closed', () => resolve(true)); leave(); });
  }

  return { watch, leave, leaveIfSaved };
}

module.exports = { createLeaving };
