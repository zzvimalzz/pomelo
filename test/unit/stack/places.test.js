// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the pile, the card and the cross are put.   node test/unit/stack/places.test.js
const { PILE, cardSize, within, middle, around, pilePlace, crossPlace, isOver } = require('../../../src/features/stack/places');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const main = { x: 0, y: 0, width: 1920, height: 1032 }, left = { x: -1280, y: 100, width: 1280, height: 984 };
const SHADOW = 20;
const inside = (r, a) => r.x >= a.x - SHADOW && r.y >= a.y - SHADOW && r.x + r.width <= a.x + a.width + SHADOW && r.y + r.height <= a.y + a.height + SHADOW;
const at = (r) => `${r.x},${r.y}`;

const first = pilePlace(null, [main, left]);
expect('the first time it is near the lower right corner of the main screen', inside(first, main) && first.x > 1700 && first.y > 800, at(first));
for (const bad of [{}, { x: 'a', y: 1 }, { x: null, y: null }, { x: NaN, y: 0 }]) expect(`${JSON.stringify(bad)} counts as no place`, at(pilePlace(bad, [main])) === at(first));
expect('a place on the second screen is kept', at(pilePlace({ x: -700, y: 300 }, [main, left])) === '-700,300');
expect('when that screen is gone it comes to the main one', inside(pilePlace({ x: -700, y: 300 }, [main]), main));
expect('a pile that hangs over an edge is brought in', at(pilePlace({ x: 1850, y: -60 }, [main])) === `${1920 - PILE.width + SHADOW},${-SHADOW}`);

expect('the card has a row for each three files, three rows at most', [0, 1, 3, 4, 7, 100].map((n) => cardSize(n).height).join() === [248, 248, 248, 370, 492, 492].join(), [0, 1, 3, 4, 7, 100].map((n) => cardSize(n).height).join());
const card = within(around(middle(first), cardSize(9)), main);
expect('it opens round the pile and stays on the screen', inside(card, main) && card.x < first.x && card.x + card.width >= first.x + first.width - SHADOW);

const cross = crossPlace(left);
expect('the cross is at the bottom of its screen, in the middle', inside(cross, left) && middle(cross).x === -640);
expect('only a pointer on it counts', isOver(middle(cross), cross) && !isOver({ x: middle(cross).x + 60, y: middle(cross).y }, cross));
finish();
