// SPDX-License-Identifier: AGPL-3.0-or-later
// Progress, results and errors appear in a small toast stack in the bottom-right corner, just above the taskbar,
// instead of over whatever the user is working on. It never takes focus. What to show comes from jobs.js.
const path = require('path');
const { screen, shell } = require('electron');
const { registerToastIpc } = require('./toast.ipc');
const { createFloatingWindow } = require('#shared/electron/windows');
const log = require('#shared/node/log');

const PAD = 14;         // shadow margin around the cards
const W = 380 + 2 * PAD;
const H = 4 * 80 + 2 * PAD;   // three cards of two lines, and one that is just leaving
const RESTED = 1000;    // ms a page must have lived to be opened again when it crashes, so that one that crashes at once is not opened over and over
const EDGE = 4;         // gap to the work area edge (the work area already excludes the taskbar)

// The window exists only while there is a card: its page is a process of its own, about 20 MB that Pomelo would hold all day.
class Toast {
  // onRemove(id): a card finished fading out in the renderer. onCancel(id): the X in a progress ring was pressed.
  // onClick(id): a card that is a button was clicked. isFocused(): Focus is on.
  constructor({ onRemove, onCancel, onClick, isFocused } = {}) {
    this.onRemove = onRemove || (() => {});
    this.onCancel = onCancel || (() => {});
    this.onClick = onClick || (() => {});
    this.isFocused = isFocused || (() => false);
    this.win = null;
    this.count = 0;              // cards on show
    this.files = new Map();
    registerToastIpc({
      allowed: (sender) => !!this.win && !this.win.isDestroyed() && sender === this.win.webContents,
      onReady: () => this.markLoaded(),
      onReveal: (id) => { const file = this.files.get(id); if (file) shell.showItemInFolder(file); },
      onRemove: (id) => { this.files.delete(id); this.onRemove(id); },
      onCancel: (id) => this.onCancel(id), onClick: (id) => this.onClick(id), onSize: (width, height) => this.shape(width, height),
    });
  }

  open() {
    const created = Date.now();
    this.level = 'status';
    this.win = createFloatingWindow({ width: W, height: H, preload: path.join(__dirname, 'ui', 'preload.js'), level: this.level });
    this.loaded = new Promise((resolve) => { this.markLoaded = resolve; }).then(() => log('toast page loaded after', log.took(created)));
    const { win } = this;
    win.webContents.on('render-process-gone', (_e, { reason }) => {
      if (win !== this.win) return;
      log('toast page gone:', reason);
      this.close();
      if (Date.now() - created > RESTED) this.update(this.view);
    });
    win.loadFile(path.join(__dirname, 'ui', 'toast.html'));
  }

  close() {
    const { win } = this;
    this.win = null;
    win?.destroy();
    this.count = 0;
    this.files.clear();
  }

  // Bottom-right of the primary display (where the taskbar tray is), inside the work area.
  place() {
    const wa = screen.getPrimaryDisplay().workArea;
    this.win.setBounds({ x: wa.x + wa.width - W - EDGE, y: wa.y + wa.height - H - EDGE, width: W, height: H });
  }

  // Changing the size of a transparent window shows for a frame, so only the part that is drawn and takes clicks changes.
  shape(cardsWide, cardsHigh) {
    const width = Math.min(W, cardsWide + 2 * PAD), height = Math.min(H, cardsHigh + 2 * PAD);
    this.win.setShape([{ x: W - width, y: H - height, width, height }]);
  }

  // At 'status' a window lies behind the taskbar, and so behind the frost that Focus lays over the taskbar and a little above it.
  lift() {
    const level = this.isFocused() ? 'pop-up-menu' : 'status';
    if (level === this.level) return;
    this.level = level;
    this.win.setAlwaysOnTop(true, level);
  }

  // view = { mode, cards: [...] } from Jobs.view(), newest card first.
  async update(view) {
    this.view = view;
    const n = view.cards.length;
    if (!n) return this.close();
    if (!this.win) this.open();
    const { win } = this;
    await this.loaded;
    if (win !== this.win || win.isDestroyed()) return;
    const first = !this.count;
    if (n !== this.count) this.place();
    this.count = n;
    this.lift();
    for (const c of view.cards) if (c.outPath) this.files.set(c.id, c.outPath);
    win.webContents.send('toast:view', view);
    if (first) win.showInactive();
  }
}

module.exports = { Toast };
