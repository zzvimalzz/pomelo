// SPDX-License-Identifier: AGPL-3.0-or-later
// What is playing, from what Windows says of it: which of the players is shown, when a new song starts, where it is now, and when it has been silent long enough to go.
const { EventEmitter } = require('events');

const QUIET_MS = 60000;

const songOf = ({ exe, title, artist }) => JSON.stringify([exe, title, artist]);

class NowPlaying extends EventEmitter {
  constructor() {
    super();
    this.clear();
  }

  clear() {
    clearTimeout(this.quiet);
    this.players = [];
    this.shown = null;
    this.stays = false;
    this.toldAt = 0;
    this.songs = new Map();
    this.here = false;
    this.first = true;
  }

  get playing() { return this.players.some((player) => player.playing); }

  take(players) {
    const before = this.players, playing = players.filter((player) => player.playing);
    const started = playing.filter((player) => !before.find(({ id }) => id === player.id)?.playing);
    const fresh = playing.filter((player) => songOf(player) !== this.songs.get(player.id));
    this.players = players;
    this.toldAt = Date.now();
    this.songs = new Map(players.map((player) => [player.id, player.playing ? songOf(player) : this.songs.get(player.id)]));
    this.shown = players.find(({ id }) => id === this.shown?.id) ?? null;
    if (!this.stays) this.shown = fresh.at(-1) ?? started.at(-1) ?? this.shown;
    this.settle();
    clearTimeout(this.quiet);
    if (this.playing || (this.first && players.length)) this.here = true;
    this.first = false;
    if (this.here && !this.playing) this.quiet = setTimeout(() => { this.here = false; this.emit('change'); }, QUIET_MS);
    this.emit('change');
    if (fresh.includes(this.shown)) this.emit('song');
  }

  settle() { if (!this.shown || (!this.stays && !this.shown.playing)) this.shown = this.players.find((player) => player.playing) ?? this.shown ?? this.players[0] ?? null; }

  stay(on) {
    if (on === this.stays) return;
    this.stays = on;
    if (on) return;
    this.settle();
    this.emit('change');
  }

  pick(id) {
    const player = this.players.find((one) => one.id === id);
    if (!player || player === this.shown) return;
    this.shown = player;
    this.emit('change');
  }

  hear(id) { if (!this.stays) this.pick(id); }

  view() {
    const players = this.players.map(({ id, app, title, playing }) => ({ id, name: title || app, playing }));
    if (!this.shown) return { kind: 'nothing', title: 'Nothing is playing', detail: '', playing: false, players };
    const { id, app, title, artist, only, playing, at, length, previous, next, seek, shuffle, repeat, volume, muted } = this.shown;
    if (only) return { kind: 'sound', id, title: app, detail: '', playing, volume, muted, players };
    const since = playing ? (Date.now() - this.toldAt) / 1000 : 0;
    return { kind: 'song', id, title: title || app, detail: artist || (title ? app : ''), playing, at: Math.min(at + since, length), length, previous, next, seek, shuffle, repeat, volume, muted, players };
  }
}

module.exports = { NowPlaying };
