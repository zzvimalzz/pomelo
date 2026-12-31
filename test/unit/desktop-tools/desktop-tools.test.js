// SPDX-License-Identifier: AGPL-3.0-or-later
// What is on, and when the helper program runs, against a helper that only writes down what it is told.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const helpers = [];
class LineProcess extends EventEmitter {
  constructor(exe, options) { super(); Object.assign(this, { exe, options, ready: false, lines: [], stopped: false }); helpers.push(this); }
  start() { this.started = true; }
  send(line) { this.lines.push(line); }
  stop() { this.stopped = true; }
  say(message) { if (message.ready) { this.ready = true; this.emit('ready', message); } else this.emit('message', message); }
}
const realLoad = Module._load;
Module._load = (request, ...rest) => (request === '#shared/node/line-process' ? { LineProcess } : realLoad(request, ...rest));
const { DesktopTools } = require('../../../src/features/desktop-tools');
Module._load = realLoad;

const kept = [], heard = [];
const lidRecord = path.join(dir('desktop-tools'), 'lid.txt');
const tools = new DesktopTools({ keepAwake: (on) => kept.push(on), lidRecord, exe: 'desktop.exe' });
for (const name of ['change', 'denied']) tools.on(name, () => heard.push(name));
tools.on('glass', ({ window, on }) => heard.push(`glass ${window} ${on}`));
tools.on('music-lost', () => heard.push('music-lost'));
for (const about of ['media', 'cover', 'loud', 'tag', 'full']) tools.on(about, (value) => heard.push(`${about} ${value}`));

tools.restoreLid();
expect('with nothing to put back, no helper is started', helpers.length === 0);
fs.writeFileSync(lidRecord, '');
tools.restoreLid();
helpers[0].say({ ready: true });
expect('a lid setting that was left behind starts the helper, which gets the record, and ends it again', helpers.length === 1 && helpers[0].options.args.join() === lidRecord && helpers[0].stopped && !tools.helper);
helpers.length = 0;

tools.setAwake(true);
tools.setAwake(true);
helpers[0].say({ ready: true });
expect('Awake is switched on once, and the helper shows its tag', helpers.length === 1 && helpers[0].lines.join() === 'awake on' && kept.join() === 'true' && tools.awake);
tools.focusOff();
expect('Focus that is not on is not switched off', helpers[0].lines.length === 1);
helpers[0].say({ awake: false });
expect('a click on the tag ends it, and the helper with it', kept.join() === 'true,false' && !tools.awake && helpers[0].stopped && !tools.helper);
helpers.length = 0;

tools.focusOn('10.20', 'dark');
const [first] = helpers;
expect('Focus starts the helper, on its own so that it can tidy up after Pomelo, and is on at once', first.started && first.options.detached === true && tools.focused && first.lines.length === 0);
first.say({ ready: true });
expect('what was asked is sent when the helper is ready', first.lines.join() === 'focus 10.20 dark');
first.say({ focus: '10.20' });
tools.setOnTop('30.40', true);
first.say({ top: '30.40', on: true, denied: false });
tools.focusOff();
first.say({ focus: '' });
expect('with Focus off it goes on running for a window that is on top', first.lines.at(-1) === 'focus off' && !first.stopped && !tools.focused);
tools.setOnTop('30.40', false);
expect('it is not stopped before it has answered', !first.stopped);
first.say({ top: '30.40', on: false, denied: false });
expect('and ends when nothing needs it', first.stopped && !tools.helper);

heard.length = 0;
tools.setOnTop('50.60', true);
const second = helpers[1];
second.say({ ready: true });
second.say({ top: '50.60', on: false, denied: true });
expect('a window that cannot be changed is said once, and the helper ends', heard.join() === 'denied' && second.stopped);

tools.focusOn('10.20', 'light');
const third = helpers[2];
third.say({ ready: true });
heard.length = 0;
third.emit('gone', true);
expect('a helper that ends by itself takes Focus with it', !tools.focused && heard.join() === 'change' && !tools.helper);
tools.focusOn('10.20', 'light');
expect('and the next use starts another', helpers.length === 4 && helpers[3].started);
third.say({ focus: '' });
third.emit('gone', true);
expect('which the old one cannot switch off', tools.focused && tools.helper === helpers[3]);

