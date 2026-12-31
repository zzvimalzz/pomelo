// SPDX-License-Identifier: AGPL-3.0-or-later
// Where the player docks: every side, corners, a taskbar at any side, a second screen and one that is gone.
const { WINDOW, BOX, PANE, nearest, withoutBar, screenOf, dockFor, windowAt, originOf, boxFrom, paneInside, recordAt, shapeFor } = require('../../../src/features/player/dock');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const screenAt = (x, y, width, height, bar = {}) => {
  const { left = 0, top = 0, right = 0, bottom = 0 } = bar;
  return { bounds: { x, y, width, height }, workArea: { x: x + left, y: y + top, width: width - left - right, height: height - top - bottom } };
};
const main = screenAt(0, 0, 1920, 1080, { bottom: 48 });
const second = screenAt(1920, 200, 1280, 720, { bottom: 48 });
const is = (dock, side, x, y) => dock.side === side && dock.x === x && dock.y === y;
const SIDES = ['left', 'right', 'top', 'bottom'];

console.log('the nearest side');
expect('each of the four', is(nearest({ x: 30, y: 500 }, [main]), 'left', 0, 500) && is(nearest({ x: 1800, y: 500 }, [main]), 'right', 1920, 500) && is(nearest({ x: 500, y: 40 }, [main]), 'top', 500, 0) && is(nearest({ x: 900, y: 1000 }, [main]), 'bottom', 900, 1032));
expect('how far it is', nearest({ x: 30, y: 500 }, [main]).away === 30);
expect('in a corner it keeps its distance, so that it fits', is(nearest({ x: 1919, y: 3 }, [main]), 'right', 1920, 84) && is(nearest({ x: 4, y: 1 }, [main]), 'top', 150, 0));
const tagged = nearest({ x: 700, y: 3 }, [main]), tagBox = boxFrom(tagged, [main]);
expect('near the middle of the upper edge it is in the black tag there', is(tagged, 'top', 960, 0) && tagged.inTag && is(nearest({ x: 660, y: 3 }, [main]), 'top', 660, 0) && !nearest({ x: 660, y: 3 }, [main]).inTag);
expect('also when it was left there, but not at the lower edge', dockFor({ side: 'top', x: 1200, y: 0 }, [main]).inTag && is(nearest({ x: 960, y: 1030 }, [main]), 'bottom', 960, 1032) && !nearest({ x: 960, y: 1030 }, [main]).inTag);
expect('on another screen it is in the middle of that one', is(nearest({ x: 2700, y: 203 }, [main, second]), 'top', 2560, 200) && nearest({ x: 2700, y: 203 }, [main, second]).inTag);
expect('the open player and what can be clicked are below that tag', tagBox.y >= 36 && shapeFor('open', 'top', tagBox, true).y >= 36 && shapeFor('rest', 'top', tagBox, true).width === 1);
const bars = { left: screenAt(0, 0, 1920, 1080, { left: 60 }), top: screenAt(0, 0, 1920, 1080, { top: 48 }), right: screenAt(0, 0, 1920, 1080, { right: 60 }) };
expect('it stands on a taskbar at any side', is(nearest({ x: 20, y: 500 }, [bars.left]), 'left', 60, 500) && is(nearest({ x: 500, y: 10 }, [bars.top]), 'top', 500, 48) && is(nearest({ x: 1910, y: 500 }, [bars.right]), 'right', 1860, 500));

console.log('two screens');
expect('an edge that another screen begins at is not one', nearest({ x: 1900, y: 500 }, [main, second]).side !== 'right' && nearest({ x: 1930, y: 500 }, [main, second]).side !== 'left');
expect('beside the other screen it is', is(nearest({ x: 1900, y: 100 }, [main, second]), 'right', 1920, 100));
expect('on the other screen its own edges count', is(nearest({ x: 3190, y: 500 }, [main, second]), 'right', 3200, 500));
const left = screenAt(-1280, 0, 1280, 1024);
expect('also left of the main one', is(nearest({ x: -1270, y: 500 }, [main, left]), 'left', -1280, 500));

