// SPDX-License-Identifier: AGPL-3.0-or-later
// Client for native/pomelo-input.cs: global input events plus "which files are being dragged?".
const log = require('#shared/node/log');
const { inApp } = require('#shared/node/paths');
const { LineProcess } = require('#shared/node/line-process');
const { KEY_WHEELS } = require('./trigger');

const ANSWER_MS = 3000;

class InputHelper extends LineProcess {
  constructor() {
    super(inApp('native', 'bin', 'pomelo-input.exe'));
    this.keysSupported = false;     // the helper took the trigger keys: an older helper ignores `keys` and reports Ctrl only
    this.nextId = 1;
    this.pending = new Map();
    this.stopped = false;
    this.tapKeys = 'off';
    this.on('ready', ({ keys }) => {
      this.keysSupported = !!keys;
      this.send(`keys ${Object.keys(KEY_WHEELS).join(' ')}`);
      this.send(`tap ${this.tapKeys}`);
    });
    this.on('line', (words) => this.emit('input', words));       // md/mm/mu/kd/held events
    this.on('message', (message) => { if (message.wheel) this.emit('wheel', message.wheel); else this.answer(message); });
    this.on('gone', (started) => {
      this.keysSupported = false;
      for (const done of this.pending.values()) done({});
      this.pending.clear();
      if (started && !this.stopped) setTimeout(() => { if (!this.stopped) this.start(); }, 2000);   // helper died: bring it back
    });
  }

  answer(message) {
    this.pending.get(message.id)?.(message);
    this.pending.delete(message.id);
  }

  ask(command) {
    if (!this.ready) return Promise.resolve({});
    return new Promise((resolve) => {
      const id = this.nextId++;
      const timer = setTimeout(() => { this.pending.delete(id); resolve({}); }, ANSWER_MS);
      this.pending.set(id, (answer) => { clearTimeout(timer); resolve(answer); });
      this.send(`${command} ${id}`);
    });
  }

  // Call at mouse-down: remembers which Explorer item is under (x, y), in physical screen pixels.
  down(x, y) { this.send(`down ${Math.round(x)} ${Math.round(y)}`); }

  setTap(keys) {
    this.tapKeys = keys;
    this.send(`tap ${keys}`);
  }

  holdKeys(on) { this.send(`grab ${on ? 'wheel' : 'off'}`); }

  // Call once a drag is under way. Resolves { files, explorer }: the selected files of the item's window, and
  // whether the drag started on an Explorer/desktop item at all (so we can say "can't convert that" for folders).
  async files() {
    const { files = [], why, explorer } = await this.ask('files');
    if (!files.length && why) log('no files:', why);
    return { files, explorer: !!explorer };
  }

  clipboard() { return this.ask('clip'); }

  stop() {
    this.stopped = true;
    const { proc } = this;
    super.stop();
    proc?.kill();
  }
}

module.exports = { InputHelper };
