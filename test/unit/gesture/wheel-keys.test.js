// SPDX-License-Identifier: AGPL-3.0-or-later
// Which presses count as a key pressed twice, and which keys are held back from other programs while the wheel without a file is up.
const path = require('path');
const { spawnSync } = require('child_process');
const { buildCSharp } = require('../../support/csharp');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const exe = buildCSharp('wheel-keys', [path.join(__dirname, '..', '..', 'support', 'wheel-keys.cs'), path.join(__dirname, '..', '..', '..', 'native', 'wheel-keys.cs')]);
const play = (...lines) => spawnSync(exe, { input: `${lines.join('\n')}\n`, encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/).filter((l) => l !== 'ok');
const twice = (...lines) => play(...lines).filter((l) => l === 'twice').length;
const TAP = (key, at, held = 60) => [`key ${key} down ${at}`, `key ${key} up ${at + held}`];

console.log('a key pressed twice');
expect('Ctrl twice, and Shift twice', twice('tap both', ...TAP('ctrl', 1000), ...TAP('ctrl', 1250)) === 1 && twice('tap both', ...TAP('shift', 1000), ...TAP('shift', 1250)) === 1);
expect('it is seen when the second press ends, not before', play('tap both', ...TAP('ctrl', 1000), ...TAP('ctrl', 1250)).join() === '-,-,-,twice');
expect('Ctrl then Shift is not twice', twice('tap both', ...TAP('ctrl', 1000), ...TAP('shift', 1250)) === 0);
expect('and the Shift of that counts as a first press', twice('tap both', ...TAP('ctrl', 1000), ...TAP('shift', 1250), ...TAP('shift', 1450)) === 1);
expect('four presses are twice, two times', twice('tap both', ...TAP('ctrl', 1000), ...TAP('ctrl', 1200), ...TAP('ctrl', 1400), ...TAP('ctrl', 1600)) === 2);
expect('three presses are twice, once', twice('tap both', ...TAP('ctrl', 1000), ...TAP('ctrl', 1200), ...TAP('ctrl', 1400)) === 1);
expect('another key in between: Ctrl + C, Ctrl + V opens nothing', twice('tap both', 'key ctrl down 1000', 'key other down 1050', 'key other up 1080', 'key ctrl up 1100', 'key ctrl down 1200', 'key other down 1230', 'key other up 1260', 'key ctrl up 1290') === 0);
expect('a click or the mouse wheel in between', twice('tap both', ...TAP('ctrl', 1000), 'break', ...TAP('ctrl', 1250)) === 0);
expect('too slow, or held too long', twice('tap both', ...TAP('ctrl', 1000), ...TAP('ctrl', 1401)) === 0 && twice('tap both', ...TAP('ctrl', 1000), ...TAP('ctrl', 1250, 301)) === 0);
expect('Ctrl and Shift held together', twice('tap both', 'key ctrl down 1000', 'key shift down 1020', 'key shift up 1080', 'key ctrl up 1100', 'key ctrl down 1200', 'key shift down 1220', 'key shift up 1260', 'key ctrl up 1280') === 0);
expect('the clock of Windows starts again after 49 days, in the middle of it', twice('tap both', ...TAP('ctrl', 2147483600, 20), ...TAP('ctrl', -2147483600)) === 1);
expect('only the key that was asked for', twice('tap ctrl', ...TAP('shift', 1000), ...TAP('shift', 1250)) === 0 && twice('tap shift', ...TAP('shift', 1000), ...TAP('shift', 1250)) === 1);
expect('and none when it is off', twice('tap off', ...TAP('ctrl', 1000), ...TAP('ctrl', 1250)) === 0);

console.log('the keys of the wheel');
const UP = '26', ENTER = '0D', LETTER = '41';
expect('nothing is held back when no wheel is up', play(`press ${UP} down 1000`, `press ${UP} up 1050`).join() === 'passed -,passed -');
expect('an arrow is held back and reported once, however long it is held', play('grab 1000', `press ${UP} down 1100`, `press ${UP} down 1600`, `press ${UP} up 1700`).join() === 'held ArrowUp,held -,held -');
expect('each key has its name', play('grab 1000', ...['25', '26', '27', '28', '24', '23', '0D', '20', '1B'].map((vk) => `press ${vk} down 1100`)).join() === ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End', 'Enter', 'Space', 'Escape'].map((n) => `held ${n}`).join());
expect('a letter goes to its program, is only called Other, and ends the hold', play('grab 1000', `press ${LETTER} down 1100`, `press ${UP} down 1200`).join() === 'passed Other,passed -');
expect('so does an arrow with Ctrl, Shift or Alt', play('grab 1000', `press ${UP} down 1100 modified`, `press ${UP} up 1150`).join() === 'passed Other,passed -');
expect('the hold ends by itself after 10 seconds', play('grab 1000', `press ${UP} down 11000`, `press ${UP} up 11050`, `press ${UP} down 11101`).join() === 'held ArrowUp,held -,passed -');
expect('a key that was down before the wheel is not taken from its program half way', play(`press ${ENTER} down 900`, 'grab 1000', `press ${ENTER} down 1100`, `press ${ENTER} up 1200`).join() === 'passed -,passed -,passed -');
expect('and one that was held back is not let through half way', play('grab 1000', `press ${ENTER} down 1100`, 'grab off', `press ${ENTER} down 1200`, `press ${ENTER} up 1300`, `press ${ENTER} down 1400`).join() === 'held Enter,held -,held -,passed -');
finish();
