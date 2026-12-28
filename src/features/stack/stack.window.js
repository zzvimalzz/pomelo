// SPDX-License-Identifier: AGPL-3.0-or-later
// The window of the stack: a pile that floats above everything and never takes focus, and the card it opens into, which does.
const fs = require('fs');
const path = require('path');
const { app, nativeImage, nativeTheme, screen } = require('electron');
const { createFloatingWindow } = require('#shared/electron/windows');
const log = require('#shared/node/log');
const { PILE, MARGIN, RADIUS, cardSize, within, middle, around, pilePlace } = require('./places');
const { PutAway } = require('./put-away.window');

const STIR_PX = 4;
const RESTED_MS = 1000;

const areaAt = (point) => screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) }).workArea;

async function pictureOf(file, size) {
  const preview = await nativeImage.createThumbnailFromPath(file, { width: size, height: size }).catch(() => null);
  if (preview && !preview.isEmpty()) return { picture: preview, preview: true };
  const isFolder = await fs.promises.stat(file).then((st) => st.isDirectory(), () => false);
  const icon = !isFolder && await app.getFileIcon(file, { size: 'large' }).catch(() => null);
  return icon ? { picture: icon, preview: false } : null;
}

async function pictureFor(file, size) {
  const made = await pictureOf(file, size);
  return made && { src: made.picture.toDataURL(), preview: made.preview };
}

class StackWindow {
  constructor({ stack, getSaved, save, glass, icon }) {
    Object.assign(this, { stack, getSaved, save, glass, icon });
    this.win = null;
    this.opened = false;
    this.carried = [];
    this.turn = Promise.resolve();
    this.putAway = new PutAway();
    stack.on('change', () => this.draw());
    nativeTheme.on('updated', () => this.layGlass());
    for (const event of ['display-removed', 'display-metrics-changed']) screen.on(event, () => { if (this.win && !this.opened) this.place(); });
  }

  get shown() { return !!this.win; }

  areas() {
    const main = screen.getPrimaryDisplay();
    return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)].map((d) => d.workArea);
  }

  show() {
    if (this.win) return;
    const startedAt = Date.now();
    this.opened = false;
    const win = createFloatingWindow({ ...PILE, preload: path.join(__dirname, 'ui', 'preload.js'), level: 'floating', type: 'toolbar' });
    this.win = win;
    win.webContents.on('render-process-gone', (_e, { reason }) => {
      if (win !== this.win) return;
      log('stack page gone:', reason);
      this.close();
      if (Date.now() - startedAt > RESTED_MS) this.show();
    });
    this.onReady = () => { this.draw(); win.showInactive(); log('stack shown in', log.took(startedAt)); };
    this.place();
    this.save({ shown: true });
    win.loadFile(path.join(__dirname, 'ui', 'stack.html'));
    this.stack.check();
  }

  close() {
    this.glass.off();
    this.putAway.hide();
    const { win } = this;
    this.win = null;
    win?.destroy();
  }

  hide() { this.close(); this.save({ shown: false }); }

  toggle() { if (this.win) this.hide(); else this.show(); }

  place() { this.win.setBounds(pilePlace(this.getSaved(), this.areas())); }

  draw(extra = {}) {
    if (!this.win) return;
    if (this.opened && !this.stack.items.length) { this.fold(); return; }
    if (this.opened) this.fit();
    this.win.webContents.send('stack:view', { opened: this.opened, items: this.stack.items.map(({ id, path: file, gone }) => ({ id, name: path.basename(file), gone })), ...extra });
  }

  landed() {
    if (!this.win) this.show(); else this.draw({ landed: true });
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

  fold() {
    if (!this.opened) return;
    this.opened = false;
    this.glass.off();
    if (this.dragged) this.keep(within(around(middle(this.win.getBounds()), PILE), areaAt(middle(this.win.getBounds()))));
    this.win.setFocusable(false);
    this.win.moveTop();       // Windows gives the front to another window, which can cover the pile
    this.place();
    this.draw();
  }

  keep({ x, y }) { this.save({ x, y }); }

  layGlass() {
    if (!this.opened) return;
    const window = `${this.win.getNativeWindowHandle().readBigInt64LE()}.${process.pid}`;
    this.glass.on(window, MARGIN, RADIUS, nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
  }

  setGlass(on) { this.win?.webContents.send('stack:glass', on); }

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
    if (this.putAway.hide()) { this.hide(); return; }
    const now = this.win.getBounds(), here = within(now, areaAt(middle(now)));
    this.win.setBounds(here);
    if (this.opened) this.dragged = true; else this.keep(here);
  }

  picture(id) {
    const item = this.stack.find(id);
    const next = this.turn.then(() => (item && !item.gone ? pictureFor(item.path, Math.round(100 * screen.getPrimaryDisplay().scaleFactor)) : null));
    this.turn = next.catch(() => {});
    return next;
  }

  async press(id) {
    this.hand = null;
    const file = this.stack.find(id)?.path;
    this.hand = file && (await pictureOf(file, 64))?.picture;
  }

  drag(ids) {
    const files = this.stack.items.filter((item) => ids.includes(item.id) && fs.existsSync(item.path)).map((item) => item.path);
    if (!files.length || !this.win) return;
    this.carried = files;
    try { this.win.webContents.startDrag({ files, icon: this.hand ?? nativeImage.createFromPath(this.icon).resize({ width: 48 }) }); } finally { this.carried = []; }
  }
}

module.exports = { StackWindow, pictureFor };
