// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the pile, the card and the cross are put.   node test/unit/stack/places.test.js
const { PILES, cardSize, within, middle, around, savedFrom, pilePlace } = require('../../../src/features/stack/places');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const main = { x: 0, y: 0, width: 1920, height: 1032 }, left = { x: -1280, y: 100, width: 1280, height: 984 };
const SHADOW = 20;
const inside = (r, a) => r.x >= a.x - SHADOW && r.y >= a.y - SHADOW && r.x + r.width <= a.x + a.width + SHADOW && r.y + r.height <= a.y + a.height + SHADOW;
const at = (r) => `${r.x},${r.y}`;

const PILE = PILES.medium;
const first = pilePlace(null, [main, left], 'medium');
expect('the first time it is near the lower right corner of the main screen', inside(first, main) && first.x > 1700 && first.y > 700, at(first));
const UNDER_COUNT = 18, NOTIFICATION = 74;
expect('and above a notification', first.y + PILE.height - UNDER_COUNT < main.height - NOTIFICATION, at(first));
for (const bad of [{}, { x: 'a', y: 1 }, { x: null, y: null }, { x: NaN, y: 0 }]) expect(`${JSON.stringify(bad)} counts as no place`, at(pilePlace(bad, [main], 'medium')) === at(first));
expect('a place on the second screen is kept', at(pilePlace({ x: -700, y: 300 }, [main, left], 'medium')) === '-700,300');
expect('when that screen is gone it comes to the main one', inside(pilePlace({ x: -700, y: 300 }, [main], 'medium'), main));
expect('a pile that hangs over an edge is brought in', at(pilePlace({ x: 1850, y: -60 }, [main], 'medium')) === `${1920 - PILE.width + SHADOW},${-SHADOW}`);

for (const size of ['small', 'medium', 'large']) {
  const fresh = pilePlace(null, [main, left], size), kept = pilePlace({ x: 400, y: 300 }, [main], size), edge = pilePlace({ x: 1850, y: 1000 }, [main], size);
  expect(`${size}: the first time it is in the corner, above a notification`, inside(fresh, main) && fresh.x > 1700 && fresh.y + fresh.height - UNDER_COUNT < main.height - NOTIFICATION, at(fresh));
  expect(`${size}: its window has that size, round the same middle as the others`, kept.width === PILES[size].width && kept.height === PILES[size].height && at(middle(kept)) === '480,386', JSON.stringify(kept));
  expect(`${size}: at an edge it stays inside the screen`, inside(edge, main), at(edge));
  expect(`${size}: what is saved for it brings it back to the same place`, at(pilePlace(savedFrom(kept), [main], size)) === at(kept) && at(savedFrom(kept)) === '400,300');
}

expect('the card has a row for each three files, three rows at most', [0, 1, 3, 4, 7, 100].map((n) => cardSize(n).height).join() === [248, 248, 248, 370, 492, 492].join(), [0, 1, 3, 4, 7, 100].map((n) => cardSize(n).height).join());
const card = within(around(middle(first), cardSize(9)), main);
expect('it opens round the pile and stays on the screen', inside(card, main) && card.x < first.x && card.x + card.width >= first.x + first.width - SHADOW);
finish();
