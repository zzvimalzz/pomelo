// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel without a file: what it offers for the window in front, and what a click on it does.
const path = require('path');
const { app, nativeImage, nativeTheme, powerSaveBlocker } = require('electron');
const { middleEllipsis } = require('#shared/core/text');
const { DesktopTools } = require('../features/desktop-tools');

function createKeepAwake() {
  let id = null;
  return (on) => {
    if (on) id = powerSaveBlocker.start('prevent-display-sleep'); else powerSaveBlocker.stop(id);
  };
}

function createDesktopWheel({ getWheel, getStack, getPlayer, holdKeys, fruit, notify, onChange, log }) {
  const tools = new DesktopTools({ keepAwake: createKeepAwake(), lidRecord: path.join(app.getPath('appData'), 'Pomelo', 'lid.txt') });
  tools.restoreLid();
  let front = {};
  tools.on('change', onChange);
  tools.on('denied', () => notify({ title: "Can't change this window", detail: 'It runs as administrator.' }));

  const RUN = {
    focus: () => { if (tools.focused) tools.focusOff(); else tools.focusOn(front.window, nativeTheme.shouldUseDarkColors ? 'dark' : 'light'); },
    top: () => { front.top = !front.top; tools.setOnTop(front.window, front.top); },
    stack: () => getStack().toggle(),
    music: () => getPlayer().toggle(),
    awake: () => tools.setAwake(!tools.awake),
  };

  const targets = () => [
    { id: 'focus', label: 'Focus', icon: 'focus', on: tools.focused, disabled: !front.window },
    { id: 'top', label: 'On top', icon: 'top', on: !!front.top, disabled: !front.window },
    { id: 'stack', label: 'Stack', icon: 'stack', on: getStack().isShown(), disabled: false },
    { id: 'music', label: 'Music', icon: 'music', on: getPlayer().isOn(), disabled: false },
    { id: 'awake', label: 'Awake', icon: 'awake', on: tools.awake, disabled: false },
  ];

  function onPick(id) {
    if (targets().some((t) => t.id === id && !t.disabled)) RUN[id]();
    return targets();
  }

  async function pictureOf(exe) {
    const picture = exe && await app.getFileIcon(exe, { size: 'large' }).catch(() => null);
    return (picture || nativeImage.createFromPath(fruit).resize({ width: 80 })).toDataURL();
  }

  async function onOpen(window) {
    const wheel = getWheel();
    if (wheel.desktop) { wheel.hide(); return; }
    const startedAt = Date.now();
    front = window;
    // Windows can take 200 ms for the first icon of a program, so the wheel does not wait for it.
    const picture = pictureOf(window.exe);
    const shown = await wheel.openDesktop({ name: window.window ? middleEllipsis(window.app, 15) : 'Pomelo' }, targets(), { onPick, onEnd: () => holdKeys(false) });
    if (!shown) return;
    holdKeys(true);
    log('wheel shown in', log.took(startedAt));
    const href = await picture;
    if (front === window) wheel.setPicture(href);
  }

  return { tools, onOpen };
}

module.exports = { createDesktopWheel };
