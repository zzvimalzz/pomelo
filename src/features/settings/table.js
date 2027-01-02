// SPDX-License-Identifier: AGPL-3.0-or-later
// Every setting: its default, what it may hold, and whether the Settings page may change it (or what the page may set it to).
const yesOrNo = (value) => typeof value === 'boolean';
const text = (value) => typeof value === 'string';
const number = (value) => Number.isFinite(value);
const list = (value) => Array.isArray(value);
const record = (value) => !!value && typeof value === 'object' && !list(value);
const oneOf = (...values) => (value) => values.includes(value);
const ID = /^[a-z0-9]{1,12}$/;
const ids = (value) => list(value) && value.length <= 40 && [...value].every((id) => typeof id === 'string' && ID.test(id));
const wheel = (value) => record(value) && Object.keys(value).sort().join() === 'off,on' && ids(value.on) && ids(value.off) && new Set([...value.on, ...value.off]).size === value.on.length + value.off.length;
const wheels = (value) => record(value) && Object.keys(value).length <= 80 && Object.entries(value).every(([key, one]) => ID.test(key) && wheel(one));
const PLAYER_KEYS = ['shuffle', 'previous', 'play', 'next', 'repeat', 'mute', 'times'];
const playerKeys = (value) => list(value) && value.includes('play') && new Set(value).size === value.length && [...value].every((key) => PLAYER_KEYS.includes(key));
const level = { value: 3, ok: oneOf(1, 2, 3, 4, 5), page: true };

const TABLE = {
  enabled: { value: true, ok: yesOrNo, page: true },
  outputDir: { value: '', ok: text, page: (value) => value === '' },
  openAtLogin: { value: true, ok: yesOrNo, page: true },
  theme: { value: 'system', ok: oneOf('system', 'light', 'dark'), page: true },
  wheels: { value: {}, ok: wheels, page: true },
  fileTools: { value: true, ok: yesOrNo, page: true },
  desktopWheel: { value: true, ok: yesOrNo, page: true },
  desktopKey: { value: 'both', ok: oneOf('both', 'ctrl', 'shift'), page: true },
  stackLook: { value: 'caption', ok: oneOf('caption', 'photo', 'badge', 'tray'), page: true },
  stackSize: { value: 'medium', ok: oneOf('small', 'medium', 'large'), page: true },
  playerKeys: { value: PLAYER_KEYS, ok: playerKeys, page: true },
  playerColour: { value: 'cover', ok: oneOf('cover', 'pomelo'), page: true },
  playerSongs: { value: true, ok: yesOrNo, page: true },
  stack: { value: { shown: false }, ok: record },
  player: { value: { shown: false }, ok: record },
  autoUpdate: { value: false, ok: yesOrNo, page: true },
  compressImageLevel: level,
  compressPdfLevel: level,
  compressAudioLevel: level,
  compressVideoLevel: level,
  lastUpdateCheck: { value: 0, ok: number },
  updateNotified: { value: '', ok: text },
  pdfView: { value: { window: null, dock: 'bottom' }, ok: record },
  pdfRecent: { value: [], ok: list },
  imageView: { value: { window: null, sections: ['light', 'colour'], panel: true }, ok: record },
  forensicsView: { value: { window: null }, ok: record },
  recentColours: { value: [], ok: list },
};

const DEFAULTS = Object.fromEntries(Object.entries(TABLE).map(([key, { value }]) => [key, value]));

function pageMaySet(key, value) {
  const { ok, page } = Object.hasOwn(TABLE, key) ? TABLE[key] : {};
  return page === true ? ok(value) : !!page?.(value);
}

module.exports = { TABLE, DEFAULTS, pageMaySet };
