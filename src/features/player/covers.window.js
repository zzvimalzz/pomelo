// SPDX-License-Identifier: AGPL-3.0-or-later
// The pictures of the players: the cover of the song, else the icon of the program, else Pomelo's fruit.
const { app, nativeImage } = require('electron');

const LARGE = 256;

class Covers {
  constructor(fruit) {
    this.fruit = fruit;
    this.known = new Map();
  }

  clear() { this.known.clear(); }

  keepOnly(players) { for (const id of this.known.keys()) if (!players.some((player) => player.id === id)) this.known.delete(id); }

  set(id, picture) {
    const whole = picture ? nativeImage.createFromBuffer(Buffer.from(picture, 'base64')) : null, { width, height } = whole?.getSize() ?? {};
    const small = Math.min(width, height) > LARGE ? whole.resize(width < height ? { width: LARGE, quality: 'best' } : { height: LARGE, quality: 'best' }) : whole;
    this.known.set(id, whole && !whole.isEmpty() ? small.toDataURL() : '');
  }

  of(player) { return this.known.get(player?.id); }

  async pictureOf(player) {
    const cover = this.of(player), icon = player?.exe ? await app.getFileIcon(player.exe, { size: 'large' }).catch(() => null) : null, logo = icon?.toDataURL();
    if (cover) return { kind: 'cover', src: cover, logo };
    return logo ? { kind: 'icon', src: logo, logo } : { kind: 'fruit', src: nativeImage.createFromPath(this.fruit).resize({ width: 160 }).toDataURL() };
  }
}

module.exports = { Covers };
