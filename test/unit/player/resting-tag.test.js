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
tag.ask('song 1', 5, 6, 'right');
expect('it is asked for once, and is not there yet', told.join() === 'tag on 5 6 right' && tag.asked && !tag.on);
expect('something else came first: it is taken back', tag.off() === null && told.at(-1) === 'tag off' && !tag.asked);
tag.ask('song 1');
tag.settle();
tag.wake();
expect('the pointer over it wakes the player', woken === 1 && tag.on && !tag.asked);
tag.wake('open');
tag.wake();
expect('a click while the page loads is remembered', woken === 3 && tag.off() === 'open' && !tag.on);
expect('and only once', tag.off() === null && told.filter((what) => what === 'tag off').length === 2, told.join());
finish();
