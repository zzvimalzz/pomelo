// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the real window of the player: every state, at the four sides, in both themes, and what its keys and a pull do.
//   npx electron test/ui/player-shot.js
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, nativeImage, nativeTheme, screen } = require('electron');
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
  const shrunk = (cover) => nativeImage.createFromBuffer(Buffer.from(cover, 'base64')).resize({ height: 256, quality: 'best' }).toDataURL().slice(-40);
  const SONG = { id: 1, app: 'Browser', exe: process.execPath, title: 'Slow Mornings', artist: 'Hana Mori', only: false, playing: true, at: 71, length: 214, previous: true, next: true, seek: true, shuffle: null, repeat: null, volume: 0.6, muted: false };
  const VIDEO = { ...SONG, id: 2, title: 'A film', artist: 'Cinema' };

  const KEYS = ['shuffle', 'previous', 'play', 'next', 'repeat', 'mute', 'times'];
  const settings = { player: { shown: false }, playerKeys: KEYS, playerColour: 'cover', playerSongs: true }, told = [], glass = [], music = [];
  let leaves = null, made = null, focused = false, plain = false, broken = false;
  const create = () => createPlayer({
    openWindow: (page, options, onMade) => { if (broken) return; const win = createFloatingWindow(options); win.setIgnoreMouseEvents(true); made?.(win); onMade(win); win.loadFile(page); }, fruit: path.join(__dirname, '..', '..', 'assets', 'icon.png'), isFocused: () => focused,
    getSettings: () => settings, getSaved: () => settings.player, save: (patch) => { settings.player = { ...settings.player, ...patch }; },
    glass: { on: (window, ...place) => { glass.push(place.join(' ')); setImmediate(() => player.setGlass({ window, on: !plain })); }, off: () => {} },
    media: { on: (on) => music.push(on), tell: (...what) => { told.push(what.join(' ')); if (what.join(' ') === 'tag off') leaves?.(); } },
  });
  let player = create();
  const windowWith = (page) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().endsWith(`/${page}.html`));
  const run = (code, page = 'player') => windowWith(page).webContents.executeJavaScript(`(() => { ${SEEN} const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]; return (${code}); })()`);
  const is = (what, code, page) => until(what, async () => !!windowWith(page ?? 'player') && run(code, page).catch(() => false));
  const still = 'new Promise((done) => { let last = ""; const look = () => { const now = document.getElementById("bud").getAttribute("d"); if (now === last && !document.getAnimations().length) requestAnimationFrame(() => requestAnimationFrame(() => done(true))); else { last = now; setTimeout(look, 60); } }; look(); })';
  const mode = (name) => is(name, `document.body.dataset.mode === '${name}'`);
  const shot = async (name, theme = 'light', page = 'player') => {
    if (page === 'player') await run(still);
    fs.writeFileSync(path.join(out, `player-${name}.png`), await sharp((await windowWith(page).webContents.capturePage()).toPNG()).flatten({ background: BACK[theme] }).toBuffer());
  };
  const both = async (each) => { for (const theme of ['dark', 'light']) { nativeTheme.themeSource = theme; await is(`the ${theme} theme`, `matchMedia('(prefers-color-scheme: ${theme})').matches`); await each(theme); } };
  const at = (selector, page) => run(`(() => { const r = $('${selector}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; })()`, page);

  const pointer = { x: 0, y: 0 };
  screen.getCursorScreenPoint = () => ({ ...pointer });
  const mouse = (type, x, y, more = {}) => {
    const { x: left, y: top } = windowWith('player').getBounds(), at = { x: Math.round(x), y: Math.round(y) };
    Object.assign(pointer, { x: left + at.x, y: top + at.y });
    windowWith('player').webContents.sendInputEvent({ type, ...at, globalX: pointer.x, globalY: pointer.y, button: 'left', clickCount: 1, modifiers: more.held ? ['leftButtonDown'] : [], ...more });
  };
  const mouseTo = (type, { x, y }, more) => { const b = windowWith('player').getBounds(); mouse(type, x - b.x, y - b.y, more); };
  const click = async (selector) => { const { x, y } = await at(selector); mouse('mouseMove', x, y); mouse('mouseDown', x, y); mouse('mouseUp', x, y); };
  const clickBud = async () => { await is('the bud', `$('#bud').getBoundingClientRect().width > 15`); await run(still); await click('#bud'); };
  const away = () => mouse('mouseMove', 8, 8);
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
  expect('at the right edge of the main screen, and not beyond it', b.width === WINDOW.width && b.x + b.width === area.x + area.width, JSON.stringify(b));
  expect('and leaves the bud with its fruit at the edge', await mode('rest') && await is('the bud', `Math.abs($('#bud').getBoundingClientRect().width - 25) <= 2`) && windowWith('player').isVisible());
  await until('the helper is asked for it', () => told.some((what) => what.startsWith('tag on')));
  player.onTag('drawn');
  player.setMedia([]);
  expect('also when it rests and nothing begins to play', !windowWith('player') && player.isOn() && last() !== 'tag off', last());

  console.log('a song');
  player.setMedia([SONG]);
  player.setCover({ id: 1, picture: covers.orange });
  await mode('song');
  expect('a new song pours out of the edge with its title and artist', await is('the words', `$('.song b').textContent === 'Slow Mornings' && $('.song i').textContent === 'Hana Mori' && document.body.dataset.art === 'cover' && $('.song img').naturalWidth === 256`));
  await shot('song-right');
  expect('and flows back', await mode('rest'));
  await both((theme) => shot(`rest-${theme}`, theme));
  const bud = await at('#bud');
  expect('the bud is about 28 px deep', Math.abs(bud.right - bud.left - 29) <= 2, JSON.stringify(bud));
  const calm = await run(`matchMedia('(prefers-reduced-motion: reduce)').matches`), bars = () => run(`document.getElementById('slice').innerHTML`);
  if (calm) {
    const before = await bars();
    for (const loud of [0.1, 0.9]) { player.setLoud({ id: 1, level: loud }); await new Promise((done) => setTimeout(done, 150)); }
    expect('with animations off the bud stands still and nothing is measured', !told.some((what) => /^loud [1-9]/.test(what)) && await bars() === before, told.join());
  } else {
    expect('the bud listens to its player', told.includes('loud 1'), told.join());
    const drawn = new Set();
    for (let k = 0; k < 12; k++) { player.setLoud({ id: 1, level: k % 4 ? 0.1 : 0.9 }); await new Promise((done) => setTimeout(done, 100)); drawn.add(await bars()); }
    expect('and moves with it', drawn.size >= 6, String(drawn.size));
  }
  expect('each segment has a colour of its own', await run(`new Set($$('#slice > *').map((one) => one.getAttribute('fill') || one.style.fill)).size >= 4`), await bars());
  focused = true;
  player.setMedia([{ ...SONG, title: 'Turning Gold' }]);
  await new Promise((done) => setTimeout(done, 200));
  expect('with Focus on a new song is not announced', await run(`document.body.dataset.mode === 'rest'`));
  focused = false;
  settings.playerSongs = false;
  player.setMedia([{ ...SONG, title: 'Quiet Rivers' }]);
  await new Promise((done) => setTimeout(done, 200));
  expect('nor when the user does not want new songs shown', await run(`document.body.dataset.mode === 'rest' && $('.meta b').textContent === 'Quiet Rivers'`));
  settings.playerSongs = true;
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
  expect('a click opens it on glass that grows from the ball', /^74,54,110,54 34 dark right$/.test(glass.at(-1)), glass.at(-1));
  await away();
  expect('title, artist, and the line where the song is', await run(`$('.meta b').textContent === 'Slow Mornings' && $('.meta i').textContent === 'Hana Mori' && Math.abs($('.line').ariaValueNow - 33) <= 2 && $('.line').ariaLabel === 'Position' && /^1:1\\d of 3:34$/.test($('.line').ariaValueText)`));
  const readable = async (name) => {
    const { words, faded, under, lines, bars } = await run(`(() => {
      const card = $('#card'), to = Object.assign(document.createElement('canvas'), { width: card.width, height: card.height }).getContext('2d'), k = card.width / card.clientWidth;
      to.fillStyle = '#fff';
      to.fillRect(0, 0, card.width, card.height);
      to.drawImage(card, 0, 0);
      const { data } = to.getImageData(130 * k, 12 * k, 200 * k, 62 * k), under = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) under[c] = Math.max(under[c], data[i + c]);
      return { words: paint(['#fff', getComputedStyle($('.meta i')).color]), faded: +getComputedStyle($('.meta i')).opacity, under, lines: record.colours.card, bars: record.colours.black };
    })()`);
    const line = Math.min(...lines.map((one) => contrast(one, under))), bar = Math.min(...bars.map((one) => contrast(one, [14, 14, 17]))), artist = contrast(words.map((v, i) => v * faded + under[i] * (1 - faded)), under);
    expect(`${name}: over white the artist has 4.5:1, every colour of the line 3:1, and the bud's have 3:1 on black`, artist >= 4.5 && line >= 3 && bar >= 3, [artist, line, bar].map((n) => n.toFixed(2)).join(' '));
  };
  for (const [name, cover] of Object.entries(covers)) {
    player.setCover({ id: 1, picture: cover });
    await is('the cover', `$('.cover img').complete && ['.cover img', '.song img'].every((one) => $(one).src.endsWith('${shrunk(cover)}'))`);
    await new Promise((done) => setTimeout(done, 80));
    await readable(`${name} cover`);
    await shot(`open-${name}`, 'dark');
  }
  const label = () => run(`$('.label').toDataURL()`), marks = [await label()];
  expect('the record is drawn, with the logo of the program', await run(`['.disk', '.label', '.ring'].every((one) => $(one).getContext('2d').getImageData(0, 0, $(one).width, $(one).height).data.some(Boolean))`));
  player.setMedia([{ ...SONG, exe: '' }]);
  player.setCover({ id: 1, picture: covers.navy });
  expect('a program whose file is not known has its cover there', await until('another label', async () => (await label()) !== marks[0]));
  player.setMedia([SONG]);
  player.setCover({ id: 1, picture: covers.orange });
  plain = true;
  await click('#ball');
  await mode('rest');
  await clickBud();
  await mode('open');
  await both(async (theme) => { await shot(`open-plain-${theme}`, theme); });
  const cover = () => run(`$('#card').getContext('2d').getImageData($('#card').width / 2, $('#card').height / 2, 1, 1).data[3]`);
  expect('without glass its card is opaque', await cover() === 255, String(await cover()));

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
  expect('over the line it says the time there', await is('the tip', `$('.line').classList.contains('over') && $('.tip').textContent === '1:47'`), await run(`$('.tip').textContent`));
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
  expect('in something without an end the line cannot be pulled', await is('fixed', `$('.line').classList.contains('fixed') && getComputedStyle($('.times')).display === 'none' && getComputedStyle($('.fruit')).display === 'none'`));
  await shot('timeless');

  console.log('shuffle and repeat');
  expect('a program that has neither shows neither', await run(`['#shuffle', '#repeat'].every((one) => getComputedStyle($(one)).display === 'none')`));
  player.setMedia([{ ...SONG, shuffle: false, repeat: 'none' }]);
  expect('one that has them shows them, off', await is('both', `['#shuffle', '#repeat'].every((one) => getComputedStyle($(one)).display !== 'none' && $(one).ariaPressed === 'false')`));
  for (const key of ['shuffle', 'repeat']) { await click(`#${key}`); expect(key, await until('it is told', () => last() === `${key} 1`), last()); }
  player.setMedia([{ ...SONG, shuffle: true, repeat: 'track' }]);
  expect('and says what is on', await is('on', `$('#shuffle').ariaPressed === 'true' && $('#repeat').ariaPressed === 'true' && $('#repeat').title === 'Repeat one'`));
  await shot('all-keys', 'dark');

  console.log('the controls the user wants');
  const row = () => run(`[...$$('.keys .key, #mute, #times')].filter((one) => one.getClientRects().length).map((one) => one.id).join()`);
  const middles = () => run(`[...$$('.keys .key')].filter((one) => one.getClientRects().length).map((one) => { const r = one.getBoundingClientRect(); return r.left + r.width / 2 - $('#deck').getBoundingClientRect().left; })`);
  const wants = async (keys) => {
    settings.playerKeys = keys;
    player.draw();
    const shown = [...keys.filter((key) => !['mute', 'times'].includes(key)), ...['times', 'mute'].filter((key) => keys.includes(key))].join();
    return [await until('the controls', async () => [...(await row()).split(',')].sort().join() === [...shown.split(',')].sort().join()), await row(), await middles()];
  };
  const ring = () => run(`(() => { const canvas = $('#card'), k = canvas.width / canvas.clientWidth, play = $('#play').getBoundingClientRect(), x = play.left + play.width / 2 - $('#deck').getBoundingClientRect().left; const light = (at) => { const [r, g, b] = canvas.getContext('2d').getImageData(Math.round(at * k), Math.round(105 * k), 1, 1).data; return r + g + b; }; return light(x - 18) > 250 && light(x + 18) > 250 && light(x) < 90; })()`);
  const shipped = await wants(KEYS);
  expect('as Pomelo comes, Play is in the middle and the others stand evenly beside it', shipped[2].join() === '139,183.5,232,280.5,325', shipped[2].join());
  for (const key of KEYS.filter((one) => one !== 'play')) {
    const [gone, now] = await wants(KEYS.filter((one) => one !== key));
    expect(`without ${key}: it is gone and the keyboard cannot reach it`, gone && !now.split(',').includes(key) && await run(`(() => { const one = $('#${key}'); one.focus(); return document.activeElement !== one && (!one.parentNode.matches('.keys') || one.hidden); })()`), now);
    expect(`without ${key}: the ring is round Play`, await until('the ring', ring));
    await shot(`without-${key}`, 'dark');
  }
  const [, alone, [centre]] = await wants(['play']);
  expect('only Play left, it stands in the middle with its ring', alone === 'play' && Math.abs(centre - 232) < 1 && await until('the ring', ring), centre);
  await shot('only-play', 'dark');
  const [, , places] = await wants(['play', 'next', 'previous', 'repeat', 'times']);
  expect('another order: Tab and the eye go the same way', await run(`[...$$('.keys .key:not([hidden])')].map((one) => one.id).join()`) === 'play,next,previous,repeat' && places.every((x, i) => !i || x > places[i - 1]), places.join());
  expect('and the ring goes with Play', await until('the ring', ring));
  await shot('other-order', 'dark');
  await click('#previous');
  expect('a key that was moved does what it did', await until('it is told', () => last() === 'previous 1'), last());
  await wants(KEYS);

  console.log('colours and new songs');
  const coloured = () => run(`JSON.stringify(record.colours) === JSON.stringify(window.pomeloCover.fruit)`);
  expect('the colours come from the cover', !(await coloured()));
  settings.playerColour = 'pomelo';
  player.recolour();
  expect('or are those of Pomelo, in the open player at once', await until('the colours', coloured) && await run(`document.body.dataset.art === 'cover'`));
  await run('new Promise((done) => setTimeout(done, 200))');
  await shot('pomelo-colours', 'dark');
  settings.playerColour = 'cover';
  player.recolour();
  expect('and back', await until('the colours', async () => !(await coloured())));

  console.log('several at once');
  player.setMedia([SONG, VIDEO]);
  player.setCover({ id: 2, picture: covers.navy });
  expect('a dot for each, and the one on show stays', await is('two dots', `$$('.dot').length === 2 && $$('.dot')[0].ariaCurrent === 'true' && $('.meta b').textContent === 'Slow Mornings' && $$('.dot')[1].title === 'A film'`));
  await shot('two');
  const wheelTo = async (deltaY) => { await new Promise((done) => setTimeout(done, 300)); mouse('mouseWheel', line.x, line.y, { deltaX: 0, deltaY, wheelTicksY: Math.sign(deltaY) }); };
  await wheelTo(-120);
  expect('the mouse wheel turns to the next, with its own cover', await is('the film', `$('.meta b').textContent === 'A film' && $$('.dot')[1].ariaCurrent === 'true' && $('.cover img').src.endsWith('${shrunk(covers.navy)}')`));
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
  const beside = (x, y) => { const now = windowWith('player').getBounds(); player.pressedAt(screen.dipToScreenPoint({ x: now.x + x, y: now.y + y })); };
  beside(300, 120);
  await new Promise((done) => setTimeout(done, 100));
  expect('a click in the open player leaves it open', await run(`document.body.dataset.mode === 'open'`));
  beside(-300, 40);
  expect('a click anywhere else folds it', await mode('rest'));
  await clickBud();
  await mode('open');
  for (const [name, title, artist] of [['long', 'A very long title '.repeat(12).slice(0, 200), 'An artist with a very long name '.repeat(6)], ['right-to-left', 'أغنية الصباح الهادئ فوق البحر الأزرق الكبير', 'فيروز'], ['markup', '<img src=x onerror=alert(1)><b>bold</b>', '&amp;']]) {
    player.setMedia([{ ...SONG, title, artist }]);
    expect(`${name}: it is shown as it is, on one line`, await is('the title', `$('.meta b').textContent === ${JSON.stringify(title)} && !$('.meta b').children.length && $('.meta b').getBoundingClientRect().height < 22 && $('.meta b').getBoundingClientRect().right <= $('#mute').getBoundingClientRect().left + 1`));
    await shot(name, 'dark');
  }
  player.setMedia([{ id: 3, app: 'Talk', exe: process.execPath, only: true, playing: true, volume: 0.4 }]);
  player.setCover({ id: 3, picture: '' });
  expect('a program that only makes sound: its icon, its name and its volume', await is('it', `$('.meta b').textContent === 'Talk' && document.body.dataset.art === 'icon' && getComputedStyle($('.keys')).display === 'none' && $('.line').ariaValueNow === '40'`));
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
    await until('it is there', async () => { const ball = await at('#ball', 'carry'), now = windowWith('carry').getBounds(); return Math.hypot(now.x + ball.x - x, now.y + ball.y - y) < 12; });
  };
  const letGo = () => mouseTo('mouseUp', pointer);
  const middle = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const PLACES = { left: { x: area.x + 90, y: middle.y }, top: { x: area.x + 180, y: area.y + 90 }, bottom: { x: middle.x + 300, y: area.y + area.height - 90 }, right: { x: area.x + area.width - 90, y: middle.y } };
  for (const [side, place] of Object.entries(PLACES)) {
    await pullTo('#ball', place.x, place.y);
    const bulge = await is('the bulge', `(({ width, height }) => Math.min(width, height) > 10)($('#bud').getBoundingClientRect())`, 'carry'), near = await at('#bud', 'carry');
    expect(`near the ${side} edge the frame bulges out to meet the ball`, bulge, JSON.stringify(near));
    expect('and the player itself is not seen', await run(`['.pane', '.ball'].every((one) => +getComputedStyle($(one)).opacity < .01 || document.getAnimations().length) && document.body.dataset.mode === 'held'`));
    await shot(`held-${side}`, 'light', 'carry');
    letGo();
    await mode('rest');
    expect('let go, its bud springs out', await is('the bud', `$('#bud').getBoundingClientRect().width > 20`));
    const now = windowWith('player').getBounds(), there = await at('#bud'), hangs = { x: now.x + there.x, y: now.y + there.y };
    expect(`and hangs from the ${side} edge`, settings.player.side === side && (side === 'left' || side === 'right' ? Math.abs(hangs.y - place.y) <= 1 : Math.abs(hangs.x - place.x) <= 1) && ({ left: now.x === area.x, right: now.x + now.width === area.x + area.width, top: now.y === area.y, bottom: now.y + now.height === area.y + area.height })[side], JSON.stringify([settings.player, hangs]));
    await shot(`rest-${side}`);
    player.setMedia([{ ...SONG, title: `Song at the ${side}` }]);
    await mode('song');
    await shot(`song-${side}`);
    await click('.song b');
    expect('a click on the song opens it', await mode('open'));
    await shot(`open-${side}`);
  }
  await pullTo('#ball', middle.x + 100, area.y + 60);
  expect('near the middle of the upper edge the black tag opens a place for it, and nothing bulges', await until('the place', () => last()?.startsWith('tag room ')) && await is('no bulge', `document.getElementById('bud').getAttribute('d') === ''`, 'carry'), last());
  mouseTo('mouseMove', { x: middle.x + 100, y: middle.y }, { held: true });
  expect('which closes when it is taken away', await until('it closes', () => last() === 'tag off'));
  mouseTo('mouseMove', { x: middle.x + 100, y: area.y + 60 }, { held: true });
  await until('the place', () => last()?.startsWith('tag room '));
  letGo();
  expect('let go there it is a part of that tag', await until('it is asked for', () => /^tag on \d+ \d+ 28 30 24 16 tag playing /.test(last())) && settings.player.side === 'top' && settings.player.x === middle.x, last());
  expect('and the page draws no bud', await mode('rest') && await is('no bud', `$('#bud').getAttribute('d') === ''`));
  player.onTag('drawn');
  await until('no window', () => !windowWith('player'));
  player.setMedia([{ ...SONG, title: 'In the tag 🎵' }]);
  const words = () => told.filter((what) => what.startsWith('tag says ')).at(-1)?.split(' ');
  expect('a new song is told to the helper', await until('the words', () => words()?.[3] === 'show') && Buffer.from(words()[2], 'base64').toString() === 'In the tag\nHana Mori', String(words()));
  expect('and opens no window', !windowWith('player') && player.isOn());
  player.onTag('click');
  expect('a click opens the player below the tag', await mode('open') && (await at('.pane')).top >= 38 && !told.slice(told.indexOf(words().join(' '))).includes('tag off'));
  await shot('open-in-tag');
  player.onTag('click');
  expect('and another one folds it', await mode('rest'));
  player.onTag('click');
  await mode('open');
  await pullTo('#ball', middle.x, middle.y);
  expect('taken out, its part goes', await until('it goes', () => last() === 'tag off'), last());
  expect('far from every edge there is only the ball', await is('no bulge', `document.getElementById('bud').getAttribute('d') === ''`, 'carry'));
  await shot('held', 'light', 'carry');
  const cross = { x: area.x + area.width / 2, y: area.y + area.height - 60 };
  mouseTo('mouseMove', cross, { held: true });
  await is('the cross lights up', `$('#cross').classList.contains('near')`, 'put-away');
  letGo();
  expect('let go over the cross, Music is off', await until('it goes', () => !windowWith('player') && !windowWith('put-away')) && !player.isOn() && settings.player.shown === false && music.at(-1) === false);

  console.log('left alone');
  Object.assign(settings.player, { side: 'right', x: area.x + area.width, y: middle.y });
  player.toggle();
  player.setMedia([SONG]);
  player.setCover({ id: 1, picture: covers.orange });
  await mode('song');
  await mode('rest');
  const resting = await at('#bud');
  mouse('mouseMove', resting.x, resting.y);
  expect('the pointer on the bud opens the empty window it is carried in', await until('the window', () => windowWith('carry')?.isVisible()) && await is('nothing in it', `document.body.style.visibility === 'hidden'`, 'carry'));
  await away();
  expect('and off it that window goes again', await until('it goes', () => !windowWith('carry')));
  const asked = () => told.filter((what) => what.startsWith('tag on')).at(-1), tags = () => told.filter((what) => what.startsWith('tag on')).length;
  const put = async () => { const before = tags(); return until('the tag', () => tags() > before, 9000); };
  expect('after a while the helper is asked to draw the bud', await put() && /^tag on \d+ \d+ 28 30 24 16 right playing (light|dark)( [0-9a-f]{6}){12}$/.test(asked()), asked());
  expect('until it has, the window stays', windowWith('player').isVisible());
  player.onTag('drawn');
  expect('then it is closed', await until('no window', () => !windowWith('player')) && player.isOn());
  player.onTag('over');
  expect('the pointer over the bud brings it back, and the bud of the helper goes', await until('the window', () => windowWith('player')?.isVisible() && last() === 'tag off') && await mode('rest'), last());
  await put();
  player.onTag('drawn');
  player.setMedia([{ ...SONG, title: 'Evening' }]);
  expect('a new song is announced from there too', await mode('song'));
  await mode('rest');
  await put();
  player.onTag('drawn');
  let shown = 0, gone = 0;
  made = (win) => {
    win.webContents.debugger.attach();
    win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    win.once('show', () => { shown = Date.now(); });
    made = null;
  };
  leaves = () => { gone = Date.now(); };
  player.setMedia([{ ...SONG, title: 'Evening', playing: false }]);
  expect('with animations on, the bud of the helper stays until Windows has faded the window in', await until('it goes', () => gone) && shown && gone - shown >= 180, `${gone - shown} ms`);
  leaves = null;
  expect('and the paused bud then draws in', await is('the bud', `document.body.classList.contains('paused') && Math.abs($('#bud').getBoundingClientRect().width - 25) <= 2`));
  player.setMedia([{ ...SONG, title: 'Evening' }]);
  await put();
  player.onTag('drawn');
  player.onTag('click');
  expect('and a click opens it', await mode('open'));
  player.toggle();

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
  await clickBud();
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
  player = create();
  player.setMedia([]);
  await until('the window', () => windowWith('player')?.isVisible());
  await new Promise((done) => setTimeout(done, 600));
  expect('still on when Pomelo starts, the bud is there and says nothing', player.isOn() && await run(`document.body.dataset.mode === 'rest' && $('#bud').getBoundingClientRect().width > 15`));
  player.toggle();
  finish();
}).catch((e) => { console.error(e); finish(2); });
