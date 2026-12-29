// SPDX-License-Identifier: AGPL-3.0-or-later
// The window of the player: a bud at the edge of the screen, a pill for a new song, and the open player on glass.
const path = require('path');
const { app, nativeImage, nativeTheme, screen } = require('electron');
const log = require('#shared/node/log');
const { PutAway } = require('#shared/electron/put-away/put-away.window');
const { Carry } = require('./carry.window');
const { RestingTag } = require('./resting-tag');
const { WINDOW, BOX, PANE, nearest, withoutBar, screenOf, dockFor, windowAt, originOf, boxFrom, paneInside, recordAt, shapeFor } = require('./dock');

const SONG_MS = 3200;
const SETTLED_MS = 700;
const RESTED_MS = 1000;
const NEAR = { from: 190, over: 150 };
const COVER = 256;

function screens() {
  const main = screen.getPrimaryDisplay();
  return [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)];
}

class PlayerWindow {
  constructor({ playing, openWindow, getSaved, save, glass, tell, fruit, isFocused, onPutAway }) {
    Object.assign(this, { playing, openWindow, getSaved, save, glass, tell, fruit, isFocused, onPutAway });
    this.putAway = new PutAway();
    this.carry = new Carry({ openWindow, onShown: () => { if (this.ready && this.carried) this.show('held'); }, onLanded: () => this.land() });
    this.tag = new RestingTag({ tell, onWake: () => { if (!this.opening && !this.win) this.openAt(Date.now()); } });
    this.win = null;
    this.opening = false;
    this.on = false;
    this.filled = [];
    this.covers = new Map();
    this.listening = false;
    this.heardId = 0;
    for (const event of ['display-removed', 'display-metrics-changed']) screen.on(event, () => { this.tag.wake(); if (this.ready && !this.carried) this.anchor(); });
    nativeTheme.on('updated', () => this.tag.wake());
  }

