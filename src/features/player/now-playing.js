// SPDX-License-Identifier: AGPL-3.0-or-later
// What is playing, from what Windows says of it: when a new song starts, where it is now, and when it has been silent long enough to go.
const { EventEmitter } = require('events');

const QUIET_MS = 60000;

class NowPlaying extends EventEmitter {
  constructor() {
    super();
    this.clear();
  }

  clear() {
    clearTimeout(this.quiet);
    this.media = null;
    this.toldAt = 0;
    this.song = '';
    this.here = false;
    this.first = true;
  }

  get playing() { return !!this.media?.playing; }

  take(media) {
    this.media = media;
    this.toldAt = Date.now();
    clearTimeout(this.quiet);
    if (this.playing || (this.first && media)) this.here = true;
    this.first = false;
    if (this.here && !this.playing) this.quiet = setTimeout(() => { this.here = false; this.emit('change'); }, QUIET_MS);
    this.emit('change');
    if (!this.playing) return;
    const song = JSON.stringify([media.exe, media.title, media.artist]);
    if (song === this.song) return;
    this.song = song;
    this.emit('song');
  }

  view() {
    if (!this.media) return { kind: 'nothing', title: 'Nothing is playing', detail: '', playing: false };
    const { app, title, artist, only, playing, at, length, previous, next, seek, volume } = this.media;
    if (only) return { kind: 'sound', title: app, detail: '', playing, volume };
    const since = playing ? (Date.now() - this.toldAt) / 1000 : 0;
    return { kind: 'song', title: title || app, detail: artist || (title ? app : ''), playing, at: Math.min(at + since, length), length, previous, next, seek, volume };
  }
}

module.exports = { NowPlaying };
