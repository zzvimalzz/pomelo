// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel without a file, against a fake wheel, a fake helper and a fake Electron: what it offers and what a click does.
const { EventEmitter } = require('events');
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const blockers = [];
let finishSlow;
const slow = new Promise((done) => { finishSlow = done; });
const image = (name) => ({ resize: () => image(name), toDataURL: () => name });
const fakeElectron = {
  nativeTheme: { shouldUseDarkColors: true },
  powerSaveBlocker: { start: (kind) => { blockers.push(kind); return 7; }, stop: (id) => blockers.push(id) },
  app: { getPath: () => 'C:\\nowhere', getFileIcon: async (exe) => { if (exe.endsWith('slow.exe')) { await slow; return image('slow'); } if (!exe.endsWith('notes.exe')) throw new Error('no picture'); return image('notes'); } },
  nativeImage: { createFromPath: image },
};
const lines = [];
class LineProcess extends EventEmitter {
  start() { this.ready = true; }
  send(line) { lines.push(line); }
  stop() {}
}
const realLoad = Module._load;
Module._load = (request, ...rest) => ({ electron: fakeElectron, '#shared/node/line-process': { LineProcess } })[request] ?? realLoad(request, ...rest);
const { createDesktopWheel } = require('../../../src/app/desktop-wheel');
Module._load = realLoad;

(async () => {
  let shown = null, taken = false;
  const wheel = {
    desktop: null,
    async openDesktop(info, targets, calls) { if (taken) return false; shown = { info, targets }; wheel.desktop = calls; return true; },
    setPicture(picture) { shown.picture = picture; },
    hide() { const { desktop } = wheel; wheel.desktop = null; desktop?.onEnd(); },
  };
  const held = [], notes = [], logged = [];
  const log = Object.assign((...words) => logged.push(words.join(' ')), { took: () => '1 ms' });
  let changes = 0;
  const stack = { shown: false, isShown: () => stack.shown, toggle: () => { stack.shown = !stack.shown; } };
  const player = { on: false, isOn: () => player.on, toggle: () => { player.on = !player.on; } };
  const { tools, onOpen } = createDesktopWheel({ getWheel: () => wheel, getStack: () => stack, getPlayer: () => player, holdKeys: (on) => held.push(on), fruit: 'fruit', notify: (m) => notes.push(m.title), onChange: () => { changes++; }, log });
  const notepad = { window: '10.20', exe: 'C:\\notes.exe', app: 'A program with a very long name', top: false };
  const states = (targets) => targets.map((t) => `${t.label}${t.on ? ' on' : ''}${t.disabled ? ' pale' : ''}`).join();

  await onOpen(notepad);
  expect('over a window: its picture, its shortened name and the five tools', shown.picture === 'notes' && shown.info.name.length <= 15 && states(shown.targets) === 'Focus,On top,Stack,Music,Awake', JSON.stringify(shown));
  expect('the wheel holds its keys while it is up', held.join() === 'true');
  await onOpen(notepad);
  expect('the same key twice again closes it and lets go of them', wheel.desktop === null && held.join() === 'true,false');

  await onOpen(notepad);
  expect('Focus: the segment is on at once, and the helper is asked in the colours of the theme', states(wheel.desktop.onPick('focus')) === 'Focus on,On top,Stack,Music,Awake' && lines.at(-1) === 'focus 10.20 dark' && changes === 1, lines.join());
  wheel.hide();
  await onOpen(notepad);
  expect('the next wheel shows it on, and a click ends it', states(shown.targets).startsWith('Focus on') && states(wheel.desktop.onPick('focus')).startsWith('Focus,') && lines.at(-1) === 'focus off');
  expect('On top and Awake too', states(wheel.desktop.onPick('top')) === 'Focus,On top on,Stack,Music,Awake' && lines.at(-1) === 'top 10.20 on' && states(wheel.desktop.onPick('awake')) === 'Focus,On top on,Stack,Music,Awake on' && blockers.join() === 'prevent-display-sleep');
  wheel.hide();
  await onOpen({ ...notepad, top: true });
  expect('a window that is on top is shown so, and can be let go', states(wheel.desktop.onPick('top')) === 'Focus,On top,Stack,Music,Awake on' && lines.at(-1) === 'top 10.20 off');
  wheel.desktop.onPick('awake');
  expect('Awake off', blockers.join() === 'prevent-display-sleep,7' && !tools.awake);
  expect('Stack shows the stack, and puts it away', states(wheel.desktop.onPick('stack')) === 'Focus,On top,Stack on,Music,Awake' && stack.shown && states(wheel.desktop.onPick('stack')) === 'Focus,On top,Stack,Music,Awake' && !stack.shown);
  expect('Music too', states(wheel.desktop.onPick('music')) === 'Focus,On top,Stack,Music on,Awake' && player.on && states(wheel.desktop.onPick('music')) === 'Focus,On top,Stack,Music,Awake' && !player.on);
  const before = lines.length;
  wheel.desktop.onPick('nonsense');
  expect('a tool that does not exist does nothing', lines.length === before);
  wheel.hide();

  await onOpen({ window: '', exe: '', app: '', top: false });
  expect('over the desktop: the fruit, Pomelo, and only Stack, Music and Awake can be chosen', shown.picture === 'fruit' && shown.info.name === 'Pomelo' && states(shown.targets) === 'Focus pale,On top pale,Stack,Music,Awake');
  wheel.desktop.onPick('focus');
  expect('also when the page asks for another', lines.length === before);
  wheel.hide();
  await onOpen({ ...notepad, exe: 'C:\\other.exe' });
  expect('a program without a picture gets the fruit', shown.picture === 'fruit');
  wheel.hide();

  const late = onOpen({ ...notepad, exe: 'C:\\slow.exe' });
  await new Promise(setImmediate);
  wheel.hide();
  await onOpen(notepad);
  finishSlow();
  await late;
  expect('a picture that arrives late is not put on the wheel of another window', shown.picture === 'notes');
  wheel.hide();

  held.length = 0;
  taken = true;
  await onOpen(notepad);
  expect('no keys are held when the wheel is busy with files', held.length === 0);
  tools.emit('denied');
  expect('a window of an administrator is explained', notes.join() === "Can't change this window");
  expect('the log names no program and no window', logged.length > 0 && !logged.some((l) => /notes|program|10\.20/.test(l)), logged.join(' | '));
  finish();
})().catch((e) => { console.error(e); finish(2); });
