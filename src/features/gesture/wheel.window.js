// SPDX-License-Identifier: AGPL-3.0-or-later
// The transparent, always-on-top, non-activating window that hosts the wheel. It is also the drop target.
// (Progress, results and errors are shown by the bottom-right toast, see toast.js.) When a dropped file needs a password the wheel page
// turns into a card that asks for it, in the same window. The card behaves like an ordinary window: it takes focus, can be moved by its
// top, shows in the taskbar, sinks behind the windows the user goes on to use, lets clicks through around it, and closes by itself after
// IDLE_MS without focus.
const path = require('path');
const { screen } = require('electron');
const { registerWheelIpc } = require('./wheel.ipc');
const { createFloatingWindow, floatingFrom } = require('#shared/electron/windows');
const log = require('#shared/node/log');

const WHEEL = 400;
const RENEW_MS = 1000;
const BAND = 64;        // room over the wheel for the pill that names the other wheel's key, and under it for the one with the page
const IDLE_MS = 5 * 60 * 1000;
const DESKTOP_MS = 10 * 1000, PICKED_MS = 260;      // how long the wheel without a file stays up, and stays after a click

class WheelWindow {
  // onDrop(paths, targetId) resolves with the files that need a password (the page asks for them), or none. onUnlock(request) answers
  // the card. onUnlockEnd(): the wheel is gone, so nothing waits for a password. onExpire(): the card is closing because nobody used it. icon: the taskbar icon of the card.
  // idleMs: how long the card may go without focus. toolsKey(): the key that shows the tools, 'shift' or 'ctrl'.
  constructor({ onDrop, onUnlock, onUnlockEnd, onExpire = () => {}, icon, idleMs = IDLE_MS, toolsKey }) {
    Object.assign(this, { onDrop, onUnlock, onUnlockEnd, onExpire, icon, idleMs, toolsKey });
    this.asking = false;        // the page is showing the password card
    this.idleTimer = null;
    this.card = null;           // where the card is in the window: { x, y, width, height }
    this.tracker = null;
    this.overCard = false;      // the pointer is over the card: the window takes the mouse there, and lets it through elsewhere
    this.busy = false;          // files were dropped and are being checked, or the card is asking: the mouse release must not fold the wheel
    this.shown = false;
    this.current = null;        // the wheel that is on show or about to be; a new one each time
    this.gone = false;          // the page's process died; the next wheel loads it again
    this.waitForPage();
    this.hideTimer = null;
    this.closeTimer = null;
    this.pickFiles = null;      // the files of a wheel opened from the right-click menu, which is clicked instead of dropped on
    this.desktop = null;
    this.beside = new Set();
    this.used = false;
  }

  create() {
    this.win = createFloatingWindow({ width: WHEEL, height: WHEEL + 2 * BAND, preload: path.join(__dirname, 'ui', 'preload.js'), level: 'screen-saver' });
    this.win.setIgnoreMouseEvents(false);
    if (this.icon) this.win.setIcon(this.icon);
    this.win.setTitle('Pomelo: password needed');
    registerWheelIpc({
      onLog: (msg) => log('overlay:', msg),
      onReady: () => this.markLoaded(),
      onDrop: (paths, targetId) => this.drop(paths, targetId),
      onPick: (targetId) => { if (this.desktop) this.pickTool(targetId); else if (this.pickFiles) this.drop(this.pickFiles, targetId); else this.hide(); },
      onCancel: () => this.hide(),
      onUnlock: (request) => this.onUnlock(request),
      onCard: (rect) => this.setCard(rect),
      isWheel: (sender) => sender === this.win.webContents,
    });
    this.win.on('blur', () => {
      if (this.pickFiles) this.hide();
      else if (this.asking) this.idleTimer = setTimeout(() => this.expire(), this.idleMs);
    });
    this.win.on('focus', () => clearTimeout(this.idleTimer));
    this.win.webContents.on('render-process-gone', (_e, { reason }) => {
      log(this.renewing ? 'wheel page renewed' : `wheel page gone: ${reason}`);
      this.gone = true;
      this.hide();
      if (this.renewing) this.reload();
      this.renewing = false;
    });
    this.openWindow = floatingFrom(this.win);
    this.win.loadFile(path.join(__dirname, 'ui', 'wheel.html'));
  }

