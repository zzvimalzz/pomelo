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
  const SONG = { app: 'Browser', exe: process.execPath, title: 'Slow Mornings', artist: 'Hana Mori', only: false, playing: true, at: 71, length: 214, previous: true, next: true, seek: true, volume: 0.6 };

  const settings = { player: { shown: false } }, told = [], glass = [], music = [];
  let focused = false, ink = 'light', broken = false;
  const player = createPlayer({
    openWindow: (page, options, onMade) => { if (broken) return; const win = createFloatingWindow(options); win.setIgnoreMouseEvents(true); onMade(win); win.loadFile(page); }, fruit: path.join(__dirname, '..', '..', 'assets', 'icon.png'), isFocused: () => focused,
    getSaved: () => settings.player, save: (patch) => { settings.player = { ...settings.player, ...patch }; },
    glass: { on: (window, ...place) => { glass.push(place.join(' ')); setImmediate(() => player.setGlass(ink === 'plain' ? { window, on: false } : { window, on: true, ink })); }, off: () => {} },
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
  const away = () => mouse('mouseMove', 380, 395);
  const last = () => told.at(-1);
  const area = screen.getPrimaryDisplay().workArea;

  console.log('switched on');
  expect('it is off until Music is chosen', !player.isOn() && !windowWith('player'));
  player.toggle();
  expect('then it asks what is playing', player.isOn() && music.join() === 'true' && settings.player.shown === true);
  player.setMedia(null);
  await mode('song');
  expect('with nothing playing it says so', await is('the words', `$('.song b').textContent === 'Nothing is playing' && $('.song img').naturalWidth > 0 && document.body.dataset.art === 'fruit'`));
  await shot('nothing');
  const b = windowWith('player').getBounds();
  expect('at the right edge of the main screen, half of its window beyond it', b.width === WINDOW.width && b.x + b.width / 2 === area.x + area.width, JSON.stringify(b));
  expect('and goes', await until('no window', () => !windowWith('player')));

  console.log('a song');
  player.setMedia(SONG);
  player.setCover(covers.orange);
  await mode('song');
  expect('a new song pours out of the edge with its title and artist', await is('the words', `$('.song b').textContent === 'Slow Mornings' && $('.song i').textContent === 'Hana Mori' && document.body.dataset.art === 'cover' && $('.song img').naturalWidth === 300`));
  await shot('song-right');
  expect('and flows back', await mode('rest'));
  await both((theme) => shot(`rest-${theme}`, theme));
  const bud = await at('#bud');
  expect('the bud is about 28 px deep', Math.abs(bud.right - bud.left - 29) <= 2, JSON.stringify(bud));
  await until('it is told', async () => last() !== 'loud on');
  expect('at rest nothing is measured', last() !== 'loud on', told.join());
  focused = true;
  player.setMedia({ ...SONG, title: 'Turning Gold' });
  await new Promise((done) => setTimeout(done, 200));
  expect('with Focus on a new song is not announced', await run(`document.body.dataset.mode === 'rest'`));
  focused = false;
  player.setMedia({ ...SONG, playing: false });
  await is('paused', `document.body.classList.contains('paused')`);
  await shot('rest-paused');
  const drawnIn = await at('#bud');
  expect('paused it draws in', Math.abs(drawnIn.right - drawnIn.left - 14) <= 2, JSON.stringify(drawnIn));
  player.setMedia(SONG);
  await mode('song');

  console.log('open');
  await click('.song b');
  await mode('open');
  expect('a click opens it on glass that grows from the ball', /^44,158,406,158 42 right 86$/.test(glass.at(-1)), glass.at(-1));
  await away();
  expect('title, artist, and the line where the song is', await run(`$('.meta b').textContent === 'Slow Mornings' && $('.meta i').textContent === 'Hana Mori' && Math.abs($('.line').style.getPropertyValue('--at') - 71 / 214) < .03 && $('.line').ariaLabel === 'Position' && /^1:1\\d of 3:34$/.test($('.line').ariaValueText)`));
  const reads = async (what, on, theme) => {
    const { words, hue } = await run(`{ words: paint(['${on}', getComputedStyle($('.meta i')).color]), hue: paint(['${on}', getComputedStyle($('.fill')).backgroundColor]) }`);
    const faded = await run(`+getComputedStyle($('.meta i')).opacity`), under = await run(`paint(['${on}'])`), seen = words.map((v, i) => v * faded + under[i] * (1 - faded));
    expect(`${what}: the artist has 4.5:1 or more, the line 3:1`, contrast(seen, under) >= 4.5 && contrast(hue, under) >= 3, `${theme} ${contrast(seen, under).toFixed(2)} ${contrast(hue, under).toFixed(2)}`);
  };
  const GLASS = { light: 'rgb(105, 105, 105)', dark: 'rgb(191, 191, 191)' };
  for (const [name, cover] of Object.entries(covers)) {
    player.setCover(cover);
    await is('the cover', `$('.cover').complete && $('.cover').src.endsWith('${cover.slice(-40)}') && document.body.style.getPropertyValue('--on-dark') !== ''`);
    await new Promise((done) => setTimeout(done, 50));
    for (const tone of ['light', 'dark']) {
      ink = tone;
      await click('#ball');
      await mode('rest');
      await click('#bud');
      await mode('open');
      await reads(`${name} cover, ${tone} ink on the hardest glass`, GLASS[tone], tone);
      if (name === 'orange') await shot(`open-${tone}-ink`, tone === 'light' ? 'dark' : 'light');
    }
    const slice = await run(`paint(['#0e0e11', getComputedStyle($('.slice')).fill])`);
    expect(`${name} cover: the segments have 3:1 on black`, contrast(slice, [14, 14, 17]) >= 3, contrast(slice, [14, 14, 17]).toFixed(2));
  }
  player.setCover(covers.orange);
  ink = 'plain';
  await click('#ball');
  await mode('rest');
  await click('#bud');
  await mode('open');
  await both(async (theme) => { await shot(`open-plain-${theme}`, theme); await reads('without glass', theme === 'dark' ? '#2c2c30' : '#fff', theme); });

  console.log('its keys');
  for (const [button, key] of [['#play', 'play'], ['#previous', 'previous'], ['#next', 'next']]) { await click(button); expect(key, await until('it is told', () => last() === key), last()); }
  expect('each has a name', await run(`['Pause', 'Previous', 'Next', 'Volume'].every((name) => $('[aria-label="' + name + '"]'))`));
  player.setMedia({ ...SONG, next: false });
  expect('one that the program does not take is pale', await is('pale', `$('#next').disabled && !$('#previous').disabled`));
  player.setMedia(SONG);
  await is('back', `!$('#next').disabled`);
  const line = await at('.line');
  mouse('mouseMove', line.left + line.width / 2, line.y);
  expect('under the pointer the line says the time', await is('the time', `/^1:1\\d of 3:34$/.test($('.meta i').textContent)`), await run(`$('.meta i').textContent`));
  await shot('line');
  mouse('mouseDown', line.left + line.width / 2, line.y);
  mouse('mouseMove', line.left + line.width * 0.75, line.y, { held: true });
  mouse('mouseUp', line.left + line.width * 0.75, line.y);
  expect('pulled, it winds the song once, on letting go', await until('it is told', () => last()?.startsWith('seek ')) && Math.abs(last().slice(5) - 160) <= 3 && told.filter((what) => what.startsWith('seek')).length === 1, last());
  await click('#sound');
  await is('the volume', `document.body.classList.contains('sounding')`);
  mouse('mouseMove', line.left + 10, line.y);
  expect('the speaker turns the line into the volume', await is('60%', `$('.meta i').textContent === '60%'`));
  await shot('volume');
  mouse('mouseDown', line.left + line.width / 4, line.y);
  mouse('mouseUp', line.left + line.width / 4, line.y);
  expect('which it then sets', await until('it is told', () => last() === 'volume 25'), last());
  await click('#sound');
  await away();
  mouse('mouseWheel', 200, 200, { deltaX: 0, deltaY: 120, wheelTicksY: 1 });
  expect('the mouse wheel does too, and shows it', await until('it is told', () => last() === 'volume 30') && await run(`document.body.classList.contains('sounding')`), last());
  expect('for a moment', await is('the artist', `!document.body.classList.contains('sounding') && $('.meta i').textContent === 'Hana Mori'`));
  expect('open, and with animations on, it listens how loud it is', (await run(`matchMedia('(prefers-reduced-motion: reduce)').matches`)) !== told.includes('loud on'));
  player.setMedia({ ...SONG, volume: null });
  expect('without a volume there is no speaker', await is('none', `getComputedStyle($('#sound')).display === 'none'`));
  player.setMedia({ ...SONG, length: 0, at: 0, seek: false });
  expect('something without an end has no line', await is('none', `getComputedStyle($('.line')).display === 'none'`));
  await shot('timeless');

  console.log('long and other words');
  ink = 'light';
  await click('#ball');
  await mode('rest');
  await click('#bud');
  await mode('open');
  for (const [name, title, artist] of [['long', 'A very long title '.repeat(12).slice(0, 200), 'An artist with a very long name '.repeat(6)], ['right-to-left', 'أغنية الصباح الهادئ فوق البحر الأزرق الكبير', 'فيروز'], ['markup', '<img src=x onerror=alert(1)><b>bold</b>', '&amp;']]) {
    player.setMedia({ ...SONG, title, artist });
    expect(`${name}: it is shown as it is, on one line`, await is('the title', `$('.meta b').textContent === ${JSON.stringify(title)} && !$('.meta b').children.length && $('.meta b').getBoundingClientRect().height < 20 && $('.meta b').getBoundingClientRect().right <= $('#sound').getBoundingClientRect().left + 1`));
    await shot(name, 'dark');
  }
  player.setMedia({ app: 'Talk', exe: process.execPath, only: true, playing: true, volume: 0.4 });
  player.setCover('');
  expect('a program that only makes sound: its icon, its name and its volume', await is('it', `$('.meta b').textContent === 'Talk' && document.body.dataset.art === 'icon' && getComputedStyle($('.keys')).display === 'none' && Math.abs($('.line').style.getPropertyValue('--at') - .4) < .001`));
  await shot('sound-only', 'dark');
  player.setMedia(null);
  expect('nothing any more', await is('it', `$('.meta b').textContent === 'Nothing is playing' && document.body.dataset.art === 'fruit' && getComputedStyle($('.line')).display === 'none'`));
  await shot('open-nothing', 'dark');
  player.setMedia(SONG);
  player.setCover(covers.orange);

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
    player.setMedia({ ...SONG, title: `Song at the ${side}` });
    await mode('song');
    await shot(`song-${side}`);
    await click('.song b');
    await mode('open');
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
  player.setMedia(SONG);
  await mode('song');
  player.setFull(true);
  expect('a program that fills the screen hides it', !windowWith('player').isVisible());
  player.setFull(false);
  expect('and it comes back', windowWith('player').isVisible());
  await run(still);
  await click('#bud');
  await mode('open');
  await until('it listens', async () => last() === 'loud on' || run(`matchMedia('(prefers-reduced-motion: reduce)').matches`));
  player.setFull(true);
  player.toggle();
  expect('switched off while it is hidden, nothing is measured any more', last() === 'loud off', last());
  broken = true;
  player.toggle();
  player.setMedia(SONG);
  player.toggle();
  broken = false;
  player.toggle();
  player.setMedia(SONG);
  expect('and on again it is seen, also after a window that could not be opened', await until('it is there', () => windowWith('player')?.isVisible()));
  player.lost();
  expect('without the helper it is off', !windowWith('player') && !player.isOn());
  finish();
}).catch((e) => { console.error(e); finish(2); });
