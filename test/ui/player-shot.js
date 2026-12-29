// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the real window of the player: every state, at the four sides, in both themes, and what its keys and a pull do.
//   npx electron test/ui/player-shot.js
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const sharp = require('sharp');
const { createFloatingWindow } = require('../../src/shared/electron/windows');
const { createPlayer } = require('../../src/features/player');
const { WINDOW } = require('../../src/features/player/dock');
const { expect } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');
const until = require('../support/until');

app.on('window-all-closed', () => {});
const out = path.join(__dirname, '..', 'shots');
const BACK = { light: '#d9d4cc', dark: '#24262b' };

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const picture = async (svg) => (await sharp(Buffer.from(`<svg width="300" height="300">${svg}</svg>`)).png().toBuffer()).toString('base64');
  const covers = {
    orange: await picture('<rect width="300" height="300" fill="#5a4636"/><circle cx="150" cy="130" r="90" fill="#ff9a3c"/><rect y="220" width="300" height="80" fill="#2b2f45"/>'),
    grey: await picture('<rect width="300" height="300" fill="#444"/><circle cx="150" cy="150" r="80" fill="#999"/>'),
    navy: await picture('<rect width="300" height="300" fill="#0a1040"/>'),
    yellow: await picture('<rect width="300" height="300" fill="#fff200"/>'),
  };
  const SONG = { id: 1, app: 'Browser', exe: process.execPath, title: 'Slow Mornings', artist: 'Hana Mori', only: false, playing: true, at: 71, length: 214, previous: true, next: true, seek: true, shuffle: null, repeat: null, volume: 0.6, muted: false };
  const VIDEO = { ...SONG, id: 2, title: 'A film', artist: 'Cinema' };

  const settings = { player: { shown: false } }, told = [], glass = [], music = [];
  let focused = false, plain = false, broken = false;
  const player = createPlayer({
    openWindow: (page, options, onMade) => { if (broken) return; const win = createFloatingWindow(options); win.setIgnoreMouseEvents(true); onMade(win); win.loadFile(page); }, fruit: path.join(__dirname, '..', '..', 'assets', 'icon.png'), isFocused: () => focused,
    getSaved: () => settings.player, save: (patch) => { settings.player = { ...settings.player, ...patch }; },
    glass: { on: (window, ...place) => { glass.push(place.join(' ')); setImmediate(() => player.setGlass({ window, on: !plain })); }, off: () => {} },
    media: { on: (on) => music.push(on), tell: (...what) => told.push(what.join(' ')) },
  });
  const windowWith = (page) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().endsWith(`/${page}.html`));
  const run = (code, page = 'player') => windowWith(page).webContents.executeJavaScript(`(() => { ${SEEN} const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]; return (${code}); })()`);
  const is = (what, code, page) => until(what, async () => !!windowWith(page ?? 'player') && run(code, page).catch(() => false));
  const still = 'new Promise((done) => { let last = ""; const look = () => { const now = document.getElementById("bud").getAttribute("d"); if (now === last && !document.getAnimations().length) requestAnimationFrame(() => requestAnimationFrame(() => done(true))); else { last = now; setTimeout(look, 60); } }; look(); })';
  const mode = (name) => is(name, `document.body.dataset.mode === '${name}'`);
  const shot = async (name, theme = 'light') => {
    await run(still);
    fs.writeFileSync(path.join(out, `player-${name}.png`), await sharp((await windowWith('player').webContents.capturePage()).toPNG()).flatten({ background: BACK[theme] }).toBuffer());
  };
  const both = async (each) => { for (const theme of ['dark', 'light']) { nativeTheme.themeSource = theme; await is(`the ${theme} theme`, `matchMedia('(prefers-color-scheme: ${theme})').matches`); await each(theme); } };
  const at = (selector) => run(`(() => { const r = $('${selector}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; })()`);

  const pointer = { x: 0, y: 0 };
  screen.getCursorScreenPoint = () => ({ ...pointer });
  const mouse = (type, x, y, more = {}) => {
    const { x: left, y: top } = windowWith('player').getBounds(), at = { x: Math.round(x), y: Math.round(y) };
    Object.assign(pointer, { x: left + at.x, y: top + at.y });
    windowWith('player').webContents.sendInputEvent({ type, ...at, globalX: pointer.x, globalY: pointer.y, button: 'left', clickCount: 1, modifiers: more.held ? ['leftButtonDown'] : [], ...more });
  };
  const mouseTo = (type, { x, y }, more) => { const b = windowWith('player').getBounds(); mouse(type, x - b.x, y - b.y, more); };
  const click = async (selector) => { const { x, y } = await at(selector); mouse('mouseMove', x, y); mouse('mouseDown', x, y); mouse('mouseUp', x, y); };
  const away = () => mouse('mouseMove', 380, 410);
  const last = () => told.at(-1);
  const area = screen.getPrimaryDisplay().workArea;

  console.log('switched on');
  expect('it is off until Music is chosen', !player.isOn() && !windowWith('player'));
  player.toggle();
  expect('then it asks what is playing', player.isOn() && music.join() === 'true' && settings.player.shown === true);
  player.setMedia([]);
  await mode('song');
  expect('with nothing playing it says so', await is('the words', `$('.song b').textContent === 'Nothing is playing' && $('.song img').naturalWidth > 0 && document.body.dataset.art === 'fruit'`));
  await shot('nothing');
  const b = windowWith('player').getBounds();
  expect('at the right edge of the main screen, half of its window beyond it', b.width === WINDOW.width && b.x + b.width / 2 === area.x + area.width, JSON.stringify(b));
  expect('and goes', await until('no window', () => !windowWith('player')));

  console.log('a song');
  player.setMedia([SONG]);
  player.setCover({ id: 1, picture: covers.orange });
  await mode('song');
  expect('a new song pours out of the edge with its title and artist', await is('the words', `$('.song b').textContent === 'Slow Mornings' && $('.song i').textContent === 'Hana Mori' && document.body.dataset.art === 'cover' && $('.song img').naturalWidth === 300`));
  await shot('song-right');
  expect('and flows back', await mode('rest'));
  await both((theme) => shot(`rest-${theme}`, theme));
  const bud = await at('#bud');
  expect('the bud is about 28 px deep', Math.abs(bud.right - bud.left - 29) <= 2, JSON.stringify(bud));
  const calm = await run(`matchMedia('(prefers-reduced-motion: reduce)').matches`), bars = () => run(`document.getElementById('slice').innerHTML`);
  if (calm) {
    const before = await bars();
    for (const loud of [0.1, 0.9]) { player.setLoud(loud); await new Promise((done) => setTimeout(done, 150)); }
    expect('with animations off the bud stands still and nothing is measured', !told.some((what) => /^loud [1-9]/.test(what)) && await bars() === before, told.join());
  } else {
    expect('the bud listens to its player', told.includes('loud 1'), told.join());
    const drawn = new Set();
    for (let k = 0; k < 12; k++) { player.setLoud(k % 4 ? 0.1 : 0.9); await new Promise((done) => setTimeout(done, 100)); drawn.add(await bars()); }
    expect('and moves with it', drawn.size >= 6, String(drawn.size));
  }
  expect('each segment has a colour of its own', await run(`new Set($$('#slice > *').map((one) => one.getAttribute('fill') || one.style.fill)).size >= 4`), await bars());
  focused = true;
  player.setMedia([{ ...SONG, title: 'Turning Gold' }]);
  await new Promise((done) => setTimeout(done, 200));
  expect('with Focus on a new song is not announced', await run(`document.body.dataset.mode === 'rest'`));
  focused = false;
  player.setMedia([{ ...SONG, playing: false }]);
  await is('paused', `document.body.classList.contains('paused')`);
  await shot('rest-paused');
  const drawnIn = await at('#bud');
  expect('paused it draws in a little and keeps its fruit', Math.abs(drawnIn.right - drawnIn.left - 25) <= 2, JSON.stringify(drawnIn));
  player.setMedia([SONG]);
  await mode('song');

  console.log('open');
  await click('.song b');
  await mode('open');
  expect('a click opens it on glass that grows from the ball', /^48,154,660,154 34 dark right$/.test(glass.at(-1)), glass.at(-1));
  await away();
  expect('title, artist, and the line where the song is', await run(`$('.meta b').textContent === 'Slow Mornings' && $('.meta i').textContent === 'Hana Mori' && Math.abs($('.line').style.getPropertyValue('--at') - 71 / 214) < .03 && $('.line').ariaLabel === 'Position' && /^1:1\\d of 3:34$/.test($('.line').ariaValueText)`));
  const readable = async (name) => {
    const { words, faded, under, lines, bars } = await run(`{ words: paint(['#fff', getComputedStyle($('.meta i')).color]), faded: +getComputedStyle($('.meta i')).opacity, under: paint(['#fff', getComputedStyle($('.pane')).backgroundColor, 'rgba(255, 255, 255, .08)']), lines: colours.card, bars: colours.black }`);
    const line = Math.min(...lines.map((one) => contrast(one, under))), bar = Math.min(...bars.map((one) => contrast(one, [14, 14, 17]))), artist = contrast(words.map((v, i) => v * faded + under[i] * (1 - faded)), under);
    expect(`${name}: over white the artist has 4.5:1, every colour of the line 3:1, and the bud's have 3:1 on black`, artist >= 4.5 && line >= 3 && bar >= 3, [artist, line, bar].map((n) => n.toFixed(2)).join(' '));
  };
  for (const [name, cover] of Object.entries(covers)) {
    player.setCover({ id: 1, picture: cover });
    await is('the cover', `$('.tile img').complete && ['.tile img', '.song img'].every((one) => $(one).src.endsWith('${cover.slice(-40)}'))`);
    await new Promise((done) => setTimeout(done, 80));
    await readable(`${name} cover`);
    await shot(`open-${name}`, 'dark');
  }
  expect('the record has the logo of the program', await is('the logo', `$('.logo').naturalWidth >= 32 && $('.logo').src !== $('.tile img').src && !document.body.classList.contains('own')`));
  player.setMedia([{ ...SONG, exe: '' }]);
  player.setCover({ id: 1, picture: covers.navy });
  expect('a program whose file is not known has its cover there', await is('the cover', `document.body.classList.contains('own') && $('.logo').src === $('.tile img').src && $('.logo').src.endsWith('${covers.navy.slice(-40)}')`));
  player.setMedia([SONG]);
  player.setCover({ id: 1, picture: covers.orange });
  plain = true;
  await click('#ball');
  await mode('rest');
  await click('#bud');
  await mode('open');
  await both(async (theme) => { await shot(`open-plain-${theme}`, theme); });
  expect('without glass its card is opaque', await run(`document.body.classList.contains('plain') && getComputedStyle($('.pane')).backgroundColor.indexOf('/') < 0`), await run(`getComputedStyle($('.pane')).backgroundColor`));

  console.log('its keys');
  for (const [button, key] of [['#play', 'play'], ['#previous', 'previous'], ['#next', 'next']]) { await click(button); expect(key, await until('it is told', () => last() === `${key} 1`), last()); }
  expect('each has a name', await run(`['Pause', 'Previous', 'Next', 'Mute'].every((name) => $('[aria-label="' + name + '"]'))`));
  player.setMedia([{ ...SONG, next: false }]);
  expect('one that the program does not take is pale', await is('pale', `$('#next').disabled && !$('#previous').disabled`));
  player.setMedia([SONG]);
  await is('back', `!$('#next').disabled`);
  const line = await at('.line');
  mouse('mouseMove', line.left + line.width / 2, line.y);
  expect('the times stand under the line', await run(`/^1:1\\d$/.test($('#at').textContent) && $('#length').textContent === '3:34'`));
  await shot('line');
  mouse('mouseDown', line.left + line.width / 2, line.y);
  mouse('mouseMove', line.left + line.width * 0.75, line.y, { held: true });
  mouse('mouseUp', line.left + line.width * 0.75, line.y);
  expect('pulled, it winds the song once, on letting go', await until('it is told', () => last()?.startsWith('seek 1 ')) && Math.abs(last().slice(7) - 160) <= 3 && told.filter((what) => what.startsWith('seek')).length === 1, last());
  const speaker = await at('#mute');
  mouse('mouseMove', speaker.x, speaker.y);
  expect('over the speaker it says the volume', await is('60%', `$('.meta i').textContent === 'Volume 60%'`));
  await click('#mute');
  expect('a click on it mutes this player', await until('it is told', () => last() === 'mute 1 1'), last());
  player.setMedia([{ ...SONG, muted: true }]);
  expect('which is seen', await is('muted', `$('#mute').title === 'Sound on'`));
  await shot('muted');
  await click('#mute');
  expect('the next one brings the sound back', await until('it is told', () => last() === 'mute 1 0'), last());
  player.setMedia([SONG]);
  await is('sound', `$('#mute').title === 'Mute'`);
  mouse('mouseWheel', speaker.x, speaker.y, { deltaX: 0, deltaY: 120, wheelTicksY: 1 });
  expect('the mouse wheel over it sets the volume, and the line shows it', await until('it is told', () => last() === 'volume 1 65') && await run(`$('.line').ariaLabel === 'Volume'`), last());
  await away();
  expect('for a moment', await is('the artist', `$('.line').ariaLabel === 'Position' && $('.meta i').textContent === 'Hana Mori'`));
  expect('with animations on it listens how loud it is', calm !== told.includes('loud 1'));
  player.setMedia([{ ...SONG, volume: null }]);
  expect('without a volume there is no speaker', await is('none', `getComputedStyle($('#mute')).display === 'none'`));
  player.setMedia([{ ...SONG, length: 0, at: 0, seek: false }]);
  expect('in something without an end the line cannot be pulled', await is('fixed', `document.body.classList.contains('fixed') && getComputedStyle($('.times')).display === 'none' && getComputedStyle($('.fruit')).display === 'none'`));
  await shot('timeless');

  console.log('shuffle and repeat');
  expect('a program that has neither shows neither', await run(`['#shuffle', '#repeat'].every((one) => getComputedStyle($(one)).display === 'none')`));
  player.setMedia([{ ...SONG, shuffle: false, repeat: 'none' }]);
  expect('one that has them shows them, off', await is('both', `['#shuffle', '#repeat'].every((one) => getComputedStyle($(one)).display !== 'none' && $(one).ariaPressed === 'false')`));
  for (const key of ['shuffle', 'repeat']) { await click(`#${key}`); expect(key, await until('it is told', () => last() === `${key} 1`), last()); }
  player.setMedia([{ ...SONG, shuffle: true, repeat: 'track' }]);
  expect('and says what is on', await is('on', `$('#shuffle').ariaPressed === 'true' && $('#repeat').ariaPressed === 'true' && $('#repeat').title === 'Repeat one'`));
  await shot('all-keys', 'dark');

  console.log('several at once');
  player.setMedia([SONG, VIDEO]);
  player.setCover({ id: 2, picture: covers.navy });
  expect('a dot for each, and the one on show stays', await is('two dots', `$$('.dot').length === 2 && $$('.dot')[0].ariaCurrent === 'true' && $('.meta b').textContent === 'Slow Mornings' && $$('.dot')[1].title === 'A film'`));
  await shot('two');
  const wheelTo = async (deltaY) => { await new Promise((done) => setTimeout(done, 300)); mouse('mouseWheel', line.x, line.y, { deltaX: 0, deltaY, wheelTicksY: Math.sign(deltaY) }); };
  await wheelTo(-120);
  expect('the mouse wheel turns to the next, with its own cover', await is('the film', `$('.meta b').textContent === 'A film' && $$('.dot')[1].ariaCurrent === 'true' && $('.tile img').src.endsWith('${covers.navy.slice(-40)}')`));
  await click('#play');
  expect('its keys are for that one alone', await until('it is told', () => last() === 'play 2'), last());
  player.setMedia([SONG, { ...VIDEO, playing: false }]);
  expect('paused it stays on show', await is('paused', `document.body.classList.contains('paused') && $('.meta b').textContent === 'A film'`));
  await wheelTo(120);
  expect('and back', await is('the song', `$('.meta b').textContent === 'Slow Mornings' && !document.body.classList.contains('paused')`));
  await click('.dot:last-child');
  expect('a click on a dot does the same', await is('the film', `$('.meta b').textContent === 'A film'`));
  player.setMedia([SONG]);
  expect('one that ends makes room', await is('the song', `$('.meta b').textContent === 'Slow Mornings' && !$$('.dot').length`));

  console.log('long and other words');
  plain = false;
  await click('#ball');
  await mode('rest');
  await click('#bud');
  await mode('open');
  for (const [name, title, artist] of [['long', 'A very long title '.repeat(12).slice(0, 200), 'An artist with a very long name '.repeat(6)], ['right-to-left', 'أغنية الصباح الهادئ فوق البحر الأزرق الكبير', 'فيروز'], ['markup', '<img src=x onerror=alert(1)><b>bold</b>', '&amp;']]) {
    player.setMedia([{ ...SONG, title, artist }]);
    expect(`${name}: it is shown as it is, on one line`, await is('the title', `$('.meta b').textContent === ${JSON.stringify(title)} && !$('.meta b').children.length && $('.meta b').getBoundingClientRect().height < 22 && $('.meta b').getBoundingClientRect().right <= $('#mute').getBoundingClientRect().left + 1`));
    await shot(name, 'dark');
  }
  player.setMedia([{ id: 3, app: 'Talk', exe: process.execPath, only: true, playing: true, volume: 0.4 }]);
  player.setCover({ id: 3, picture: '' });
  expect('a program that only makes sound: its icon, its name and its volume', await is('it', `$('.meta b').textContent === 'Talk' && document.body.dataset.art === 'icon' && getComputedStyle($('.keys')).display === 'none' && Math.abs($('.line').style.getPropertyValue('--at') - .4) < .001`));
  await shot('sound-only', 'dark');
  player.setMedia([]);
  expect('nothing any more', await is('it', `$('.meta b').textContent === 'Nothing is playing' && document.body.dataset.art === 'fruit' && getComputedStyle($('.line')).display === 'none'`));
  await shot('open-nothing', 'dark');
  player.setMedia([SONG]);
  player.setCover({ id: 1, picture: covers.orange });

  console.log('in the hand');
  await is('the cover', `document.body.dataset.art === 'cover'`);
  const pullTo = async (selector, x, y) => {
    const from = await at(selector);
    mouse('mouseDown', from.x, from.y);
    mouse('mouseMove', from.x + 10, from.y + 10, { held: true });
    await until('the ball', () => run(`document.body.dataset.mode === 'held'`));
    await until('the cross', () => windowWith('put-away')?.isVisible());
    mouseTo('mouseMove', { x, y }, { held: true });
    await until('it is there', async () => { const ball = await at('#ball'), now = windowWith('player').getBounds(); return Math.hypot(now.x + ball.x - x, now.y + ball.y - y) < 4; });
  };
  const letGo = () => mouseTo('mouseUp', pointer);
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const PLACES = { left: { x: area.x + 90, y: middle.y }, top: { x: middle.x, y: area.y + 90 }, bottom: { x: middle.x + 300, y: area.y + area.height - 90 }, right: { x: area.x + area.width - 90, y: middle.y } };
  for (const [side, place] of Object.entries(PLACES)) {
    await pullTo('#ball', place.x, place.y);
    const near = await at('#bud');
    expect(`near the ${side} edge the frame bulges out to meet the ball`, await is('the bulge', `document.getElementById('bud').getAttribute('d') !== ''`) && near.width > 10, JSON.stringify(near));
    await shot(`held-${side}`);
    letGo();
    await mode('rest');
    const now = windowWith('player').getBounds(), hangs = { x: now.x + now.width / 2, y: now.y + now.height / 2 };
    expect(`let go, it hangs from the ${side} edge`, settings.player.side === side && (side === 'left' || side === 'right' ? Math.abs(hangs.y - place.y) <= 1 : Math.abs(hangs.x - place.x) <= 1) && (side !== 'bottom' || hangs.y === area.y + area.height), JSON.stringify([settings.player, hangs]));
    expect('and its bud is there', await is('the bud', `$('#bud').getBoundingClientRect().width > 20`));
    await shot(`rest-${side}`);
    player.setMedia([{ ...SONG, title: `Song at the ${side}` }]);
    await mode('song');
    await shot(`song-${side}`);
    await click('.song b');
    expect('a click on the song opens it', await mode('open'));
    await shot(`open-${side}`);
  }
  await pullTo('#ball', middle.x, middle.y);
  expect('far from every edge there is only the ball', await is('no bulge', `document.getElementById('bud').getAttribute('d') === ''`));
  await shot('held');
  const cross = { x: area.x + area.width / 2, y: area.y + area.height - 60 };
  mouseTo('mouseMove', cross, { held: true });
  await is('the cross lights up', `$('#cross').classList.contains('near')`, 'put-away');
  letGo();
  expect('let go over the cross, Music is off', await until('it goes', () => !windowWith('player') && !windowWith('put-away')) && !player.isOn() && settings.player.shown === false && music.at(-1) === false);

  console.log('full screen, and the helper gone');
  player.toggle();
  player.setMedia([SONG]);
  await mode('song');
  await mode('rest');
  await run(still);
  const usual = await at('#bud'), whole = screen.getPrimaryDisplay().bounds, there = screen.dipToScreenPoint({ x: whole.x + whole.width / 2, y: whole.y + whole.height / 2 });
  player.setFull([[there.x, there.y]]);
  await run(still);
  const small = await at('#bud');
  expect('over a program that fills its screen it stays, only smaller', windowWith('player').isVisible() && Math.abs(small.width - 20) <= 2 && small.width < usual.width, JSON.stringify([small.width, usual.width]));
  await shot('rest-quiet');
  player.setMedia([{ ...SONG, title: 'Evening' }]);
  await new Promise((done) => setTimeout(done, 200));
  expect('a new song is not announced there', await run(`document.body.dataset.mode === 'rest'`));
  await click('#bud');
  expect('a click opens it there too', await mode('open'));
  player.setFull([]);
  await mode('rest');
  await away();
  const asUsual = () => until('its usual size', async () => Math.abs((await at('#bud')).width - usual.width) <= 2);
  expect('afterwards it is as before', await asUsual(), JSON.stringify([(await at('#bud')).width, usual.width]));
  player.setFull([[there.x + 100000, there.y]]);
  await run(still);
  expect('a program that fills another screen changes nothing', Math.abs((await at('#bud')).width - usual.width) <= 2, JSON.stringify([(await at('#bud')).width, usual.width]));
  player.toggle();
  expect('switched off, nothing is measured any more', !told.some((what) => /^loud [1-9]/.test(what)) || told.filter((what) => what.startsWith('loud')).at(-1) === 'loud 0', told.join());
  broken = true;
  player.toggle();
  player.setMedia([SONG]);
  player.toggle();
  broken = false;
  player.toggle();
  player.setMedia([SONG]);
  expect('and on again it is seen, also after a window that could not be opened', await until('it is there', () => windowWith('player')?.isVisible()));
  player.lost();
  expect('without the helper it is off', !windowWith('player') && !player.isOn());
  finish();
}).catch((e) => { console.error(e); finish(2); });
