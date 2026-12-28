// SPDX-License-Identifier: AGPL-3.0-or-later
// What is on, and when the helper program runs, against a helper that only writes down what it is told.
const { EventEmitter } = require('events');
const Module = require('module');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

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
const tools = new DesktopTools({ keepAwake: (on) => kept.push(on), exe: 'desktop.exe' });
for (const name of ['change', 'denied']) tools.on(name, () => heard.push(name));
tools.on('glass', (on) => heard.push(`glass ${on}`));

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
tools.glassOff();
tools.glassOn('70.80', 16, 22, 'dark');
const fifth = helpers[4];
fifth.say({ ready: true });
expect('glass starts the helper too', fourth.stopped && helpers.length === 5 && fifth.lines.join() === 'glass 70.80 16 22 dark' && heard.length === 0);
fifth.say({ glass: '70.80' });
expect('and is said to be there only once it is drawn', heard.join() === 'glass true' && !fifth.stopped);
tools.glassOff();
expect('without it the helper ends', fifth.lines.at(-1) === 'glass off' && fifth.stopped);
heard.length = 0;
tools.glassOn('70.80', 16, 22, 'light');
helpers[5].say({ ready: true });
helpers[5].say({ glass: '' });
expect('Windows without transparency has none, and the helper is not kept', heard.join() === 'glass false' && helpers[5].stopped);
heard.length = 0;
tools.glassOn('70.80', 16, 22, 'light');
helpers[6].emit('gone', true);
expect('a helper that ends by itself takes the glass with it', heard.join() === 'glass false' && !tools.glass);
finish();
