// SPDX-License-Identifier: AGPL-3.0-or-later
// The bud that the helper draws while the window is closed: when it is asked for, what wakes the player, and what was done to it meanwhile.
const { RestingTag } = require('../../../src/features/player/resting-tag');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const told = [];
let woken = 0;
const tag = new RestingTag({ tell: (...what) => told.push(what.join(' ')), onWake: () => { woken++; } });

console.log('the resting tag');
tag.off();
tag.wake('open');
expect('without one nothing is told and nothing wakes', !told.length && !woken);
tag.ask('song 1', { x: 5, y: 6, side: 'right' }, [28, 30, 24, 16], 'playing');
expect('it is asked for once, and is not there yet', told.join() === 'tag on 5 6 28 30 24 16 right playing' && tag.asked && !tag.on);
expect('something else came first: it is taken back', tag.off() === null && told.at(-1) === 'tag off' && !tag.asked);
tag.ask('song 1', { x: 5, y: 6, side: 'right' }, [28, 30, 24, 16], 'playing');
tag.settle();
tag.wake();
expect('the pointer over it wakes the player', woken === 1 && tag.on && !tag.asked);
tag.wake('open');
tag.wake();
expect('a click while the page loads is remembered', woken === 3 && tag.off() === 'open' && !tag.on);
expect('and only once', tag.off() === null && told.filter((what) => what === 'tag off').length === 2, told.join());

console.log('in the black tag');
const dock = { x: 960, y: 0, side: 'top', inTag: true };
told.length = 0;
tag.await(dock);
tag.await(dock);
expect('a record that is near gets one place in it', told.join() === 'tag room 960 0');
tag.off();
expect('which closes when the record goes away', told.at(-1) === 'tag off');
tag.await(dock);
tag.join(dock);
expect('dropped, it is there at once as it was before', told.at(-1) === 'tag on 960 0 28 30 24 16 tag playing' && tag.on && !tag.waits);
told.length = 0;
tag.say({ title: 'One\ntwo 👩‍🎤❤️', detail: '夜' }, false);
tag.say({ title: 'One\ntwo', detail: '夜' }, false);
const [, , words, shows] = told[0].split(' ');
expect('the song is told once, on two lines and without emoji', told.length === 1 && Buffer.from(words, 'base64').toString() === 'One two\n夜' && shows === 'keep');
tag.say({ title: 'One two', detail: '夜' }, true);
expect('and again when it has to be shown', told.length === 2 && told[1].endsWith(' show'));
tag.slot = { x: 994, y: 0 };
expect('it is where the tag has its part, also when Focus holds that at another screen', tag.place(dock).x === 994 && tag.place({ ...dock, x: 3000, y: 200 }).x === 994 && tag.place({ ...dock, inTag: false }).x === 960);
tag.off();
expect('a record only when the tag is at its screen', tag.place(dock).x === 994 && tag.place({ ...dock, x: 3000, y: 200 }).x === 3000);
told.length = 0;
tag.say({ title: '李'.repeat(50000), detail: '' }, true);
expect('a title without an end is cut', Buffer.from(told[0].split(' ')[2], 'base64').toString() === `${'李'.repeat(80)}\n`);
finish();
