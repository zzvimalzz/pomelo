// SPDX-License-Identifier: AGPL-3.0-or-later
// The window of the player: a bud at the edge of the screen, a pill for a new song, the open player on glass, and the ball in the hand.
const path = require('path');
const { app, nativeImage, screen } = require('electron');
const log = require('#shared/node/log');
const { PutAway } = require('#shared/electron/put-away/put-away.window');
const { WINDOW, PANE, nearest, withoutBar, screenOf, dockFor, windowAt, boxFrom, paneInside, shapeFor } = require('./dock');

const SONG_MS = 3200;
const SETTLED_MS = 700;
const RESTED_MS = 1000;
const NEAR = { from: 190, over: 150 };
const STEP_MS = 10;
const MIDDLE = { x: WINDOW.width / 2, y: WINDOW.height / 2 };

function screens() {
  const main = screen.getPrimaryDisplay();
  return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)];
}

class PlayerWindow {
  constructor({ playing, openWindow, getSaved, save, glass, tell, fruit, isFocused, onPutAway }) {
    Object.assign(this, { playing, openWindow, getSaved, save, glass, tell, fruit, isFocused, onPutAway });
    this.putAway = new PutAway();
    this.win = null;
    this.opening = false;
    this.on = false;
    this.filled = [];
    this.covers = new Map();
    this.listening = false;
    this.heardId = 0;
    for (const event of ['display-removed', 'display-metrics-changed']) screen.on(event, () => { if (this.ready && this.mode !== 'held') this.anchor(); });
  }

  get handle() { return `${this.win.getNativeWindowHandle().readBigInt64LE()}.${process.pid}`; }

  start(greets) {
    this.on = true;
    this.greets = greets;
  }

  stop() {
    this.on = false;
    this.opening = false;
    this.filled = [];
    this.covers.clear();
    this.close();
  }

  changed() {
    if (this.on && !this.win && !this.opening && (this.playing.here || this.greets)) this.openAt(Date.now());
    const { shown, players } = this.playing;
    for (const id of this.covers.keys()) if (!players.some((player) => player.id === id)) this.covers.delete(id);
    this.draw();
    if (shown?.id !== this.sent?.id || shown?.exe !== this.sent?.exe) this.sendCover();
    this.hear();
    this.leave();
  }

  announce() { if (this.ready && ['rest', 'song'].includes(this.mode) && !this.quiet && !this.isFocused()) this.show('song'); }

  openAt(startedAt) {
    this.mode = 'rest';
    this.ready = false;
    this.opening = true;
    this.playing.stay(false);
    this.openWindow(path.join(__dirname, 'ui', 'player.html'), { ...WINDOW, preload: path.join(__dirname, 'ui', 'preload.js'), level: 'screen-saver', type: 'toolbar' }, (win) => this.begin(win, startedAt));
  }

  begin(win, startedAt) {
    this.opening = false;
    if (!this.on || this.win) { win.destroy(); return; }
    this.win = win;
    win.webContents.on('render-process-gone', (_e, { reason }) => {
      if (win !== this.win) return;
      log('player page gone:', reason);
      this.close();
      if (Date.now() - startedAt > RESTED_MS) setImmediate(() => this.changed());
    });
    this.onReady = () => {
      this.ready = true;
      this.anchor();
      this.sendCover();
      win.showInactive();
      this.show(this.greets || !(this.quiet || this.isFocused()) ? 'song' : 'rest');
      this.greets = false;
      log('player shown in', log.took(startedAt));
    };
  }

  close() {
    const { win } = this;
    if (win) {
      this.glass.off(this.handle);
      this.listen(false);
      this.putAway.hide();
      win.destroy();
    }
    for (const timer of [this.shrinking, this.passing, this.flying]) clearTimeout(timer);
    this.held = null;
    this.flying = null;
    this.win = null;
    this.ready = false;
  }

  leave() { if (this.ready && this.mode === 'rest' && !this.playing.here) this.close(); }

  get screens() { return withoutBar(screens(), this.filled); }

  anchor() {
    this.dock = dockFor(this.getSaved(), this.screens);
    this.box = boxFrom(this.dock, this.screens);
    this.quiet = !!screenOf(this.dock, this.screens).filled;
    this.win.setBounds(windowAt(this.dock));
    if (this.mode === 'open') this.show('rest'); else { this.shape(); this.draw(); }
  }

  shape() {
    clearTimeout(this.shrinking);
    if (this.mode === 'held') { this.win.setShape([]); this.drawn = []; return; }
    const next = shapeFor(this.mode, this.dock.side, this.box);
    this.win.setShape([...this.drawn ?? [], next]);
    this.drawn = [next];
    this.shrinking = setTimeout(() => this.win.setShape([next]), SETTLED_MS);
  }

  show(mode) {
    clearTimeout(this.passing);
    if (mode !== 'open') {
      this.openedAt = 0;
      this.glass.off(this.handle);
    }
    this.mode = mode;
    if (mode === 'song') this.passing = setTimeout(() => this.show('rest'), SONG_MS);
    this.shape();
    this.draw();
    this.leave();
    this.playing.stay(mode === 'open');
  }

