// SPDX-License-Identifier: AGPL-3.0-or-later
// The window of the stack: a pile that floats above everything and never takes focus, and the card it opens into, which does.
const fs = require('fs');
const path = require('path');
const { app, nativeImage, nativeTheme, screen } = require('electron');
const log = require('#shared/node/log');
const { PutAway } = require('#shared/electron/put-away/put-away.window');
const { PILES, MARGIN, RADIUS, cardSize, within, middle, around, savedFrom, pilePlace } = require('./places');

const STIR_PX = 4;
const RESTED_MS = 1000;
const COVER = 320, PICTURE = 117;
const SEEN_MS = 2500;

const areaAt = (point) => screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) }).workArea;

const iconOf = (file) => app.getFileIcon(file, { size: 'large' }).catch(() => null);

async function previewOf(file, size) {
  const preview = await nativeImage.createThumbnailFromPath(file, { width: size, height: size }).catch(() => null);
  return preview?.isEmpty() ? null : preview;
}

class StackWindow {
  constructor({ stack, openWindow, getSaved, getLook, save, glass, layOnDesktop, icon, kindOf, coverOf, isLooking }) {
    Object.assign(this, { stack, openWindow, getSaved, getLook, save, glass, layOnDesktop, icon, kindOf, coverOf, isLooking });
    this.win = null;
    this.shown = false;
    this.opened = false;
    this.carried = [];
    this.turn = Promise.resolve();
    this.putAway = new PutAway();
    stack.on('change', () => this.draw());
    nativeTheme.on('updated', () => this.layGlass());
    for (const event of ['display-removed', 'display-metrics-changed']) screen.on(event, () => { if (this.win && !this.opened) this.place(); });
  }

  get pinned() { return !!this.getSaved().pinned; }

  get handle() { return `${this.win.getNativeWindowHandle().readBigInt64LE()}.${process.pid}`; }