  waitForPage() {
    this.ready = false;
    this.loaded = new Promise((resolve) => { this.markLoaded = () => { this.ready = true; resolve(); }; });
  }

  // Reloading when the next wheel is wanted, not when the process dies, so a page that cannot start does not reload in a loop.
  reload() {
    this.gone = false;
    this.waitForPage();
    this.win.webContents.reload();
  }

  async openBeside(page, options, onMade) {
    if (this.gone) this.reload();
    if (!this.ready) await this.loaded;
    this.openWindow(page, options, (win) => {
      this.used = true;
      this.beside.add(win);
      // Renewed while its windows close because Pomelo quits, the page would keep Pomelo from ending.
      win.once('closed', () => { this.beside.delete(win); setTimeout(() => this.renew(), RENEW_MS); });
      onMade(win);
    });
  }

  // A process keeps about 10 MB of what the windows beside the wheel needed, so once they are closed the page gets a new one.
  renew() {
    if (!this.used || this.beside.size || this.shown || this.gone || !this.ready) return;
    this.used = false;
    this.renewing = true;
    this.waitForPage();
    this.win.webContents.forcefullyCrashRenderer();
  }

  // Centre the wheel on the cursor, kept inside the display's work area.
  place() {
    const p = screen.getCursorScreenPoint();
    const wa = screen.getDisplayNearestPoint(p).workArea;
    const cx = Math.min(Math.max(p.x, wa.x + WHEEL / 2), wa.x + wa.width - WHEEL / 2);
    const cy = Math.min(Math.max(p.y, wa.y + BAND + WHEEL / 2), wa.y + wa.height - BAND - WHEEL / 2);
    this.win.setBounds({ x: Math.round(cx - WHEEL / 2), y: Math.round(cy - WHEEL / 2 - BAND), width: WHEEL, height: WHEEL + 2 * BAND });
  }

  // The wheel stays up while the files are checked, so the page can turn it into the card. Anything else folds it away.
  async drop(paths, targetId) {
    if (this.busy || !this.shown) return;
    clearTimeout(this.hideTimer);
    this.busy = true;
    const { current } = this;
    let locked = [];
    try { locked = await this.onDrop(paths, targetId); } catch (e) { log('drop failed:', e.message); }
    if (this.current !== current) return;
    if (locked.length && this.shown) this.ask(locked);
    else this.hide();
  }

  ask(files) {
    this.asking = true;
    this.pickFiles = null;
    this.overCard = false;
    this.card = null;
    clearInterval(this.tracker);
    this.tracker = setInterval(() => this.track(), 50);
    this.win.setAlwaysOnTop(false);
    this.win.setSkipTaskbar(false);
    this.win.setMovable(true);
    this.win.setFocusable(true);
    this.win.show();
    this.win.focus();
    this.letMouseThrough();
    this.win.webContents.send('wheel:unlock-open', { files });
  }

  // The card is only as big as the card: clicks around it go to what lies beneath.
  letMouseThrough() {
    if (!this.asking) { this.win.setIgnoreMouseEvents(false); return; }
    this.win.setIgnoreMouseEvents(!this.overCard, { forward: true });
  }

  expire() {
    if (!this.asking) return;
    log('password card closed after being left alone');
    this.onExpire();
    this.hide();
  }

  // The page reports where the card is, in window coordinates, or null when there is none. Whether the pointer is over it is found here,
  // since a page gets no mouse events over the part that moves the window.
  setCard(rect) {
    this.card = rect;
    this.track();
  }

  track() {
    if (!this.asking) return;
    const p = screen.getCursorScreenPoint();
    const b = this.win.getBounds();
    const r = this.card;
    const over = !!r && p.x >= b.x + r.x && p.x < b.x + r.x + r.width && p.y >= b.y + r.y && p.y < b.y + r.y + r.height;
    if (over === this.overCard) return;
    this.overCard = over;
    this.letMouseThrough();
  }

