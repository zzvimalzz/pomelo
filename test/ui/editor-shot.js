// SPDX-License-Identifier: AGPL-3.0-or-later
// Opens the real image editor on pictures made here: that a rotated photo stands upright, that the chequerboard shows only under a
// transparent picture, the tabs and dragging one to another place, the pictures that are refused, the zoom readout and menu, the panel that hides, full screen and the
// notice when graphics acceleration is gone; then edits, undo, Compare and saving over a file or as a copy, and the Crop tool: the
// frame, the aspect chips, Straighten, Esc and Enter. Saves light and dark screenshots.
//   npx electron test/ui/editor-shot.js
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { readImage } = require('../../src/features/conversion');
const { expect: check, failed } = require('../support/expect');
const finish = require('../support/finish');
const { stored, notices, fresh, closeAll, windowOf, js, key, until, firstShown, pixelsOf, hand, sleep } = require('../support/editor-window');
const { dir: tmpDir } = require('../support/tmp');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = tmpDir('editor');

const shot = async (win, name) => fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG());
const put = (name, buffer) => { const file = path.join(root, name); fs.writeFileSync(file, buffer); return file; };

async function makePictures() {
  const photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 40, g: 120, b: 220 } } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const glass = Buffer.alloc(800 * 600 * 4);
  for (let y = 0; y < 600; y++) for (let x = 400; x < 800; x++) glass.set([230, 80, 110, 255], (y * 800 + x) * 4);
  const gif = Buffer.concat([
    Buffer.from('GIF89a', 'latin1'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255]),
    ...[0, 1].map(() => Buffer.from([0x21, 0xf9, 4, 0, 10, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0])),
    Buffer.from([0x3b]),
  ]);
  const ramp = Buffer.alloc(200 * 100 * 3);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x++) ramp.set([x, y, 128], (y * 200 + x) * 3);
  const square = Buffer.alloc(512 * 512 * 3);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) square.set([x >> 1, y >> 1, (x + y) >> 2], (y * 512 + x) * 3);
  const dated = await sharp({ create: { width: 100, height: 60, channels: 3, background: { r: 90, g: 90, b: 200 } } }).withExif({ IFD0: { Make: 'Pomelo test camera', DateTime: '2024:05:17 14:03:00' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const small = await sharp({ create: { width: 50, height: 50, channels: 3, background: { r: 200, g: 60, b: 90 } } }).png().toBuffer();
  const halves = Buffer.alloc(200 * 100 * 3);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x++) halves.fill(x < 100 ? 50 : 205, (y * 200 + x) * 3, (y * 200 + x) * 3 + 3);
  const speckled = Buffer.alloc(512 * 512 * 3);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) speckled.fill((x + y) % 2 ? 131 : 125, (y * 512 + x) * 3, (y * 512 + x) * 3 + 3);
  const long = Buffer.alloc(6000 * 100 * 3);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 6000; x++) long.fill(x < 3000 ? 50 : 205, (y * 6000 + x) * 3, (y * 6000 + x) * 3 + 3);
  return {
    long: put('long.png', await sharp(long, { raw: { width: 6000, height: 100, channels: 3 } }).png().toBuffer()),
    speckled: put('speckled.png', await sharp(speckled, { raw: { width: 512, height: 512, channels: 3 } }).png().toBuffer()),
    red: put('red.png', await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer()),
    halves: put('halves.png', await sharp(halves, { raw: { width: 200, height: 100, channels: 3 } }).png().toBuffer()),
    grey: put('grey.png', await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 128, g: 128, b: 128 } } }).png().toBuffer()),
    photo: put('photo.jpg', photo),
    glass: put('glass.png', await sharp(glass, { raw: { width: 800, height: 600, channels: 4 } }).png().toBuffer()),
    still: put('still.gif', await sharp(Buffer.alloc(200 * 100 * 3, 128), { raw: { width: 200, height: 100, channels: 3 } }).gif().toBuffer()),
    moving: put('moving.gif', gif),
    wide: put('wide.png', await sharp({ create: { width: 16400, height: 1, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer()),
    flat: put('flat.jpg', await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 60, g: 140, b: 220 } } }).jpeg().toBuffer()),
    ramp: put('ramp.png', await sharp(ramp, { raw: { width: 200, height: 100, channels: 3 } }).png().toBuffer()),
    square: put('square.png', await sharp(square, { raw: { width: 512, height: 512, channels: 3 } }).png().toBuffer()),
    dated: put('dated.jpg', dated),
    readonly: put('locked.png', small),
    many: Array.from({ length: 11 }, (_, n) => put(`small-${n}.png`, small)),
  };
}

const { contrast, luminance } = require('../support/contrast');

const near = (c, [r, g, b], tolerance = 24) => Math.abs(c[0] - r) <= tolerance && Math.abs(c[1] - g) <= tolerance && Math.abs(c[2] - b) <= tolerance;

// The box that the picture's colour covers in the well.
async function boxOf(win, colour) {
  const { width, height, at } = await pixelsOf(win);
  const rect = await js(win, `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, devicePixelRatio]; })()`);
  const [left, top, right, bottom] = rect.slice(0, 4).map((v) => Math.round(v * rect[4]));
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = top; y < Math.min(bottom, height); y += 2) for (let x = left; x < Math.min(right, width); x += 2) if (near(at(x, y), colour)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { width: x1 - x0, height: y1 - y0 };
}

const tabNames = (win) => js(win, `[...document.querySelectorAll('#tabs .tab')].map((t) => t.title + (t.classList.contains('on') ? '*' : '')).join()`);

