// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel without a file: what it offers for the window in front, and what a click on it does.
const path = require('path');
const { app, clipboard, nativeImage, nativeTheme, powerSaveBlocker, shell } = require('electron');
const { keepRecentColour } = require('#shared/core/colours');
const { middleEllipsis } = require('#shared/core/text');
const { DesktopTools, takeSnip } = require('../features/desktop-tools');

const DESKTOP_TOOLS = [
  { id: 'focus', label: 'Focus', icon: 'focus' },
  { id: 'top', label: 'On top', icon: 'top' },
  { id: 'snip', label: 'Snip', icon: 'snip' },
  { id: 'colour', label: 'Colour', icon: 'colour' },
  { id: 'stack', label: 'Stack', icon: 'stack' },
  { id: 'music', label: 'Music', icon: 'music' },
  { id: 'awake', label: 'Awake', icon: 'awake' },
];

function createKeepAwake() {
  let id = null;
  return (on) => {
    if (on) id = powerSaveBlocker.start('prevent-display-sleep'); else powerSaveBlocker.stop(id);
  };
}

async function pictureOnClipboard() {
  const item = (await clipboard.read()).find(({ types }) => types.includes('image/png'));
  return item && Buffer.from(await (await item.getType('image/png')).arrayBuffer());
}

function createDesktopWheel({ getWheel, getStack, getPlayer, holdKeys, lookAtClipboard, getSettings, setSettings, fruit, notify, onChange, log }) {
  const tools = new DesktopTools({ keepAwake: createKeepAwake(), lidRecord: path.join(app.getPath('appData'), 'Pomelo', 'lid.txt') });
  tools.restoreLid();
  let front = {};
  tools.on('change', onChange);
  tools.on('denied', () => notify({ title: "Can't change this window", detail: 'It runs as administrator.' }));

  const openSnipping = () => shell.openExternal('ms-screenclip:').catch((e) => { notify({ title: "Snipping Tool didn't open" }); throw e; });

  async function snip() {
    await getWheel().fold();
    const taken = await takeSnip({ open: openSnipping, look: lookAtClipboard, readPicture: pictureOnClipboard });
    if (!taken) return;
    await getStack().addPicture(taken.picture, 'Snip');
    log('snip on the stack in', log.took(taken.at));
  }

  async function copyColour() {
    await getWheel().fold();
    const colour = await tools.pickColour();
    if (!colour) return;
    await clipboard.writeText(colour.toUpperCase());
    keepRecentColour({ getSettings, setSettings }, colour);
    notify({ title: colour.toUpperCase(), detail: 'Copied', colour });
  }

  const RUN = {
    focus: () => { if (tools.focused) tools.focusOff(); else tools.focusOn(front.window, nativeTheme.shouldUseDarkColors ? 'dark' : 'light'); },
    top: () => { front.top = !front.top; tools.setOnTop(front.window, front.top); },
    snip: () => { snip().catch((e) => log('snip failed:', e.message)); },
    colour: () => { copyColour().catch((e) => log('colour not copied:', e.message)); },
    stack: () => getStack().toggle(),
    music: () => getPlayer().toggle(),
    awake: () => tools.setAwake(!tools.awake),
  };

  function targets() {
    const on = { focus: tools.focused, top: front.top, stack: getStack().isShown(), music: getPlayer().isOn(), awake: tools.awake };
    return DESKTOP_TOOLS.map((tool) => ({ ...tool, on: !!on[tool.id], disabled: ['focus', 'top'].includes(tool.id) && !front.window }));
  }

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

module.exports = { createDesktopWheel, DESKTOP_TOOLS };