  open() {
    if (this.openedAt || this.mode === 'open' || this.mode === 'held') return;
    clearTimeout(this.passing);
    this.openedAt = Date.now();
    this.glass.on(this.handle, paneInside(this.dock.side, this.box), PANE.radius, 'dark', this.dock.side === 'left' ? 'left' : 'right');
  }

  setGlass({ window, on }) {
    if (!this.ready || window !== this.handle) return;
    this.plain = !on;
    if (this.openedAt) {
      this.show('open');
      log('player opened in', log.took(this.openedAt));
      this.openedAt = 0;
    } else this.draw();
  }

  fold() { if (this.mode === 'open') this.show('rest'); }

  setFull(filled) {
    this.filled = filled.map(([x, y]) => screen.screenToDipPoint({ x, y }));
    if (!this.ready || this.mode === 'held') return;
    if (this.quiet === !!screenOf(dockFor(this.getSaved(), this.screens), this.screens).filled) return;
    this.anchor();
    if (this.quiet) this.show('rest');
  }

  listen(on) {
    this.listening = on;
    this.hear();
  }

  hear() {
    const id = this.listening && this.playing.shown?.id || 0;
    if (id === this.heardId) return;
    this.heardId = id;
    this.tell('loud', id);
  }

  ask(key, ...how) { if (this.playing.shown) this.tell(key, this.playing.shown.id, ...how); }

  draw() {
    if (!this.ready) return;
    const { side } = this.dock;
    this.win.webContents.send('player:view', { mode: this.mode, side, box: this.box, plain: this.plain, quiet: this.quiet, now: this.playing.view() });
  }

  setCover({ id, picture }) {
    this.covers.set(id, picture && `data:image/png;base64,${picture}`);
    if (id === this.playing.shown?.id) this.sendCover();
  }

  async sendCover() {
    const { shown } = this.playing, cover = this.covers.get(shown?.id), exe = shown?.exe;
    this.sent = shown;
    const icon = exe ? await app.getFileIcon(exe, { size: 'large' }).catch(() => null) : null;
    if (!this.ready || shown?.id !== this.playing.shown?.id || cover !== this.covers.get(shown?.id)) return;
    const logo = icon?.toDataURL(), picture = cover ? { kind: 'cover', src: cover, logo } : logo ? { kind: 'icon', src: logo, logo } : { kind: 'fruit', src: nativeImage.createFromPath(this.fruit).resize({ width: 160 }).toDataURL() };
    this.win.webContents.send('player:cover', picture);
  }

  setLoud(loud) { if (this.ready) this.win.webContents.send('player:loud', loud); }

  hold() {
    if (!this.ready || this.held || this.flying) return;
    const at = screen.getCursorScreenPoint(), from = this.win.getBounds();
    this.held = { at, from };
    this.grip = { x: at.x - from.x - MIDDLE.x, y: at.y - from.y - MIDDLE.y };
    this.show('held');
    this.putAway.show(screen.getDisplayNearestPoint(at).workArea);
  }

  move() {
    if (!this.held) return;
    const { at, from } = this.held, now = screen.getCursorScreenPoint();
    this.carry({ x: from.x + now.x - at.x, y: from.y + now.y - at.y });
    this.putAway.follow();
  }

  carry(to) {
    const x = Math.round(to.x), y = Math.round(to.y);
    const ball = { x: x + MIDDLE.x + this.grip.x, y: y + MIDDLE.y + this.grip.y }, dock = nearest(ball, this.screens);
    this.win.setBounds({ x, y, ...WINDOW });
    this.win.webContents.send('player:edge', { side: dock.side, x: dock.x - x - MIDDLE.x, y: dock.y - y - MIDDLE.y, near: Math.max(0, Math.min(1 - (dock.away - NEAR.from + NEAR.over) / NEAR.over, 1)) });
    return dock;
  }

  letGo() {
    if (!this.held) return;
    this.held = null;
    if (this.putAway.hide()) { this.onPutAway(); return; }
    const { x, y } = this.win.getBounds(), dock = this.carry({ x, y });
    this.save({ side: dock.side, x: dock.x, y: dock.y });
    this.fly({ x, y }, { x: dock.x - MIDDLE.x - this.grip.x, y: dock.y - MIDDLE.y - this.grip.y });
  }

  fly(from, to) {
    const startedAt = Date.now(), ms = Math.max(120, Math.min(Math.hypot(to.x - from.x, to.y - from.y) * 0.6, 360));
    const step = () => {
      const part = Math.min((Date.now() - startedAt) / ms, 1), eased = part * part * (3 - 2 * part);
      this.carry({ x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased });
      if (part < 1) this.flying = setTimeout(step, STEP_MS); else this.win.webContents.send('player:arrived');
    };
    step();
  }

  // Moved before the page has drawn an empty frame, the window is seen to jump.
  land() {
    if (!this.flying) return;
    this.flying = null;
    this.mode = 'rest';
    this.anchor();
    this.leave();
  }
}

module.exports = { PlayerWindow };