// Takes hold of the tab at `i` and pulls it `by` pixels; what it resolves lets go.
async function holdTab(win, i, by) {
  const { mouse } = hand(() => win);
  const [x, y] = await js(win, `(() => { const r = document.querySelectorAll('#tabs .tab')[${i}].getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`);
  mouse('mouseMove', [x, y]);
  mouse('mouseDown', [x, y]);
  for (let n = 1; n <= 6; n++) { mouse('mouseMove', [x + by * n / 6, y], true); await sleep(20); }
  await sleep(300);
  return async () => { mouse('mouseUp', [x + by, y]); await sleep(400); };
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const files = await makePictures();
  fs.chmodSync(files.readonly, 0o444);

  console.log('a rotated photo stands upright, and has no chequerboard');
  let editor = fresh();
  await editor.open([files.photo]);
  let win = windowOf();
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  check('the window opens on the picture', !!win && await firstShown(win));
  await sleep(500);
  check('its name is on the title row', (await js(win, `document.getElementById('imgname').textContent`)) === 'photo.jpg');
  check('and there is no tab strip for one picture', (await js(win, `document.getElementById('tabs').hidden`)) === true);
  const box = await boxOf(win, [40, 120, 220]);
  check('a 4000 by 3000 photo with a rotated tag is shown 3 by 4', Math.abs(box.width / box.height - 0.75) < 0.02, `${box.width} by ${box.height}`);
  check('the chequerboard stays away from a picture with no transparency', (await js(win, `document.getElementById('checker').hidden`)) === true);
  check('the zoom reads Fit', (await js(win, `document.getElementById('zoomval').textContent`)) === 'Fit');
  check('the page has no error', errors.length === 0, errors.join('\n'));

  console.log('a transparent picture shows the chequerboard through its clear half');
  await editor.open([files.glass]);
  await sleep(700);
  check('the second picture adds a tab, and the tab strip shows', (await tabNames(win)) === 'photo.jpg,glass.png*', await tabNames(win));
  check('the chequerboard is under it', (await js(win, `!document.getElementById('checker').hidden`)) === true);
  const squares = await js(win, `(() => { const r = document.getElementById('checker').getBoundingClientRect(); return [r.left, r.top, r.width, devicePixelRatio]; })()`);
  const read = await pixelsOf(win);
  const [sx, sy, sw, scale] = squares;
  const a = read.at((sx + 4) * scale, (sy + 4) * scale), b = read.at((sx + 12) * scale, (sy + 4) * scale);
  check('two neighbouring squares differ', JSON.stringify(a) !== JSON.stringify(b), `${a} ${b}`);
  console.log(`  (squares ${a} and ${b}: contrast ${contrast(a, b).toFixed(2)})`);
  const solid = read.at((sx + sw * 0.75) * scale, (sy + 100) * scale);
  check('and the opaque half is drawn over it', near(solid, [230, 80, 110], 12), String(solid));
  await js(win, `document.querySelector('#tabs .tab:not(.on)').click()`);
  await sleep(500);
  check('a click on a tab shows that picture, and the chequerboard goes', (await tabNames(win)) === 'photo.jpg*,glass.png' && (await js(win, `document.getElementById('checker').hidden`)) === true);
  await editor.open([files.photo]);
  await sleep(300);
  check('a picture that is open is shown, not opened twice', (await tabNames(win)) === 'photo.jpg*,glass.png');
  check('a GIF is not offered the editor', editor.editable(files.still) === false && editor.editable(files.square) === true);
  await editor.open([files.square]);
  await sleep(700);
  check('another picture adds a tab', (await tabNames(win)) === 'photo.jpg,glass.png,square.png*', await tabNames(win));

  console.log('a tab is dragged to another place');
  {
    const lefts = () => js(win, `[...document.querySelectorAll('#tabs .tab')].map((t) => Math.round(t.getBoundingClientRect().left))`);
    const places = await lefts(), wide = places[1] - places[0];
    let letGo = await holdTab(win, 0, wide * 1.2);
    let held = await lefts();
    check('it follows the pointer and the next tab makes room', Math.abs(held[0] - places[0] - wide * 1.2) <= 2 && Math.abs(held[1] - places[0]) <= 2 && Math.abs(held[2] - places[2]) <= 2, `${places} ${held}`);
    for (const theme of ['light', 'dark']) { nativeTheme.themeSource = theme; await sleep(300); await shot(win, `editor-tab-held-${theme}.png`); }
    nativeTheme.themeSource = 'system';
    await letGo();
    check('let go, it stays there, and the picture on show stays on show', (await tabNames(win)) === 'glass.png,photo.jpg,square.png*' && (await lefts()).join() === places.join(), `${await tabNames(win)} ${await lefts()}`);
    letGo = await holdTab(win, 2, -wide * 5);
    held = await lefts();
    check('pulled past the end of the row it stops at the end', Math.abs(held[2] - places[0]) <= 2, `${places} ${held}`);
    await hand(() => win).press('Escape');
    check('Esc puts it back', (await tabNames(win)) === 'glass.png,photo.jpg,square.png*' && !(await js(win, `document.querySelector('.held')`)));
    await letGo();
    letGo = await holdTab(win, 0, 2);
    await letGo();
    check('a press that hardly moves is a click', (await tabNames(win)) === 'glass.png*,photo.jpg,square.png', await tabNames(win));
    letGo = await holdTab(win, 0, wide);
    await editor.open([files.square]);
    await sleep(500);
    check('a tab stays held while another is put on show', !!(await js(win, `document.querySelector('.held')?.title === 'glass.png'`)));
    await letGo();
    check('and both changes are there once it is let go', (await tabNames(win)) === 'photo.jpg,glass.png,square.png*', await tabNames(win));
  }

  await js(win, `document.querySelector('#tabs .tab.on .x').click()`);
  await sleep(500);
  check('closing a tab shows its neighbour', (await tabNames(win)) === 'photo.jpg,glass.png*', await tabNames(win));
  await js(win, `document.querySelector('#tabs .tab.on .x').click()`);
  await sleep(500);
  check('with one picture left the strip goes and the name returns', (await js(win, `document.getElementById('tabs').hidden && document.getElementById('imgname').textContent`)) === 'photo.jpg');

  console.log('pictures that are refused');
  await editor.open([files.moving]);
  check('an animated picture is refused with a notice, and no tab', notices.at(-1)?.title === "Can't edit an animated image" && (await tabNames(win)) === 'photo.jpg*', JSON.stringify(notices));
  await editor.open([files.wide]);
  check('a picture over the edge limit is refused', notices.at(-1)?.title === 'This image is too large to edit', JSON.stringify(notices.at(-1)));
  await editor.open([path.join(root, 'gone.png')]);
  check('a file that is not there is refused', notices.at(-1)?.title === "Can't open this image" && notices.at(-1)?.detail === 'The file is no longer there.', JSON.stringify(notices.at(-1)));
  await closeAll(editor);

  console.log('the window comes up before its picture is read');
  const slow = () => { let go; const held = new Promise((resolve) => { go = resolve; }); return { go, read: async (...args) => { await held; return readImage(...args); } }; };
  let reading = slow();
  editor = fresh(undefined, reading.read);
  let opening = editor.open([files.square]);
  await sleep(1500);
  win = windowOf();
  check('a window is there while the picture is still being read, with no tab and a panel that cannot be used', !!win && (await tabNames(win)) === '' && (await js(win, `document.getElementById('inner').inert && document.getElementById('undo').disabled`)) === true);
  reading.go();
  await opening;
  check('the picture then appears in it, and the panel can be used', await firstShown(win) && (await js(win, `document.getElementById('imgname').textContent + document.getElementById('inner').inert`)) === 'square.pngfalse');
  await closeAll(editor);
  editor = fresh();
  await editor.open([files.moving]);
  await sleep(300);
  check('a picture that is refused leaves no window behind', !windowOf() && notices.at(-1)?.title === "Can't edit an animated image", JSON.stringify(notices));
  reading = slow();
  editor = fresh(undefined, reading.read);
  opening = editor.open([files.square]);
  await sleep(1500);
  windowOf().destroy();
  reading.go();
  await opening;
  await sleep(300);
  check('a window closed while its picture is read does not come back', !windowOf());
  await closeAll(editor);

  console.log('ten tabs at most');
  {
    const lines = [];
    editor = fresh(undefined, undefined, undefined, { log: (...line) => lines.push(line.join(' ')) });
    await editor.open(files.many.slice(0, 10));
    win = windowOf();
    await firstShown(win);
    await sleep(1500);
    check('ten pictures open as ten tabs', (await js(win, `document.querySelectorAll('#tabs .tab').length`)) === 10);
    await editor.open([files.many[10]]);
    check('the eleventh is refused with a notice', notices.at(-1)?.title === 'Too many images open' && (await js(win, `document.querySelectorAll('#tabs .tab').length`)) === 10, JSON.stringify(notices));
    win.setSize(900, 700);
    await sleep(400);
    await js(win, `document.querySelector('#tabs .tab').click()`);
    await sleep(400);
    const strip = () => js(win, `(() => { const s = document.getElementById('tabs'); return { at: s.scrollLeft, end: s.scrollWidth - s.clientWidth, width: s.clientWidth }; })()`);
    const before = await strip();
    const letGo = await holdTab(win, 1, before.width - 120);
    await sleep(1500);
    const after = await strip();
    check('in a row too long for the window, a tab held at its end scrolls it', before.at === 0 && before.end > 50 && after.at >= after.end - 1, JSON.stringify([before, after]));
    await letGo();
    check('and lands there, with the row left where it was scrolled to', (await tabNames(win)).endsWith(',small-1.png') && (await strip()).at === after.at, `${await tabNames(win)} ${JSON.stringify(await strip())}`);
    check('how long it was held and the longest frame are in the log', lines.some((line) => /^tab dragged for \d+ ms, longest frame \d+ ms, of 10$/.test(line)), lines.join('\n'));
    await closeAll(editor);
  }

  console.log('zoom, the menu, the panel and full screen');
  editor = fresh();
  await editor.open([files.photo]);
  win = windowOf();
  win.setSize(1100, 760);
  await firstShown(win);
  await sleep(600);
  const text = (id) => js(win, `document.getElementById('${id}').textContent`);
  await key(win, '1', true);
  await sleep(500);
  check('Ctrl+1 shows the picture at 100%', (await text('zoomval')) === '100%', await text('zoomval'));
  await key(win, '0', true);
  await sleep(500);
  check('Ctrl+0 shows Fit again', (await text('zoomval')) === 'Fit', await text('zoomval'));
  await js(win, `document.getElementById('zoomin').click()`);
  await sleep(500);
  const zoomed = await text('zoomval');
  check('Zoom in leaves Fit for a percentage', /^\d+%$/.test(zoomed), zoomed);
  await js(win, `document.getElementById('zoomval').click()`);
  await sleep(300);
  const items = () => js(win, `[...document.querySelectorAll('#zmenu .mi')].map((b) => b.firstChild.textContent + (b.classList.contains('on') ? '*' : '') + (b.disabled ? '-' : '')).join()`);
  check('the zoom value opens a menu of Fit and six zooms, and ticks the one in use', (await js(win, `!document.getElementById('zmenu').hidden`)) && (await items()) === 'Fit,25%*,50%,100%,200%,400%,800%', await items());
  await js(win, `[...document.querySelectorAll('#zmenu .mi')].find((b) => b.firstChild.textContent === '200%').click()`);
  await sleep(500);
  check('choosing 200% sets it and closes the menu', (await text('zoomval')) === '200%' && (await js(win, `document.getElementById('zmenu').hidden`)) === true, await text('zoomval'));
  await js(win, `document.getElementById('zoomval').click()`);
  await sleep(300);
  check('the menu then ticks 200%', (await items()).includes('200%*'), await items());
  await key(win, 'Escape');
  check('Esc closes the menu', (await js(win, `document.getElementById('zmenu').hidden`)) === true);
  await js(win, `document.getElementById('zoomval').click()`);
  await sleep(200);
  await js(win, `[...document.querySelectorAll('#zmenu .mi')].find((b) => b.firstChild.textContent === 'Fit').click()`);
  await sleep(500);
  check('Fit in the menu goes back to Fit', (await text('zoomval')) === 'Fit', await text('zoomval'));
  const gone = (id) => js(win, `document.getElementById('${id}').hidden`);
  for (const [opener, menu, name] of [['zoomval', 'zmenu', 'zoom'], ['more', 'mmenu', 'More']]) {
    await js(win, `document.getElementById('${opener}').click()`);
    await sleep(300);
    await key(win, 'c');
    await sleep(700);
    check(`opening Crop with the keys closes the ${name} menu`, (await gone(menu)) === true);
    await key(win, 'Escape');
    await sleep(700);
    await js(win, `document.getElementById('${opener}').click()`);
    await sleep(300);
    await key(win, 'S', true, true);
    await sleep(500);
    check(`and a card closes the ${name} menu`, (await js(win, `!!document.querySelector('.card')`)) === true && (await gone(menu)) === true);
    await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Cancel').click()`);
    await sleep(500);
  }
  await key(win, '0', true);
  await sleep(400);

  const widths = () => js(win, `[document.getElementById('well').getBoundingClientRect().width, document.getElementById('panel').classList.contains('open')]`);
  const [open, panelOn] = await widths();
  check('the panel is open at first', panelOn === true);
  await key(win, 'b', true);
  await sleep(700);
  const [shut, panelOff] = await widths();
  check('Ctrl+B hides the panel and the well takes its place, but for its margin', panelOff === false && Math.round(shut - open) === 312, `${open} ${shut}`);
  check('the choice is remembered', stored.settings.imageView.panel === false, JSON.stringify(stored.settings.imageView));
  await key(win, 'b', true);
  await sleep(700);
  check('and Ctrl+B shows it again', (await widths())[1] === true && Math.round((await widths())[0] - open) === 0);
  const cropOn = () => js(win, `!document.getElementById('cropdock').classList.contains('away')`);
  await key(win, 'c');
  await sleep(300);
  check('the C key opens the crop bar and slides the panel away', (await cropOn()) === true && (await widths())[1] === false);

  await key(win, 'F11');
  check('F11 enters full screen', await until('full screen', () => win.isFullScreen()) && await until('the page to know', () => js(win, `document.body.classList.contains('full')`)));
  const pointer = async (y) => { await js(win, `document.getElementById('well').dispatchEvent(new PointerEvent('pointermove', { clientX: innerWidth - 60, clientY: ${y}, bubbles: true }))`); await sleep(400); };
  const tops = () => js(win, `(() => { const box = (s) => document.querySelector(s).getBoundingClientRect(); return { row: box('.titlerow').bottom, done: box('#tooldone').top, over: document.elementFromPoint(box('#tooldone').left + 9, box('#tooldone').top + 9).id }; })()`);
  await pointer(40);
  const calm = await tops();
  check('in full screen the way to Done does not bring the title row down', calm.row <= 0 && calm.over === 'tooldone', JSON.stringify(calm));
  await pointer(1);
  const down = await tops();
  check('the top of the screen does, and Done makes way for it', down.row > 40 && down.done >= down.row && down.over === 'tooldone', JSON.stringify(down));
  await pointer(300);
  await key(win, 'Escape');
  await sleep(500);
  check('the first Esc leaves Crop, gives the panel back and keeps full screen', win.isFullScreen() && (await cropOn()) === false && (await widths())[1] === true);
  await js(win, `document.getElementById('more').click()`);
  await sleep(400);
  await js(win, `document.querySelector('#mmenu .mi').dispatchEvent(new PointerEvent('pointermove', { clientX: 500, clientY: 200, bubbles: true }))`);
  await sleep(400);
  const [menuTop, menuRight, moreBottom, moreLeft, viewport, rowTop] = await js(win, `(() => { const box = (s) => document.querySelector(s).getBoundingClientRect(), m = box('#mmenu'), b = box('#more'); return [m.top, m.right, b.bottom, b.left, innerWidth, box('.titlerow').top]; })()`);
  check('in full screen the More menu hangs under its button, and the title row stays while it is open', menuTop >= moreBottom - 4 && menuRight >= moreLeft && menuRight <= viewport && rowTop === 0, [menuTop, menuRight, moreBottom, moreLeft, viewport, rowTop].join());
  await shot(win, 'editor-full-screen-menu.png');
  await js(win, `document.getElementById('more').click()`);
  await key(win, 'Escape');
  check('the next Esc leaves full screen', await until('the window to leave full screen', () => !win.isFullScreen()) && await until('the page to know', () => js(win, `!document.body.classList.contains('full')`)));
  await closeAll(editor);

  console.log('a small picture is not enlarged to fit');
  editor = fresh();
  await editor.open([files.still]);
  win = windowOf();
  await firstShown(win);
  await sleep(500);
  await js(win, `document.getElementById('zoomval').click()`);
  await sleep(300);
  check('Fit shows a 200 by 100 picture at 100%, so 100% can be chosen and smaller zooms are greyed out', (await js(win, `[...document.querySelectorAll('#zmenu .mi')].map((b) => b.firstChild.textContent + (b.classList.contains('on') ? '*' : '') + (b.disabled ? '-' : '')).join()`)) === 'Fit*,25%-,50%-,100%,200%,400%,800%');
  await closeAll(editor);

  console.log('graphics acceleration gone');
  editor = fresh();
  await editor.open([files.glass]);
  win = windowOf();
  await firstShown(win);
  await sleep(500);
  await js(win, `document.getElementById('canvas').dispatchEvent(new Event('webglcontextlost', { cancelable: true }))`);
  await sleep(300);
  check('the card says the picture cannot be shown', (await js(win, `!document.getElementById('gpu').hidden && document.getElementById('well').classList.contains('gpu-off')`)) === true);
  await closeAll(editor);

  console.log('edits, undo, compare and saving');
  let saveTo = null;
  const dialogs = [];
  editor = fresh(() => { dialogs.push('asked'); return saveTo; });
  await editor.open([files.flat]);
  win = windowOf();
  win.setSize(1100, 760);
  await firstShown(win);
  await sleep(600);
  const state = () => js(win, `({ undo: !document.getElementById('undo').disabled, redo: !document.getElementById('redo').disabled, save: !document.getElementById('savebtn').hidden, dot: !document.getElementById('imgdot').hidden, compare: !document.getElementById('compare').disabled, reset: !document.querySelector('#cropreset').disabled })`);
  const is = (got, want) => JSON.stringify(got) === JSON.stringify(want);
  check('a picture nobody touched has nothing to undo, save or compare', is(await state(), { undo: false, redo: false, save: false, dot: false, compare: false, reset: false }), JSON.stringify(await state()));
  await key(win, 'R');
  await sleep(500);
  check('R turns it right: Undo, Save, the dot, Compare and Reset all wake up', is(await state(), { undo: true, redo: false, save: true, dot: true, compare: true, reset: true }), JSON.stringify(await state()));
  check('and the app is told there are changes to save', editor.unsaved() === true);
  await key(win, 'z', true);
  await sleep(300);
  check('Ctrl+Z undoes it, and the changes go away', is(await state(), { undo: false, redo: true, save: false, dot: false, compare: false, reset: false }), JSON.stringify(await state()));
  await key(win, 'y', true);
  await sleep(300);
  check('Ctrl+Y brings it back', (await state()).dot === true && (await state()).redo === false);
  for (let n = 0; n < 3; n++) { await key(win, 'R'); await sleep(120); }
  await sleep(400);
  check('four turns to the right in all leave nothing to undo', is(await state(), { undo: false, redo: false, save: false, dot: false, compare: false, reset: false }), JSON.stringify(await state()));

  const pixelRows = async () => {
    const { width, height, at } = await pixelsOf(win);
    const rect = await js(win, `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, devicePixelRatio]; })()`);
    const [left, top, right, bottom] = rect.slice(0, 4).map((v) => Math.round(v * rect[4]));
    let [x0, y0, x1, y1] = [width, height, -1, -1];
    for (let y = top + 4; y < Math.min(bottom - 60, height); y += 2) for (let x = left + 4; x < Math.min(right - 4, width); x += 2) if (near(at(x, y), [60, 140, 220], 30)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { width: x1 - x0, height: y1 - y0 };
  };
  await js(win, `document.getElementById('cropbtn').click()`);
  await sleep(800);
  const wide = await pixelRows();
  await js(win, `document.querySelectorAll('#cropdock .tbtn')[1].click()`);
  await sleep(700);
  const tall = await pixelRows();
  check('Rotate right in the crop bar turns a wide picture into a tall one', wide.width > wide.height && tall.height > tall.width, `${wide.width}x${wide.height} then ${tall.width}x${tall.height}`);
  await js(win, `document.querySelector('#cropreset').click()`);
  await sleep(800);
  check('Reset puts it back', is(await pixelRows(), wide) && (await state()).dot === false);
  await key(win, 'R');
  await sleep(500);
  const tooltips = await js(win, `[...document.querySelectorAll('#cropdock .tbtn, #undo, #redo, #cropbtn, #compare, #more, #savebtn')].map((b) => b.title).join('|')`);
  check('the tooltips name the control and its key', tooltips === 'Undo (Ctrl+Z)|Redo (Ctrl+Y)|Save (Ctrl+S)|More|Crop (C)|Compare (\\)|Rotate left (Shift+R)|Rotate right (R)|Flip horizontal|Flip vertical', tooltips);

  await key(win, 'a');
  await sleep(600);
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))`);
  await sleep(500);
  const original = await pixelRows();
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`);
  await sleep(500);
  const edited = await pixelRows();
  check('holding Compare shows the picture as it was, and letting go shows the edit', original.width > original.height && edited.height > edited.width, `${original.width}x${original.height} then ${edited.width}x${edited.height}`);
  check('the backslash key holds Compare too', (await js(win, `(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\\\', bubbles: true, cancelable: true })); return document.getElementById('compare').classList.contains('held'); })()`)) === true);
  await js(win, `window.dispatchEvent(new KeyboardEvent('keyup', { key: '\\\\', bubbles: true }))`);
  await sleep(300);
  check('and letting go of it lets go of Compare', (await js(win, `document.getElementById('compare').classList.contains('held')`)) === false);

  console.log('save a copy as a PNG');
  await js(win, `document.getElementById('more').click()`);
  await sleep(300);
  check('More opens a menu with Save a copy, Copy edits, Paste edits, Reset all and Show in folder', (await js(win, `[...document.querySelectorAll('#mmenu .mi')].map((b) => b.firstChild.textContent).join()`)) === 'Save a copy…,Copy edits,Paste edits,Reset all,Show in folder');
  check('and Paste edits is greyed until something is copied', (await js(win, `[...document.querySelectorAll('#mmenu .mi')].map((b) => b.disabled).join()`)) === 'false,false,true,false,false');
  await js(win, `document.querySelector('#mmenu .mi').click()`);
  await sleep(500);
  const card = () => js(win, `(() => { const c = document.querySelector('.card'); return c && { title: c.querySelector('h3').textContent, chips: [...c.querySelectorAll('.chip')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join(), quality: !c.querySelector('.range').closest('.field').hidden, buttons: [...c.querySelectorAll('.btn')].map((b) => b.textContent).join() }; })()`);
  check('Save a copy asks for a format, a size, a quality and what to keep of the details', is(await card(), { title: 'Save a copy', chips: 'Same*,JPG,PNG,WebP,AVIF,HEIC,TIFF,BMP,GIF,PDF,Original*,Custom,Keep*,No location,None', quality: true, buttons: 'Cancel,Save…' }), JSON.stringify(await card()));
  await js(win, `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'PNG').click()`);
  await sleep(200);
  check('PNG has no quality', (await card()).quality === false && (await card()).chips.includes('PNG*'));
  await js(win, `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'Custom').click()`);
  await js(win, `(() => { const f = document.querySelector('.card .num-input'); f.value = '5000'; f.dispatchEvent(new Event('input')); })()`);
  check('a long edge over the picture\'s own is not accepted', (await js(win, `document.querySelector('.card .btn.primary').disabled`)) === true);
  await js(win, `(() => { const f = document.querySelector('.card .num-input'); f.value = '2000'; f.dispatchEvent(new Event('input')); })()`);
  check('and a smaller one shows the size it makes', (await js(win, `[document.querySelector('.card .btn.primary').disabled, document.querySelectorAll('.card .level')[1].textContent]`)).join() === 'false,1500 × 2000', (await js(win, `document.querySelectorAll('.card .level')[1].textContent`)));
  check('the long edge field has no browser spin arrows and takes only digits', (await js(win, `(() => { const f = document.querySelector('.card .num-input'); f.value = '12ab'; f.dispatchEvent(new Event('input')); return [f.type, f.value]; })()`)).join() === 'text,12');
  await js(win, `(() => { const f = document.querySelector('.card .num-input'); f.value = '2000'; f.dispatchEvent(new Event('input')); f.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); f.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true })); })()`);
  check('the field is no wider than its buttons and five digits need', (await js(win, `document.querySelector('.card .numfield').getBoundingClientRect().width`)) <= 90);
  check('ArrowDown steps by 1 and Shift+ArrowDown by 10', (await js(win, `document.querySelector('.card .num-input').value`)) === '1989');
  await js(win, `document.querySelectorAll('.card .num-step')[1].click()`);
  check('the plus button steps up and never past the long edge of the picture', (await js(win, `document.querySelector('.card .num-input').value`)) === '1990' && (await js(win, `(() => { const f = document.querySelector('.card .num-input'); f.value = '4000'; f.dispatchEvent(new Event('input')); document.querySelectorAll('.card .num-step')[1].click(); return f.value; })()`)) === '4000');
  await js(win, `(() => { const f = document.querySelector('.card .num-input'); f.value = '2000'; f.dispatchEvent(new Event('input')); })()`);
  await js(win, `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'Original').click()`);
  saveTo = path.join(root, 'flat-turned.png');
  await js(win, `document.querySelector('.card .btn.primary').click()`);
  check('the file is written where the user chose', await until('the copy', () => fs.existsSync(saveTo)));
  await sleep(500);
  const turnedMeta = await sharp(saveTo).metadata();
  check('a 4000 by 3000 picture turned right and saved as a PNG is 3000 by 4000', turnedMeta.format === 'png' && turnedMeta.width === 3000 && turnedMeta.height === 4000, `${turnedMeta.format} ${turnedMeta.width}x${turnedMeta.height}`);
  check('the dialog was asked once, and the copy opens in place of the edited picture, which is closed with no question', dialogs.length === 1 && await until('the copy tab', async () => (await js(win, `document.getElementById('imgname').textContent`)) === 'flat-turned.png') && (await state()).dot === false && (await js(win, `document.querySelector('.card')`)) === null);
  check('and Saved shows beside the name of the copy', await until('Saved', () => js(win, `document.getElementById('imgsaved').classList.contains('on') && document.getElementById('imgsaved').textContent === 'Saved'`), 1000));

  console.log('save over a file, and closing with changes');
  await closeAll(editor);
  editor = fresh();
  await editor.open([files.ramp]);
  win = windowOf();
  win.setSize(1100, 760);
  await firstShown(win);
  await sleep(600);
  await js(win, `document.getElementById('cropbtn').click()`);
  await sleep(300);
  await js(win, `document.querySelectorAll('#cropdock .tbtn')[2].click()`);
  await sleep(600);
  await key(win, 's', true);
  await sleep(500);
  check('the first Save over a file asks Replace the original', (await js(win, `document.querySelector('.card h3')?.textContent`)) === 'Replace the original?');
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace').click()`);
  check('Replace writes over the file, the changes go away and Saved shows', await until('the save', async () => !(await state()).dot) && (await js(win, `document.getElementById('imgsaved').textContent`)) === 'Saved');
  check('and the app is told nothing is left to save', await until('the app to know', () => editor.unsaved() === false));
  const ramp = await sharp(files.ramp).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => [...ramp.data.subarray((y * ramp.info.width + x) * ramp.info.channels, (y * ramp.info.width + x) * ramp.info.channels + 3)];
  check('after a flip across, pixel (10, 10) is what was at (W - 11, 10)', ramp.info.width === 200 && near(px(10, 10), [189, 10, 128], 3) && near(px(ramp.info.width - 11, 10), [10, 10, 128], 3), `${px(10, 10)} ${px(189, 10)}`);
  await key(win, 'R');
  await sleep(500);
  await key(win, 's', true);
  await sleep(400);
  check('the second Save does not ask again', (await js(win, `document.querySelector('.card')`)) === null && await until('the save', async () => !(await state()).dot));

  await key(win, 'R');
  await sleep(500);
  await key(win, 'a');
  await sleep(600);
  await js(win, `document.getElementById('zoomval').click()`);
  await sleep(300);
  await js(win, `[...document.querySelectorAll('#zmenu .mi')].find((b) => b.firstChild.textContent === '800%').click()`);
  await sleep(600);
  check('the picture is zoomed in far enough to pan', await js(win, `document.getElementById('well').classList.contains('pan')`));
  win.close();
  await sleep(600);
  check('closing the window with changes asks first, and does not close', !win.isDestroyed() && (await js(win, `document.querySelector('.card h3')?.textContent`)) === `Save changes to ramp.png?`);
  const [cx, cy] = await js(win, `(() => { const r = [...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Cancel').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', x: cx, y: cy, button: 'left', clickCount: 1 });
  await sleep(300);
  check('a mouse click on Cancel works while the picture is zoomed in', await js(win, `document.querySelector('.card') === null`));
  check('Cancel keeps the window', !win.isDestroyed());
  win.close();
  await sleep(500);
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === "Don't save").click()`);
  check('Don\'t save lets the window go', await until('the window to close', () => win.isDestroyed()));
  await closeAll(editor);

  console.log('the date taken survives, a read-only file says so');
  editor = fresh();
  await editor.open([files.dated]);
  win = windowOf();
  await firstShown(win);
  await sleep(500);
  await key(win, 'R');
  await sleep(400);
  await key(win, 's', true);
  await sleep(400);
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace').click()`);
  await until('the save', async () => !(await state()).dot);
  const written = fs.readFileSync(files.dated);
  check('a JPG saved over keeps its date taken and camera', written.includes('2024:05:17 14:03:00') && written.includes('Pomelo test camera'));
  check('and stands upright with orientation 1', (await sharp(files.dated).metadata()).orientation === 1);
  await closeAll(editor);
  editor = fresh();
  await editor.open([files.readonly]);
  win = windowOf();
  await firstShown(win);
  await sleep(500);
  await key(win, 'R');
  await sleep(400);
  await key(win, 's', true);
  await sleep(400);
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace').click()`);
  await sleep(1500);
  check('a read-only file shows the read-only sentence and keeps the changes', notices.at(-1)?.title === "Can't save" && notices.at(-1)?.detail === 'locked.png is read-only. Save a copy instead.' && (await state()).dot === true, JSON.stringify(notices.at(-1)));
  await closeAll(editor);
  fs.chmodSync(files.readonly, 0o666);

  console.log('what is saved is what is shown');
  editor = fresh(async () => saveTo);
  await editor.open([files.square]);
  win = windowOf();
  win.setSize(1100, 760);
  await firstShown(win);
  await sleep(500);
  await js(win, `document.getElementById('cropbtn').click()`);
  await sleep(300);
  await js(win, `document.querySelectorAll('#cropdock .tbtn')[3].click()`);
  await sleep(300);
  await js(win, `document.querySelectorAll('#cropdock .tbtn')[1].click()`);
  await sleep(500);
  await key(win, 'a');
  await sleep(600);
  await key(win, '1', true);
  await js(win, `document.getElementById('editbtn').click()`);
  await sleep(1200);
  const seen = await pixelsOf(win);
  const where = await js(win, `(() => { const w = document.getElementById('well').getBoundingClientRect(), c = document.getElementById('canvas'), d = devicePixelRatio; return [w.left * d + Math.round((c.width - 512) / 2), w.top * d + Math.round((c.height - 512) / 2)]; })()`);
  saveTo = path.join(root, 'square-edited.png');
  await key(win, 'S', true, true);
  await sleep(500);
  await js(win, `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'PNG').click()`);
  await js(win, `document.querySelector('.card .btn.primary').click()`);
  await until('the copy', () => fs.existsSync(saveTo));
  await sleep(500);
  const saved = await sharp(saveTo).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let worst = 0;
  for (let y = 0; y < 512; y += 7) for (let x = 0; x < 512; x += 7) {
    const shownPixel = seen.at(where[0] + x, where[1] + y), i = (y * 512 + x) * 3;
    worst = Math.max(worst, Math.abs(shownPixel[0] - saved.data[i]), Math.abs(shownPixel[1] - saved.data[i + 1]), Math.abs(shownPixel[2] - saved.data[i + 2]));
  }
  check('the picture on screen and the file saved agree to within 2 of 255 in every channel', saved.info.width === 512 && worst <= 2, `worst ${worst}`);
  await closeAll(editor);

  console.log('crop: aspect ratio, apply, cancel');
  // A move with the button down has to say so, or Chromium drops the pointer capture a drag holds.
  const mouse = (type, x, y, down = false) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: down ? ['leftbuttondown'] : [] });
  const rectOf = (selector) => js(win, `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, dpr: devicePixelRatio }; })()`);
  const press = async (from, to) => {
    mouse('mouseMove', from[0], from[1]);
    mouse('mouseDown', from[0], from[1]);
    for (let n = 1; n <= 8; n++) { mouse('mouseMove', from[0] + ((to[0] - from[0]) * n) / 8, from[1] + ((to[1] - from[1]) * n) / 8, true); await sleep(30); }
    await sleep(300);
  };
  const release = async (to) => {
    mouse('mouseUp', to[0], to[1]);
    await sleep(600);
  };
  const drag = async (from, to) => {
    await press(from, to);
    await release(to);
  };
  const tool = async () => ((await cropOn()) ? 'crop' : 'adjust');
  const chipsOf = () => js(win, `[...document.querySelectorAll('#cropdock .tile')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join()`);
  const chip = (name) => js(win, `[...document.querySelectorAll('#cropdock .tile')].find((b) => b.textContent === '${name}').click()`);
  const copyAsPng = async (file) => {
    saveTo = file;
    await key(win, 'S', true, true);
    await sleep(500);
    await js(win, `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'PNG').click()`);
    await js(win, `document.querySelector('.card .btn.primary').click()`);
    await until('the copy', () => fs.existsSync(file));
    await sleep(500);
  };
  const flatEditor = async (file, resize = true) => {
    editor = fresh(async () => saveTo);
    await editor.open([file]);
    win = windowOf();
    if (resize) win.setSize(1100, 760);
    await firstShown(win);
    await sleep(600);
    await key(win, 'c');
    await sleep(800);
  };

  await flatEditor(files.flat);
  check('Crop shows the frame, and the aspect strip starts on Free', (await js(win, `document.getElementById('frame').classList.contains('on')`)) === true && (await chipsOf()) === 'Free*,Original,Square,9:16,16:9,4:5,5:4,3:4,4:3,2:3,3:2,5:7,7:5,1:2,2:1', await chipsOf());
  check('the frame starts on the whole picture, and the crop bar takes the place of the pill', (await js(win, `document.getElementById('pill').classList.contains('away')`)) === true && (await cropOn()) === true && (await state()).dot === false);
  const plain = await js(win, `[...document.querySelectorAll('.toolui .ib, .toolui .pillbtn:not(.go)')].filter((b) => getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)').map((b) => b.title)`);
  check('the icon buttons of the crop dock have no background of their own', plain.length === 0, plain.join());
  const ruler0 = await js(win, `(() => { const r = document.querySelector('.srow.ticks'), t = r.querySelector('.track'); return [!r.hidden, t.getAttribute('aria-label'), r.querySelectorAll('.mark').length, r.querySelectorAll('.mark.major').length]; })()`);
  check('the Straighten ruler is in the dock with no button to press', is(ruler0, [true, 'Straighten', 91, 19]), JSON.stringify(ruler0));
  await js(win, `document.querySelector('.dockbtn').click()`);
  await sleep(300);
  const stripUp = await js(win, `[!document.querySelector('.aspects').hidden, document.querySelector('.srow.ticks').hidden, document.querySelector('.dockbtn').textContent, document.activeElement.textContent, document.querySelectorAll('.tile').length]`);
  check('the aspect button swaps the ruler for a strip of shapes that starts on the chosen one', is(stripUp, [true, true, 'Free', 'Free', 15]), JSON.stringify(stripUp));
  await key(win, 'Escape');
  await sleep(300);
  check('Esc closes the strip, brings the ruler back and stays in Crop', (await js(win, `[document.querySelector('.aspects').hidden, document.querySelector('.srow.ticks').hidden]`)).join() === 'true,false' && (await cropOn()) === true);
  const veilSample = async () => {
    const f = await rectOf('#frame');
    const px = await pixelsOf(win);
    return { outside: px.at((f.left - 14) * f.dpr, (f.top + f.height / 2) * f.dpr), inside: px.at((f.left + 14) * f.dpr, (f.top + f.height / 2) * f.dpr) };
  };
  await chip('Square');
  await sleep(700);
  const squareFrame = await rectOf('#frame');
  check('Square makes the frame square, and the chip is on', Math.abs(squareFrame.width - squareFrame.height) <= 1.5 && (await chipsOf()).includes('Square*'), `${squareFrame.width}x${squareFrame.height}`);
  const veil = await veilSample();
  check('what the frame leaves out is darkened', luminance(veil.outside) < luminance(veil.inside) * 0.6, `${veil.outside} against ${veil.inside}`);
  check('the choice makes a change: Save and the dot show', (await state()).dot === true && (await state()).undo === true);
  check('the aspect button names the shape', (await js(win, `document.querySelector('.dockbtn').textContent`)) === 'Square');
  await key(win, 'Enter');
  await sleep(700);
  check('Enter applies the crop and goes to Adjust', (await tool()) === 'adjust' && (await js(win, `document.getElementById('frame').classList.contains('on')`)) === false);
  const croppedBox = await boxOf(win, [60, 140, 220]);
  check('the picture is now shown square', Math.abs(croppedBox.width - croppedBox.height) <= 6, `${croppedBox.width}x${croppedBox.height}`);
  await copyAsPng(path.join(root, 'flat-square.png'));
  const squareMeta = await sharp(path.join(root, 'flat-square.png')).metadata();
  check('a 4000 by 3000 picture cropped to a square and saved is 3000 by 3000', squareMeta.width === 3000 && squareMeta.height === 3000, `${squareMeta.width}x${squareMeta.height}`);
  await closeAll(editor);

  await flatEditor(files.flat);
  await chip('16:9');
  await sleep(600);
  await key(win, 'Escape');
  await sleep(700);
  check('Esc puts back what Crop was entered with, and leaves nothing to undo', (await tool()) === 'adjust' && is(await state(), { undo: false, redo: false, save: false, dot: false, compare: false, reset: false }), JSON.stringify(await state()));
  await key(win, 'c');
  await sleep(700);
  check('Crop shows Free again, and the frame is whole', (await chipsOf()).startsWith('Free*'));
  await chip('3:2');
  await sleep(600);
  await key(win, 'a');
  await sleep(700);
  check('choosing another tool applies the crop', (await state()).dot === true);
  await key(win, 'z', true);
  await sleep(500);
  check('and one Undo takes it back', (await state()).dot === false && (await state()).undo === false);
  await editor.open([files.square]);
  await sleep(700);
  await key(win, 'c');
  await sleep(700);
  await js(win, `(() => { [...document.querySelectorAll('#cropdock .tile')].find((b) => b.textContent === '16:9').click(); document.querySelector('#tabs .tab:not(.on)').click(); })()`);
  await sleep(700);
  const otherTab = await state();
  await js(win, `document.querySelector('#tabs .tab:not(.on)').click()`);
  await sleep(700);
  check('a tab picked while the frame is easing keeps its own picture, and the first one keeps its new shape', otherTab.dot === false && (await state()).dot === true && (await chipsOf()).includes('16:9*'), `${JSON.stringify(otherTab)} ${await chipsOf()}`);
  await closeAll(editor);

  // Whether anything glides follows a Windows setting, which is off on a build server, so a check that watches a glide says what it wants.
  const motion = async (value) => {
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    // Turning animations on replays the first picture's entrance, which draws the frame smaller while it runs.
    await sleep(500);
  };
  // The frame's middle and width at every screen refresh for 900 ms, during which `act` runs, and how often the width grew.
  const watched = async (act) => {
    const watching = js(win, `new Promise((done) => { const seen = [], from = performance.now(); const step = () => { const r = document.getElementById('frame').getBoundingClientRect(); seen.push([r.left + r.width / 2, r.top + r.height / 2, r.width]); if (performance.now() - from < 900) requestAnimationFrame(step); else done(seen); }; step(); })`);
    await sleep(50);
    await act();
    const seen = await watching;
    const steps = seen.slice(1).map((at, n) => at[2] - seen[n][2]);
    return { seen, steps, moving: steps.filter((by) => by > 0.01).length };
  };

  console.log('crop: the frame and its handles');
  await flatEditor(files.square);
  await motion('no-preference');
  const start = await rectOf('#frame');
  const room = await rectOf('#well');
  // The crop view keeps 112 pixels at the bottom of the well free for the dock.
  const centred = (r) => Math.abs(r.left + r.width / 2 - room.left - room.width / 2) <= 2 && Math.abs(r.top + r.height / 2 - room.top - (room.height - 112) / 2) <= 2;
  const say = (r) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  check('the frame starts in the middle of the well', centred(start), say(start));
  // Where to press on the bottom right handle of the frame as it is now, and where a drag by (dx, dy) from there ends.
  const handleDrag = async (dx, dy) => {
    const corner = await rectOf('#frame .h.se');
    return [[corner.left + 6, corner.top + 6], [corner.left + 6 + dx, corner.top + 6 + dy]];
  };
  const [from, to] = await handleDrag(-100, -100);
  await press(from, to);
  await key(win, 'Escape');
  await sleep(700);
  mouse('mouseMove', to[0] - 60, to[1] - 60, true);
  await release([to[0] - 60, to[1] - 60]);
  check('Esc during a drag gives the drag up, and the pointer changes nothing after it', (await tool()) === 'adjust' && (await state()).dot === false && (await state()).undo === false, JSON.stringify(await state()));
  await key(win, 'c');
  await sleep(700);
  await press(...(await handleDrag(-100, -100)));
  const held = await rectOf('#frame');
  check('while the bottom right handle is dragged by 100 pixels the frame follows it and the other sides stay put', Math.abs(start.width - held.width - 100) <= 3 && Math.abs(start.height - held.height - 100) <= 3 && Math.abs(held.left - start.left) <= 1 && Math.abs(held.top - start.top) <= 1, `${say(start)} to ${say(held)}`);
  const { seen: path2, steps, moving } = await watched(() => release([from[0] - 100, from[1] - 100]));
  const refit = await rectOf('#frame');
  check('let go, the smaller frame is enlarged and centred again', centred(refit) && Math.abs(refit.width - start.width) <= 2, say(refit));
  const [first, last] = [path2[0], path2[path2.length - 1]];
  const strays = Math.max(...path2.map(([x, y]) => Math.abs((x - first[0]) * (last[1] - first[1]) - (y - first[1]) * (last[0] - first[0])) / Math.hypot(last[0] - first[0], last[1] - first[1])));
  check('and it gets there evenly: many small steps, never back, along a straight line', moving >= 10 && Math.min(...steps) > -1 && Math.max(...steps) < (last[2] - first[2]) / 4 && strays <= 2, `${moving} steps, largest ${Math.max(...steps).toFixed(1)} of ${(last[2] - first[2]).toFixed(1)}, ${strays.toFixed(1)} off the line`);
  const outward = await handleDrag(2000, 2000);
  await press(...outward);
  const grown = await rectOf('#frame');
  check('a frame dragged outward past the well stays in sight', grown.left >= room.left + 46 && grown.top >= room.top + 46 && grown.left + grown.width <= room.left + room.width - 46 && grown.top + grown.height <= room.top + room.height - 158 && Math.abs(grown.width - start.width) <= 2, say(grown));
  await release(outward[1]);
  await motion('reduce');
  const shrinking = await handleDrag(-100, -100);
  await press(...shrinking);
  const jumped = await watched(() => release(shrinking[1]));
  check('with animations off the let go frame is there at once', jumped.moving === 1 && centred(await rectOf('#frame')), `${jumped.moving} steps`);
  await motion('no-preference');
  const middle = [room.left + room.width / 2, room.top + room.height / 2];
  const cornerPixel = async () => (await pixelsOf(win)).at((refit.left + 4) * refit.dpr, (refit.top + 4) * refit.dpr);
  const atCorner = await cornerPixel();
  await press(middle, [middle[0] - 5000, middle[1] - 5000]);
  const moved = await rectOf('#frame');
  const across = await cornerPixel();
  check('dragging the picture moves it under a frame that stays where it is', centred(moved) && Math.abs(moved.width - refit.width) <= 2 && !near(across, atCorner, 8), `${say(moved)}, ${atCorner} then ${across}`);
  await release([middle[0] - 5000, middle[1] - 5000]);
  await drag([room.left + 12, room.top + 70], [room.left + 5000, room.top + 5000]);
  const back = await cornerPixel();
  check('a drag beside the frame moves the picture too, and it stops at the picture\'s edge', near(back, atCorner, 3), `${back} against ${atCorner}`);
  await key(win, 'Enter');
  await sleep(700);
  await copyAsPng(path.join(root, 'square-cut.png'));
  const cut = await sharp(path.join(root, 'square-cut.png')).raw().toBuffer({ resolveWithObject: true });
  const wantSize = Math.round(512 - (100 * 512) / start.width);
  check('the saved file is the part inside the frame, cut from the corner', Math.abs(cut.info.width - wantSize) <= 3 && Math.abs(cut.info.height - wantSize) <= 3 && near([...cut.data.subarray(0, 3)], [0, 0, 0], 3), `${cut.info.width}x${cut.info.height}, first pixel ${[...cut.data.subarray(0, 3)]}`);
  await closeAll(editor);

  console.log('crop: Ctrl and the wheel');
  await flatEditor(files.square);
  await motion('no-preference');
  const full = await rectOf('#frame');
  // A point well away from the frame's middle, where zooming about the middle would bring another part of the picture.
  const spot = [full.left + full.width * 0.75, full.top + full.height * 0.7];
  const colours = async () => {
    const { at } = await pixelsOf(win);
    return { under: at(spot[0] * full.dpr, spot[1] * full.dpr), corner: at((full.left + 4) * full.dpr, (full.top + 4) * full.dpr) };
  };
  const wheel = async (deltaY) => {
    await js(win, `document.getElementById('well').dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: ${deltaY}, clientX: ${spot[0]}, clientY: ${spot[1]}, bubbles: true, cancelable: true }))`);
    await sleep(600);
  };
  const stays = (r) => Math.abs(r.width - full.width) <= 2 && Math.abs(r.height - full.height) <= 2 && Math.abs(r.left - full.left) <= 2 && Math.abs(r.top - full.top) <= 2;
  const unzoomed = await colours();
  await wheel(-200);
  const nearer = await colours(), nearerFrame = await rectOf('#frame');
  check('Ctrl and the wheel enlarge the picture about the pointer, under a frame that stays', stays(nearerFrame) && near(nearer.under, unzoomed.under, 4) && !near(nearer.corner, unzoomed.corner, 8) && (await state()).dot === true, `under ${unzoomed.under} then ${nearer.under}, corner ${unzoomed.corner} then ${nearer.corner}`);
  for (let n = 0; n < 6; n++) await wheel(-1000);
  const nearest = await rectOf('#frame');
  check('turned on and on, it stops before the frame gets smaller on screen', stays(nearest), `${nearest.width}x${nearest.height} from ${full.width}x${full.height}`);
  await wheel(2000);
  await wheel(2000);
  const restored = await colours();
  check('turned the other way it stops at the whole picture, which leaves nothing to undo', stays(await rectOf('#frame')) && near(restored.corner, unzoomed.corner, 3) && (await state()).dot === false && (await state()).undo === false, JSON.stringify(await state()));
  await closeAll(editor);

  console.log('crop: straighten');
  await flatEditor(files.flat);
  const levelText = () => js(win, `document.querySelector('.srow.ticks .val').textContent`);
  const startFrame = await rectOf('#frame');
  const ruler = await rectOf('.srow.ticks .track');
  await drag([ruler.left + ruler.width / 2, ruler.top + ruler.height / 2], [ruler.left + ruler.width / 2 + 30, ruler.top + ruler.height / 2]);
  const levelled30 = parseFloat((await levelText()).replace('−', '-'));
  check('dragging the thumb 30 pixels to the right levels the picture by that share of 45 degrees', Math.abs(levelled30 - (90 * 30) / (ruler.width - 18)) <= 0.15, await levelText());
  await js(win, `document.getElementById('cropreset').click()`);
  await sleep(800);
  await js(win, `document.querySelector('.srow.ticks .val').click()`);
  await js(win, `(() => { const i = document.querySelector('.srow.ticks input.val'); i.value = '10'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await sleep(800);
  check('typing 10 levels the picture by +10.0°', (await levelText()) === '+10.0°', await levelText());
  const levelled = await rectOf('#frame');
  const radians = (10 * Math.PI) / 180, fit = Math.min(1, 4000 / (4000 * Math.cos(radians) + 3000 * Math.sin(radians)), 3000 / (4000 * Math.sin(radians) + 3000 * Math.cos(radians)));
  check('the frame keeps its shape and its size on screen while the picture behind it is enlarged', Math.abs(levelled.width - startFrame.width) <= 2 && Math.abs(levelled.height - startFrame.height) <= 2, `${startFrame.width}x${startFrame.height} to ${levelled.width}x${levelled.height}`);
  // A point just left of the frame's middle, where the tilted picture is still drawn, darkened.
  const poking = (await pixelsOf(win)).at((levelled.left - 8) * levelled.dpr, (levelled.top + levelled.height / 2) * levelled.dpr);
  check('the tilted picture is drawn whole, darkened round the frame', near(poking, [27, 63, 99], 4), `${poking}`);
  await shot(win, 'editor-crop-tilted.png');
  await key(win, 'Enter');
  await sleep(700);
  await copyAsPng(path.join(root, 'flat-level.png'));
  const level = await sharp(path.join(root, 'flat-level.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  check('a picture levelled by 10 degrees and saved is the largest frame that fits, in the same shape', Math.abs(level.info.width - 4000 * fit) <= 4 && Math.abs(level.info.height - 3000 * fit) <= 4, `${level.info.width}x${level.info.height}, wanted ${Math.round(4000 * fit)}x${Math.round(3000 * fit)}`);
  let clear = 0;
  const alphaAt = (x, y) => level.data[(y * level.info.width + x) * 4 + 3];
  for (let x = 0; x < level.info.width; x += 5) clear += (alphaAt(x, 0) < 255) + (alphaAt(x, level.info.height - 1) < 255);
  for (let y = 0; y < level.info.height; y += 5) clear += (alphaAt(0, y) < 255) + (alphaAt(level.info.width - 1, y) < 255);
  clear += [[0, 0], [level.info.width - 1, 0], [0, level.info.height - 1], [level.info.width - 1, level.info.height - 1]].filter(([x, y]) => alphaAt(x, y) < 255).length;
  check('no pixel along the edges or in the corners of the levelled picture is transparent', clear === 0, `${clear} clear`);
  await closeAll(editor);

  console.log('light and colour');
  const srgbOf = (linear) => (linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055);
  const linearOf = (s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  const rowOf = (label) => `[...document.querySelectorAll('#view-adjust .srow')].find((r) => r.querySelector('label').textContent === ${JSON.stringify(label)})`;
  const valueOf = (label) => js(win, `${rowOf(label)}.querySelector('.val').textContent`);
  const slideKey = (label, name, shift = false) => js(win, `(() => { const t = ${rowOf(label)}.querySelector('.track'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, shiftKey: ${shift}, bubbles: true, cancelable: true })); })()`);
  const typeValue = (label, text) => js(win, `(() => { ${rowOf(label)}.querySelector('.val').click(); const i = ${rowOf(label)}.querySelector('input.val'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  const sections = () => js(win, `[...document.querySelectorAll('#view-adjust .sec')].map((s) => s.querySelector('.tog span').textContent + ':' + [...s.querySelectorAll('label')].map((l) => l.textContent).join('/')).join()`);
  const centre = async () => {
    const room = await rectOf('#well');
    return (await pixelsOf(win)).at((room.left + room.width / 2) * room.dpr, (room.top + room.height / 2) * room.dpr);
  };
  const adjustEditor = async (file) => {
    editor = fresh(async () => saveTo);
    await editor.open([file]);
    win = windowOf();
    win.setSize(1100, 760);
    await firstShown(win);
    await sleep(700);
  };

  await adjustEditor(files.grey);
  check('Adjust shows its seven sections with their sliders',(await sections()) === 'Light:Exposure/Contrast/Highlights/Shadows/Whites/Blacks,Colour:Temperature/Tint/Vibrance/Saturation,Colour grading:Balance,Curve:,Colour mixer:Hue/Saturation/Luminance,Effects:Clarity/Dehaze/Vignette/Grain/Fade,Detail:Sharpen/Noise reduction', await sections());
  check('Light and Colour start open and the rest shut',(await js(win, `[...document.querySelectorAll('#view-adjust .sec')].map((s) => s.classList.contains('open')).join()`)) === 'true,true,false,false,false,false,false');
  check('the histogram is drawn', await until('the histogram', () => js(win, `(() => { const c = document.querySelector('#view-adjust canvas.hist'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0); })()`)));
  check('the panel scrolls with a thin bar that shows only while the pointer is over it', (await js(win, `(() => { const s = getComputedStyle(document.getElementById('view-adjust')); return [s.scrollbarWidth, s.scrollbarColor.startsWith('rgba(0, 0, 0, 0)')].join(); })()`)) === 'thin,true');
  check('the section reset arrow carries its name', (await js(win, `document.querySelector('#view-adjust .rs').title`)) === 'Reset');
  check('a picture nobody touched shows every slider at its neutral value', (await js(win, `[...document.querySelectorAll('#view-adjust .val')].map((v) => v.textContent).join()`)) === ['0.00', ...Array(20).fill('0')].join());
  await js(win, `document.querySelector('#view-adjust .sec .tog').click()`);
  await sleep(200);
  check('closing a section is remembered', JSON.stringify(stored.settings.imageView.sections) === '["colour"]', JSON.stringify(stored.settings.imageView));
  await js(win, `document.querySelector('#view-adjust .sec .tog').click()`);
  await sleep(200);
  check('and opening it again', stored.settings.imageView.sections.includes('light') && stored.settings.imageView.sections.includes('colour'), JSON.stringify(stored.settings.imageView));

  check('a mid grey starts at 128', near(await centre(), [128, 128, 128], 2));
  await typeValue('Exposure', '1');
  await sleep(500);
  const brighter = Math.round(srgbOf(linearOf(128 / 255) * 2) * 255);
  const shownBright = await centre();
  check('typing +1 into Exposure brightens the picture on screen to within 3 of the formula', await valueOf('Exposure') === '+1.00' && near(shownBright, [brighter, brighter, brighter], 3), `${await valueOf('Exposure')} ${shownBright} wanted ${brighter}`);
  check('the edit makes Save, the dot and Compare wake up, and the section shows its reset arrow', is(await state(), { undo: true, redo: false, save: true, dot: true, compare: true, reset: false }) && (await js(win, `document.querySelector('#view-adjust .sec').classList.contains('changed')`)) === true, JSON.stringify(await state()));
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))`);
  await sleep(500);
  check('holding Compare shows the grey as it was', near(await centre(), [128, 128, 128], 2));
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`);
  await sleep(500);
  await copyAsPng(path.join(root, 'grey-bright.png'));
  const savedBright = await sharp(saveTo).removeAlpha().raw().toBuffer();
  check('and the file saved agrees with the screen to within 2', near([...savedBright.subarray(0, 3)], [...shownBright], 2) && near([...savedBright.subarray(0, 3)], [brighter, brighter, brighter], 3), `${[...savedBright.subarray(0, 3)]} on screen ${shownBright}`);
  await closeAll(editor);

  await adjustEditor(files.grey);
  await slideKey('Contrast', 'ArrowRight');
  check('Right adds 1 to the slider that has the focus', (await valueOf('Contrast')) === '+1', await valueOf('Contrast'));
  check('a slider with the focus has no outline round it', (await js(win, `getComputedStyle(${rowOf('Contrast')}.querySelector('.track')).outlineStyle`)) === 'none');
  await slideKey('Contrast', 'ArrowRight', true);
  check('Shift and Right add 10', (await valueOf('Contrast')) === '+11', await valueOf('Contrast'));
  await slideKey('Contrast', 'ArrowLeft');
  await slideKey('Contrast', 'PageUp');
  check('Left subtracts 1 and Page Up adds 10', (await valueOf('Contrast')) === '+20', await valueOf('Contrast'));
  await slideKey('Contrast', 'Home');
  check('Home puts the slider back to neutral', (await valueOf('Contrast')) === '0');
  await sleep(600);
  check('the keys of one run are one history entry, and it is empty when the slider ends at neutral', (await state()).undo === false && (await state()).dot === false, JSON.stringify(await state()));
  await slideKey('Tint', 'ArrowLeft', true);
  check('a negative value is written with a true minus sign', (await valueOf('Tint')) === '−10', await valueOf('Tint'));
  await sleep(600);
  await js(win, `${rowOf('Tint')}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(300);
  check('a double-click on the row puts it back to neutral', (await valueOf('Tint')) === '0' && (await state()).undo === false, await valueOf('Tint'));
  const track = await rectOf('#view-adjust .sec:nth-of-type(1) .srow .track');
  const startAt = [track.left + track.width / 2, track.top + track.height / 2];
  // The thumb travels the track less 9 pixels at each end.
  const eighth = (track.width - 18) / 8;
  await press(startAt, [startAt[0] + eighth, startAt[1]]);
  await release([startAt[0] + eighth, startAt[1]]);
  const dragged = await valueOf('Exposure');
  check('dragging the thumb an eighth of the track to the right makes Exposure +1', Math.abs(parseFloat(dragged) - 1) <= 0.05, dragged);
  await press([startAt[0] + eighth, startAt[1]], [startAt[0] + 2 * eighth, startAt[1]]);
  await release([startAt[0] + 2 * eighth, startAt[1]]);
  check('a second drag goes on from there', Math.abs(parseFloat(await valueOf('Exposure')) - 2) <= 0.05, await valueOf('Exposure'));
  await key(win, 'z', true);
  await sleep(400);
  check('and the drags together are one history entry: one Undo and Exposure is neutral again', (await valueOf('Exposure')) === '0.00' && (await state()).undo === false, `${await valueOf('Exposure')} ${JSON.stringify(await state())}`);
  await typeValue('Exposure', '0.5');
  await typeValue('Exposure', '0.8');
  await sleep(300);
  await key(win, 'z', true);
  await sleep(300);
  check('Exposure typed twice in a row is one entry, which Undo takes back', (await valueOf('Exposure')) === '0.00');
  await typeValue('Exposure', '-4');
  await typeValue('Blacks', '100');
  const insideSection = (label) => js(win, `(() => { const row = ${rowOf(label)}, knob = row.querySelector('.knob').getBoundingClientRect(), clip = row.closest('.secbody > div').getBoundingClientRect(), track = row.querySelector('.track').getBoundingClientRect(); return knob.left - 1 >= clip.left - 0.5 && knob.right + 1 <= clip.right + 0.5 && knob.left >= track.left && knob.right <= track.right; })()`);
  check('the thumb at either end of its track is whole, not cut off', (await insideSection('Exposure')) && (await insideSection('Blacks')));
  await closeAll(editor);

  await adjustEditor(files.square);
  await typeValue('Saturation', '-100');
  await sleep(500);
  await typeValue('Temperature', '40');
  await sleep(300);
  check('Temperature is on the slider, and the picture on screen changed with it', (await valueOf('Temperature')) === '+40');
  await typeValue('Temperature', '0');
  await copyAsPng(path.join(root, 'square-grey.png'));
  const grey = await sharp(saveTo).removeAlpha().raw().toBuffer();
  let spread = 0;
  for (let i = 0; i < grey.length; i += 3 * 97) spread = Math.max(spread, Math.abs(grey[i] - grey[i + 1]), Math.abs(grey[i + 1] - grey[i + 2]));
  check('Saturation at -100 makes red, green and blue equal to within 1', spread <= 1, `spread ${spread}`);
  await closeAll(editor);

  await adjustEditor(files.grey);
  await typeValue('Exposure', '1');
  await sleep(500);
  await js(win, `document.querySelector('#view-adjust .sec .rs').click()`);
  await sleep(400);
  check('the reset arrow of Light puts its sliders back and goes away', (await js(win, `[...document.querySelectorAll('#view-adjust .sec:nth-of-type(1) .val')].every((v) => parseFloat(v.textContent) === 0) && !document.querySelector('#view-adjust .sec').classList.contains('changed')`)) === true);
  await closeAll(editor);

  console.log('curves, colour mixer and colour grading');
  const section = (title) => `[...document.querySelectorAll('#view-adjust .sec')].find((s) => s.querySelector('.tog span').textContent === ${JSON.stringify(title)})`;
  const openOnly = async (title) => {
    for (const name of ['Light', 'Colour', 'Colour grading', 'Curve', 'Colour mixer', 'Effects', 'Detail']) await js(win, `(() => { const s = ${section(name)}; if (s.classList.contains('open') !== (${JSON.stringify(name)} === ${JSON.stringify(title)})) s.querySelector('.tog').click(); })()`);
    await sleep(500);
  };
  const toView = async (selector) => { await js(win, `document.querySelector('${selector}').scrollIntoView({ block: 'center' })`); await sleep(200); return rectOf(selector); };
  const hueOf = ([r, g, b]) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo; return d === 0 ? 0 : (60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4)); };
  const pointsOf = () => js(win, `document.querySelectorAll('#view-adjust .curve circle').length`);
  const shownAt = async (dx) => { const room = await rectOf('#well'); return (await pixelsOf(win)).at((room.left + room.width / 2 + dx) * room.dpr, (room.top + room.height / 2) * room.dpr); };

  await adjustEditor(files.grey);
  await openOnly('Curve');
  check('the Curve section has the chips RGB, Red, Green and Blue, with RGB chosen', (await js(win, `[...document.querySelectorAll('.curvechips .chip')].map((c) => c.textContent + (c.classList.contains('on') ? '*' : '')).join()`)) === 'RGB*,Red,Green,Blue');
  const curveBox = await toView('#view-adjust .curve');
  check('the box is 288 by 220 and holds the two ends of a straight curve', Math.round(curveBox.width) === 288 && Math.round(curveBox.height) === 220 && (await pointsOf()) === 2, `${curveBox.width} by ${curveBox.height}`);
  const lineAt = (share) => [curveBox.left + curveBox.width * share, curveBox.top + curveBox.height * (1 - share)];
  await press(lineAt(0.5), [curveBox.left + curveBox.width * 0.5, curveBox.top + curveBox.height * 0.25]);
  await release([curveBox.left + curveBox.width * 0.5, curveBox.top + curveBox.height * 0.25]);
  check('a click on the line adds a point and a drag lifts it: three points', (await pointsOf()) === 3);
  const lifted = Math.round(255 * 0.75);
  const curved = await centre();
  check('a curve through (0.5, 0.75) takes the mid grey 128 to about 191 on screen', near(curved, [lifted, lifted, lifted], 3), `${curved}`);
  check('the Curve section shows its reset arrow and the picture can be saved', (await js(win, `${section('Curve')}.classList.contains('changed')`)) === true && (await state()).save === true);
  await press(lineAt(0.2), [curveBox.left + curveBox.width * 0.2, curveBox.top - 70]);
  await release([curveBox.left + curveBox.width * 0.2, curveBox.top - 70]);
  check('a point dragged out of the box is taken away', (await pointsOf()) === 3);
  await js(win, `document.querySelector('#view-adjust .curve circle[data-i="1"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(300);
  check('a double click on a point takes it away, and a straight curve is a picture nobody touched', (await pointsOf()) === 2 && (await state()).undo === false && near(await centre(), [128, 128, 128], 2));
  await js(win, `document.querySelectorAll('.curvechips .chip')[1].click()`);
  await sleep(200);
  await press(lineAt(0.5), [curveBox.left + curveBox.width * 0.5, curveBox.top + curveBox.height * 0.25]);
  await release([curveBox.left + curveBox.width * 0.5, curveBox.top + curveBox.height * 0.25]);
  const redCurve = await centre();
  check('the Red curve moves red and leaves green and blue', redCurve[0] > 170 && near([0, redCurve[1], redCurve[2]], [0, 128, 128], 2), `${redCurve}`);
  await key(win, 'z', true);
  await sleep(500);
  check('one Undo takes the whole drag back', near(await centre(), [128, 128, 128], 2));
  await key(win, 'y', true);
  await sleep(500);
  await copyAsPng(path.join(root, 'grey-curve.png'));
  const curveFile = await sharp(saveTo).removeAlpha().raw().toBuffer();
  check('and the file saved agrees with the screen to within 2', near([...curveFile.subarray(0, 3)], redCurve, 2), `${[...curveFile.subarray(0, 3)]} on screen ${redCurve}`);
  await closeAll(editor);

  await adjustEditor(files.red);
  await openOnly('Colour mixer');
  check('the mixer has eight colours, named in their tooltips, with Red chosen', (await js(win, `[...document.querySelectorAll('#view-adjust .sw')].map((s) => s.title + (s.classList.contains('on') ? '*' : '')).join()`)) === 'Red*,Orange,Yellow,Green,Aqua,Blue,Purple,Magenta');
  const railOf = () => js(win, `document.querySelector('#view-adjust .bands').parentNode.querySelector('.srow .track').style.getPropertyValue('--track-rail')`);
  const redRail = await railOf();
  await js(win, `document.querySelectorAll('#view-adjust .sw')[5].click()`);
  await sleep(200);
  check('choosing Blue gives Hue its own track, and its own value', (await railOf()) !== redRail && (await railOf()).includes('hsl(210 ') && (await valueOf('Hue')) === '0', await railOf());
  await typeValue('Hue', '100');
  await sleep(400);
  check('Blue moved by 100 leaves a pure red picture alone', near(await centre(), [255, 0, 0], 2), `${await centre()}`);
  await js(win, `document.querySelectorAll('#view-adjust .sw')[0].click()`);
  await sleep(200);
  check('and Red still has no move', (await valueOf('Hue')) === '0');
  await typeValue('Hue', '100');
  await sleep(500);
  const orange = await centre();
  check('Red hue at +100 turns pure red by 30 degrees', Math.abs(hueOf(orange) - 30) <= 2, `${orange} hue ${hueOf(orange)}`);
  await copyAsPng(path.join(root, 'red-hue.png'));
  const hued = await sharp(saveTo).removeAlpha().raw().toBuffer();
  check('and the file saved agrees with the screen to within 2', near([...hued.subarray(0, 3)], orange, 2), `${[...hued.subarray(0, 3)]} on screen ${orange}`);
  await closeAll(editor);

  await adjustEditor(files.halves);
  await openOnly('Colour grading');
  const colourWheel = await toView('#view-adjust .disc');
  const heart = [colourWheel.left + colourWheel.width / 2, colourWheel.top + colourWheel.height / 2];
  const [darkSide, lightSide] = [-50, 50];
  const [darkBefore, lightBefore] = [await shownAt(darkSide), await shownAt(lightSide)];
  await press([heart[0] + 30, heart[1]], [heart[0] + 30, heart[1]]);
  await release([heart[0] + 30, heart[1]]);
  const [darkAfter, lightAfter] = [await shownAt(darkSide), await shownAt(lightSide)];
  check('a red shadows wheel tints the dark half red', darkAfter[0] - darkBefore[0] >= 15 && darkAfter[1] <= darkBefore[1], `${darkBefore} to ${darkAfter}`);
  check('and leaves the light half as it was', near(lightAfter, lightBefore, 1), `${lightBefore} to ${lightAfter}`);
  await typeValue('Balance', '100');
  await sleep(400);
  check('Balance at +100 pushes the shadows up over the light half', (await shownAt(lightSide))[0] - lightBefore[0] >= 2, `${await shownAt(lightSide)}`);
  await typeValue('Balance', '-100');
  await sleep(400);
  check('and at -100 leaves even the dark half alone', near(await shownAt(darkSide), darkBefore, 1), `${await shownAt(darkSide)}`);
  await typeValue('Balance', '0');
  await js(win, `document.querySelector('#view-adjust .disc').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(400);
  check('a double click on the wheel puts it back, and with it every step', near(await shownAt(darkSide), darkBefore, 1) && (await state()).undo === false);
  await closeAll(editor);

  console.log('effects and detail');
  const greyOf = (value) => [value, value, value];
  // The saved copy of the picture on show, with a reader of the red value at (x, y).
  const savedAs = async (name) => {
    await copyAsPng(path.join(root, name));
    const { data, info } = await sharp(saveTo).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, at: (x, y) => data[(y * info.width + x) * 3] };
  };

  await adjustEditor(files.grey);
  await typeValue('Fade', '100');
  await sleep(500);
  const faded = Math.round((128 / 255 * 0.85 + 0.12) * 255);
  check('Fade at 100 lifts a mid grey as the formula says', near(await centre(), greyOf(faded), 2), `${await centre()} wanted ${faded}`);
  check('a slider that starts at 0 writes its value with a plus', (await valueOf('Fade')) === '+100');
  await typeValue('Fade', '0');
  await typeValue('Dehaze', '100');
  await sleep(500);
  const cleared = Math.round((128 / 255 - 0.06) / 0.94 * 255);
  check('Dehaze at +100 takes the veil off a flat grey as the formula says', near(await centre(), greyOf(cleared), 2), `${await centre()} wanted ${cleared}`);
  await js(win, `${section('Effects')}.querySelector('.rs').click()`);
  await sleep(500);
  check('the reset arrow of Effects puts the picture back', (await valueOf('Dehaze')) === '0' && near(await centre(), greyOf(128), 2));
  await typeValue('Vignette', '-100');
  await sleep(500);
  const vignetted = await savedAs('grey-vignette.png');
  check('Vignette at -100 darkens the corners and leaves the middle', vignetted.at(0, 0) < 50 && Math.abs(vignetted.at(32, 32) - 128) <= 2, `corner ${vignetted.at(0, 0)}, middle ${vignetted.at(32, 32)}`);
  await closeAll(editor);

  const grains = [];
  for (const name of ['grain-one.png', 'grain-two.png']) {
    await adjustEditor(files.grey);
    await typeValue('Grain', '100');
    await sleep(500);
    grains.push(await savedAs(name));
    await closeAll(editor);
  }
  check('Grain speckles a flat grey', new Set(grains[0].data).size > 10, `${new Set(grains[0].data).size} values`);
  check('and two saves of the same edits have the same grain', grains[0].data.equals(grains[1].data));

  for (const label of ['Sharpen', 'Clarity']) {
    await adjustEditor(files.halves);
    await typeValue(label, '100');
    await sleep(500);
    const edged = await savedAs(`halves-${label.toLowerCase()}.png`);
    check(`${label} deepens each side of an edge and leaves the flat parts`, edged.at(99, 50) < 45 && edged.at(100, 50) > 210 && Math.abs(edged.at(20, 50) - 50) <= 1 && Math.abs(edged.at(180, 50) - 205) <= 1, [20, 99, 100, 180].map((x) => edged.at(x, 50)).join());
    await closeAll(editor);
  }

  await adjustEditor(files.long);
  await typeValue('Sharpen', '100');
  await sleep(500);
  const fine = await savedAs('long-sharpen.png');
  check('on a large picture Sharpen still works within a few pixels of an edge', fine.at(2999, 50) < 45 && fine.at(3000, 50) > 210 && Math.abs(fine.at(2980, 50) - 50) <= 1 && Math.abs(fine.at(3020, 50) - 205) <= 1, [2980, 2999, 3000, 3020].map((x) => fine.at(x, 50)).join());
  await closeAll(editor);

  await adjustEditor(files.speckled);
  await typeValue('Noise reduction', '100');
  await sleep(500);
  const smooth = await savedAs('speckled-smooth.png');
  check('Noise reduction at 100 evens out faint speckle', Math.abs(smooth.at(30, 30) - smooth.at(31, 30)) <= 2, `${smooth.at(30, 30)} and ${smooth.at(31, 30)}, from 125 and 131`);
  await closeAll(editor);

  await adjustEditor(files.square);
  for (const [label, value] of [['Clarity', '60'], ['Dehaze', '40'], ['Vignette', '-50'], ['Grain', '60'], ['Fade', '30'], ['Sharpen', '70'], ['Noise reduction', '50']]) await typeValue(label, value);
  await key(win, '1', true);
  await js(win, `document.getElementById('editbtn').click()`);
  await sleep(1200);
  const effectsSeen = await pixelsOf(win);
  const effectsAt = await js(win, `(() => { const w = document.getElementById('well').getBoundingClientRect(), c = document.getElementById('canvas'), d = devicePixelRatio; return [w.left * d + Math.round((c.width - 512) / 2), w.top * d + Math.round((c.height - 512) / 2)]; })()`);
  const effectsFile = await savedAs('square-effects.png');
  let apart = 0;
  for (let y = 0; y < 512; y += 7) for (let x = 0; x < 512; x += 7) {
    const shownPixel = effectsSeen.at(effectsAt[0] + x, effectsAt[1] + y), i = (y * 512 + x) * 3;
    apart = Math.max(apart, ...[0, 1, 2].map((c) => Math.abs(shownPixel[c] - effectsFile.data[i + c])));
  }
  check('with every effect on, the screen and the file saved agree to within 3 of 255', apart <= 3, `worst ${apart}`);
  await closeAll(editor);
  stored.settings = { imageView: { window: null } };

  console.log('presets');
  const lookNamed = (name) => `[...document.querySelectorAll('.look')].find((b) => b.textContent === ${JSON.stringify(name)})`;
  const tilesReady = () => until('the tiles', () => js(win, `document.querySelectorAll('.look canvas.ready').length === 16`));
  const choose = async (name) => { await js(win, `(() => { const pick = ${lookNamed(name)}.querySelector('.pick'); pick.scrollIntoView({ block: 'nearest' }); pick.click(); })()`); await sleep(400); };
  const chosenLook = () => js(win, `[...document.querySelectorAll('.look.on')].map((b) => b.textContent).join()`);
  const cardShown = () => js(win, `!document.getElementById('strength').classList.contains('off')`);
  const strengthValue = () => js(win, `document.querySelector('#strength > .srow .val').textContent`);
  const typeStrength = async (text) => { await js(win, `(() => { const row = document.querySelector('#strength > .srow'); row.querySelector('.val').click(); const i = row.querySelector('input.val'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`); await sleep(400); };
  const tuneOf = async (name) => { await js(win, `${lookNamed(name)}.querySelector('.tune').click()`); await sleep(500); };
  const tuneRow = (label) => `[...document.querySelectorAll('#strength .secbody .srow')].find((r) => !r.parentElement.hidden && r.querySelector('label').textContent === ${JSON.stringify(label)})`;
  const tuned = (label) => js(win, `${tuneRow(label)}.querySelector('.val').textContent`);
  const typeTuned = async (label, text) => { await js(win, `(() => { ${tuneRow(label)}.querySelector('.val').click(); const i = ${tuneRow(label)}.querySelector('input.val'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`); await sleep(600); };
  const tuneLabels = () => js(win, `[...document.querySelectorAll('#strength .secbody .srow')].filter((r) => !r.parentElement.hidden).map((r) => r.querySelector('label').textContent).join()`);
  const revertOff = () => js(win, `[...document.querySelectorAll('#strength .revert')].find((b) => !b.closest('.tunehead').parentElement.hidden).disabled`);
  const revert = async () => { await js(win, `[...document.querySelectorAll('#strength .revert')].find((b) => !b.closest('.tunehead').parentElement.hidden).click()`); await sleep(600); };
  const gaps = (row) => js(win, `(() => { const track = ${row}.querySelector('.track').getBoundingClientRect(), fill = ${row}.querySelector('.fill').getBoundingClientRect(); return [fill.left - track.left, track.right - fill.right, fill.width, track.width]; })()`);
  const undoOn = () => js(win, `!document.getElementById('undo').disabled`);
  const tileMiddle = (name) => js(win, `(() => { const c = ${lookNamed(name)}.querySelector('canvas'); return [...c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data.slice(0, 3)]; })()`);

  await adjustEditor(files.photo);
  const asked = Date.now();
  await key(win, 'p');
  await tilesReady();
  console.log(`  (16 tiles of a 12 megapixel picture drawn in ${Date.now() - asked} ms)`);
  check('Presets shows Original and the fifteen looks', (await js(win, `[...document.querySelectorAll('.look:not(.savelook)')].map((b) => b.textContent).join()`)) === 'Original,Vivid,Bright,Warm,Cool,Golden,Cinematic,Matte,Film,Pastel,Moody,Dramatic,Mono,Noir,Silver,Sepia');
  check('Original is the one chosen, and there is no Strength card', (await chosenLook()) === 'Original' && !(await cardShown()));
  await closeAll(editor);

  await adjustEditor(files.square);
  await key(win, 'p');
  await tilesReady();
  const drawnTiles = await js(win, `[...document.querySelectorAll('.look canvas')].map((c) => c.toDataURL())`);
  check('every tile is drawn, each with its own look', new Set(drawnTiles).size === 16, `${new Set(drawnTiles).size} different`);
  const untouched = await centre();
  await choose('Warm');
  const warmed = await centre();
  check('a click on a look changes the picture and shows its Strength at 100', warmed[0] >= untouched[0] + 4 && warmed[2] <= untouched[2] - 4 && (await cardShown()) && (await strengthValue()) === '100', `${untouched} then ${warmed}`);
  const filled = await gaps(`document.querySelector('#strength > .srow')`);
  check('a Strength of 100 fills the whole track', Math.abs(filled[0]) < 0.6 && Math.abs(filled[1]) < 0.6, `${filled}`);
  check('it is a change that can be undone', (await chosenLook()) === 'Warm' && await undoOn());
  check('and it moves no slider of Adjust', (await valueOf('Temperature')) === '0');
  await choose('Mono');
  await key(win, 'z', true);
  await sleep(500);
  check('looks tried one after another are one step', (await chosenLook()) === 'Original' && !(await undoOn()) && near(await centre(), untouched, 2));
  await choose('Warm');
  await typeStrength('0');
  check('a Strength of 0 is the picture with no look', near(await centre(), untouched, 1) && (await gaps(`document.querySelector('#strength > .srow')`))[2] === 0, `${await centre()} wanted ${untouched}`);
  await js(win, `(() => { const t = document.querySelector('#strength > .srow .track'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true })); })()`);
  await sleep(700);
  check('the Strength takes the keys of any slider', (await strengthValue()) === '10');
  await typeStrength('50');
  const half = await gaps(`document.querySelector('#strength > .srow')`);
  check('the fill of the Strength starts where the track does', Math.abs(half[0]) < 0.6 && Math.abs(half[2] - half[3] / 2) < 2, `${half}`);
  await choose('Noir');
  check('another look keeps the Strength', (await strengthValue()) === '50' && (await chosenLook()) === 'Noir');
  await choose('Original');
  check('Original takes the look away, and the card with it', (await chosenLook()) === 'Original' && !(await cardShown()) && near(await centre(), untouched, 2));
  await key(win, 'a');
  await openOnly('Effects');
  await typeValue('Grain', '50');
  await sleep(400);
  const grain = await gaps(rowOf('Grain'));
  check('a slider that begins at 0 fills from the start of its track', Math.abs(grain[0]) < 0.6 && grain[2] > grain[3] / 3, `${grain}`);
  check('and has no mark for its middle', await js(win, `${rowOf('Grain')}.querySelector('.notch').hidden && !${rowOf('Vignette')}.querySelector('.notch').hidden`));
  await typeValue('Grain', '0');
  await openOnly('Light');
  await key(win, 'p');
  await choose('Mono');
  await typeStrength('100');
  const mono = await savedAs('square-mono.png');
  let coloured = 0;
  for (let i = 0; i < mono.data.length; i += 3) coloured = Math.max(coloured, Math.abs(mono.data[i] - mono.data[i + 1]), Math.abs(mono.data[i] - mono.data[i + 2]));
  check('Mono saves a picture with no colour', coloured <= 1, `worst ${coloured}`);
  await closeAll(editor);

  await adjustEditor(files.square);
  await key(win, 'p');
  await choose('Film');
  await key(win, '1', true);
  await js(win, `document.getElementById('editbtn').click()`);
  await sleep(1200);
  const filmSeen = await pixelsOf(win);
  const filmAt = await js(win, `(() => { const w = document.getElementById('well').getBoundingClientRect(), c = document.getElementById('canvas'), d = devicePixelRatio; return [w.left * d + Math.round((c.width - 512) / 2), w.top * d + Math.round((c.height - 512) / 2)]; })()`);
  const filmFile = await savedAs('square-film.png');
  let filmApart = 0;
  for (let y = 0; y < 512; y += 7) for (let x = 0; x < 512; x += 7) {
    const shownPixel = filmSeen.at(filmAt[0] + x, filmAt[1] + y), i = (y * 512 + x) * 3;
    filmApart = Math.max(filmApart, ...[0, 1, 2].map((c) => Math.abs(shownPixel[c] - filmFile.data[i + c])));
  }
  check('a look with a curve saves what the screen shows, to within 3 of 255', filmApart <= 3, `worst ${filmApart}`);
  await closeAll(editor);

  await adjustEditor(files.square);
  await key(win, 'p');
  await tilesReady();
  const before = await tileMiddle('Original');
  await key(win, 'a');
  await typeValue('Exposure', '-2');
  await key(win, 'p');
  await sleep(900);
  check('the tiles are drawn with the edits made since', (await tileMiddle('Original'))[0] < before[0] - 40, `${before} then ${await tileMiddle('Original')}`);
  await closeAll(editor);

  console.log('the parts of a preset');
  stored.settings = { imageView: { window: null } };
  await adjustEditor(files.square);
  await key(win, 'p');
  await tilesReady();
  await choose('Warm');
  const tuneShown = () => js(win, `[...document.querySelectorAll('.tune')].filter((b) => getComputedStyle(b).visibility === 'visible').map((b) => b.getAttribute('aria-label')).join()`);
  check('only the chosen look has the button for its parts', (await tuneShown()) === 'Adjust Warm', await tuneShown());
  const cardHeight = () => js(win, `document.getElementById('strength').offsetHeight`);
  const closed = await cardHeight();
  const defaults = await centre();
  const warmTile = await tileMiddle('Warm');
  await tuneOf('Warm');
  check('the button opens the card to the parts of that look', (await cardHeight()) > closed + 100 && (await tuneLabels()) === 'Temperature,Tint,Vibrance', await tuneLabels());
  check('with their own values, and nothing to revert', (await tuned('Temperature')) === '+28' && (await revertOff()));
  const ends = await js(win, `[document.getElementById('view-presets').getBoundingClientRect().bottom, document.getElementById('strength').getBoundingClientRect().top]`);
  check('the tiles end above the open card', ends[0] <= ends[1], `${ends}`);
  await typeTuned('Temperature', '-60');
  const cooled = await centre();
  check('a part changes the picture', cooled[2] > defaults[2] + 8 && cooled[0] < defaults[0] - 8, `${defaults} then ${cooled}`);
  check('and moves no slider of Adjust', (await valueOf('Temperature')) === '0');
  check('it is remembered', stored.settings.imageView.looks?.warm?.temperature === -60, JSON.stringify(stored.settings.imageView));
  check('and can be reverted', !(await revertOff()));
  await sleep(500);
  check('the tile of the look is drawn with it', (await tileMiddle('Warm'))[0] < warmTile[0] - 8, `${warmTile} then ${await tileMiddle('Warm')}`);
  await key(win, 'z', true);
  await sleep(500);
  check('a part is one step of the history', (await tuned('Temperature')) === '+28' && (await chosenLook()) === 'Warm' && near(await centre(), defaults, 2));
  await key(win, 'z', true, true);
  await sleep(500);
  await choose('Mono');
  check('another look shows its own parts in the open card', (await tuneLabels()) === 'Saturation' && (await tuned('Saturation')) === '−100', await tuneLabels());
  await closeAll(editor);

  await adjustEditor(files.square);
  await key(win, 'p');
  await choose('Warm');
  await tuneOf('Warm');
  check('the next time the editor opens, the look has the values kept for it', (await tuned('Temperature')) === '−60', await tuned('Temperature'));
  check('and draws with them', near(await centre(), cooled, 2), `${await centre()} wanted ${cooled}`);
  await typeStrength('80');
  await revert();
  check('Revert brings the look back to its own values, leaving the Strength', (await tuned('Temperature')) === '+28' && (await strengthValue()) === '80' && (await revertOff()));
  check('and forgets the ones kept', !stored.settings.imageView.looks?.warm, JSON.stringify(stored.settings.imageView));
  await tuneOf('Warm');
  check('the button closes the card again', (await cardHeight()) === closed);
  await choose('Cinematic');
  await tuneOf('Cinematic');
  check('a look with tints offers their strength', (await tuneLabels()) === 'Contrast,Saturation,Shadows tint,Highlights tint', await tuneLabels());
  await closeAll(editor);
  stored.settings = { imageView: { window: null } };

  console.log('copy and paste edits');
  editor = fresh();
  await editor.open([files.square, files.ramp]);
  win = windowOf();
  win.setSize(1100, 760);
  await firstShown(win);
  await sleep(700);
  const switchTab = async () => { await js(win, `document.querySelector('#tabs .tab:not(.on)').click()`); await sleep(700); };
  const turned = () => js(win, `!document.getElementById('cropreset').disabled`);
  await switchTab();
  await typeValue('Exposure', '1');
  await key(win, 'p');
  await choose('Warm');
  await key(win, 'C', true, true);
  await switchTab();
  check('the other picture is as it was', (await chosenLook()) === 'Original' && (await valueOf('Exposure')) === '0.00');
  await key(win, 'r');
  await sleep(600);
  await js(win, `document.getElementById('more').click()`);
  await js(win, `[...document.querySelectorAll('#mmenu .mi')].find((b) => b.firstChild.textContent === 'Paste edits').click()`);
  await sleep(500);
  check('Paste edits brings the adjustments and the look', (await valueOf('Exposure')) === '+1.00' && (await chosenLook()) === 'Warm');
  check('and leaves the turn of the picture pasted on', await turned());
  await key(win, 'z', true);
  await sleep(500);
  check('the paste is one step', (await valueOf('Exposure')) === '0.00' && (await chosenLook()) === 'Original' && await turned());
  await key(win, 'V', true, true);
  await sleep(500);
  check('Ctrl+Shift+V pastes too', (await valueOf('Exposure')) === '+1.00' && (await chosenLook()) === 'Warm');
  await closeAll(editor);
  stored.settings = { imageView: { window: null } };

  console.log('reduced motion');
  editor = fresh();
  await editor.open([files.square, files.ramp]);
  win = windowOf();
  win.setSize(1100, 760);
  await firstShown(win);
  await motion('reduce');
  // Colours may still ease. Anything that moves, fades or grows may not.
  const unstilled = () => js(win, `[...document.querySelectorAll('*')].flatMap((n) => [null, '::before', '::after'].flatMap((pseudo) => {
    const s = getComputedStyle(n, pseudo), seconds = s.transitionDuration.split(', '), runs = s.animationName !== 'none' && n.checkVisibility();
    const eased = s.transitionProperty.split(', ').filter((p, i) => parseFloat(seconds[i % seconds.length]) > 0 && !/color|background|box-shadow/.test(p));
    return !runs && !eased.length ? [] : [(n.id || n.className.baseVal || n.className || n.tagName) + (pseudo || '') + ' ' + (runs ? s.animationName : eased.join(' '))];
  })).filter((line, i, all) => all.indexOf(line) === i).join('; ')`);
  const still = async (what) => { const left = await unstilled(); check(`${what}: nothing moves`, left === '', left); };
  await still('Adjust');
  await key(win, 'p');
  await tilesReady();
  await choose('Warm');
  await tuneOf('Warm');
  await still('Presets and the parts of one');
  await js(win, `document.getElementById('zoomval').click()`);
  await still('the zoom menu');
  await js(win, `document.getElementById('zoomval').click()`);
  await js(win, `document.getElementById('more').click()`);
  await still('the More menu');
  await js(win, `document.querySelector('#mmenu .mi').click()`);
  await sleep(300);
  await still('a card');
  await key(win, 'Escape');
  await key(win, 'c');
  await sleep(300);
  await still('Crop');
  await key(win, 'Escape');
  await key(win, 'F11');
  await sleep(900);
  await still('full screen');
  await key(win, 'Escape');
  await sleep(900);
  await closeAll(editor);
  stored.settings = { imageView: { window: null } };

  for (const theme of ['light', 'dark']) {
    console.log(`${theme} screenshots`);
    nativeTheme.themeSource = theme;
    editor = fresh();
    await editor.open([files.photo, files.glass]);
    win = windowOf();
    win.setSize(1100, 760);
    await firstShown(win);
    await sleep(900);
    const sq = await js(win, `(() => { const r = document.getElementById('checker').getBoundingClientRect(); return [r.left, r.top, devicePixelRatio]; })()`);
    const squares = await pixelsOf(win);
    const [p, q] = [squares.at((sq[0] + 4) * sq[2], (sq[1] + 4) * sq[2]), squares.at((sq[0] + 12) * sq[2], (sq[1] + 4) * sq[2])];
    console.log(`  (${theme} squares ${p} and ${q}: contrast ${contrast(p, q).toFixed(2)})`);
    check(`${theme}: the chequerboard squares can be told apart`, contrast(p, q) >= (theme === 'light' ? 1.1 : 1.25), `${p} ${q}`);
    const tabs = await js(win, `(() => { const on = document.querySelector('#tabs .tab.on').getBoundingClientRect(), off = document.querySelector('#tabs .tab:not(.on)').getBoundingClientRect(); return [on.left + 8, on.top + on.height / 2, off.left + 8, off.top + off.height / 2, devicePixelRatio]; })()`);
    const [chosen, other] = [squares.at(tabs[0] * tabs[4], tabs[1] * tabs[4]), squares.at(tabs[2] * tabs[4], tabs[3] * tabs[4])];
    check(`${theme}: the tab on show is told from the others`, JSON.stringify(chosen) !== JSON.stringify(other), `${chosen} ${other}`);
    console.log(`  (tab on show ${chosen}, others ${other}: contrast ${contrast(chosen, other).toFixed(2)})`);
    await shot(win, `editor-${theme}-transparent.png`);
    await js(win, `document.getElementById('zoomval').click()`);
    await sleep(500);
    await shot(win, `editor-${theme}-zoom-menu.png`);
    await js(win, `document.getElementById('zoomval').click()`);
    await js(win, `document.querySelector('#tabs .tab:not(.on)').click()`);
    await sleep(600);
    await shot(win, `editor-${theme}-photo.png`);
    await typeValue('Exposure', '0.6');
    await typeValue('Temperature', '-30');
    await sleep(600);
    const bar = await rectOf('#view-adjust .sec:nth-of-type(1) .srow:nth-of-type(1) .track');
    const adjustPixels = await pixelsOf(win);
    const onBar = (share, up = 10) => adjustPixels.at((bar.left + bar.width * share) * bar.dpr, (bar.top + up) * bar.dpr);
    const [rail, filled, surface] = [onBar(0.9), onBar(0.535), onBar(0.9, 1)];
    console.log(`  (${theme} slider track ${rail} on ${surface}: contrast ${contrast(rail, surface).toFixed(2)}; fill ${filled} against the track: ${contrast(filled, rail).toFixed(2)})`);
    check(`${theme}: the slider track shows on the panel and the fill is told from the track`, contrast(rail, surface) >= (theme === 'light' ? 1.1 : 1.15) && contrast(filled, rail) >= 2, `${rail} ${filled} ${surface}`);
    await shot(win, `editor-${theme}-adjust.png`);
    await openOnly('Curve');
    await js(win, `document.querySelector('.curvechips .chip[data-c="r"]').click()`);
    const curveRoom = await toView('#view-adjust .curve');
    await press([curveRoom.left + curveRoom.width * 0.4, curveRoom.top + curveRoom.height * 0.6], [curveRoom.left + curveRoom.width * 0.4, curveRoom.top + curveRoom.height * 0.45]);
    await release([curveRoom.left + curveRoom.width * 0.4, curveRoom.top + curveRoom.height * 0.45]);
    await sleep(300);
    const chipSpots = await js(win, `(() => { const rect = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top + r.height / 2]; }; return [rect(document.querySelector('.curvechips .chip.on')), rect(document.querySelector('.curvechips .chip[data-c="g"]')), devicePixelRatio]; })()`);
    const chipPixels = await pixelsOf(win);
    const offChip = chipPixels.at(chipSpots[1][0] * chipSpots[2] + 5, chipSpots[1][1] * chipSpots[2]);
    const chipRing = [0, 1, 2].map((n) => chipPixels.at(Math.floor(chipSpots[0][0] * chipSpots[2]) + n, chipSpots[0][1] * chipSpots[2])).sort((p, q) => contrast(q, offChip) - contrast(p, offChip))[0];
    console.log(`  (${theme} chosen curve chip ring ${chipRing} against the others ${offChip}: contrast ${contrast(chipRing, offChip).toFixed(2)})`);
    check(`${theme}: the chosen curve chip is told from the others by a tint and a ring`, contrast(chipRing, offChip) >= 3, `${chipRing} ${offChip}`);
    await shot(win, `editor-${theme}-curve.png`);
    await openOnly('Colour grading');
    const discRoom = await toView('#view-adjust .disc');
    await press([discRoom.left + discRoom.width / 2 + 28, discRoom.top + discRoom.height / 2 - 8], [discRoom.left + discRoom.width / 2 + 28, discRoom.top + discRoom.height / 2 - 8]);
    await release([discRoom.left + discRoom.width / 2 + 28, discRoom.top + discRoom.height / 2 - 8]);
    await shot(win, `editor-${theme}-grading.png`);
    await openOnly('Colour mixer');
    await js(win, `document.querySelectorAll('#view-adjust .sw')[1].click()`);
    await typeValue('Hue', '40');
    await toView('#view-adjust .bands');
    const swatch = await js(win, `(() => { const r = document.querySelector('#view-adjust .sw.on').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, devicePixelRatio]; })()`);
    const swatchPixels = await pixelsOf(win);
    const panelFill = swatchPixels.at((swatch[0] - 19) * swatch[2], swatch[1] * swatch[2]);
    const swatchRing = [13, 14, 15].map((n) => swatchPixels.at((swatch[0] - n) * swatch[2], swatch[1] * swatch[2])).sort((p, q) => contrast(q, panelFill) - contrast(p, panelFill))[0];
    console.log(`  (${theme} chosen colour ring ${swatchRing} on the panel ${panelFill}: contrast ${contrast(swatchRing, panelFill).toFixed(2)})`);
    check(`${theme}: the chosen colour of the mixer has a ring that shows on the panel`, contrast(swatchRing, panelFill) >= 3, `${swatchRing} ${panelFill}`);
    await shot(win, `editor-${theme}-mixer.png`);
    await openOnly('Effects');
    await js(win, `${section('Detail')}.querySelector('.tog').click()`);
    await typeValue('Vignette', '-60');
    await typeValue('Sharpen', '40');
    await sleep(500);
    await toView('#view-adjust .sec:nth-of-type(6)');
    await shot(win, `editor-${theme}-effects.png`);
    await key(win, 'p');
    await tilesReady();
    await choose('Cinematic');
    await sleep(600);
    const tile = await js(win, `(() => { const r = document.querySelector('.look.on .shot').getBoundingClientRect(); return [r.left, r.top + r.height / 2, devicePixelRatio]; })()`);
    const tilePixels = await pixelsOf(win);
    const aroundTile = tilePixels.at((tile[0] - 6) * tile[2], tile[1] * tile[2]);
    const tileRing = tilePixels.at((tile[0] - 1) * tile[2], tile[1] * tile[2]);
    console.log(`  (${theme} chosen look ring ${tileRing} on the panel ${aroundTile}: contrast ${contrast(tileRing, aroundTile).toFixed(2)})`);
    check(`${theme}: the chosen look has a ring that shows on the panel`, contrast(tileRing, aroundTile) >= 3, `${tileRing} ${aroundTile}`);
    await choose('Vivid');
    await sleep(600);
    const edge = await js(win, `(() => { const r = document.querySelector('.look.on .shot').getBoundingClientRect(); return [r.right, r.top + r.height / 2, devicePixelRatio]; })()`);
    const edgeRing = (await pixelsOf(win)).at((edge[0] + 1) * edge[2], edge[1] * edge[2]);
    check(`${theme}: the ring of a tile in the right column is not cut off`, contrast(edgeRing, aroundTile) >= 3, `${edgeRing} ${aroundTile}`);
    await choose('Cinematic');
    await sleep(600);
    await shot(win, `editor-${theme}-presets.png`);
    await tuneOf('Cinematic');
    await typeTuned('Contrast', '30');
    const spot = await js(win, `(() => { const r = document.getElementById('strength').getBoundingClientRect(); return [r.left + 5, r.top + r.height / 2, r.left - 4, devicePixelRatio]; })()`);
    const partPixels = await pixelsOf(win);
    const [partFill, besidePart] = [partPixels.at(spot[0] * spot[3], spot[1] * spot[3]), partPixels.at(spot[2] * spot[3], spot[1] * spot[3])];
    console.log(`  (${theme} Strength card ${partFill} on the panel ${besidePart}: contrast ${contrast(partFill, besidePart).toFixed(2)})`);
    check(`${theme}: the card is its own surface, lighter than the panel`, JSON.stringify(partFill) === (theme === 'light' ? '[255,255,255]' : '[58,58,65]') && partFill[0] > besidePart[0], `${partFill} ${besidePart}`);
    await shot(win, `editor-${theme}-presets-parts.png`);
    await revert();
    await tuneOf('Cinematic');
    await js(win, `document.getElementById('view-presets').scrollTop = 9999`);
    await js(win, `document.querySelectorAll('.pick')[12].focus({ preventScroll: true })`);
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Tab' });
    await sleep(400);
    check(`${theme}: the keyboard's ring is drawn round the tile it is on`, (await js(win, `getComputedStyle(document.querySelector('.pick:focus-visible .shot')).outlineStyle`)) === 'solid');
    await shot(win, `editor-${theme}-presets-end.png`);
    await key(win, 'a');
    await openOnly('Light');
    await js(win, `${section('Colour')}.querySelector('.tog').click()`);
    await sleep(500);
    await key(win, 'c');
    await sleep(900);
    const spotOf = (selector, dx = 6) => js(win, `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.left + ${dx}, r.top + r.height / 2, devicePixelRatio]; })()`);
    const cornerSpot = await spotOf('.corner.r', 1);
    const doneSpot = await spotOf('#tooldone', 5);
    const markSpot = await js(win, `(() => { const r = document.querySelectorAll('.srow.ticks .mark.major')[6].getBoundingClientRect(); return [r.left, r.top + 3, r.top - 8, devicePixelRatio]; })()`);
    const saveSpot = await spotOf('#savebtn', 6);
    const cropPixels = await pixelsOf(win);
    const saveFill = cropPixels.at(saveSpot[0] * saveSpot[2], saveSpot[1] * saveSpot[2]);
    const [cornerFill, doneFill] = [cropPixels.at(cornerSpot[0] * cornerSpot[2], cornerSpot[1] * cornerSpot[2]), cropPixels.at(doneSpot[0] * doneSpot[2], doneSpot[1] * doneSpot[2])];
    console.log(`  (${theme} Done button ${doneFill} on its corner ${cornerFill}: contrast ${contrast(doneFill, cornerFill).toFixed(2)})`);
    check(`${theme}: the Done button is the pink of Save, told from its corner, and its label can be read`, contrast(doneFill, cornerFill) >= 2 && contrast(doneFill, [255, 255, 255]) >= 4.5 && JSON.stringify(doneFill) === JSON.stringify(saveFill), `${doneFill} ${cornerFill} ${saveFill}`);
    const [mark, wellFill] = [cropPixels.at(markSpot[0] * markSpot[3], markSpot[1] * markSpot[3]), cropPixels.at(markSpot[0] * markSpot[3], markSpot[2] * markSpot[3])];
    console.log(`  (${theme} ruler mark ${mark} on the well ${wellFill}: contrast ${contrast(mark, wellFill).toFixed(2)})`);
    check(`${theme}: the marks of the Straighten ruler show on the well`, contrast(mark, wellFill) >= 2, `${mark} ${wellFill}`);
    await shot(win, `editor-${theme}-crop.png`);
    await js(win, `document.querySelector('.dockbtn').click()`);
    await sleep(500);
    const tiles = await js(win, `(() => { const rect = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top + r.height / 2]; }; return [rect(document.querySelector('.tile.on')), rect(document.querySelector('.tile:not(.on)')), devicePixelRatio]; })()`);
    const stripPixels = await pixelsOf(win);
    const [onTile, offTile] = [stripPixels.at(tiles[0][0] * tiles[2] + 6, tiles[0][1] * tiles[2]), stripPixels.at(tiles[1][0] * tiles[2] + 6, tiles[1][1] * tiles[2])];
    const ring = [0, 1, 2].map((n) => stripPixels.at(Math.floor(tiles[0][0] * tiles[2]) + n, tiles[0][1] * tiles[2])).sort((p, q) => contrast(q, offTile) - contrast(p, offTile))[0];
    console.log(`  (${theme} aspect tile on ${onTile}, others ${offTile}: contrast ${contrast(onTile, offTile).toFixed(2)}; its ring ${ring}: contrast ${contrast(ring, offTile).toFixed(2)})`);
    check(`${theme}: the chosen aspect is told from the others by a tint and a ring`, JSON.stringify(onTile) !== JSON.stringify(offTile) && contrast(ring, offTile) >= 3, `${onTile} ${offTile} ${ring}`);
    await shot(win, `editor-${theme}-crop-aspect.png`);
    await js(win, `[...document.querySelectorAll('#cropdock .tile')].find((b) => b.textContent === '3:2').click()`);
    await sleep(900);
    const levelTrack = await js(win, `(() => { const r = document.querySelector('.srow.ticks .track').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await press(levelTrack, [levelTrack[0] + 48, levelTrack[1]]);
    await shot(win, `editor-${theme}-crop-level.png`);
    await release([levelTrack[0] + 48, levelTrack[1]]);
    await key(win, 'Escape');
    await sleep(800);
    await key(win, 'R');
    await sleep(600);
    await js(win, `document.getElementById('more').click()`);
    await sleep(400);
    const menuFill = await js(win, `getComputedStyle(document.getElementById('mmenu')).backgroundColor`);
    check(`${theme}: the More menu is opaque and follows the theme`, menuFill === (theme === 'dark' ? 'rgb(44, 44, 48)' : 'rgb(255, 255, 255)'), menuFill);
    await shot(win, `editor-${theme}-edited.png`);
    await js(win, `document.querySelector('#mmenu .mi').click()`);
    await sleep(600);
    const chips = await js(win, `(() => { const rect = (n) => { const r = n.getBoundingClientRect(); return [r.left + 6, r.top + r.height / 2]; }; return [rect(document.querySelector('.card .chip.on')), rect(document.querySelector('.card .chip:not(.on)')), devicePixelRatio]; })()`);
    const cardPixels = await pixelsOf(win);
    const [pickedChip, otherChip] = [cardPixels.at(chips[0][0] * chips[2], chips[0][1] * chips[2]), cardPixels.at(chips[1][0] * chips[2], chips[1][1] * chips[2])];
    console.log(`  (${theme} chip chosen ${pickedChip}, others ${otherChip}: contrast ${contrast(pickedChip, otherChip).toFixed(2)})`);
    check(`${theme}: the chosen chip is told from the others`, JSON.stringify(pickedChip) !== JSON.stringify(otherChip) && contrast(pickedChip, otherChip) >= 1.1, `${pickedChip} ${otherChip}`);
    await shot(win, `editor-${theme}-save-card.png`);
    const chipEdge = await js(win, `getComputedStyle(document.querySelector('.card .chip.on')).boxShadow`);
    check(`${theme}: the chosen chip has a ring as well as its fill`, chipEdge === `rgb(${theme === 'dark' ? '255, 148, 173' : '194, 43, 79'}) 0px 0px 0px 1px inset`, chipEdge);
    const cdp = win.webContents.debugger;
    cdp.attach('1.3');
    await cdp.sendCommand('DOM.enable');
    await cdp.sendCommand('CSS.enable');
    const { root: page } = await cdp.sendCommand('DOM.getDocument');
    const { nodeId } = await cdp.sendCommand('DOM.querySelector', { nodeId: page.nodeId, selector: '.card .chip:not(.on)' });
    await cdp.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
    const hovered = await js(win, `getComputedStyle(document.querySelector('.card .chip:not(.on)')).backgroundColor`);
    check(`${theme}: a chip under the pointer stands out from the rest`, hovered === (theme === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.11)'), hovered);
    await cdp.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    await js(win, `[...document.querySelectorAll('.card .chip')].find((b) => b.textContent === 'Custom').click()`);
    await sleep(300);
    await shot(win, `editor-${theme}-save-card-custom.png`);
    await closeAll(editor);
  }
  nativeTheme.themeSource = 'light';

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
  app.quit();
});