  areas() {
    const main = screen.getPrimaryDisplay();
    return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)].map((d) => d.workArea);
  }

  show() {
    if (this.shown) return;
    this.shown = true;
    this.save({ shown: true });
    const startedAt = Date.now();
    // At a level below this one Windows puts the pile behind the taskbar, which a full-screen program takes behind every window with it.
    this.openWindow(path.join(__dirname, 'ui', 'stack.html'), { ...PILES[this.getLook().size], preload: path.join(__dirname, 'ui', 'preload.js'), level: 'screen-saver', type: 'toolbar' }, (win) => this.begin(win, startedAt));
  }

  begin(win, startedAt) {
    if (!this.shown || this.win) { win.destroy(); return; }
    this.win = win;
    this.opened = false;
    win.on('blur', () => this.rest());
    win.webContents.on('render-process-gone', (_e, { reason }) => {
      if (win !== this.win) return;
      log('stack page gone:', reason);
      this.close();
      if (Date.now() - startedAt > RESTED_MS) setImmediate(() => this.show());
    });
    this.onReady = () => { this.draw(); win.showInactive(); this.settle(); log('stack shown in', log.took(startedAt)); };
    this.place();
    this.stack.check();
  }

  close() {
    if (this.win) this.glass.off(this.handle);
    this.putAway.hide();
    const { win } = this;
    this.win = null;
    this.shown = false;
    for (const item of this.stack.items) item.cover = undefined;
    win?.destroy();
  }

  hide() { this.close(); this.save({ shown: false }); }

  empty() { this.hide(); this.save({ pinned: false }); this.stack.clear(); }

  toggle() {
    if (!this.shown) this.show();
    else if (!this.pinned) this.hide();
    else if (this.stack.items.length) this.open();
    else this.lift();
  }

  pin() {
    this.rise();
    this.save({ pinned: !this.pinned });
    if (this.pinned && this.opened) { this.fold(); return; }
    this.settle();
    this.draw();
  }

  rise() {
    if (!this.pinned) return;
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.layOnDesktop(this.handle, false);
  }

  settle() {
    if (this.opened || !this.pinned) return;
    this.win.setAlwaysOnTop(false);
    this.layOnDesktop(this.handle, true);
  }

  lift() {
    if (this.opened || !this.pinned) return;
    this.rise();
    clearTimeout(this.lifted);
    this.lifted = setTimeout(() => { if (this.win) this.settle(); }, SEEN_MS);
  }

  place() { this.win.setBounds(pilePlace(this.getSaved(), this.areas(), this.getLook().size)); }

  restyle() {
    if (this.win && !this.opened) this.place();
    this.draw();
  }

  draw(extra = {}) {
    if (!this.win) return;
    if (this.opened && !this.stack.items.length) { this.fold(); return; }
    if (this.opened) this.fit();
    this.win.webContents.send('stack:view', { opened: this.opened, pinned: this.pinned, ...this.getLook(), items: this.stack.items.map(({ id, path: file, gone }) => ({ id, name: path.basename(file), gone })), ...extra });
  }

  landed() {
    if (!this.win) { this.show(); return; }
    this.draw({ landed: true });
    this.lift();
  }

  fit() {
    const now = this.win.getBounds(), size = cardSize(this.stack.items.length);
    if (now.height !== size.height) this.win.setBounds(within({ ...now, ...size }, areaAt(middle(now))));
  }

  open() {
    if (!this.win || this.opened || !this.stack.items.length) return;
    const startedAt = Date.now(), from = middle(this.win.getBounds());
    this.opened = true;
    this.dragged = false;
    this.rise();
    this.win.setBounds(within(around(from, cardSize(this.stack.items.length)), areaAt(from)));
    this.draw();
    this.win.setFocusable(true);
    this.win.setSkipTaskbar(true);
    this.win.focus();
    this.win.moveTop();
    this.layGlass();
    this.stack.check();
    log('stack opened in', log.took(startedAt));
  }

  focus() { if (this.opened) this.win.focus(); }

  // Windows tells the window that loses the focus before the one that gets it.
  rest() { setTimeout(() => { if (this.opened && !this.win.isFocused() && !this.isLooking() && !this.carried.length) this.fold(); }, 50); }

  fold() {
    if (!this.opened) return;
    this.opened = false;
    if (this.dragged) this.keep(within(around(middle(this.win.getBounds()), PILES[this.getLook().size]), areaAt(middle(this.win.getBounds()))));
    this.win.setFocusable(false);
    this.win.moveTop();       // Windows gives the front to another window, which can cover the pile
    this.place();
    this.draw();
    this.settle();
    this.glass.off(this.handle);
  }

  keep(pile) { this.save(savedFrom(pile)); }

  layGlass() {
    if (!this.opened) return;
    this.glass.on(this.handle, [MARGIN, MARGIN, MARGIN, MARGIN], RADIUS, nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  }

  setGlass({ window, on }) { if (this.win && window === this.handle) this.win.webContents.send('stack:glass', on); }

  hold() { this.held = { at: screen.getCursorScreenPoint(), from: this.win.getBounds() }; }

  move() {
    if (!this.held) return;
    const { at, from } = this.held, now = screen.getCursorScreenPoint(), x = now.x - at.x, y = now.y - at.y;
    if (!this.putAway.win && Math.hypot(x, y) < STIR_PX) return;
    if (!this.putAway.win) this.putAway.show(areaAt(now));
    this.win.setBounds({ ...from, x: from.x + x, y: from.y + y });
    this.putAway.follow();
  }

  letGo() {
    this.held = null;
    if (!this.putAway.win) return;
    if (this.putAway.hide()) { this.empty(); return; }
    const now = this.win.getBounds(), here = within(now, areaAt(middle(now)));
    this.win.setBounds(here);
    if (this.opened) this.dragged = true; else this.keep(here);
  }

  async cover(item) {
    const startedAt = Date.now();
    try {
      item.cover = `data:image/jpeg;base64,${Buffer.from(await this.coverOf(item.path, COVER)).toString('base64')}`;
      log('stack: cover of a PDF drawn in', log.took(startedAt));
    } catch (e) {
      item.cover = '';
      log('stack: no cover of a PDF:', e.name);
    }
  }

  async pictureFor(item, size) {
    const { ext, group } = this.kindOf(item.path);
    if (ext === 'pdf' && item.cover === undefined) await this.cover(item);
    if (item.cover) return { kind: 'page', src: item.cover };
    const preview = ext !== 'pdf' && await previewOf(item.path, size);
    if (preview) return { kind: group === 'video' ? 'video' : 'preview', src: preview.toDataURL() };
    const icon = !group && await iconOf(item.path);
    return icon ? { kind: 'icon', src: icon.toDataURL() } : { kind: 'drawing', ext, group };
  }

  picture(id, size = Math.round(PICTURE * screen.getPrimaryDisplay().scaleFactor)) {
    const item = this.stack.find(id);
    const next = this.turn.then(() => (item && !item.gone ? this.pictureFor(item, size) : null));
    this.turn = next.catch(() => {});
    return next;
  }

  async press(id) {
    this.hand = null;
    const item = this.stack.find(id);
    if (!item) return;
    this.hand = item.cover ? nativeImage.createFromDataURL(item.cover).resize({ height: 64 }) : await previewOf(item.path, 64) ?? await iconOf(item.path);
  }

  drag(ids) {
    const files = this.stack.items.filter((item) => ids.includes(item.id) && fs.existsSync(item.path)).map((item) => item.path);
    if (!files.length || !this.win) return;
    this.carried = files;
    try { this.win.webContents.startDrag({ files, icon: this.hand ?? nativeImage.createFromPath(this.icon).resize({ width: 48 }) }); } finally { this.carried = []; this.rest(); }
  }
}

module.exports = { StackWindow };
