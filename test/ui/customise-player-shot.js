// SPDX-License-Identifier: AGPL-3.0-or-later
// The player in Customise, in the real settings window with the real store: its controls are dragged off, back and along their row, by mouse and by
// keyboard, and what always stays says so. Saves screenshots.   npx electron test/ui/customise-player-shot.js
const { app } = require('electron');
const fs = require('fs');
const { expect: check, failed } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');
const until = require('../support/until');
const { AWAY, out, js, mouse, shot, calm, fresh, shut, middle, click, settled, point, reach, key, door, title, titled, search, settings, getWindow, motion } = require('../support/customise-window');
const { PANE, chip, hidden, reset, said, take, drop, drag } = require('../support/customise-ring');

const SHIPPED = 'shuffle,previous,play,next,repeat,mute,times';
const control = (id) => `${PANE} .playerbox [data-id="${id}"]`;
const stored = () => settings().playerKeys.join();
const shown = () => js(`['.keys > *', '.mute', '.times'].flatMap((one) => [...document.querySelectorAll('${PANE} ' + one)]).filter((one) => one.getClientRects().length).map((one) => one.dataset.id).join()`);
const rests = (want) => until(`the player ${want}`, async () => (await shown()) === want && js('!document.querySelector(".carried, .gap, .held")'));
const tip = () => js(`(() => { const one = document.querySelector('${PANE} .keytip'); return one.matches('.on') ? one.textContent : ''; })()`);
const focused = () => js('(document.activeElement.closest(".hiddenchip") ? "tray " : "") + (document.activeElement.dataset.id ?? "")');
const beside = async (id, way) => { const [x, y] = await middle(control(id)); return [x + way * 14, y]; };

async function open(theme, reduced) {
  await fresh(theme, 'desktop', reduced);
  await click(door('player'));
  await titled('Desktop>Player');
  await calm();
}

async function byMouse() {
  console.log('dragged off, back and along the row');
  await open('light', 'no-preference');
  check('it opens with every control on the player, an empty tray and no Reset', (await shown()) === SHIPPED && (await hidden()) === '' && (await reset()) === '', await shown());
  check('each control that can go has a minus, Play has a lock, and the rest of the card has neither', await js(`[...document.querySelectorAll('${PANE} .playerbox [data-id]')].every((one) => !!one.querySelector('.mark:not(.lock)') === (one.dataset.id !== 'play')) && !!document.querySelector('${control('play')} .lock') && document.querySelectorAll('${PANE} .mark').length === 7`));
  check('an empty tray says what it is for', (await js(`getComputedStyle(document.querySelector('${PANE} .bin-list'), '::before').content`)) === '"Drag here to hide"');
  await shot('player-light');
  await point(await middle(control('shuffle')));
  check('the one under the pointer says its name', (await tip()) === 'Shuffle', await tip());
  await shot('player-pointed-light');

  const tray = await middle(`${PANE} .bin`), from = await middle(control('shuffle'));
  await take(from, tray);
  await calm();
  const over = await js(`({ chip: document.querySelector('.carried').textContent, tray: document.querySelector('${PANE} .bin').matches('.near'), card: document.querySelector('${PANE} .preview').matches('.near'), play: +getComputedStyle(document.querySelector('${control('play')}')).opacity, cover: +getComputedStyle(document.querySelector('${PANE} .cover')).opacity, next: +getComputedStyle(document.querySelector('${control('next')}')).opacity })`);
  check('carried over the tray it is a pink chip with its name, the tray would take it, and what cannot go is dim', over.chip === 'Shuffle' && over.tray && !over.card && over.play === 0.4 && over.cover === 0.4 && over.next === 1, JSON.stringify(over));
  await shot('player-carried-light');
  key('Escape');
  await rests(SHIPPED);
  drop(tray);
  check('Esc puts it back, and nothing is stored', stored() === SHIPPED && (await title()) === 'Desktop>Player');

  await drag(from, tray);
  await rests('previous,play,next,repeat,mute,times');
  check('let go in the tray it is hidden, and that is stored', stored() === 'previous,play,next,repeat,mute,times' && (await hidden()) === 'Shuffle' && (await said()) === 'Shuffle hidden' && (await until('Reset', async () => (await reset()) === 'Reset Player')), stored());
  await take(await middle(chip('shuffle')), await beside('next', -1));
  await calm();
  const back = await js(`({ card: document.querySelector('${PANE} .preview').matches('.near'), tray: document.querySelector('${PANE} .bin').matches('.near'), gap: document.querySelector('${PANE} .gap')?.dataset.id })`);
  check('carried over the card, the card would take it and a ring shows the place', back.card && !back.tray && back.gap === 'shuffle' && (await shown()) === 'previous,play,shuffle,next,repeat,mute,times', JSON.stringify([back, await shown()]));
  await shot('player-place-light');
  drop(await middle(control('shuffle')));
  await rests('previous,play,shuffle,next,repeat,mute,times');
  check('it comes back between two others', stored() === 'previous,play,shuffle,next,repeat,mute,times' && (await said()) === 'Shuffle, place 3 of 5', stored());
  await drag(await middle(control('repeat')), await beside('previous', -1));
  await rests('repeat,previous,play,shuffle,next,mute,times');
  check('along the row it takes another place', stored() === 'repeat,previous,play,shuffle,next,mute,times', stored());

  await click('#page-desktop .reset');
  await rests(SHIPPED);
  check('Reset Player puts all back', stored() === SHIPPED && (await until('Reset goes', async () => (await reset()) === '')));
  for (const [id, label] of [['previous', 'Previous'], ['mute', 'Mute'], ['times', 'Time']]) {
    await click(control(id));
    const without = SHIPPED.split(',').filter((one) => one !== id).join();
    await rests(without);
    check(`a click hides ${label}`, stored() === without && (await hidden()) === label, stored());
    await click(chip(id));
    await rests(SHIPPED);
    check(`and a click on its chip brings ${label} back to its usual place`, stored() === SHIPPED, stored());
  }
  await drag(await middle(control('mute')), tray);
  await rests('shuffle,previous,play,next,repeat,times');
  await drag(await middle(chip('mute')), await beside('shuffle', -1));
  await rests(SHIPPED);
  check('Mute goes to its own place, wherever it is let go', stored() === SHIPPED, stored());

  for (const part of ['[data-id="play"]', '.cover', '.meta', '.line', '.record']) {
    await point(AWAY);
    await click(`${PANE} .playerbox ${part}`);
    check(`${part} refuses`, (await until('the words', async () => (await tip()) === 'Always shown')) && stored() === SHIPPED, await tip());
  }
  await shot('player-refuses-light');
  await shut();
}

