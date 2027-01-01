// SPDX-License-Identifier: AGPL-3.0-or-later
// What is on a wheel after the user has moved and hidden things on it.   node test/unit/app/wheels.test.js
const { arrange, wheelsForPage } = require('../../../src/app/wheels');
const { FILE_TOOLS } = require('../../../src/app/drop-flow');
const { allTargets, fileTypes } = require('../../../src/features/conversion/catalog/formats');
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

const formats = allTargets(), types = fileTypes(), reversed = Object.fromEntries(Object.entries(formats).map(([type, items]) => [type, { on: items.slice(1).map(({ id }) => id).reverse(), off: [items[0].id] }]));
const converts = wheelsForPage(formats, reversed), on = (type, all = converts) => all[type].on.map(({ id }) => id).join();
expect('all 51 types of file have a wheel of their own, a folder too', types.length === 51 && types.every(({ ext, label }) => label && formats[ext].length) && formats.folder.length > 1, String(types.length));
expect('each can be arranged, its first format hidden', types.every(({ ext }) => converts[ext].changed && (formats[ext].length === 1 || (on(ext) === reversed[ext].on.join() && converts[ext].off.length === 1))));
expect('and a file with one format keeps it', types.filter(({ ext }) => formats[ext].length === 1).every(({ ext }) => on(ext) === formats[ext][0].id));
expect('every wheel together may be saved', pageMaySet('wheels', reversed));
const grown = { ...formats, png: [{ id: 'jxl', label: 'JXL' }, ...formats.png] };
expect('a format that Pomelo learns comes last, and the order of the user stays', on('png', wheelsForPage(grown, reversed)) === `${reversed.png.on.join()},jxl`, on('png', wheelsForPage(grown, reversed)));
const full = types.filter(({ ext }) => formats[ext].length === 10).map(({ ext }) => ext);
expect('five types have ten formats, and all ten can be moved', full.length === 5 && full.every((ext) => wheelsForPage(formats, { [ext]: { on: formats[ext].map(({ id }) => id).reverse(), off: [] } })[ext].on.length === 10), full.join());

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