  // A new wheel is wanted while the card is open: the card fades, the window is hidden and shown again, so the new wheel is stacked as
  // a fresh window is (a window that stayed up ended behind the icon being dragged).
  async dismiss() {
    this.win.webContents.send('wheel:close');
    this.shown = false;
    this.endAsking();
    this.busy = false;
    this.onUnlockEnd();
    await new Promise((resolve) => setTimeout(resolve, 170));
    this.win.hide();
    this.win.setFocusable(false);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  endAsking() {
    this.asking = false;
    clearTimeout(this.idleTimer);
    clearInterval(this.tracker);
    this.win.setSkipTaskbar(true);
    this.win.setMovable(false);
    this.win.setIgnoreMouseEvents(false);
  }

  // info = { name, ext, group, count } describes the selection (built by the app from the format catalog); the name is already shortened.
  // pickFiles: set when the wheel comes from the right-click menu. It then takes focus, so that a click elsewhere or Esc closes it.
  // view: { wheel: 'convert' (the default) | 'open' | 'desktop', switchable, pick }. switchable: the other wheel can be reached with its key, so the pill
  // that names the key is shown.
  async openWheel(info, targets, pickFiles = null, view = {}) {
    const current = {};
    this.current = current;
    if (this.gone) this.reload();
    if (!this.ready) await this.loaded;       // no promise settles while Pomelo itself drags
    if (this.current !== current) return false;
    clearTimeout(this.hideTimer);
    clearTimeout(this.closeTimer);
    this.endDesktop();
    if (this.asking) await this.dismiss();
    if (this.current !== current) return false;
    this.place();
    this.pickFiles = pickFiles;
    this.busy = false;
    this.onUnlockEnd();
    this.win.webContents.send('wheel:open', { info, targets, pick: !!pickFiles, toolsKey: this.toolsKey(), ...view });
    if (pickFiles) { this.win.setFocusable(true); this.win.show(); this.win.focus(); } else { this.win.setFocusable(false); this.win.showInactive(); }
    this.win.setAlwaysOnTop(true, 'screen-saver');   // The topmost flag can be set while Windows keeps the wheel under the folder being dragged from; applying it again lifts it.
    this.shown = true;
    log('wheel shown', this.win.getBounds(), targets.map((t) => t.id));
    return true;
  }

  async openDesktop(info, targets, { onPick, onEnd }) {
    if (this.asking || this.busy) return false;
    if (!await this.openWheel(info, targets, null, { wheel: 'desktop', pick: true })) return false;
    this.desktop = { onPick, onEnd };
    this.hideTimer = setTimeout(() => this.hide(), DESKTOP_MS);
    return true;
  }

  setPicture(picture) { if (this.desktop) this.win.webContents.send('wheel:picture', picture); }

  pickTool(targetId) {
    clearTimeout(this.hideTimer);
    const targets = this.desktop.onPick(targetId);
    if (!this.desktop) return;
    this.win.webContents.send('wheel:targets', targets);
    this.hideTimer = setTimeout(() => this.hide(), PICKED_MS);
  }

  fold() {
    this.hide();
    return new Promise((resolve) => this.win.once('hide', resolve));
  }

  pressKey(key) {
    if (!this.desktop) return;
    if (key === 'Other') this.hide(); else this.win.webContents.send('wheel:key', key);
  }

  pressAt(point) {
    if (!this.desktop) return;
    const p = screen.screenToDipPoint(point), b = this.win.getBounds();
    if (p.x < b.x || p.x >= b.x + b.width || p.y < b.y || p.y >= b.y + b.height) this.hide();
  }

  endDesktop() {
    const { desktop } = this;
    this.desktop = null;
    desktop?.onEnd();
  }

  // The wheel that is showing turns into the other one, same view options as openWheel.
  switchWheel(targets, view) {
    if (this.shown) this.win.webContents.send('wheel:switch', { targets, ...view });
  }

  nextPage() {
    if (this.shown) this.win.webContents.send('wheel:next-page');
  }

  // Released without a drop on us: give the drop event a moment to arrive, then fold the wheel away.
  releaseSoon() {
    if (this.current && !this.shown) this.current = null;
    if (this.busy) return;
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), 450);
  }

  hide() {
    clearTimeout(this.hideTimer);
    this.current = null;
    this.busy = false;
    if (this.asking) this.endAsking();
    this.endDesktop();
    this.onUnlockEnd();
    if (!this.shown) return;
    this.shown = false;
    this.pickFiles = null;
    this.win.webContents.send('wheel:close');
    this.closeTimer = setTimeout(() => { this.win.hide(); this.win.setFocusable(false); this.renew(); }, 140);
  }
}

module.exports = { WheelWindow };
