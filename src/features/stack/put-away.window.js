// SPDX-License-Identifier: AGPL-3.0-or-later
// The round red cross at the bottom of the screen while something is moved: let go there, it is taken off the screen.
const path = require('path');
const { screen } = require('electron');
const { createFloatingWindow } = require('#shared/electron/windows');
const { crossPlace, isOver } = require('./places');

class PutAway {
  show(area) {
    this.place = crossPlace(area);
    this.win = createFloatingWindow({ ...this.place, preload: path.join(__dirname, 'ui', 'preload.js'), level: 'screen-saver', type: 'toolbar' });
    const { win } = this;
    win.setBounds(this.place);
    win.loadFile(path.join(__dirname, 'ui', 'put-away.html'));
    win.once('ready-to-show', () => { if (win === this.win) win.showInactive(); });
  }

  follow() { this.win.webContents.send('put-away:near', this.near()); }

  near() { return isOver(screen.getCursorScreenPoint(), this.place); }

  hide() {
    if (!this.win) return false;
    this.win.destroy();
    this.win = null;
    return this.near();
  }
}

module.exports = { PutAway };
