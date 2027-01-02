// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the real windows of the stack: every state of the pile, the card and the large view, in both themes.
//   npx electron test/ui/stack-shot.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const sharp = require('sharp');
const { createFloatingWindow } = require('../../src/shared/electron/windows');
const { createStack } = require('../../src/features/stack');
const { cardSize, PILES } = require('../../src/features/stack/places');
const { extOf, groupOf } = require('../../src/features/conversion/catalog/formats');
const { PDFDocument, rgb } = require('pdf-lib');
const { uniquePath, coverOf } = require('../../src/features/conversion');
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
  fs.writeFileSync(text, `Notes of the trip — first day\n${'A line of the notes, long enough to be read. '.repeat(40)}\n`.repeat(6));
  const folder = path.join(dir, 'Photos of the trip');
  fs.mkdirSync(folder);
  const long = path.join(dir, `${'a very long name '.repeat(12).slice(0, 196)}.txt`);
  fs.writeFileSync(long, 'long');
  const broken = path.join(dir, 'broken.jpg');
  fs.writeFileSync(broken, 'not a picture');
  const pdf = path.join(dir, 'report.pdf'), pages = await PDFDocument.create();
  for (let n = 0; n < 12; n++) {
    const page = pages.addPage([595, 842]);
    page.drawRectangle({ x: 60, y: 640, width: 475, height: 130, color: rgb(0.9, 0.3, 0.4) });
    for (let i = 0; i < 18; i++) page.drawRectangle({ x: 60, y: 600 - i * 28, width: 475 - (i % 4) * 60, height: 9, color: rgb(0.7, 0.7, 0.72) });
  }
  fs.writeFileSync(pdf, await pages.save());
  const damaged = path.join(dir, 'damaged.pdf');
  fs.writeFileSync(damaged, '%PDF-1.7 and nothing more');
  const song = path.join(dir, 'song.wav'), head = Buffer.from('RIFF\x64\x1f\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x40\x1f\0\0', 'latin1');
  fs.writeFileSync(song, Buffer.concat([head, Buffer.alloc(8000, 128)]));
  const sheet = path.join(dir, 'budget.xlsx');
  fs.writeFileSync(sheet, Buffer.from('PK\x03\x04\0\0\0\0', 'latin1'));

  const settings = { stack: { shown: false }, look: 'caption', size: 'medium' }, notes = [], opened = [], glass = [], laid = [];
  const make = () => createStack({
    openWindow: (page, options, onMade) => { const win = createFloatingWindow(options); onMade(win); win.loadFile(page); },
    file: path.join(dir, 'kept', 'stack.json'), dir: path.join(dir, 'kept', 'stack'), temp: path.join(os.tmpdir(), 'pomelo-nothing-is-here'), uniquePath, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    getSaved: () => settings.stack, getLook: () => ({ look: settings.look, size: settings.size }), save: (patch) => { settings.stack = { ...settings.stack, ...patch }; }, notify: (note) => notes.push(note), log: console.log,
    glass: { on: (...place) => glass.push(place.join(' ')), off: (window) => glass.push(`${window} off`) }, layOnDesktop: (window, on) => laid.push(on),
    kindOf: (file) => ({ ext: extOf(file), group: groupOf(extOf(file)) }), coverOf, canEdit: (file) => ['jpg', 'png'].includes(extOf(file)), open: (file) => opened.push(file),
  });
  fs.mkdirSync(path.join(dir, 'kept'));
  const stack = make();
  const windowWith = (page) => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().endsWith(`/${page}.html`));
  const run = (code, page = 'stack') => windowWith(page).webContents.executeJavaScript(`(() => { ${SEEN} const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)]; return (${code}); })()`);
  // Electron rejects the call when the window it closes is gone before the answer is back.
  const runToClose = (code, page = 'stack') => run(code, page).catch((e) => { if (windowWith(page)) throw e; });
  const is = (what, code, page) => until(what, async () => !!windowWith(page ?? 'stack') && run(code, page).catch(() => false));
  const shot = async (name, page = 'stack') => {
    await run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))', page);
    let picture = null;
    await until('a picture of it', async () => { picture = await windowWith(page).webContents.capturePage().catch(() => null); return picture; });
    fs.writeFileSync(path.join(out, `stack-${name}.png`), await sharp(picture.toPNG()).flatten({ background: '#6b7280' }).toBuffer());
  };
  const readable = async (what, selector, page) => { const { text: ink, back } = await run(`ink($('${selector}'))`, page); expect(`${what} has 4.5:1 contrast or more`, contrast(ink, back) >= 4.5, contrast(ink, back).toFixed(2)); };
  const both = async (each) => { for (const theme of ['dark', 'light']) { nativeTheme.themeSource = theme; await is(`the ${theme} theme`, `matchMedia('(prefers-color-scheme: ${theme})').matches`, each.page); await each(theme); } };
  const pictures = `$$('.sheet, .picture').every((one) => !one.querySelector('span')) && $$('.sheet img, .picture img').every((img) => img.naturalWidth > 0)`;
  const wear = async (look, size) => {
    Object.assign(settings, { look, size });
    stack.restyle();
    await is(`${look}, ${size}`, `$('#pile').classList.contains('look-${look}') && $('#pile').classList.contains('${size}') && innerWidth === ${PILES[size].width} && !document.getAnimations().length && ${pictures}`);
  };
  const looks = async (name, each) => {
    for (const look of ['caption', 'photo', 'badge', 'tray']) for (const size of ['small', 'large', 'medium']) {
      await wear(look, size);
      const now = windowWith('stack').getBounds(), seen = await run(`[innerWidth, innerHeight, ...['left', 'top', 'right', 'bottom'].map((side) => $('#pile').getBoundingClientRect()[side])]`);
      expect(`${look}, ${size}: the window has its size and the pile fills it`, now.width === PILES[size].width && now.height === PILES[size].height && seen[2] >= -1 && seen[3] >= -1 && seen[4] <= seen[0] + 1 && seen[5] <= seen[1] + 1, JSON.stringify([now, seen]));
      await both(async (theme) => { await shot(`${name}-${look}-${size}-${theme}`); await each(look, `${look}, ${size}, ${theme}`); });
    }
    await wear('caption', 'medium');
  };
  const fire = (selector, type, more = '') => run(`$('${selector}').dispatchEvent(new MouseEvent('${type}', { bubbles: true, cancelable: true ${more} }))`);
  const drag = (type, more = '') => run(`(() => { const data = new DataTransfer(); data.items.add(new File(['x'], 'x.txt')); window.dispatchEvent(Object.assign(new DragEvent('${type}', { bubbles: true, cancelable: true, dataTransfer: data ${more} }))); })()`);

  console.log('empty');
  stack.toggle();
  await is('the empty pile', `!$('#hole').hidden && !$('#pile').hidden`);
  expect('the number stands under the pile unless the other look was chosen', await run(`$('#pile').classList.contains('look-caption')`));
  expect('it says what to do', await run(`$('#grip').textContent === 'Drop files' && $('#sheets').hidden`));
  const area = screen.getPrimaryDisplay().workArea, at = windowWith('stack').getBounds();
  expect('it stands in the lower right corner of the main screen', at.width === PILES.medium.width && at.height === PILES.medium.height && at.x + at.width <= area.x + area.width && at.x > area.x + area.width / 2 && at.y > area.y + area.height / 2, JSON.stringify(at));
  await looks('empty', async (look, name) => {
    await readable(`${name}: Drop files`, look === 'badge' ? '#hole span' : '#grip');
    await drag('dragover');
    await shot(`empty-over-${name.replaceAll(', ', '-')}`);
    await drag('dragleave');
  });
  await drag('dragover');
  expect('a file over it rings it', await run(`document.body.classList.contains('over')`));
  await shot('empty-over');
  await drag('dragleave');
  expect('and no longer when it leaves', !(await run(`document.body.classList.contains('over')`)));

  console.log('the pile');
  await stack.add([red]);
  await is('one sheet', `$$('.sheet').length === 1 && $('#grip').textContent === '1 file' && $('#hole').hidden && ${pictures}`);
  await shot('pile-1');
  await stack.add([blue, green, text]);
  await is('three sheets', `$$('.sheet').length === 3 && $('#grip').textContent === '4 files' && ${pictures}`);
  expect('the last three are on show, the newest on top', await run(`$$('.sheet').map((s) => s.dataset.id).join() === '2,3,4'`));
  const before = windowWith('stack').getBounds();
  await looks('pile', async (look, name) => {
    await readable(`${name}: the count`, look === 'badge' ? '#number' : '#grip');
    expect(`${name}: the count is right`, await run(`$('${look === 'badge' ? '#number' : '#grip'}').textContent === '${look === 'badge' ? '4' : '4 files'}'`));
  });
  expect('after all of them it stands where it stood', JSON.stringify(windowWith('stack').getBounds()) === JSON.stringify(before));
  for (const look of ['badge', 'tray']) {
    await wear(look, 'medium');
    await drag('dragover');
    await shot(`pile-over-${look}`);
    await drag('dragleave');
    await run(`$('#pin-pile').focus()`);
    await shot(`pile-focus-${look}`);
    await run(`document.activeElement.blur()`);
  }
  await wear('caption', 'medium');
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
  await is('the card', `!$('#card').hidden && $$('.tile').length === 6 && $('.tile.gone') && ${pictures}`);
  const size = cardSize(6);
  expect('it is as large as its rows, and as the page draws it', await run(`(() => { const r = $('#card').getBoundingClientRect(); return innerWidth === ${size.width} && innerHeight === ${size.height} && r.width === 354 && $('#tiles').scrollHeight <= $('#tiles').clientHeight; })()`), JSON.stringify(windowWith('stack').getBounds()));
  expect('glass is asked for inside its shadow', glass.some((line) => /^\d+\.\d+ 32,32,32,32 26 (dark|light)$/.test(line)), glass.join(' | '));
  expect('it says how many there are', await run(`$('#count').textContent === '6 files'`));
  expect('a file that is gone is pale, says so and can only be taken off', await run(`(() => { const t = $('.tile.gone'); return t.querySelector('.name').textContent === 'Not found' && t.querySelector('.show').disabled && getComputedStyle(t.querySelector('.off')).opacity === '1'; })()`));
  expect('a text file and a folder are drawn as on the wheel', await run(`$$('.picture .drawing').length === 3`));
  expect('a long name is cut on one line, and whole in its tooltip', await run(`(() => { const t = $$('.tile').at(-1), n = t.querySelector('.name'); return n.scrollWidth > n.clientWidth && n.getBoundingClientRect().height < 20 && t.querySelector('.show').title.length === 200; })()`));
  expect('every button has a name', await run(`$$('button').every((b) => (b.getAttribute('aria-label') || b.textContent).trim())`));
  await fire('.tile:nth-child(1) .show', 'click', ', ctrlKey: true');
  await fire('.tile:nth-child(3) .show', 'click', ', ctrlKey: true');
  await both(async (theme) => {
    await shot(`card-${theme}`);
    await readable(`${theme}: 6 files`, '#count');
    await readable(`${theme}: a name`, '.tile:not(.gone) .name');
    await readable(`${theme}: Not found`, '.tile.gone .name');
  });
  await fire('.tile:nth-child(3) .show', 'dragstart');
  await fire('.tile:nth-child(4) .show', 'dragstart');
  await until('two drags', () => carried.length === 3);
  expect('a chosen tile carries all that are chosen, another one only itself', carried[1].files.join() === [red, green].join() && carried[2].files.join() === text, JSON.stringify(carried.slice(1)));
  await run(`$('.tile.gone .off').click()`);
  await is('five', `$$('.tile').length === 5 && $('#count').textContent === '5 files'`);
  windowWith('stack').webContents.send('stack:glass', true);
  await is('glass', `document.body.classList.contains('glass')`);
  await both(async (theme) => {
    const behind = theme === 'dark' ? "'#fff', 'rgba(60, 60, 68, .27)'" : "'#000', 'rgba(255, 255, 255, .35)'";
    const [name, back] = await run(`(() => { const fills = [${behind}, ...['.opencard', '.plate'].map((s) => getComputedStyle($(s)).backgroundColor)]; return [paint([...fills, getComputedStyle($('.name')).color]), paint(fills)]; })()`);
    expect(`${theme}: over glass a name has 4.5:1 contrast on any picture`, contrast(name, back) >= 4.5, contrast(name, back).toFixed(2));
  });
  await shot('card-over-glass');
  windowWith('stack').webContents.send('stack:glass', false);
  await is('no glass', `!document.body.classList.contains('glass')`);

  console.log('pasting and dropping a picture that is no file');
  await run(`(async () => { const c = new OffscreenCanvas(300, 200), g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 300, 200); const data = new DataTransfer(); data.items.add(new File([await c.convertToBlob({ type: 'image/jpeg' })], 'image.jpg', { type: 'image/jpeg' })); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data })); })()`);
  await is('six', `$('#count').textContent === '6 files'`);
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
  await is('a text file', `$('#name').textContent === 'notes.txt' && $('#act').textContent === 'Open' && $('#view pre')?.textContent.startsWith('Notes of the trip — first day')`, 'look');
  const textLook = async (theme) => { await shot(`look-text-${theme}`, 'look'); await readable(`${theme}: the text`, '#view pre', 'look'); };
  textLook.page = 'look';
  await both(textLook);
  await run(`$('#next').click()`, 'look');
  await is('a folder', `$('#name').textContent === 'Photos of the trip' && $('#view .drawing')`, 'look');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))`, 'look');
  await is('a text file', `$('#name').textContent === 'notes.txt'`, 'look');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))`, 'look');
  await is('back', `$('#name').textContent === 'green tall.jpg'`, 'look');
  await runToClose(`$('#act').click()`, 'look');
  await until('it closes', () => !windowWith('look'));
  expect('Edit hands the file on and closes it', opened.join() === green);
  await stack.add([broken]);
  await is('seven', `$$('.tile').length === 7`);
  await run(`$('.tile:nth-child(7) .show').click()`);
  await is('its drawing in its place', `$('#name').textContent === 'broken.jpg' && $('#view .drawing')`, 'look');
  await runToClose(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`, 'look');
  expect('Esc closes it', await until('it closes', () => !windowWith('look')));

  console.log('documents and sound');
  await stack.add([pdf, damaged, song, sheet]);
  await is('eleven', `$$('.tile').length === 11`);
  await run(`$('#tiles').scrollTo(0, 99999)`);
  await is('the first page of the PDF on its tile', `$('.tile:nth-child(8) .picture.page img')?.naturalHeight === 320`);
  await is('a drawing for the workbook', `$('.tile:nth-child(11) .drawing')`);
  await shot('card-documents');
  await run(`$('.tile:nth-child(8) .show').click()`);
  await is('its pages', `$$('.pages > .sheet').length === 12 && $('.sheet canvas')`, 'look');
  expect('only the pages near the view are drawn', await run(`$$('.pages canvas').length <= 4`, 'look'));
  await shot('look-pdf', 'look');
  await run(`(() => { const { transport } = window.pomeloPdf; let slow = true;
    window.pomeloPdf.transport = async (...args) => { const wait = slow ? 400 : 0; slow = false; const made = await transport(...args); await new Promise((r) => setTimeout(r, wait)); return made; };
    const open = () => window.lookPdf.open(shown, (begin, end) => window.look.read(shown.id, begin, end));
    Promise.all([open(), open()]).then((made) => { window.stayed = made.map(Boolean).join(); }); })()`, 'look');
  await is('of two PDFs opened at once the later one stays', `window.stayed === 'false,true'`, 'look');
  await run(`$('#next').click()`, 'look');
  await is('the next one', `$('#name').textContent === 'damaged.pdf' && $('#view .drawing')`, 'look');
  await run(`$('#back').click()`, 'look');
  await is('its pages again', `$('#name').textContent === 'report.pdf' && $$('.pages > .sheet').length === 12 && $('.sheet canvas')`, 'look');
  await run(`$('.pages').scrollTo(0, 99999)`, 'look');
  await is('the last page, and the first one let go', `$$('.sheet').at(-1).querySelector('canvas') && !$('.sheet').querySelector('canvas')`, 'look');
  await run(`$('#next').click()`, 'look');
  await is('a damaged PDF as its drawing', `$('#name').textContent === 'damaged.pdf' && $('#view .drawing')`, 'look');
  await run(`$('#next').click()`, 'look');
  await is('a sound that can be played', `$('#name').textContent === 'song.wav' && $('#view audio')?.duration === 1 && $('#view .drawing')`, 'look');
  await shot('look-sound', 'look');
  await run(`$('#next').click()`, 'look');
  await is('a workbook as its drawing', `$('#name').textContent === 'budget.xlsx' && $('#view .drawing') && !$('#view pre')`, 'look');
  await shot('look-other', 'look');
  await runToClose(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`, 'look');
  await until('it closes', () => !windowWith('look'));

  console.log('a hundred');
  const many = [];
  for (let i = 0; i < 101; i++) { const file = path.join(dir, `photo ${i}.jpg`); fs.copyFileSync(red, file); many.push(file); }
  await stack.add(many);
  await is('a hundred', `$('#count').textContent === '100 files' && $$('.tile').length === 100`);
  expect('no more fit, and that is said', JSON.stringify(notes) === JSON.stringify([{ title: 'The stack is full', detail: 'Take something off first.' }]), JSON.stringify(notes));
  expect('the card stops at three rows and scrolls', windowWith('stack').getBounds().height === cardSize(100).height && await run(`$('#tiles').scrollHeight > $('#tiles').clientHeight * 5`));
  await run(`$('#tiles').scrollTo(0, 800)`);
  await is('pictures', `$$('.picture img').length > 8`);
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
  const card = boundsNow(), top = { x: card.x + 140, y: card.y + 60 }, by = { x: -40, y: -90 };
  expect('a press that hardly moves is no move', (await pull(top, { x: top.x + by.x, y: top.y + by.y })) === false);
  expect('the card follows the pointer from its upper edge', boundsNow().x === card.x + by.x && boundsNow().y === card.y + by.y, JSON.stringify([card, boundsNow()]));
  await shot('put-away', 'put-away');
  await mouse('mouseUp', top.x + by.x, top.y + by.y);
  await until('the cross goes', () => !windowWith('put-away'));

  console.log('closing');
  await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await is('the pile', `!$('#pile').hidden && $('#card').hidden && $('#grip').textContent === '100 files' && $$('.tile').length === 0`);
  const now = boundsNow(), moved = { x: card.x + by.x + card.width / 2, y: card.y + by.y + card.height / 2 };
  expect('Esc folds it to the pile, which went along with the card', now.width === PILES.medium.width && Math.abs(now.x + now.width / 2 - moved.x) <= 1 && Math.abs(now.y + now.height / 2 - moved.y) <= 1 && settings.stack.x === now.x && glass.at(-1).endsWith(' off'), JSON.stringify([now, moved]));
  const cross = { x: area.x + area.width / 2, y: area.y + area.height - 60 };
  await pull({ x: now.x + 80, y: now.y + 140 }, cross);
  await is('it lights up', `$('#cross').classList.contains('near')`, 'put-away');
  await shot('put-away-near', 'put-away');
  await mouse('mouseUp', cross.x, cross.y);
  expect('let go over the cross, it is gone with all that was on it', await until('it goes', () => !windowWith('stack')) && !settings.stack.shown && settings.stack.x === now.x && !windowWith('put-away'));
  expect('that touches no file of the user and deletes its own', fs.existsSync(red) && await until('its own', () => fs.readdirSync(path.join(dir, 'kept', 'stack')).length === 0));
  await stack.add([red, green]);
  await is('a new pile', `$('#grip').textContent === '2 files'`);
  stack.toggle();
  expect('Stack on the wheel hides it, and that is kept', !windowWith('stack') && !stack.isShown() && settings.stack.shown === false);
  stack.toggle();
  await is('with its files', `$('#grip').textContent === '2 files'`);

  console.log('a click beside it');
  const elsewhere = new BrowserWindow({ x: area.x, y: area.y, width: 200, height: 200, frame: false });
  await run(`$('#sheets').click()`);
  await is('the card', `!$('#card').hidden`);
  await until('it has the focus', () => windowWith('stack').isFocused());
  elsewhere.focus();
  expect('folds the card', await is('the pile', `!$('#pile').hidden && $('#grip').textContent === '2 files'`));
  await run(`$('#sheets').click()`);
  await until('it has the focus', () => windowWith('stack').isFocused());
  await run(`$('.tile:nth-child(1) .show').click()`);
  await is('the large view', `$('#view img')?.naturalWidth === 640`, 'look');
  expect('the card stays open under the large view', await run(`!$('#card').hidden`));
  elsewhere.focus();
  expect('and both go with a click beside them', await until('it closes', () => !windowWith('look')) && await is('the pile', `!$('#pile').hidden`));

  console.log('pinned to the desktop');
  await run(`$('#sheets').click()`);
  await is('the card', `!$('#card').hidden`);
  expect('it floats until it is pinned', laid.length === 0 && await run(`$('#pin').getAttribute('aria-pressed') === 'false' && $('#pin').getAttribute('aria-label') === 'Pin to desktop'`));
  await run(`$('#pin').click()`);
  await is('the pile', `!$('#pile').hidden`);
  expect('Pin to desktop folds it and lays it under the other windows', laid.at(-1) === true && !windowWith('stack').isAlwaysOnTop() && settings.stack.pinned === true);
  stack.toggle();
  await is('the card', `!$('#card').hidden`);
  expect('Stack on the wheel opens it in front', stack.isShown() && windowWith('stack').isAlwaysOnTop() && laid.at(-1) === false && await run(`$('#pin').getAttribute('aria-pressed') === 'true'`));
  await shot('pinned');
  await run(`$('#fold').click()`);
  await is('the pile', `!$('#pile').hidden`);
  expect('folded, it lies on the desktop again', laid.at(-1) === true && !windowWith('stack').isAlwaysOnTop());
  await stack.add([fs.realpathSync(red)]);
  expect('a file that lands lifts it for a moment', windowWith('stack').isAlwaysOnTop() && await until('it lies down', () => !windowWith('stack').isAlwaysOnTop()));
  await run(`$('#sheets').click()`);
  await is('the card', `!$('#card').hidden`);
  await run(`$('#pin').click()`);
  await is('no pin', `$('#pin').getAttribute('aria-pressed') === 'false' && !$('#card').hidden`);
  await run(`$('#fold').click()`);
  await is('the pile', `!$('#pile').hidden`);
  expect('without the pin it floats above every window again', windowWith('stack').isAlwaysOnTop() && laid.at(-1) === false && settings.stack.pinned === false);

  console.log('pinned from the pile');
  const { x: left, y: upper } = boundsNow();
  const seen = `getComputedStyle($('#pin-pile')).opacity`;
  await mouse('mouseMove', left + 80, upper + 76);
  await is('the pin', `${seen} === '1'`);
  await both(async (theme) => { await shot(`pile-pin-${theme}`); await readable(`${theme}: the pin of the pile`, '#pin-pile'); });
  const pinAt = await run(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))($('#pin-pile').getBoundingClientRect())`);
  const press = async () => { for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) windowWith('stack').webContents.sendInputEvent({ type, ...pinAt, button: 'left', clickCount: 1 }); };
  await press();
  await is('it is pinned', `$('#pin-pile').getAttribute('aria-pressed') === 'true'`);
  expect('the pin on the pile lays it on the desktop without opening it', await run(`$('#card').hidden`) && laid.at(-1) === true && !windowWith('stack').isAlwaysOnTop() && settings.stack.pinned === true);
  await both(async (theme) => { await shot(`pile-pinned-${theme}`); await readable(`${theme}: the pin when it is on`, '#pin-pile'); });
  await press();
  await is('it is not pinned', `$('#pin-pile').getAttribute('aria-pressed') === 'false'`);
  expect('and lets it float again', laid.at(-1) === false && windowWith('stack').isAlwaysOnTop() && settings.stack.pinned === false);

  console.log('Clear');
  await run(`$('#sheets').click()`);
  await is('the card', `!$('#card').hidden`);
  await runToClose(`$('#clear').click()`);
  expect('empties the stack and closes it', await until('it goes', () => !windowWith('stack')) && !settings.stack.shown);
  stack.toggle();
  await is('the empty pile', `!$('#hole').hidden`);
  finish();
}).catch((e) => { console.error(e); finish(2); });
