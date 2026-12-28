// SPDX-License-Identifier: AGPL-3.0-or-later
// Focus, On top, Awake and glass: what is on, and the client of native/pomelo-desktop.cs, which runs only while one of them needs it.
const { EventEmitter } = require('events');
const log = require('#shared/node/log');
const { inApp } = require('#shared/node/paths');
const { LineProcess } = require('#shared/node/line-process');

class DesktopTools extends EventEmitter {
  constructor({ keepAwake, exe = inApp('native', 'bin', 'pomelo-desktop.exe') }) {
    super();
    this.keepAwake = keepAwake;
    this.exe = exe;
    this.helper = null;
    this.waiting = [];
    this.focused = false;
    this.onTop = new Set();
    this.awake = false;
    this.glass = null;
  }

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

  glassOn(window, margin, radius, theme) {
    this.glass = window;
    this.send(`glass ${window} ${margin} ${radius} ${theme}`);
  }

  glassOff() {
    if (!this.glass) return;
    this.glass = null;
    this.send('glass off');
    this.rest();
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
    const helper = new LineProcess(this.exe, { detached: true });
    this.helper = helper;
    helper.on('ready', () => { for (const line of this.waiting.splice(0)) helper.send(line); });
    helper.on('message', (message) => { if (this.helper === helper) this.take(message); });
    helper.on('gone', () => {
      if (this.helper !== helper) return;
      log('desktop helper ended by itself');
      this.helper = null;
      this.waiting = [];
      this.onTop.clear();
      this.setFocused(false);
      if (this.glass) this.emit('glass', false);
      this.glass = null;
    });
    helper.start();
  }

  take({ focus, top, on, denied, glass, awake }) {
    if (focus && this.askedAt) { log('focus on in', log.took(this.askedAt)); this.askedAt = 0; }
    if (focus === '') this.setFocused(false);
    if (awake === false) this.setAwake(false);
    if (top) {
      if (!on) this.onTop.delete(top);
      if (denied) this.emit('denied');
    }
    if (glass !== undefined && this.glass) {
      this.emit('glass', glass === this.glass);
      if (!glass) this.glass = null;
    }
    this.rest();
  }

  rest() { if (!this.focused && !this.onTop.size && !this.glass && !this.awake) this.stop(); }

  stop() {
    this.helper?.stop();
    this.helper = null;
  }
}

module.exports = { DesktopTools };
