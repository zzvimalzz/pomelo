// SPDX-License-Identifier: AGPL-3.0-or-later
// Focus, On top, Awake, the loupe, what is playing and glass: what is on, and the client of native/pomelo-desktop.cs, which runs only while one of them needs it.
const fs = require('fs');
const { EventEmitter } = require('events');
const log = require('#shared/node/log');
const { inApp } = require('#shared/node/paths');
const { LineProcess } = require('#shared/node/line-process');

class DesktopTools extends EventEmitter {
  constructor({ keepAwake, lidRecord, exe = inApp('native', 'bin', 'pomelo-desktop.exe') }) {
    super();
    this.keepAwake = keepAwake;
    this.lidRecord = lidRecord;
    this.exe = exe;
    this.helper = null;
    this.waiting = [];
    this.focused = false;
    this.onTop = new Set();
    this.awake = false;
    this.glass = new Set();
    this.music = false;
    this.laying = null;
    this.picked = null;
  }

  restoreLid() { if (!this.helper && fs.existsSync(this.lidRecord)) this.start(); }

  focusOn(window, theme) {
    this.askedAt = Date.now();
    this.setFocused(true);
    this.send(`focus ${window} ${theme}`);
  }

  focusOff() {
    if (!this.focused) return;
    this.setFocused(false);
    this.send('focus off');
  }

  setOnTop(window, on) {
    this.onTop.add(window);
    this.send(`top ${window} ${on ? 'on' : 'off'}`);
  }

  setAwake(on) {
    if (on === this.awake) return;
    this.awake = on;
    this.keepAwake(on);
    this.send(`awake ${on ? 'on' : 'off'}`);
    this.emit('change');
    this.rest();
  }

  glassOn(window, inside, radius, ...how) {
    this.glass.add(window);
    this.send(['glass', window, ...inside, radius, ...how].join(' '));
  }

  glassOff(window) {
    if (!this.glass.delete(window)) return;
    this.send(`glass ${window} off`);
    this.rest();
  }

  pickColour() {
    this.picked?.(null);
    this.pickAt = Date.now();
    return new Promise((resolve) => { this.picked = resolve; this.send('loupe'); });
  }

  endPick(colour) {
    this.picked?.(colour);
    this.picked = null;
  }

  setMusic(on) {
    if (on === this.music) return;
    this.music = on;
    this.send(`media ${on ? 'on' : 'off'}`);
    this.rest();
  }

  tellMusic(...what) { if (this.music) this.send(['media', ...what].join(' ')); }

  layOnDesktop(window, on) {
    this.laying = { window, at: Date.now() };
    this.send(`desktop ${window} ${on ? 'on' : 'off'}`);
  }

  setFocused(on) {
    if (on === this.focused) return;
    this.focused = on;
    this.emit('change');
  }

  send(line) {
    if (!this.helper) this.start();
    if (this.helper.ready) this.helper.send(line); else this.waiting.push(line);
  }

  start() {
    // Windows ends an ordinary child with its parent, before it could let go of the windows it keeps on top.
    const helper = new LineProcess(this.exe, { detached: true, args: [this.lidRecord] });
    this.helper = helper;
    helper.on('ready', () => {
      if (this.helper !== helper) return;
      for (const line of this.waiting.splice(0)) helper.send(line);
      this.rest();
    });
    helper.on('message', (message) => { if (this.helper === helper) this.take(message); });
    helper.on('gone', () => {
      if (this.helper !== helper) return;
      log('desktop helper ended by itself');
      this.helper = null;
      this.waiting = this.awake ? ['awake on'] : [];
      this.laying = null;
      this.endPick(null);
      this.onTop.clear();
      this.setFocused(false);
      for (const window of this.glass) this.emit('glass', { window, on: false });
      this.glass.clear();
      if (this.music) { this.music = false; this.emit('music-lost'); }
    });
    helper.start();
  }

  take(message) {
    const { focus, top, on, denied, glass, awake, lid, desktop, loupe } = message;
    if (focus && this.askedAt) { log('focus on in', log.took(this.askedAt)); this.askedAt = 0; }
    if (focus === '') this.setFocused(false);
    if (lid !== undefined) log('awake on, and with the lid closed:', lid);
    if (awake === false) this.setAwake(false);
    if (desktop && desktop === this.laying?.window) { log('window laid on the desktop or picked up in', log.took(this.laying.at)); this.laying = null; }
    if (loupe === 'open') log('loupe shown in', log.took(this.pickAt)); else if (loupe !== undefined) this.endPick(loupe || null);
    if (top) {
      if (!on) this.onTop.delete(top);
      if (denied) this.emit('denied');
    }
    if (this.glass.has(glass)) {
      this.emit('glass', { window: glass, on });
      if (!on) this.glass.delete(glass);
    }
    if (this.music) for (const about of ['media', 'cover', 'loud', 'tag', 'slot', 'full']) if (about in message) this.emit(about, message[about]);
    this.rest();
  }

  rest() { if (!this.focused && !this.onTop.size && !this.glass.size && !this.music && !this.awake && !this.laying && !this.picked) this.stop(); }

  stop() {
    this.helper?.stop();
    this.helper = null;
    this.waiting = [];
  }
}

module.exports = { DesktopTools };
