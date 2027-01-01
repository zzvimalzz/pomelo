// SPDX-License-Identifier: AGPL-3.0-or-later
// The gesture state machine against a fake input helper: which key shows which wheel, also when the user swaps them, the other key turning it, its own key turning the page, and what each ending does.
// Also the helper's client: it asks the native helper for those keys once it says it is ready.
//   node test/unit/gesture/trigger.test.js
const { EventEmitter } = require('events');
const { Trigger } = require('../../../src/features/gesture/trigger');
const log = require('../../../src/shared/node/log');
const { InputHelper } = require('../../../src/features/gesture/input-helper');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const tick = () => new Promise((resolve) => setImmediate(resolve));

(async () => {
  let selection = { files: ['C:\\a.pdf'], explorer: true };
  let release = null;                                       // when set, the selection is not known until release() is called
  const helper = new EventEmitter();
  helper.down = () => {};
  helper.files = () => (release ? new Promise((resolve) => { release = () => resolve(selection); }) : Promise.resolve(selection));
  let own = [];
  let toolsKey = 'shift';
  const trigger = new Trigger(helper, () => toolsKey, () => own);
  const events = [];
  trigger.on('open', (files, { wheel }) => events.push(`open ${wheel} ${files.join()}`));
  trigger.on('desktop', ({ window }) => events.push(`desktop ${window}`));
  for (const name of ['switch', 'page', 'release', 'cancel', 'unsupported', 'key']) trigger.on(name, (arg) => events.push(arg ? `${name} ${arg}` : name));
  trigger.start();
  const send = async (...ev) => { helper.emit('input', ev); await tick(); };
  const seen = () => { const list = events.splice(0).join(' ; '); return list; };
  const drag = async () => { await send('md', '500', '500'); await send('mm', '530', '530'); };

  console.log('the keys that show a wheel');
  const written = [];
  const client = new InputHelper();
  client.proc = { stdin: { write: (line) => written.push(line) } };
  client.onData('{"ready":true,"keys":true}\n');
  expect('a helper that says it takes keys is asked for Ctrl and Shift', written.join('') === 'keys ctrl shift\ntap off\n' && client.keysSupported);
  client.ready = false;
  client.onData('{"ready":true}\n');
  expect('an older helper that does not say so is still asked, and is known to report Ctrl only', written.length === 4 && !client.keysSupported);
  await drag(); await send('kd', 'ctrl');
  expect('Ctrl while dragging shows the conversion wheel', seen() === 'open convert C:\\a.pdf');
  await send('mu');
  expect('letting go folds it away', seen() === 'release' && trigger.state === 'idle');
  await drag(); await send('kd', 'shift');
  expect('Shift while dragging shows the Open wheel', seen() === 'open open C:\\a.pdf');
  await send('mu'); seen();
  await drag(); await send('kd', 'alt');
  expect('another key shows nothing', seen() === '' && trigger.state === 'dragging');
  await send('mu'); seen();
  await send('kd', 'shift');
  expect('Shift with no drag shows nothing', seen() === '');

  console.log('turning one wheel into the other');
  await drag(); await send('kd', 'ctrl'); seen();
  await send('kd', 'ctrl');
  expect('the key of the wheel already showing turns its page', seen() === 'page convert');
  await send('kd', 'shift');
  expect('the other key turns it', seen() === 'switch open');
  await send('kd', 'shift');
  expect('whose own key turns the page of that one', seen() === 'page open');
  await send('kd', 'ctrl');
  expect('and Ctrl turns it back', seen() === 'switch convert');
  await send('kd', 'esc');
  expect('Esc closes the wheel', seen() === 'cancel' && trigger.state === 'idle');
  await send('kd', 'shift');
  expect('and then no key does anything', seen() === '');
  await send('mu'); seen();

  console.log('the tools on Ctrl');
  toolsKey = 'ctrl';
  await drag(); await send('kd', 'ctrl');
  expect('Ctrl shows the tools on the very next drag', seen() === 'open open C:\\a.pdf');
  await send('kd', 'ctrl');
  expect('and turns their page', seen() === 'page open');
  await send('kd', 'shift');
  expect('Shift turns them into the formats', seen() === 'switch convert');
  await send('kd', 'shift');
  expect('and turns the page of those', seen() === 'page convert');
  await send('mu'); seen();
  await drag(); await send('kd', 'shift');
  expect('Shift opens the formats', seen() === 'open convert C:\\a.pdf');
  await send('mu'); seen();
  await drag();
  toolsKey = 'shift';
  await send('kd', 'shift');
  expect('the setting counts when the key is pressed, without a restart', seen() === 'open open C:\\a.pdf');
  await send('mu'); seen();

  console.log('before the selection is known');
  release = () => {};
  await drag(); await send('kd', 'ctrl'); await send('kd', 'shift'); await send('kd', 'shift');
  expect('nothing is shown yet, and no switch or page is announced', seen() === '');
  release();
  await tick();
  expect('the wheel of the last key is the one that opens', seen() === 'open open C:\\a.pdf');
  await send('mu'); seen();
  release = () => {};
  await drag(); await send('kd', 'shift');
  await send('mu'); seen();
  release();
  await tick();
  expect('let go before the selection is known: no wheel', seen() === '');
  release = () => {};
  await drag(); await send('kd', 'ctrl');
  const first = release;
  await send('mu'); seen();
  release = () => {};
  await drag(); await send('kd', 'ctrl');
  selection = { files: ['C:\\old.pdf'], explorer: true };
  first();
  await tick();
  expect('an earlier drag\'s late answer opens nothing on the drag after it', seen() === '');
  selection = { files: ['C:\\a.pdf'], explorer: true };
  release();
  await tick();
  expect('and the new drag\'s own answer opens its wheel', seen() === 'open convert C:\\a.pdf');
  await send('mu'); seen();
  release = null;

  console.log('a selection with nothing to show');
  selection = { files: [], explorer: true };
  await drag(); await send('kd', 'shift');
  expect('an Explorer item with no real file says so', seen() === 'unsupported');
  await send('kd', 'ctrl');
  expect('and no wheel turns', seen() === '');
  await send('mu'); seen();
  selection = { files: [], explorer: false };
  await drag(); await send('kd', 'shift');
  expect('a drag in another app stays silent', seen() === '' && trigger.state === 'dragging');
  await send('mu'); seen();

  console.log('files Pomelo itself drags');
  own = ['C:\\from\\stack.pdf', 'C:\\other.jpg'];
  await send('md', '500', '500'); await send('mm', '530', '530');
  helper.emit('input', ['kd', 'ctrl']);
  expect('the key opens the wheel for them at once, with no promise in between, because none settles during such a drag', seen() === 'open convert C:\\from\\stack.pdf,C:\\other.jpg');
  await send('kd', 'shift');
  expect('and the other key turns it', seen() === 'switch open');
  own = [];
  await send('mu'); seen();

  console.log('turned off');
  selection = { files: ['C:\\a.pdf'], explorer: true };
  trigger.setEnabled(false);
  await drag(); await send('kd', 'shift');
  expect('no key shows a wheel', seen() === '');

  console.log('the wheel without a file');
  const twice = async () => { helper.emit('wheel', { window: '1.2' }); await tick(); };
  await send('mu'); seen();
  await twice();
  expect('nothing while Pomelo is paused', seen() === '');
  trigger.setEnabled(true);
  await twice();
  expect('a key pressed twice asks for it, with the window in front', seen() === 'desktop 1.2');
  await send('held', 'ArrowUp');
  expect('a key the helper held back is passed on', seen() === 'key ArrowUp');
  await drag(); await twice();
  expect('nothing during a drag', seen() === '');
  await send('kd', 'ctrl');
  expect('which works as before', seen() === 'open convert C:\\a.pdf');
  await twice();
  expect('nothing over the wheel of a drag', seen() === '');
  await send('mu'); seen();
  let pressedAt = null;
  trigger.once('press', (point) => { pressedAt = point; });
  await send('md', '40', '50'); await send('mu');
  expect('a click is passed on with its place, so that one elsewhere can close it', pressedAt?.x === 40 && pressedAt?.y === 50);
  written.length = 0;
  client.ready = true;
  const passed = [];
  client.on('wheel', (window) => passed.push(window));
  client.onData('{"wheel":{"window":"7.8","exe":"","app":"Notes","top":false}}\n');
  client.setTap('shift');
  client.holdKeys(true);
  client.holdKeys(false);
  expect('the client passes the question on and says which key, and when the wheel holds its keys', passed[0]?.window === '7.8' && written.join('') === 'tap shift\ngrab wheel\ngrab off\n', written.join(''));
  written.length = 0;
  client.onData('{"ready":true,"keys":true}\n');
  expect('a helper that starts again is told the key again', written.join('') === 'keys ctrl shift\ntap shift\n', written.join(''));

  console.log('the debug log');
  trigger.setEnabled(true);
  const lines = [];
  log.forwardTo((line) => lines.push(line));
  for (let i = 0; i < 3; i++) { await send('md', '500', '500'); await send('mm', '502', '501'); await send('mu'); }
  expect('clicks are not written to it', lines.length === 0, lines.join(' | '));
  await drag(); await send('mu');
  log.forwardTo(null);
  expect('a drag is, from its start to its end', /^drag started/.test(lines[0]) && lines.at(-1) === 'mouse up, state=dragging', lines.join(' | '));

  finish();
})().catch((e) => { console.error(e); finish(2); });
