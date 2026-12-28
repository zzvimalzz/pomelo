// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the real windows of the stack: every state of the pile, the card and the large view, in both themes.
//   npx electron test/ui/stack-shot.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const sharp = require('sharp');
const { createStack } = require('../../src/features/stack');
const { cardSize, PILE } = require('../../src/features/stack/places');
const { extOf, groupOf } = require('../../src/features/conversion/catalog/formats');
const { uniquePath } = require('../../src/features/conversion');
const { expect } = require('../support/expect');
const { contrast, SEEN } = require('../support/contrast');
const finish = require('../support/finish');
const tmp = require('../support/tmp');
const until = require('../support/until');

app.on('window-all-closed', () => {});
const out = path.join(__dirname, '..', 'shots');

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const dir = tmp.dir('stack-shot');
  const photo = async (name, colour, width = 640, height = 420) => {
    const file = path.join(dir, name);
    await sharp({ create: { width, height, channels: 3, background: colour } }).composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><circle cx="${width / 3}" cy="${height / 2}" r="${height / 4}" fill="#fff" opacity=".6"/></svg>`) }]).toFile(file);
    return file;
  };
  const red = await photo('red hill.jpg', '#b5482f'), blue = await photo('blue lake.png', '#2f6fb5'), green = await photo('green tall.jpg', '#3d8a4e', 420, 900);
  const text = path.join(dir, 'notes.txt');
  fs.writeFileSync(text, 'hello');
  const folder = path.join(dir, 'Photos of the trip');
  fs.mkdirSync(folder);
  const long = path.join(dir, `${'a very long name '.repeat(12).slice(0, 196)}.txt`);
  fs.writeFileSync(long, 'long');
  const broken = path.join(dir, 'broken.jpg');
  fs.writeFileSync(broken, 'not a picture');

  const settings = { stack: { shown: false } }, notes = [], opened = [], glass = [];
  const make = () => createStack({
    file: path.join(dir, 'kept', 'stack.json'), dir: path.join(dir, 'kept', 'stack'), temp: path.join(os.tmpdir(), 'pomelo-nothing-is-here'), uniquePath, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    getSaved: () => settings.stack, save: (patch) => { settings.stack = { ...settings.stack, ...patch }; }, notify: (note) => notes.push(note), log: console.log,
    glass: { on: (...place) => glass.push(place.join(' ')), off: () => glass.push('off') },
    groupOf: (file) => groupOf(extOf(file)), canEdit: (file) => ['jpg', 'png'].includes(extOf(file)), open: (file) => opened.push(file),
  });
  fs.mkdirSync(path.join(dir, 'kept'));
  const stack = make();
  const windowWith = (page) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().endsWith(`/stack/ui/${page}.html`));
  const run = (code, page = 'stack') => windowWith(page).webContents.executeJavaScript(`(() => { ${SEEN} const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]; return (${code}); })()`);
  const is = (what, code, page) => until(what, async () => !!windowWith(page ?? 'stack') && run(code, page).catch(() => false));
  const shot = async (name, page = 'stack') => {
    await run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))', page);
    fs.writeFileSync(path.join(out, `stack-${name}.png`), await sharp((await windowWith(page).webContents.capturePage()).toPNG()).flatten({ background: '#6b7280' }).toBuffer());
  };
  const readable = async (what, selector, page) => { const { text: ink, back } = await run(`ink($('${selector}'))`, page); expect(`${what} has 4.5:1 contrast or more`, contrast(ink, back) >= 4.5, contrast(ink, back).toFixed(2)); };
  const both = async (each) => { for (const theme of ['dark', 'light']) { nativeTheme.themeSource = theme; await is(`the ${theme} theme`, `matchMedia('(prefers-color-scheme: ${theme})').matches`, each.page); await each(theme); } };
  const fire = (selector, type, more = '') => run(`$('${selector}').dispatchEvent(new MouseEvent('${type}', { bubbles: true, cancelable: true ${more} }))`);
  const drag = (type, more = '') => run(`(() => { const data = new DataTransfer(); data.items.add(new File(['x'], 'x.txt')); window.dispatchEvent(Object.assign(new DragEvent('${type}', { bubbles: true, cancelable: true, dataTransfer: data ${more} }))); })()`);
  const pictures = `$$('.sheet img, .picture img').every((img) => img.naturalWidth > 0)`;

  console.log('empty');
  stack.toggle();
  await is('the empty pile', `!$('#hole').hidden && !$('#pile').hidden`);
  expect('it says what to do, and shows no number', await run(`$('#hole').textContent.trim() === 'Drop files here' && $('#sheets').hidden && getComputedStyle($('#grip')).display !== 'none'`));
  const area = screen.getPrimaryDisplay().workArea, at = windowWith('stack').getBounds();
  expect('it stands in the lower right corner of the main screen', at.width === PILE.width && at.height === PILE.height && at.x + at.width <= area.x + area.width && at.x > area.x + area.width / 2 && at.y > area.y + area.height / 2, JSON.stringify(at));
  await both(async (theme) => { await shot(`empty-${theme}`); await readable(`${theme}: Drop files here`, '#hole'); });
  await drag('dragover');
  expect('a file over it rings it', await run(`document.body.classList.contains('over')`));
  await shot('empty-over');
  await drag('dragleave');
  expect('and no longer when it leaves', !(await run(`document.body.classList.contains('over')`)));

  console.log('the pile');
  await stack.add([red]);
  await is('one sheet', `$$('.sheet').length === 1 && $('#grip').textContent === '1' && $('#hole').hidden && ${pictures}`);
  await shot('pile-1');
  await stack.add([blue, green, text]);
  await is('three sheets', `$$('.sheet').length === 3 && $('#grip').textContent === '4' && ${pictures}`);
  expect('the last three are on show, the newest on top', await run(`$$('.sheet').map((s) => s.dataset.id).join() === '2,3,4'`));
  await both(async (theme) => { await shot(`pile-${theme}`); await readable(`${theme}: the number`, '#grip'); });
  await drag('dragover');
  await shot('pile-over');
  await drag('dragleave');

  console.log('dragging out');
  const carried = [];
  windowWith('stack').webContents.startDrag = ({ files, icon }) => { carried.push({ files, during: stack.carried(), icon: !icon.isEmpty() }); };
  await fire('#sheets', 'pointerdown');
  await fire('#sheets', 'dragstart');
  await until('the drag', () => carried.length === 1);
  expect('the pile carries all of them, and the wheel can ask which', carried[0].files.join() === [red, blue, green, text].join() && carried[0].during.join() === carried[0].files.join() && carried[0].icon && stack.carried().length === 0, JSON.stringify(carried));

  console.log('the card');
  await stack.add([folder, long]);
  fs.rmSync(blue);
  await run(`$('#sheets').click()`);
  await is('the card', `!$('#card').hidden && $$('.tile').length === 6 && $('.tile.gone') && $$('.tile:not(.gone) img').every((img) => img.naturalWidth > 0)`);
  const size = cardSize(6);
  expect('it is as large as its rows, and as the page draws it', await run(`(() => { const r = $('#card').getBoundingClientRect(); return innerWidth === ${size.width} && innerHeight === ${size.height} && r.width === 340 && $('#tiles').scrollHeight <= $('#tiles').clientHeight; })()`), JSON.stringify(windowWith('stack').getBounds()));
  expect('glass is asked for inside its margin', glass.some((line) => /^\d+\.\d+ 16 22 (dark|light)$/.test(line)), glass.join(' | '));
  expect('it says how many there are', await run(`$('#count').textContent === '6 items'`));
  expect('a file that is gone is pale, says so and can only be taken off', await run(`(() => { const t = $('.tile.gone'); return t.querySelector('.name').textContent === 'Not found' && t.querySelector('.show').disabled && getComputedStyle(t.querySelector('.off')).opacity === '1'; })()`));
  expect('it and an empty folder have an icon of their own', await run(`$$('.picture svg').length === 2`));
  expect('a long name is cut on one line, and whole in its tooltip', await run(`(() => { const t = $$('.tile').at(-1), n = t.querySelector('.name'); return n.scrollWidth > n.clientWidth && n.getBoundingClientRect().height < 20 && t.querySelector('.show').title.length === 200; })()`));
  expect('every button has a name', await run(`$$('button').every((b) => (b.getAttribute('aria-label') || b.textContent).trim())`));
  await fire('.tile:nth-child(1) .show', 'click', ', ctrlKey: true');
  await fire('.tile:nth-child(3) .show', 'click', ', ctrlKey: true');
  await both(async (theme) => {
    await shot(`card-${theme}`);
    await readable(`${theme}: 6 items`, '#count');
    await readable(`${theme}: a name`, '.tile:not(.gone) .name');
    await readable(`${theme}: Not found`, '.tile.gone .name');
  });
  await fire('.tile:nth-child(3) .show', 'dragstart');
  await fire('.tile:nth-child(4) .show', 'dragstart');
  await until('two drags', () => carried.length === 3);
  expect('a chosen tile carries all that are chosen, another one only itself', carried[1].files.join() === [red, green].join() && carried[2].files.join() === text, JSON.stringify(carried.slice(1)));
  await run(`$('.tile.gone .off').click()`);
  await is('five', `$$('.tile').length === 5 && $('#count').textContent === '5 items'`);
  windowWith('stack').webContents.send('stack:glass', true);
  await is('glass', `document.body.classList.contains('glass')`);
  expect('over glass the card itself is clear', await run(`getComputedStyle($('.opencard')).backgroundColor === 'rgba(0, 0, 0, 0)'`));
  await shot('card-over-glass');
  windowWith('stack').webContents.send('stack:glass', false);
  await is('no glass', `!document.body.classList.contains('glass')`);

  console.log('pasting and dropping a picture that is no file');
  await run(`(async () => { const c = new OffscreenCanvas(300, 200), g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 300, 200); const data = new DataTransfer(); data.items.add(new File([await c.convertToBlob({ type: 'image/jpeg' })], 'image.jpg', { type: 'image/jpeg' })); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data })); })()`);
  await is('six', `$('#count').textContent === '6 items'`);
  const own = fs.readdirSync(path.join(dir, 'kept', 'stack'));
  expect('it is kept as a PNG of the stack\'s own', own.length === 1 && /^Picture \d\d-\d\d-\d{4} \d\d\.\d\d\.\d\d\.png$/.test(own[0]) && (await sharp(path.join(dir, 'kept', 'stack', own[0])).metadata()).width === 300, own.join());

  console.log('the large view');
  await run(`$('.tile:nth-child(1) .show').click()`);
  await is('the picture', `$('#view img')?.naturalWidth === 640`, 'look');
  expect('it names the file and offers Edit for a picture', await run(`$('#name').textContent === 'red hill.jpg' && $('#act').textContent === 'Edit'`, 'look'));
  const inLook = async (theme) => { await shot(`look-${theme}`, 'look'); await readable(`${theme}: the name`, '#name', 'look'); };
  inLook.page = 'look';
  await both(inLook);
  expect('it cannot reach the network', await run(`fetch('https://example.com').then(() => false, () => true)`, 'look'));
  await run(`$('#next').click()`, 'look');
  await is('the next', `$('#name').textContent === 'green tall.jpg' && $('#view img')?.naturalHeight === 900`, 'look');
  await run(`$('#next').click()`, 'look');
  await is('a text file', `$('#name').textContent === 'notes.txt' && $('#act').textContent === 'Open' && $('#view img')?.naturalWidth > 0`, 'look');
  await shot('look-other', 'look');
  await run(`$('#next').click()`, 'look');
  await is('a folder', `$('#name').textContent === 'Photos of the trip' && $('#view svg')`, 'look');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))`, 'look');
  await is('a text file', `$('#name').textContent === 'notes.txt'`, 'look');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))`, 'look');
  await is('back', `$('#name').textContent === 'green tall.jpg'`, 'look');
  await run(`$('#act').click()`, 'look');
  await until('it closes', () => !windowWith('look'));
  expect('Edit hands the file on and closes it', opened.join() === green);
  await stack.add([broken]);
  await is('seven', `$$('.tile').length === 7`);
  await run(`$('.tile:nth-child(7) .show').click()`);
  await is('the icon in its place', `$('#name').textContent === 'broken.jpg' && $('#view img')?.naturalWidth > 0`, 'look');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`, 'look');
  expect('Esc closes it', await until('it closes', () => !windowWith('look')));

  console.log('a hundred');
  const many = [];
  for (let i = 0; i < 101; i++) { const file = path.join(dir, `photo ${i}.jpg`); fs.copyFileSync(red, file); many.push(file); }
  await stack.add(many);
  await is('a hundred', `$('#count').textContent === '100 items' && $$('.tile').length === 100`);
  expect('no more fit, and that is said', JSON.stringify(notes) === JSON.stringify([{ title: 'The stack is full', detail: 'Take something off first.' }]), JSON.stringify(notes));
  expect('the card stops at three rows and scrolls', windowWith('stack').getBounds().height === cardSize(100).height && await run(`$('#tiles').scrollHeight > $('#tiles').clientHeight * 5`));
  await is('pictures', `$$('.picture img').length > 0 && ${pictures}`);
  expect('only the tiles in view hold a picture', await run(`$$('.picture img').length <= 15`), String(await run(`$$('.picture img').length`)));
  await run(`$('#tiles').scrollTo(0, 99999)`);
  await is('the last pictures', `$$('.tile').at(-1).querySelector('img')?.naturalWidth > 0`);
  expect('also after scrolling', await run(`$$('.picture img').length <= 15`), String(await run(`$$('.picture img').length`)));
  await shot('card-100');

  console.log('moving');
  const pointer = { x: 0, y: 0 };
  screen.getCursorScreenPoint = () => ({ ...pointer });
  const mouse = async (type, x, y) => { Object.assign(pointer, { x, y }); const b = windowWith('stack').getBounds(); windowWith('stack').webContents.sendInputEvent({ type, x: x - b.x, y: y - b.y, button: 'left', modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [], clickCount: 1 }); };
  const boundsNow = () => windowWith('stack')?.getBounds();
  const pull = async (from, to) => {
    await mouse('mouseDown', from.x, from.y);
    await run('new Promise((done) => setTimeout(done, 100))');
    await mouse('mouseMove', from.x + 2, from.y + 2);
    await run('new Promise((done) => setTimeout(done, 100))');
    const early = !!windowWith('put-away');
    await mouse('mouseMove', to.x, to.y);
    await until('the cross', () => windowWith('put-away')?.isVisible());
    await mouse('mouseMove', to.x, to.y);
    return early;
  };
  const card = boundsNow(), top = { x: card.x + 120, y: card.y + 30 };
  expect('a press that hardly moves is no move', (await pull(top, { x: top.x - 300, y: top.y - 200 })) === false);
  expect('the card follows the pointer from its upper edge', boundsNow().x === card.x - 300 && boundsNow().y === card.y - 200, JSON.stringify([card, boundsNow()]));
  await shot('put-away', 'put-away');
  await mouse('mouseUp', top.x - 300, top.y - 200);
  await until('the cross goes', () => !windowWith('put-away'));

  console.log('closing');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await is('the pile', `!$('#pile').hidden && $('#card').hidden && $('#grip').textContent === '100' && $$('.tile').length === 0`);
  const now = boundsNow(), moved = { x: card.x - 300 + card.width / 2, y: card.y - 200 + card.height / 2 };
  expect('Esc folds it to the pile, which went along with the card', now.width === PILE.width && Math.abs(now.x + now.width / 2 - moved.x) <= 1 && Math.abs(now.y + now.height / 2 - moved.y) <= 1 && settings.stack.x === now.x && glass.at(-1) === 'off', JSON.stringify([now, moved]));
  const cross = { x: area.x + area.width / 2, y: area.y + area.height - 60 };
  await pull({ x: now.x + 72, y: now.y + 136 }, cross);
  await is('it lights up', `$('#cross').classList.contains('near')`, 'put-away');
  await shot('put-away-near', 'put-away');
  await mouse('mouseUp', cross.x, cross.y);
  expect('let go over the cross, it is put away and keeps its files', await until('it goes', () => !windowWith('stack')) && !settings.stack.shown && settings.stack.x === now.x && !windowWith('put-away'));
  stack.toggle();
  await is('the pile', `$('#grip').textContent === '100'`);
  stack.toggle();
  expect('put away, its window is gone and that is kept', !windowWith('stack') && !stack.isShown() && settings.stack.shown === false);
  stack.toggle();
  await is('it is back', `$('#grip').textContent === '100'`);
  await run(`$('#sheets').click()`);
  await is('the card', `!$('#card').hidden`);
  await run(`$('#clear').click()`);
  await is('the empty pile', `!$('#hole').hidden && !$('#pile').hidden`);
  expect('Clear empties it, touches no file of the user and deletes its own', fs.existsSync(red) && await until('its own', () => fs.readdirSync(path.join(dir, 'kept', 'stack')).length === 0));
  finish();
}).catch((e) => { console.error(e); finish(2); });
