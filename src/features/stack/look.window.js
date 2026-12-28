// SPDX-License-Identifier: AGPL-3.0-or-later
// One file of the stack, large, in the middle of the screen. The files can come from anywhere, so its page has no network.
const path = require('path');
const { pathToFileURL } = require('url');
const { BrowserWindow, nativeTheme, screen, session } = require('electron');
const { blockNetwork, lockNavigation } = require('#shared/electron/windows');
const log = require('#shared/node/log');
const { pictureFor } = require('./stack.window');

const LARGEST = { width: 860, height: 600 };

class LookWindow {
  constructor({ stack, groupOf, canEdit, open, back }) {
    Object.assign(this, { stack, groupOf, canEdit, openFile: open, back });
    this.win = null;
    this.id = null;
  }

  show(id) {
    if (this.stack.find(id)?.gone !== false) return;
    this.close();
    const startedAt = Date.now();
    this.id = id;
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = Math.min(LARGEST.width, Math.round(workArea.width * 0.84)), height = Math.min(LARGEST.height, Math.round(workArea.height * 0.86));
    const ses = session.fromPartition('look');
    blockNetwork(ses);
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    const win = new BrowserWindow({
      width, height, x: workArea.x + Math.round((workArea.width - width) / 2), y: workArea.y + Math.round((workArea.height - height) / 2),
      title: 'Pomelo', show: false, frame: false, type: 'toolbar', skipTaskbar: true, alwaysOnTop: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#f6f4f1',
      webPreferences: { preload: path.join(__dirname, 'ui', 'preload.js'), contextIsolation: true, sandbox: true, session: ses },
    });
    this.win = win;
    lockNavigation(win);
    win.on('blur', () => this.close());
    win.webContents.on('render-process-gone', (_e, { reason }) => { log('look page gone:', reason); if (win === this.win) this.close(); });
    this.onReady = () => { if (!this.file) { this.close(); return; } this.draw(); win.show(); win.focus(); log('look shown in', log.took(startedAt)); };
    win.loadFile(path.join(__dirname, 'ui', 'look.html'));
  }

  get file() { return this.stack.find(this.id)?.path; }

  draw() {
    const { file } = this;
    this.win.webContents.send('look:item', {
      name: path.basename(file), group: this.groupOf(file), url: pathToFileURL(file).href,
      action: this.canEdit(file) ? 'Edit' : 'Open', more: this.stack.items.filter((item) => !item.gone).length > 1,
    });
  }

  step(by) {
    const list = this.stack.items.filter((item) => !item.gone), at = list.findIndex((item) => item.id === this.id);
    if (at < 0) return;
    this.id = list[(at + by + list.length) % list.length].id;
    this.draw();
  }

  picture() { return this.file ? pictureFor(this.file, 1024) : null; }

  act() {
    const { file } = this;
    this.close();
    if (file) this.openFile(file);
  }

  leave() { this.close(); this.back(); }

  close() {
    const { win } = this;
    this.win = null;
    win?.destroy();
  }
}

module.exports = { LookWindow };
