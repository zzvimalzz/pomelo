// SPDX-License-Identifier: AGPL-3.0-or-later
// A helper program that is spoken to in lines over its stdin and stdout: started, listened to and stopped.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const log = require('./log');

const LONGEST = 2 * 1024 * 1024;

// Emits 'ready' (the JSON line with ready: true), 'message' (any other JSON line), 'line' (the rest, split into words) and 'gone' (started:
// false when the program could not be started at all).
class LineProcess extends EventEmitter {
  constructor(exe) {
    super();
    this.exe = exe;
    this.name = exe.split(/[\\/]/).pop().replace(/\.exe$/, '');
    this.proc = null;
    this.ready = false;
    this.buf = '';
  }

  start() {
    this.buf = '';
    const proc = spawn(this.exe, [], { windowsHide: true });
    this.proc = proc;
    const gone = (started) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.ready = false;
      this.emit('gone', started);
    };
    proc.on('error', (e) => { log(`${this.name} could not start:`, e.message, '(run npm run build:helper)'); gone(false); });
    proc.on('exit', () => gone(true));
    proc.stdin.on('error', () => {});
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => this.onData(d));
    proc.stderr.on('data', (d) => console.warn(`[${this.name}]`, String(d).trim().slice(0, 300)));
  }

  onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (line) this.read(line);
    }
    if (this.buf.length > LONGEST) { log(this.name, 'sent a line that is too long'); this.buf = ''; }
  }

  read(line) {
    if (line[0] !== '{') { this.emit('line', line.split(' ')); return; }
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.ready) { this.ready = true; this.emit('ready', message); } else this.emit('message', message);
  }

  send(line) { if (this.ready) this.proc.stdin.write(`${line}\n`); }

  // Every helper ends when its stdin closes.
  stop() { this.proc?.stdin.end(); }
}

module.exports = { LineProcess };
