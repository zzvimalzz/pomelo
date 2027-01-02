// SPDX-License-Identifier: AGPL-3.0-or-later
// The player: what plays in any program, at the edge of the screen.
const { NowPlaying } = require('./now-playing');
const { PlayerWindow } = require('./player.window');
const { registerPlayerIpc, registerCarryIpc } = require('./player.ipc');

function createPlayer({ openWindow, getSettings, getSaved, save, glass, media, isFocused, fruit }) {
  const playing = new NowPlaying();
  const player = new PlayerWindow({ playing, openWindow, getSettings, getSaved, save, glass, tell: media.tell, isFocused, fruit, onPutAway: () => set(false, false) });
  playing.on('change', () => player.changed());
  playing.on('song', () => player.announce());
  registerPlayerIpc(player);
  registerCarryIpc(player.carry);

  function set(on, greets) {
    save({ shown: on });
    playing.clear();
    if (on) player.start(greets); else player.stop();
    media.on(on);
  }

  if (getSaved().shown) set(true, false);
  return {
    toggle: () => set(!player.on, true),
    isOn: () => player.on,
    draw: () => player.draw(),
    recolour: () => player.recolour(),
    lost: () => { playing.clear(); player.stop(); },
    setGlass: (glassNow) => player.setGlass(glassNow),
    onTag: (what) => player.onTag(what),
    setSlot: (point) => player.setSlot(point),
    pressedAt: (point) => player.pressedAt(point),
    setFull: (filled) => player.setFull(filled),
    setLoud: (loud) => player.setLoud(loud),
    setCover: (cover) => player.setCover(cover),
    setMedia: (players) => playing.take(players),
  };
}

module.exports = { createPlayer };