console.log('where it was left');
expect('the first time it is at the right of the main screen', is(dockFor(undefined, [main, second]), 'right', 1920, 392));
expect('then where it was dropped', is(dockFor({ side: 'top', x: 600, y: 0 }, [main]), 'top', 600, 0) && is(dockFor({ side: 'right', x: 3200, y: 500 }, [main, second]), 'right', 3200, 500) && is(dockFor({ side: 'bottom', x: 700, y: 1032 }, [main]), 'bottom', 700, 1032));
expect('a screen that is gone: as the first time', is(dockFor({ side: 'right', x: 3200, y: 500 }, [main]), 'right', 1920, 392));
expect('an edge that another screen begins at since: as the first time', is(dockFor({ side: 'left', x: 1920, y: 500 }, [main, second]), 'right', 1920, 392));
expect('a taskbar that has moved: at the new edge', is(dockFor({ side: 'left', x: 0, y: 500 }, [bars.left]), 'left', 60, 500) && is(dockFor({ side: 'top', x: 600, y: 48 }, [main]), 'top', 600, 0));
expect('a file with nonsense: as the first time', [{ side: 'middle', x: 1, y: 1 }, { side: 'left', x: 'a', y: 1 }, null, 7].every((saved) => is(dockFor(saved, [main]), 'right', 1920, 392)));

console.log('a program that fills a screen');
const filled = withoutBar([main, second], [{ x: 2560, y: 560 }]);
expect('only the screen it is on is quiet, and has no taskbar', !filled[0].filled && filled[0].workArea.height === 1032 && filled[1].filled && filled[1].workArea.height === 720);
const low = dockFor({ side: 'bottom', x: 700, y: 1032 }, withoutBar([main], [{ x: 960, y: 540 }]));
expect('at the lower edge it goes down to where the taskbar was', is(low, 'bottom', 700, 1080));
expect('the screen it hangs on is found, also where two meet', screenOf({ side: 'bottom', x: 700, y: 1032 }, [main, second]) === main && screenOf({ side: 'right', x: 3200, y: 500 }, [main, second]) === second && screenOf({ side: 'right', x: 1920, y: 100 }, [main, second]) === main);

console.log('the window');
const wholeOn = (r, { workArea: a }) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;
const places = [];
for (const [screens, at, sides] of [[[main], main, SIDES], [[main, second], second, ['right', 'top', 'bottom']]]) for (const side of sides) for (const part of [0, 0.38, 1]) {
  const { x, y, width, height } = at.workArea, flat = side === 'top' || side === 'bottom';
  const dock = dockFor({ side, x: flat ? x + width * part : side === 'left' ? x : x + width, y: flat ? (side === 'top' ? y : y + height) : y + height * part }, screens);
  places.push({ dock, screens, at, box: boxFrom(dock, screens) });
}
expect('it ends at the edge it hangs from', places.every(({ dock, box }) => { const w = windowAt(dock, box); return { left: w.x === dock.x, right: w.x + w.width === dock.x, top: w.y === dock.y, bottom: w.y + w.height === dock.y }[dock.side]; }));
expect('and holds the point it hangs from and the whole player', places.every(({ dock, box }) => { const w = windowAt(dock, box), from = originOf(dock.side, box); return w.x + from.x === dock.x && w.y + from.y === dock.y && wholeOn({ ...BOX, x: dock.x + box.x, y: dock.y + box.y }, { workArea: w }); }));
expect('the record is whole in the open player, and inside the edge at rest', places.every(({ dock, box }) => { const { x, y } = recordAt(dock, box, true), rest = recordAt(dock, box, false); return wholeOn({ x: x - 76, y: y - 76, width: 152, height: 152 }, { workArea: { ...BOX, x: dock.x + box.x, y: dock.y + box.y } }) && rest.x === dock.x && rest.y === dock.y; }));
expect('the open player is whole on its screen, at every side and in every corner', places.every(({ dock, box, at }) => wholeOn({ ...BOX, x: dock.x + box.x, y: dock.y + box.y }, at)), JSON.stringify(places.find(({ dock, box, at }) => !wholeOn({ ...BOX, x: dock.x + box.x, y: dock.y + box.y }, at))));
expect('its glass has its size and leaves room for the shadow', places.every(({ dock, box }) => { const [l, t, r, b] = paneInside(dock.side, box); return WINDOW.width - l - r === PANE.width && WINDOW.height - t - b === PANE.height && Math.min(l, t, r, b) >= 0; }));
const inWindow = (r) => r.x >= 0 && r.y >= 0 && r.x + r.width <= WINDOW.width && r.y + r.height <= WINDOW.height && Object.values(r).every(Number.isInteger);
expect('what can be clicked is inside the window, in whole pixels', places.every(({ dock, box }) => ['rest', 'song', 'open'].every((mode) => inWindow(shapeFor(mode, dock.side, box)))));
expect('the bud and the pill take nothing of the taskbar or of the other screen', places.every(({ dock, box, at }) => ['rest', 'song'].every((mode) => { const s = shapeFor(mode, dock.side, box), w = windowAt(dock, box); return wholeOn({ ...s, x: w.x + s.x, y: w.y + s.y }, at); })));

finish();