  get carried() { return !!this.held || this.mode === 'held'; }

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
    this.tag.off();
    this.close();
  }

  changed() {
    if (this.tag.on && !this.playing.here) { this.tag.off(); this.listen(false); }
    if (this.tag.look !== this.look) this.tag.wake();
    if (this.on && !this.win && !this.opening && !this.tag.on && (this.playing.here || this.greets)) this.openAt(Date.now());
    const { shown, players } = this.playing;
    for (const id of this.covers.keys()) if (!players.some((player) => player.id === id)) this.covers.delete(id);
    this.draw();
    if (shown?.id !== this.sent?.id || shown?.exe !== this.sent?.exe) this.sendCover();
    this.hear();
    this.leave();
  }

  announce() {
    if (this.quiet || this.isFocused()) return;
    if (this.ready && !this.tag.on) { if (['rest', 'song'].includes(this.mode)) this.show('song'); } else if (this.tag.on) { this.greets = true; this.tag.wake(); }
  }

  get look() { const { shown } = this.playing; return [shown?.id, shown?.exe, shown?.playing].join(); }

  get rests() { return this.ready && this.mode === 'rest' && !this.held && !this.openedAt; }

  sleep(shape, colours) {
    if (!this.rests) return;
    const { x, y } = screen.dipToScreenPoint(this.dock);
    this.tag.ask(this.look, x, y, ...shape, this.dock.side, this.playing.shown?.playing ? 'playing' : 'paused', nativeTheme.shouldUseDarkColors ? 'dark' : 'light', ...colours);
  }

  settle() {
    if (!this.tag.asked) return;
    if (this.rests) { this.tag.settle(); this.shut(); } else this.tag.off();
  }

  drawn() {
    const wants = this.tag.off();
    if (wants === 'open') this.open(); else if (wants === 'hold') this.hold(); else if (this.greets && this.rests) this.show('song');
    this.greets = false;
  }

  onTag(what) {
    const { tag } = this;
    if (what === 'drawn') this.settle();
    if (what === 'over') tag.wake();
    if (what === 'click') if (tag.on) tag.wake('open'); else this.open();
    if (what === 'pull') if (tag.on) tag.wake('hold'); else this.hold();
    if (what === 'move') this.move();
    if (what === 'drop') { tag.wants = null; this.letGo(); }
  }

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
      this.greets ||= !(this.tag.on || this.quiet || this.isFocused());
      this.show('rest');
      log('player shown in', log.took(startedAt));
    };
  }

  close() {
    if (this.win) this.listen(false);
    this.shut();
  }

  shut() {
    const { win } = this;
    this.carry.end();
    if (win) {
      this.glass.off(this.handle);
      this.putAway.hide();
      win.destroy();
    }
    for (const timer of [this.shrinking, this.passing]) clearTimeout(timer);
    this.held = null;
    this.win = null;
    this.ready = false;
  }

  leave() { if (this.ready && this.mode === 'rest' && !this.playing.here && !this.greets) this.close(); }

  get screens() { return withoutBar(screens(), this.filled); }

  anchor() {
    this.dock = dockFor(this.getSaved(), this.screens);
    this.box = boxFrom(this.dock, this.screens);
    this.quiet = !!screenOf(this.dock, this.screens).filled;
    this.win.setBounds(windowAt(this.dock, this.box));
    if (this.mode === 'open') this.show('rest'); else { this.shape(); this.draw(); }
  }

  shape() {
    clearTimeout(this.shrinking);
    if (this.mode === 'held') { this.shapes = []; return; }
    const next = shapeFor(this.mode, this.dock.side, this.box);
    this.win.setShape([...this.shapes ?? [], next]);
    this.shapes = [next];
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
    if (!this.ready || this.openedAt || this.mode === 'open' || this.carried) return;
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

  fold() { if (this.mode === 'open' && !this.held) this.show('rest'); }

  pressedAt(point) {
    if (!this.ready || this.mode !== 'open') return;
    const { x, y } = screen.screenToDipPoint(point), left = this.dock.x + this.box.x, top = this.dock.y + this.box.y;
    if (x < left || y < top || x > left + BOX.width || y > top + BOX.height) this.fold();
  }

  setFull(filled) {
    this.filled = filled.map(([x, y]) => screen.screenToDipPoint({ x, y }));
    if ((!this.ready && !this.tag.on) || this.carried) return;
    if (this.quiet === !!screenOf(dockFor(this.getSaved(), this.screens), this.screens).filled) return;
    if (this.tag.on) { this.quiet = !this.quiet; this.tag.wake(); return; }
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
    this.win.webContents.send('player:view', { mode: this.mode, side, box: this.box, origin: originOf(side, this.box), plain: this.plain, quiet: this.quiet, tag: this.tag.on ? this.tag.shape : null, now: this.playing.view() });
  }

  setCover({ id, picture }) {
    const whole = picture ? nativeImage.createFromBuffer(Buffer.from(picture, 'base64')) : null, { width, height } = whole?.getSize() ?? {};
    const small = Math.min(width, height) > COVER ? whole.resize(width < height ? { width: COVER, quality: 'best' } : { height: COVER, quality: 'best' }) : whole;
    this.covers.set(id, whole && !whole.isEmpty() ? small.toDataURL() : '');
    if (id !== this.playing.shown?.id) return;
    if (this.tag.on) this.tag.wake(); else this.sendCover();
  }

  async sendCover() {
    const { shown } = this.playing, cover = this.covers.get(shown?.id), exe = shown?.exe;
    this.sent = shown;
    const icon = exe ? await app.getFileIcon(exe, { size: 'large' }).catch(() => null) : null;
    if (!this.ready || shown?.id !== this.playing.shown?.id || cover !== this.covers.get(shown?.id)) return;
    const logo = icon?.toDataURL(), picture = cover ? { kind: 'cover', src: cover, logo } : logo ? { kind: 'icon', src: logo, logo } : { kind: 'fruit', src: nativeImage.createFromPath(this.fruit).resize({ width: 160 }).toDataURL() };
    this.cover = picture;
    this.win.webContents.send('player:cover', picture);
  }

  setLoud({ id, level }) {
    this.playing.hear(id);
    if (!this.ready) return;
    const own = id === this.playing.shown?.id;
    this.win.webContents.send('player:loud', own || this.mode !== 'open' ? level : 0);
    if (this.carried) this.carry.loud(level);
  }

  hold(shape = this.tag.shape) {
    if (!this.ready || this.carried) return;
    const at = screen.getCursorScreenPoint(), from = recordAt(this.dock, this.box, this.mode === 'open');
    this.held = this.mode === 'open' ? { x: (from.x - at.x) * 0.7, y: (from.y - at.y) * 0.7 } : { x: 0, y: 0 };
    this.carry.begin(from, this.cover, !!this.playing.shown?.playing, this.mode === 'open' ? null : shape);
    this.putAway.show(screen.getDisplayNearestPoint(at).workArea);
    this.move();
  }

  move() {
    if (!this.held) return;
    const at = screen.getCursorScreenPoint(), over = this.putAway.near(), { place } = this.putAway, dock = nearest(at, this.screens);
    const middle = over ? { x: place.x + place.width / 2, y: place.y + place.height / 2 } : { x: at.x + this.held.x, y: at.y + this.held.y };
    this.carry.follow(middle, { dock, over, near: Math.max(0, Math.min(1 - (dock.away - NEAR.from + NEAR.over) / NEAR.over, 1)) });
    this.putAway.follow();
  }

  letGo() {
    if (!this.held) return;
    this.held = null;
    if (this.putAway.hide()) {
      this.carry.drop();
      this.onPutAway();
      return;
    }
    const { side, x, y } = nearest(screen.getCursorScreenPoint(), this.screens);
    this.mode = 'held';
    this.save({ side, x, y });
    this.carry.land({ side, x, y });
  }

  land() {
    if (!this.ready || this.mode !== 'held') return;
    this.mode = 'rest';
    this.anchor();
    this.leave();
  }
}

module.exports = { PlayerWindow };
