// SPDX-License-Identifier: AGPL-3.0-or-later
// What is on a wheel after the user has moved and hidden things on it.   node test/unit/app/wheels.test.js
const { arrange, wheelsForPage } = require('../../../src/app/wheels');
const { FILE_TOOLS } = require('../../../src/app/drop-flow');
const { pageMaySet } = require('../../../src/features/settings/table');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const ITEMS = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'x', optional: true }];
const words = ({ on, off }) => `${on.map(({ id }) => id).join('')}|${off.map(({ id }) => id).join('')}`;
const wheel = (saved, items = ITEMS) => words(arrange(items, saved));

expect('without anything saved a wheel is as Pomelo ships it, and what is optional waits', wheel(undefined) === 'abc|x' && wheel({}) === 'abc|x', wheel(undefined));
expect('the saved order counts, and so does what is hidden', wheel({ on: ['c', 'x', 'a'], off: ['b'] }) === 'cxa|b', wheel({ on: ['c', 'x', 'a'], off: ['b'] }));
expect('what is new comes at the end, or waits when it is optional', wheel({ on: ['c'], off: ['a'] }) === 'cb|ax', wheel({ on: ['c'], off: ['a'] }));
expect('what no longer exists, or does not fit this file, is left out', wheel({ on: ['gone', 'b', 'a'], off: ['lost', 'c'] }, ITEMS.slice(1)) === 'b|cx', wheel({ on: ['gone', 'b', 'a'], off: ['lost', 'c'] }, ITEMS.slice(1)));
expect('when all that fits is hidden it is shown rather than an empty wheel, but not what is optional', wheel({ on: ['a'], off: ['c', 'b', 'x'] }, ITEMS.slice(1)) === 'cb|x' && wheel({ on: [], off: ['a', 'b', 'c', 'x'] }) === 'abc|x');
expect('and nothing that fits stays nothing', wheel({ on: ['a'], off: ['x'] }, [ITEMS[3]]) === '|x' && wheel({ on: ['a'], off: [] }, []) === '|');

const page = wheelsForPage({ tools: FILE_TOOLS }, { tools: { on: ['stack', 'open'], off: ['edit'] } }).tools;
expect('the page gets a name, an icon and words for each, and nothing that runs', page.on[1].label === 'Open' && page.on[1].icon === 'book' && page.on[1].words === 'for PDFs' && [...page.on, ...page.off].every((item) => Object.keys(item).join() === 'id,label,icon,words'), JSON.stringify(page));
const changed = (saved) => wheelsForPage({ mine: ITEMS }, saved).mine.changed;
expect('and is told whether the wheel differs from the one Pomelo ships', !changed({}) && !changed({ mine: { on: ['a', 'b', 'c'], off: ['x'] } }) && changed({ mine: { on: ['b', 'a', 'c'], off: ['x'] } }) && changed({ mine: { on: ['a', 'b', 'c', 'x'], off: [] } }));

const allowed = (value) => pageMaySet('wheels', value), one = { on: ['open'], off: ['edit'] };
expect('the page may save wheels', allowed({}) && allowed({ tools: one, png: { on: ['jpg', 'webp'], off: [] }, '7z': { on: [], off: ['zip'] } }));
const wrong = {
  'no object': 'tools', 'a list': [one], 'a wheel without its two lists': { tools: { on: ['open'] } }, 'something else beside them': { tools: { ...one, run: 'x' } }, 'lists that are none': { tools: { on: 'open', off: {} } },
  'an id twice': { tools: { on: ['open', 'open'], off: [] } }, 'an id on both sides': { tools: { on: ['open'], off: ['open'] } }, 'a path as an id': { tools: { on: ['..\\open'], off: [] } }, 'markup as an id': { tools: { on: ['<b>'], off: [] } },
  'an id that is no text': { tools: { on: [['open']], off: [] } }, 'a gap in a list': { tools: { on: Array(1), off: [] } }, 'a long id': { tools: { on: ['a'.repeat(13)], off: [] } }, 'a line end after an id': { tools: { on: ['open\n'], off: [] } },
  'a list of 41': { tools: { on: Array.from({ length: 41 }, (_, i) => `t${i}`), off: [] } }, '81 wheels': Object.fromEntries(Array.from({ length: 81 }, (_, i) => [`t${i}`, one])), 'a key with a capital': { Tools: one }, '__proto__ as a key': JSON.parse('{"__proto__":{"on":[],"off":[]}}'),
};
for (const [what, value] of Object.entries(wrong)) expect(`but not ${what}`, !allowed(value));
expect('names that every object has match nothing', allowed({ constructor: { on: ['constructor'], off: ['valueof'] } }) && wheel({ on: ['constructor'], off: ['valueof'] }) === 'abc|x');

const lists = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`t${i}`, i])), many = Object.keys(lists).map((id) => ({ id }));
const saved = { on: Object.keys(lists).reverse(), off: [] }, startedAt = performance.now();
for (let i = 0; i < 1000; i++) arrange(many, saved);
const each = (performance.now() - startedAt) / 1000;
expect('forty things are arranged in well under a tenth of a millisecond', each < 0.1, `${each.toFixed(4)} ms`);
finish();