async function byKeys() {
  console.log('with the keyboard only');
  await open('dark');
  const press = async (name, modifiers) => { key(name, modifiers); await settled(); };
  await js(`document.querySelector('#page-desktop .up').focus()`);
  await press('Tab');
  check('Tab stops once at the controls, on Play', (await focused()) === 'play' && (await tip()) === 'Always shown', await focused());
  await press('Enter');
  check('Enter on Play refuses', stored() === SHIPPED && (await said()) === 'Always shown');
  await press('Right');
  check('the arrows go to the next one, which says its name', (await focused()) === 'next' && (await tip()) === 'Next', await focused());
  await shot('player-focus-dark');
  await press('Right', ['control']);
  check('Ctrl and an arrow move it', stored() === 'shuffle,previous,play,repeat,next,mute,times' && (await focused()) === 'next' && (await said()) === 'Next, place 5 of 5', stored());
  await press('Right', ['control']);
  check('at the end it stays', stored() === 'shuffle,previous,play,repeat,next,mute,times' && (await focused()) === 'next');
  await press('Delete');
  await rests('shuffle,previous,play,repeat,mute,times');
  check('Delete hides it, and the focus goes with it to the tray', (await focused()) === 'tray next' && (await said()) === 'Next hidden', await focused());
  await press('Enter');
  await rests('shuffle,previous,play,next,repeat,mute,times');
  check('Enter in the tray brings it back with the focus', stored() === SHIPPED && (await focused()) === 'next', await focused());
  for (const id of ['next', 'repeat', 'mute', 'times', 'shuffle', 'previous']) {
    await until(id, async () => { if ((await focused()) === id) return true; await js(`document.querySelector('${PANE} .playerbox [tabindex="0"]').focus()`); await press('Right'); return (await focused()) === id; });
    await press('Enter');
    await until(`${id} to go`, () => !settings().playerKeys.includes(id) && js('!document.querySelector(".carried, .gap, .held")'));
  }
  check('all but Play can go', stored() === 'play' && (await hidden()) === 'Shuffle,Previous,Next,Repeat,Mute,Time', stored());
  await shot('player-only-play-dark');
  const names = await js(`[...document.querySelectorAll('${PANE} .playerbox [data-id], ${PANE} .hiddenchip')].filter((one) => one.getClientRects().length).map((one) => one.getAttribute('aria-label')).join()`);
  check('all have a name for a screen reader', names === 'Play, always shown,Show Shuffle,Show Previous,Show Next,Show Repeat,Show Mute,Show Time', names);
  await shut();
}

