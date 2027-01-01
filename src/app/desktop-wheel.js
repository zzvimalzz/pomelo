// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel without a file: what it offers for the window in front, and what a click on it does.
const path = require('path');
const { app, clipboard, nativeImage, nativeTheme, powerSaveBlocker, shell } = require('electron');
const { keepRecentColour } = require('#shared/core/colours');
const { middleEllipsis } = require('#shared/core/text');
const { DesktopTools, takeSnip } = require('../features/desktop-tools');
const { arrange, plain } = require('./wheels');

const DESKTOP_TOOLS = [
  { id: 'focus', label: 'Focus', icon: 'focus', needsWindow: true, isOn: ({ tools }) => tools.focused,
    run: ({ tools, front }) => { if (tools.focused) tools.focusOff(); else tools.focusOn(front.window, nativeTheme.shouldUseDarkColors ? 'dark' : 'light'); } },
  { id: 'top', label: 'On top', icon: 'top', needsWindow: true, isOn: ({ front }) => front.top, run: ({ tools, front }) => { front.top = !front.top; tools.setOnTop(front.window, front.top); } },
  { id: 'snip', label: 'Snip', icon: 'snip', run: ({ snip, log }) => { snip().catch((e) => log('snip failed:', e.message)); } },
  { id: 'colour', label: 'Colour', icon: 'colour', run: ({ copyColour, log }) => { copyColour().catch((e) => log('colour not copied:', e.message)); } },
  { id: 'stack', label: 'Stack', icon: 'stack', isOn: ({ getStack }) => getStack().isShown(), run: ({ getStack }) => getStack().toggle() },
  { id: 'music', label: 'Music', icon: 'music', isOn: ({ getPlayer }) => getPlayer().isOn(), run: ({ getPlayer }) => getPlayer().toggle() },
  { id: 'awake', label: 'Awake', icon: 'awake', isOn: ({ tools }) => tools.awake, run: ({ tools }) => tools.setAwake(!tools.awake) },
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
  const desk = { tools, front: {}, getStack, getPlayer, snip, copyColour, log };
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

  const targets = () => arrange(DESKTOP_TOOLS, getSettings().wheels.desktop).on.map((tool) => ({ ...plain(tool), on: !!tool.isOn?.(desk), disabled: !!tool.needsWindow && !desk.front.window }));

  function onPick(id) {
    if (targets().some((t) => t.id === id && !t.disabled)) DESKTOP_TOOLS.find((tool) => tool.id === id).run(desk);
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
    desk.front = window;
    // Windows can take 200 ms for the first icon of a program, so the wheel does not wait for it.
    const picture = pictureOf(window.exe);
    const shown = await wheel.openDesktop({ name: window.window ? middleEllipsis(window.app, 15) : 'Pomelo' }, targets(), { onPick, onEnd: () => holdKeys(false) });
    if (!shown) return;
    holdKeys(true);
    log('wheel shown in', log.took(startedAt));
    const href = await picture;
    if (desk.front === window) wheel.setPicture(href);
  }

  return { tools, onOpen };
}

module.exports = { createDesktopWheel, DESKTOP_TOOLS };
