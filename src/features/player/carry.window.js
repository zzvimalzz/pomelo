// SPDX-License-Identifier: AGPL-3.0-or-later
// The player in the hand: a window over the whole screen in which the record follows the pointer. Moving a small window along instead is not in step with the screen.
const path = require('path');
const { screen } = require('electron');

const GOES_MS = 380, LOST_MS = 1500;

class Carry {
  constructor({ openWindow, onShown, onLanded }) {
    Object.assign(this, { openWindow, onShown, onLanded });
    this.win = null;
    this.asked = 0;
  }

  begin(from, cover, plays) {
    this.end();
    const asked = ++this.asked, { id, bounds } = screen.getDisplayNearestPoint(from);
    Object.assign(this, { id, bounds, ready: false, leaves: false, next: null, waiting: [() => this.win.webContents.send('carry:take', { from: { ...from, ...this.local(from) }, cover, plays })] });
    this.openWindow(path.join(__dirname, 'ui', 'carry.html'), { width: bounds.width, height: bounds.height, preload: path.join(__dirname, 'ui', 'carry-preload.js'), level: 'screen-saver', type: 'toolbar' }, (win) => {
      if (asked !== this.asked) { win.destroy(); return; }
      this.win = win;
      win.setIgnoreMouseEvents(true);
      win.setBounds(this.bounds);
    });
  }

  local({ x, y }) { return { x: x - this.bounds.x, y: y - this.bounds.y }; }

  when(tell) { if (this.ready && !this.leaves) tell(); else this.waiting.push(tell); }

  flush() { for (const tell of this.waiting.splice(0)) this.when(tell); }

  begun() {
    this.ready = true;
    this.waiting.shift()();
    if (this.next) this.follow(...this.next);
    this.flush();
    this.win.showInactive();
  }

  follow(point, { dock, near, over }) {
    const { id } = screen.getDisplayNearestPoint(point);
    if (id !== this.id && this.ready && !this.leaves) {
      this.win.webContents.send('carry:leave');
      this.leaves = true;
    }
    this.next = [point, { dock, near, over }];
    if (this.ready && !this.leaves) this.win.webContents.send('carry:to', { ...this.local(point), near, over, edge: { side: dock.side, ...this.local(dock) } });
  }

  // Moved before the page has drawn an empty frame, the record is seen to jump.
  left() {
    const before = this.bounds, { id, bounds } = screen.getDisplayNearestPoint(this.next[0]);
    Object.assign(this, { id, bounds, leaves: false });
    this.win.setBounds(bounds);
    this.win.webContents.send('carry:enter', { x: before.x - bounds.x, y: before.y - bounds.y });
    this.follow(...this.next);
    this.flush();
  }

  loud(level) { if (this.ready && !this.leaves) this.win.webContents.send('carry:loud', level); }

  land(dock) {
    this.lost = setTimeout(() => this.landed(), LOST_MS);
    this.when(() => this.win.webContents.send('carry:land', { side: dock.side, ...this.local(dock) }));
  }

  drop() {
    const { win, ready } = this;
    if (ready) {
      this.win.webContents.send('carry:drop');
      this.win = null;
      setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, GOES_MS);
    }
    this.end();
  }

  landed() {
    const { asked } = this;
    clearTimeout(this.lost);
    this.onLanded();
    setTimeout(() => { if (asked === this.asked) this.end(); }, GOES_MS);
  }

  end() {
    this.asked++;
    clearTimeout(this.lost);
    this.win?.destroy();
    this.win = null;
    this.ready = false;
  }
}

module.exports = { Carry };
