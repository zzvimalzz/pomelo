// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the Redact tool in the real image editor: boxes and strokes drawn with the mouse, moved, resized and deleted, with the keyboard
// too, their look, a turned and cropped picture, Cancel and Done, and that only a copy without details can be saved. Saves light and dark
// screenshots.
//   npx electron test/ui/redact-shot.js
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { contrast, SEEN } = require('../support/contrast');
const { dir } = require('../support/tmp');
const { stored, fresh, closeAll, windowOf, js, key, until, firstShown, pixelsOf, sleep } = require('../support/editor-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = dir('redact-shot');
const PAPER = [246, 243, 236];

(async () => {
  await app.whenReady();
  fs.mkdirSync(out, { recursive: true });
  const text = (y, words) => `<text x="80" y="${y}" font-family="Segoe UI" font-size="34" fill="#22242c">${words}</text>`;
  const letter = path.join(root, 'letter.jpg');
  await sharp(Buffer.from(`<svg width="1200" height="900" xmlns="http://www.w3.org/2000/svg"><rect width="1200" height="900" fill="rgb(${PAPER})"/>${text(140, 'Account holder: Sample Person')}${text(220, 'Account number: 0000 1111 2222')}${text(300, 'Address: 1 Example Street')}<rect x="700" y="420" width="420" height="380" fill="#3c8c6e"/></svg>`))
    .withExif({ IFD0: { Copyright: 'Sample Person' } }).jpeg({ quality: 95 }).toFile(letter);
  const before = fs.readFileSync(letter);

  let suggested = null;
  const start = async (theme) => {
    nativeTheme.themeSource = theme;
    stored.settings = { imageView: { window: null } };
    const editor = fresh(async (file) => (suggested = file));
    await editor.open([letter]);
    const win = windowOf();
    win.setSize(1240, 820);
    await firstShown(win);
    await sleep(500);
    const at = await js(win, `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left, r.top]; })()`);
    const errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    return { editor, win, at, errors };
  };
  let { editor, win, errors } = await start('light');

  // Where a point of the picture is in the window. The tool hides the panel, so this is asked again after each change of layout.
  const place = async (x, y, w = 1200, h = 900) => {
    const [left, top, width, height] = await js(win, `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
    const scale = await js(win, 'devicePixelRatio');
    const zoom = Math.min(1 / scale, (width - 64) / w, (height - 64) / h);
    return [left + width / 2 + (x - w / 2) * zoom, top + height / 2 + (y - h / 2) * zoom];
  };
  const mouse = (type, [x, y], down = false) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: down ? ['leftbuttondown'] : [] });
  const drag = async (points) => {
    mouse('mouseMove', points[0]);
    mouse('mouseDown', points[0]);
    for (let i = 1; i < points.length; i++) for (let n = 1; n <= 4; n++) { mouse('mouseMove', points[i].map((v, c) => points[i - 1][c] + (v - points[i - 1][c]) * n / 4), true); await sleep(20); }
    mouse('mouseUp', points.at(-1));
    await sleep(150);
  };
  const press = (keyCode, modifiers = []) => { for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode, modifiers }); return sleep(120); };
  const click = (selector) => js(win, `document.querySelector(${JSON.stringify(selector)}).click()`).then(() => sleep(150));
  const colourAt = async (point) => { const scale = await js(win, 'devicePixelRatio'); return (await pixelsOf(win)).at(point[0] * scale, point[1] * scale); };
  const frame = () => js(win, `(() => { const n = document.querySelector('.sel'); const r = n.getBoundingClientRect(); return n.hidden ? null : { left: r.left, top: r.top, width: r.width, height: r.height, name: n.getAttribute('aria-label') }; })()`);
  const away = (id) => js(win, `document.getElementById('${id}').classList.contains('away') && document.getElementById('${id}').inert`);
  const disabled = (id) => js(win, `document.getElementById('${id}').disabled`);
  const near = (a, b, tolerance = 14) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
  const close = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;

  console.log('opening the tool');
  await key(win, 'x');
  await sleep(600);
  check('X opens Redact: its dock and corner show and the pill goes', !(await away('redactdock')) && await away('pill') && await away('cropdock') && await js(win, `!document.getElementById('tooldone').closest('.toolui').inert && document.getElementById('cropreset').closest('.toolui').inert`));
  check('the side panel slides away, which is not remembered', await js(win, `!document.getElementById('panel').classList.contains('open')`) && stored.settings.imageView.panel === undefined, JSON.stringify(stored.settings.imageView));
  check('Clear all has nothing to clear', await js(win, `document.querySelector('#redactdock .pillbtn').disabled`));

  console.log('a box');
  const from = await place(330, 185), to = await place(640, 240), inside = await place(480, 215);
  await drag([from, to]);
  let sel = await frame();
  check('a drag draws a box where it was drawn, and it is chosen', sel && close(sel.left, from[0]) && close(sel.top, from[1]) && close(sel.width, to[0] - from[0]) && close(sel.height, to[1] - from[1]) && sel.name === 'Redaction 1 of 1', JSON.stringify([sel, from, to]));
  check('the picture under it is black', near(await colourAt(inside), [23, 23, 26], 4), String(await colourAt(inside)));
  check('a click that moves nothing draws no box', (await drag([await place(200, 600), await place(201, 601)]), await js(win, `document.querySelector('.sel').hidden`)));
  await drag([inside, [inside[0] + 60, inside[1] + 40]]);
  const movedTo = await frame();
  check('a drag on a box moves it', close(movedTo.left, sel.left + 60) && close(movedTo.top, sel.top + 40) && close(movedTo.width, sel.width), JSON.stringify([sel, movedTo]));
  check('and what was under it is back', near(await colourAt([from[0] + 6, from[1] + 4]), PAPER, 60));
  await drag([[movedTo.left + movedTo.width, movedTo.top + movedTo.height], [movedTo.left + movedTo.width + 50, movedTo.top + movedTo.height + 30]]);
  sel = await frame();
  check('a corner resizes it, and the opposite corner stays', close(sel.left, movedTo.left) && close(sel.top, movedTo.top) && close(sel.width, movedTo.width + 50) && close(sel.height, movedTo.height + 30), JSON.stringify([movedTo, sel]));
  await key(win, 'z', true);
  await sleep(150);
  check('each drag is one step of Undo', close((await frame()).width, movedTo.width));
  await js(win, `document.querySelector('.sel').focus()`);
  await press('Right', ['shift']);
  await press('Right', ['shift']);
  const nudged = await frame();
  check('the arrow keys move the chosen box', nudged.left > movedTo.left + 5 && close(nudged.width, movedTo.width), JSON.stringify([movedTo, nudged]));
  await press('Down', ['control', 'shift']);
  check('and with Ctrl resize it', (await frame()).height > nudged.height + 3 && close((await frame()).top, nudged.top));
  await press('Delete');
  check('Delete takes it away', (await frame()) === null && await js(win, `document.querySelector('#redactdock .pillbtn').disabled`));
  await key(win, 'z', true);
  await sleep(150);
  check('and Undo brings it back', near(await colourAt([nudged.left + 9, nudged.top + 9]), [23, 23, 26], 4));
  await js(win, `document.querySelector('#redactdock [title="Box"]').focus()`);
  win.webContents.sendInputEvent({ type: 'char', keyCode: 'Enter' });
  await sleep(150);
  sel = await frame();
  check('Enter on the Box button puts one in the middle', sel?.name === 'Redaction 2 of 2' && await js(win, `document.activeElement === document.querySelector('.sel')`), JSON.stringify(sel));
  await click('.selbar .ib');
  check('the button beside the box deletes it', (await frame()) === null);

  console.log('its look');
  await drag([await place(800, 380), await place(1000, 700)]);
  const half = await place(760 + 20, 560), glass = await place(900, 560);
  await click('#redactdock [data-value="#e84d6f"]');
  check('a colour changes the chosen box', near(await colourAt(glass), [232, 77, 111], 4), String(await colourAt(glass)));
  await click('#redactdock [data-value="frosted"]');
  const frosted = await colourAt(glass);
  check('Frosted takes its colours from beside the box', near(frosted, [70, 138, 118], 40) && !near(frosted, [232, 77, 111], 40), `${frosted} beside ${await colourAt(half)}`);
  check('and has no colour to choose', await js(win, `document.querySelector('#redactdock .dots').hidden`));

  console.log('the brush');
  await click('#redactdock [title="Brush"]');
  check('the brush has a size, and no box is chosen', await js(win, `!document.querySelector('#redactdock .mini').hidden && document.querySelector('.sel').hidden`));
  const path3 = [await place(80, 290), await place(300, 290), await place(420, 290)];
  mouse('mouseMove', path3[0]);
  await sleep(80);
  const ringOf = (name) => js(win, `(() => { const n = document.querySelector('.${name}'), r = n.getBoundingClientRect(); return { hidden: n.hidden, width: r.width, x: r.left + r.width / 2, y: r.top + r.height / 2, on: n.classList.contains('on') }; })()`);
  const ring = await ringOf('ring');
  const unit = (path3[1][0] - path3[0][0]) / 220;
  check('a ring of the brush\'s own size follows the pointer', !ring.hidden && close(ring.width, 45 * unit, 1.5) && close(ring.x, path3[0][0]) && close(ring.y, path3[0][1]), JSON.stringify([ring, unit]));
  const slider = await js(win, `(() => { const r = document.querySelector('.mini .track').getBoundingClientRect(); return [r.left, r.top + r.height / 2, r.width]; })()`);
  mouse('mouseMove', [slider[0] + 30, slider[1]]);
  mouse('mouseDown', [slider[0] + 30, slider[1]]);
  mouse('mouseMove', [slider[0] + slider[2] / 2, slider[1]], true);
  await sleep(150);
  const big = await ringOf('bigbrush');
  check('while Size moves, a circle of the true size shows in the middle', big.on && big.width > ring.width * 1.3 && (await ringOf('ring')).hidden, JSON.stringify(big));
  mouse('mouseUp', [slider[0] + slider[2] / 2, slider[1]]);
  await sleep(100);
  check('and goes when it is let go', !(await ringOf('bigbrush')).on);
  await click('#redactdock [data-value="solid"]');
  await click('#redactdock [data-value="#17171a"]');
  await drag(path3);
  check('a stroke covers what it went over', near(await colourAt(await place(200, 290)), [23, 23, 26], 4) && near(await colourAt(await place(420, 290)), [23, 23, 26], 4));
  await click('#redactdock [title="Box"]');
  await drag([await place(200, 290), await place(200, 330)]);
  check('a stroke can be moved, and has no corners to pull', (await frame()) !== null && await js(win, `document.querySelector('.sel').classList.contains('stroke')`) && near(await colourAt(await place(200, 345)), [23, 23, 26], 4));
  await fs.promises.writeFile(path.join(out, 'redact-light-stroke.png'), (await win.webContents.capturePage()).toPNG());

  console.log('Compare, Done and Cancel');
  await key(win, 'Enter');
  await sleep(600);
  check('Enter keeps the redactions and gives the pill and the panel back', await away('redactdock') && !(await away('pill')) && await js(win, `document.getElementById('panel').classList.contains('open') && document.querySelector('.sel').hidden`));
  check('Save reads Save a copy', (await js(win, `document.getElementById('savebtn').textContent + document.getElementById('savebtn').hidden`)) === 'Save a copyfalse');
  const kept = await place(900, 560);
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerdown', { button: 0 }))`);
  await sleep(300);
  check('Compare shows the original', near(await colourAt(kept), [60, 140, 110], 6), String(await colourAt(kept)));
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerup'))`);
  await sleep(300);
  check('and lets go of it', !near(await colourAt(kept), [60, 140, 110], 6));
  await key(win, 'x');
  await sleep(500);
  await click('#redactdock .pillbtn');
  check('Clear all clears them', near(await colourAt(await place(900, 560)), [60, 140, 110], 6));
  await key(win, 'Escape');
  await sleep(600);
  check('Esc gives up what was done since the tool was opened', !near(await colourAt(kept), [60, 140, 110], 6) && !(await disabled('compare')));

  console.log('a turned and cropped picture');
  await key(win, 'x');
  await sleep(500);
  await click('#redactdock .pillbtn');
  await drag([await place(330, 185), await place(640, 240)]);
  await key(win, 'r');
  await sleep(600);
  const turned = await frame(), corner = await place(900 - 240, 330, 900, 1200), unitTurned = (await place(1, 0, 900, 1200))[0] - (await place(0, 0, 900, 1200))[0];
  check('after a quarter turn the box is still on what it covers, and stands upright', close(turned.left, corner[0], 3) && close(turned.top, corner[1], 3) && close(turned.width, 55 * unitTurned, 3) && close(turned.height, 310 * unitTurned, 3), JSON.stringify([turned, corner, unitTurned]));
  await key(win, 'c');
  await sleep(700);
  check('C goes straight to Crop, and keeps the box', !(await away('cropdock')) && await away('redactdock') && await js(win, `document.getElementById('savebtn').textContent`) === 'Save a copy');
  await key(win, 'x');
  await sleep(700);
  await drag([await place(300, 700, 900, 1200), await place(500, 800, 900, 1200)]);
  check('a box is drawn where the pointer is on the turned picture', near(await colourAt(await place(400, 750, 900, 1200)), [23, 23, 26], 4) && (await frame())?.name === 'Redaction 2 of 2');
  await key(win, 'Enter');
  await sleep(500);

  console.log('saving');
  const card = async () => { await key(win, 's', true); await until('the save card', () => js(win, `!!document.querySelector('.card')`), 3000); await sleep(200); };
  await card();
  check('Save asks for a copy, and never to replace', (await js(win, `document.getElementById('dialog-title').textContent`)) === 'Save a copy');
  check('and says that no details are kept', (await js(win, `document.querySelector('.card .locked').textContent`)) === 'None, because it is redacted');
  await js(win, `[...document.querySelectorAll('.card .btn')].at(-1).click()`);
  await until('the copy', () => suggested && fs.existsSync(suggested), 20000);
  await sleep(500);
  check('its name says redacted', path.basename(suggested) === 'letter (redacted).jpg', suggested);
  const meta = await sharp(suggested).metadata(), copy = await sharp(suggested).raw().toBuffer(), of = (x, y) => [...copy.subarray((y * meta.width + x) * 3, (y * meta.width + x) * 3 + 3)];
  check('the copy is turned, covered, and has no details', meta.width === 900 && meta.height === 1200 && !meta.exif && near(of(900 - 215, 480), [23, 23, 26], 6) && near(of(400, 750), [23, 23, 26], 6), `${meta.width} ${of(685, 480)} ${of(400, 750)}`);
  check('and the original is as it was', fs.readFileSync(letter).equals(before));
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  for (const theme of ['light', 'dark']) {
    console.log(`${theme}: what can be told apart`);
    ({ editor, win } = await start(theme));
    await key(win, 'x');
    await sleep(600);
    await drag([await place(330, 185), await place(640, 240)]);
    await click('#redactdock [title="Brush"]');
    await sleep(300);
    const scale = await js(win, 'devicePixelRatio');
    const spots = await js(win, `(() => { const at = (s, dx, dy) => { const r = document.querySelector('#redactdock ' + s).getBoundingClientRect(); return [r.left + dx, r.top + (dy ?? r.height / 2)]; };
      return { dock: at('[title="Box"]', 4), ring: at('[title="Brush"]', 0.5), black: at('[title="Black"]', 10), white: at('[title="White"]', 10), blackEdge: at('[title="Black"]', 0.5), whiteEdge: at('[title="White"]', 0.5) }; })()`);
    // An edge of one pixel can fall between two on the screen, so the strongest of three is its colour.
    const shown = await pixelsOf(win), c = Object.fromEntries(Object.entries(spots).map(([name, [x, y]]) => [name, shown.at(Math.floor(x * scale), Math.floor(y * scale))]));
    for (const name of ['ring', 'blackEdge', 'whiteEdge']) c[name] = [-1, 0, 1].map((n) => shown.at(Math.floor(spots[name][0] * scale) + n, Math.floor(spots[name][1] * scale))).sort((p, q) => contrast(q, c.dock) - contrast(p, c.dock))[0];
    const inks = await js(win, `(() => { ${SEEN} const of = (s) => ink(document.querySelector('#redactdock ' + s)); return { on: of('[data-value="solid"]'), off: of('[data-value="frosted"]'), clear: of('.pillbtn') }; })()`);
    console.log(`  (${JSON.stringify(c)} ${JSON.stringify(inks)})`);
    check(`${theme}: the chosen Brush has a ring at 3:1 on the dock`, contrast(c.ring, c.dock) >= 3, contrast(c.ring, c.dock).toFixed(2));
    check(`${theme}: Solid, Frosted and Clear all can be read`, Object.values(inks).every(({ text, back }) => contrast(text, back) >= 4.5), Object.values(inks).map(({ text, back }) => contrast(text, back).toFixed(2)).join());
    check(`${theme}: the black and white dots show on the dock`, Math.max(contrast(c.black, c.dock), contrast(c.blackEdge, c.dock)) >= 3 && Math.max(contrast(c.white, c.dock), contrast(c.whiteEdge, c.dock)) >= 3, [c.black, c.blackEdge, c.white, c.whiteEdge].map((v) => contrast(v, c.dock).toFixed(2)).join());
    win.setSize(...win.getMinimumSize());
    await sleep(400);
    const room = await js(win, `(() => { const d = document.getElementById('redactdock'), r = d.getBoundingClientRect(), w = document.getElementById('well').getBoundingClientRect(); return { inside: r.left >= w.left && r.right <= w.right, fits: d.scrollWidth <= d.clientWidth }; })()`);
    check(`${theme}: the dock fits the smallest window`, room.inside && room.fits, JSON.stringify(room));
    win.setSize(1240, 820);
    await sleep(400);
    await click('#redactdock [title="Box"]');
    await click('#redactdock [data-value="frosted"]');
    await drag([await place(210, 270), await place(520, 320)]);
    await fs.promises.writeFile(path.join(out, `redact-${theme}.png`), (await win.webContents.capturePage()).toPNG());
    await key(win, 'Enter');
    await sleep(500);
    await key(win, 's', true);
    await sleep(500);
    await fs.promises.writeFile(path.join(out, `redact-${theme}-save.png`), (await win.webContents.capturePage()).toPNG());
    await closeAll(editor);
  }
  nativeTheme.themeSource = 'system';
  finish();
})();