const fourth = helpers[3];
fourth.say({ ready: true });
tools.focusOff();
fourth.say({ focus: '' });
heard.length = 0;
const inside = [16, 16, 16, 16];
tools.glassOff('70.80');
tools.glassOn('70.80', inside, 22, 'dark');
const fifth = helpers[4];
fifth.say({ ready: true });
expect('glass starts the helper too', fourth.stopped && helpers.length === 5 && fifth.lines.join() === 'glass 70.80 16 16 16 16 22 dark' && heard.length === 0);
fifth.say({ glass: '70.80', on: true });
expect('and is said to be there only once it is drawn', heard.join() === 'glass 70.80 true' && !fifth.stopped);
tools.glassOn('71.80', inside, 42, 'dark', 'left');
tools.glassOff('70.80');
expect('two windows can have one each', fifth.lines.slice(-2).join() === 'glass 71.80 16 16 16 16 42 dark left,glass 70.80 off' && !fifth.stopped);
tools.glassOff('71.80');
expect('without any the helper ends', fifth.lines.at(-1) === 'glass 71.80 off' && fifth.stopped);
heard.length = 0;
tools.glassOn('70.80', inside, 22, 'light');
helpers[5].say({ ready: true });
helpers[5].say({ glass: '70.80', on: false });
expect('Windows without transparency has none, and the helper is not kept', heard.join() === 'glass 70.80 false' && helpers[5].stopped);
heard.length = 0;
tools.glassOn('70.80', inside, 22, 'light');
helpers[6].emit('gone', true);
expect('a helper that ends by itself takes the glass with it', heard.join() === 'glass 70.80 false' && tools.glass.size === 0);
tools.layOnDesktop('70.80', true);
const last = helpers.at(-1);
last.say({ ready: true });
expect('a window is laid on the desktop by the helper', helpers.length === 8 && last.lines.join() === 'desktop 70.80 on' && !last.stopped);
last.say({ desktop: '70.80' });
expect('which ends once that is done', last.stopped && !tools.helper);

const picked = [];
tools.pickColour().then((colour) => picked.push(colour));
const picker = helpers.at(-1);
picker.say({ ready: true });
picker.say({ loupe: 'open' });
expect('the loupe starts the helper, which stays while a colour is looked for', helpers.length === 9 && picker.lines.join() === 'loupe' && !picker.stopped);
picker.say({ loupe: '#2f7fd6' });
expect('and ends with the click', picker.stopped && !tools.helper);
tools.pickColour().then((colour) => picked.push(colour));
helpers.at(-1).say({ ready: true });
helpers.at(-1).say({ loupe: '' });
tools.pickColour().then((colour) => picked.push(colour));
helpers.at(-1).emit('gone', true);

heard.length = 0;
tools.tellMusic('play');
expect('without Music no key is sent, and nothing is started for one', helpers.length === 11);
tools.setMusic(true);
tools.setMusic(true);
const listener = helpers.at(-1);
listener.say({ ready: true });
tools.tellMusic('volume', 40);
expect('Music starts it once, and passes on what is pressed', helpers.length === 12 && listener.lines.join() === 'media on,media volume 40');
listener.say({ media: [] });
listener.say({ loud: 0.5 });
listener.say({ tag: 'over' });
listener.say({ full: [[960, 540]] });
expect('what it says is passed on, also that nothing plays', heard.join() === 'media ,loud 0.5,tag over,full 960,540' && !listener.stopped);
heard.length = 0;
listener.emit('gone', true);
expect('a helper that ends by itself is said once', heard.join() === 'music-lost' && !tools.music);
tools.setMusic(true);
helpers.at(-1).say({ ready: true });
tools.setMusic(false);
helpers.at(-1).say({ loud: 0.5 });
expect('off, it ends and no more is passed on', helpers.at(-1).lines.join() === 'media on,media off' && helpers.at(-1).stopped && heard.join() === 'music-lost');

const count = helpers.length;
tools.glassOn('70.80', inside, 22, 'dark');
tools.glassOff('70.80');
tools.focusOn('10.20', 'dark');
const [early, late] = helpers.slice(count);
early.say({ ready: true });
late.say({ ready: true });
expect('a helper that was stopped before it was ready takes nothing from the next one, and leaves it nothing', early.stopped && early.lines.length === 0 && late.lines.join() === 'focus 10.20 dark' && !late.stopped, JSON.stringify([early.lines, late.lines]));
tools.setAwake(true);
late.emit('gone', true);
expect('Awake outlives a helper that ends by itself', tools.awake && !tools.focused && !tools.helper);
tools.focusOn('10.20', 'dark');
helpers.at(-1).say({ ready: true });
expect('and the next helper hears of it first', helpers.at(-1).lines.join() === 'awake on,focus 10.20 dark');
tools.setAwake(false);
tools.focusOff();
helpers.at(-1).say({ focus: '' });

setImmediate(() => {
  expect('the colour is given back, and none when it was cancelled or the helper ended', picked.join() === '#2f7fd6,,');
  finish();
});