async function rows() {
  console.log('the colour, new songs, the card and the search');
  await open('dark');
  const colour = () => js(`getComputedStyle(document.querySelector('${PANE} .playerbox')).getPropertyValue('--a').trim()`);
  const orange = await colour();
  await click(`${PANE} .seg3 [data-id="pomelo"]`);
  await until('the colour to be stored', () => settings().playerColour === 'pomelo');
  await settled();
  check('the mark of the chosen colour is as wide as its words', await js(`(() => { const [one, two] = [...document.querySelectorAll('${PANE} .seg3 button')]; return one.offsetWidth === two.offsetWidth && one.scrollWidth <= one.offsetWidth; })()`));
  check('Pomelo colours the picture, and is stored', await until('the picture', async () => (await colour()) !== orange));
  await click(`${PANE} .switch`);
  check('Show new songs is stored', await until('the switch', () => settings().playerSongs === false));
  await settled();
  await shot('player-dark');
  const words = await js(`(() => { ${SEEN} return ink(document.querySelector('${PANE} .keytip')); })()`);
  check('the name under the pointer is readable', contrast(words.text, words.back) >= 4.5, contrast(words.text, words.back).toFixed(2));
  await click('#page-desktop .up');
  await titled('>Desktop');
  await settled();
  check('its card has the colour too, and no marks or buttons', await js(`(() => { const box = document.querySelector('${door('player')} .playerbox'); return box.matches('.pomelo') && !box.querySelector('button, .mark'); })()`));
  check('the whole player is seen in its card', await js(`(() => { const [box, card] = ['.playerbox', '.scene'].map((one) => document.querySelector('${door('player')} ' + one).getBoundingClientRect()); return Math.abs(box.left + box.right - card.left - card.right) < 1 && box.left > card.left && box.width < card.width; })()`));
  await motion('no-preference');
  const box = await middle(door('player'));
  const turns = () => js(`document.querySelector('${door('player')} .record').getAnimations().map((one) => [one.playState, one.playbackRate]).join()`);
  await point(AWAY);
  check('at rest its record stands still', (await turns()) === '', await turns());
  mouse('mouseMove', box);
  check('under the pointer the record gathers speed', await until('full speed', async () => (await turns()) === 'running,1'), await turns());
  mouse('mouseMove', AWAY);
  check('after it, it runs out', await until('standstill', async () => (await turns()) === 'paused,0'), await turns());
  await motion('reduce');
  await reach('player', box);
  check('with animations off it stands', (await turns()) === 'paused,0', await turns());
  await point(AWAY);
  for (const word of ['shuffle', 'new songs']) {
    await search(word);
    await settled();
    check(`a search for "${word}" finds the part`, await js(`!!document.querySelector('.page:not([hidden]) .pane:not([hidden]) .playerbox')`), await title());
  }
  await search('');
  await shut();

  await fresh('light', 'desktop');
  const [, height] = getWindow().getContentSize();
  await shot('desktop-player-light');
  getWindow().setContentSize(640, height);
  await until('the narrow window', () => js('innerWidth === 640'));
  await js(`document.querySelector('${door('player')}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await settled();
  await click(door('player'));
  await titled('Desktop>Player');
  await settled();
  check('at 640 px the whole player is seen', await js(`(() => { const box = document.querySelector('${PANE} .playerbox').getBoundingClientRect(), stage = document.querySelector('${PANE} .preview').getBoundingClientRect(); return box.left >= stage.left && box.right <= stage.right; })()`));
  await drag(await middle(control('repeat')), await middle(`${PANE} .bin`));
  await rests('shuffle,previous,play,next,mute,times');
  check('and dragging works there', stored() === 'shuffle,previous,play,next,mute,times', stored());
  await shot('player-640-light');
  await shut();
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const run of [byMouse, byKeys, rows]) await run();
  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
});
