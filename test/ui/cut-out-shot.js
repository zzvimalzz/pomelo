// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the Background panel in the real image editor: removing the background, the two brushes, the edge, restore and undo, a turned picture, another tab while it
// works, saving, cancel, a picture without a subject and the engine that is not installed. The masks are made by hand, but for one picture that the real model
// gets when it is installed. Saves light and dark screenshots.
//   npx electron test/ui/cut-out-shot.js
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { detectEngines, getEngines, findSubject } = require('../../src/features/conversion');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { contrast, SEEN } = require('../support/contrast');
const { dir } = require('../support/tmp');
const { stored, fresh, closeAll, windowOf, js, key, until, firstShown, hand, sleep, notices } = require('../support/editor-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = dir('cut-out-shot');
const W = 1200, H = 900;
const BALL = [212, 74, 48], WALL = [70, 110, 150];
const near = (a, b, by = 4) => a.every((v, n) => Math.abs(v - b[n]) <= by);
// A ball of 500 pixels across in the middle of the picture.
const MASK = { width: W, height: H, data: Uint8Array.from({ length: W * H }, (_, i) => Math.max(0, Math.min(255, (250.5 - Math.hypot(i % W + 0.5 - 600, Math.floor(i / W) + 0.5 - 450)) * 255))) };

(async () => {
  await app.whenReady();
  fs.mkdirSync(out, { recursive: true });
  const drawing = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="rgb(${WALL})"/><circle cx="600" cy="450" r="250" fill="rgb(${BALL})"/></svg>`));
  const [ball, photo] = ['ball.png', 'photo.jpg'].map((name) => path.join(root, name));
  await drawing.clone().png().toFile(ball);
  await drawing.clone().jpeg({ quality: 95 }).toFile(photo);

  let editor, win, errors, asked, find, install, saveTo;
  const start = async (theme, { files = [ball], size = [1240, 820] } = {}) => {
    nativeTheme.themeSource = theme;
    stored.settings = { imageView: { window: null } };
    [asked, find, install, saveTo] = [[], async () => MASK, async () => ({ ok: true }), null];
    editor = fresh(async (file) => (saveTo = path.join(root, `saved-${path.basename(file)}`)), undefined, undefined, {
      findSubject: (jpg, options) => { asked.push(jpg); return find(jpg, options); }, installEngine: (...args) => install(...args),
    });
    await editor.open(files);
    win = windowOf();
    win.setSize(...size);
    await firstShown(win);
    await sleep(400);
    errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  };
  const { place, drag, press, click, colourAt } = hand(() => win);
  const panel = async () => { await key(win, 'b'); await click('#backtabs [data-view=cutview]'); };
  const colour = async (x, y, w, h) => colourAt(await place(x, y, w, h));
  const part = () => js(win, `['cutstart', 'cutbusy', 'cuttouch'].filter((id) => !document.getElementById(id).hidden).join()`);
  const cut = async () => { await until('the cut-out', async () => await part() === 'cuttouch', 5000); await sleep(700); };
  const cutout = () => js(win, `document.querySelector('#undo').disabled ? 'none' : 'some'`);
  const card = () => js(win, `document.querySelector('.card')?.textContent ?? ''`);
  const shot = async (name) => fs.promises.writeFile(path.join(out, `cut-out-${name}.png`), (await win.webContents.capturePage()).toPNG());
  // The chequerboard has two greys, so what is clear is told by what it is not.
  const clear = (rgb) => !near(rgb, WALL, 25) && !near(rgb, BALL, 25) && Math.max(...rgb) - Math.min(...rgb) < 40;
  const slide = (name, value) => js(win, `(() => { const s = document.querySelector('#cuttouch [aria-label="${name}"]'); s.focus(); for (let i = 0; i < Math.abs(${value}); i++) s.dispatchEvent(new KeyboardEvent('keydown', { key: ${value} > 0 ? 'ArrowRight' : 'ArrowLeft', bubbles: true, cancelable: true })); s.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })); })()`);

  for (const theme of ['light', 'dark']) {
    console.log(`the panel, ${theme}`);
    await start(theme);
    check(`${theme}: the button stands between Edit and Text, with its key in its name`, await js(win, `[...document.querySelectorAll('.titleleft .ib')].map((n) => n.title).join()`) === 'Undo (Ctrl+Z),Redo (Ctrl+Y),Layers (L),Edit (A),Background (B),Text (T)');
    await click('#backgroundbtn');
    await click('#backtabs [data-view=cutview]');
    await sleep(500);
    check(`${theme}: opening the panel removes nothing by itself`, asked.length === 0 && await part() === 'cutstart');
    await shot(`${theme}-start`);
    let answer;
    find = () => new Promise((resolve) => { answer = () => resolve(MASK); });
    await js(win, `document.getElementById('cutremove').focus()`);
    await click('#cutremove');
    await until('the model', () => !!answer);
    check(`${theme}: while it works the picture is as it was, with a sweep over it`, await part() === 'cutbusy' && near(await colour(600, 450), BALL, 40) && await js(win, `!document.querySelector('.sweeping').hidden`));
    check(`${theme}: the focus is on Cancel`, await js(win, `document.activeElement.id === 'cutstop'`));
    await shot(`${theme}-busy`);
    answer();
    await cut();
    const ghost = await colour(100, 100);
    check(`${theme}: the subject stays, and the background is seen faintly while the panel is open`, near(await colour(600, 450), BALL) && !near(ghost, WALL, 25) && ghost[2] > ghost[0] + 4, String(ghost));
    const inks = await js(win, `(() => { ${SEEN} return ['#cuttouch h3', '#cutbrush [aria-checked=true]', '#cutbrush [aria-checked=false]', '#cuttouch .soft'].map((s) => [s, ink(document.querySelector(s))]); })()`);
    for (const [name, { text, back }] of inks) check(`${theme}: ${name} can be read`, contrast(text, back) >= 4.5, contrast(text, back).toFixed(1));

    console.log('the brushes');
    await drag([await place(500, 450), await place(700, 450)]);
    check(`${theme}: Erase takes away where it goes`, !near(await colour(600, 450), BALL, 30) && near(await colour(600, 300), BALL));
    await click('#cutbrush [data-keep]');
    await drag([await place(100, 200), await place(300, 200)]);
    check(`${theme}: Keep brings the background back where it goes`, near(await colour(200, 200), WALL) && !near(await colour(200, 400), WALL, 25), String(await colour(200, 200)));
    await shot(theme);
    await key(win, 'z', true);
    await key(win, 'z', true);
    await sleep(300);
    check(`${theme}: each stroke is a step to undo`, near(await colour(600, 450), BALL) && !near(await colour(200, 200), WALL, 25) && await part() === 'cuttouch');
    await key(win, 'y', true);
    await sleep(300);
    check(`${theme}: and to do again`, !near(await colour(600, 450), BALL, 30));
    await key(win, 'z', true);
    await slide('Edge', -8);
    await sleep(500);
    const drawnIn = await colour(600, 203);
    await slide('Edge', 16);
    await sleep(500);
    check(`${theme}: Edge draws the outline in and lets it out`, !near(drawnIn, BALL, 30) && near(await colour(600, 197), WALL, 40), `${drawnIn} ${await colour(600, 197)}`);
    await click('#backgroundbtn');
    await sleep(700);
    check(`${theme}: with the panel shut the background is gone altogether`, clear(await colour(100, 100)), String(await colour(100, 100)));
    await panel();
    await sleep(600);
    await click('#cuttouch .soft:last-child');
    await sleep(500);
    check(`${theme}: Restore background brings all of it back`, near(await colour(100, 100), WALL) && await part() === 'cutstart');
    await click('#cutremove');
    await cut();
    check(`${theme}: and removing it again needs no second look at the picture`, asked.length === 1 && !near(await colour(100, 100), WALL, 25));
    check(`${theme}: the page has no error`, errors.length === 0, errors.join('\n'));
    await closeAll(editor);
  }

  console.log('with the other tools');
  await start('light');
  await key(win, 'r');
  await sleep(700);
  await panel();
  await sleep(500);
  await click('#cutremove');
  await cut();
  await drag([await place(450, 500, H, W), await place(450, 700, H, W)]);
  check('on a turned picture a brush draws where the pointer is', !near(await colour(450, 600, H, W), BALL, 30) && near(await colour(300, 600, H, W), BALL));
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))`);
  await sleep(300);
  check('Compare shows the background', near(await colour(100, 100, H, W), WALL));
  await js(win, `window.editorView.setCompare(false)`);
  await key(win, 'x');
  await sleep(700);
  await drag([await place(60, 60, H, W), await place(200, 160, H, W)]);
  await click('#tooldone');
  await sleep(700);
  check('another tool draws its own things, and the cut-out stays', clear(await colour(800, 100, H, W)) || !near(await colour(800, 100, H, W), WALL, 25));
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  console.log('saving');
  await start('light', { files: [photo] });
  await panel();
  await click('#cutremove');
  await cut();
  check('a picture whose format cannot be clear is only saved as a copy', await js(win, `document.getElementById('savebtn').textContent`) === 'Save a copy');
  const before = fs.readFileSync(photo), chosen = () => js(win, `[...document.querySelectorAll('.veil [aria-checked=true]')][0].dataset.value`), white = () => js(win, `!document.querySelector('.veil .white').hidden`);
  await key(win, 's', true);
  await sleep(300);
  check('as a PNG unless one says otherwise', await chosen() === 'png' && !(await white()));
  await click('.veil [data-value=jpg]');
  check('and a JPG says that it will be white', await white());
  await shot('save');
  const save = async () => { await click('.veil .primary'); await until('the file', () => !!saveTo && fs.existsSync(saveTo), 10000); await sleep(600); return saveTo; };
  const pixelOf = async (file, left, top) => [...await sharp(file).extract({ left, top, width: 1, height: 1 }).raw().toBuffer()];
  const jpg = await save();
  check('which it is', near(await pixelOf(jpg, 100, 100), [255, 255, 255]) && near(await pixelOf(jpg, 600, 450), BALL, 6));
  await closeAll(editor);
  await start('light', { files: [photo] });
  await panel();
  await click('#cutremove');
  await cut();
  await key(win, 's', true);
  await sleep(300);
  const png = await save();
  check('the PNG is clear there', (await pixelOf(png, 100, 100)).join() === '0,0,0,0' && (await pixelOf(png, 600, 450))[3] === 255);
  check('and the picture itself was not written', before.equals(fs.readFileSync(photo)));
  await closeAll(editor);
  const clearCorner = [{ input: { create: { width: 100, height: 100, channels: 4, background: '#fff' } }, left: 0, top: 0, blend: 'dest-out' }];
  for (const [name, what, overlays] of [['came-clear', 'a picture that came with a clear corner says so too', clearCorner], ['came-whole', 'and one that only could have been clear does not', []]]) {
    const file = path.join(root, `${name}.png`);
    await drawing.clone().ensureAlpha().composite(overlays).png().toFile(file);
    await start('light', { files: [file] });
    await key(win, 'S', true, true);
    await until('the card', () => js(win, `!!document.querySelector('.veil [data-value=jpg]')`));
    await click('.veil [data-value=jpg]');
    check(what, await chosen() === 'jpg' && await white() === (overlays.length > 0) && (await sharp(file).metadata()).hasAlpha);
    await closeAll(editor);
  }

  console.log('another tab, cancel, and no subject');
  await start('light', { files: [ball, photo] });
  let answers = [];
  const stopped = [];
  find = (jpg, { signal }) => new Promise((resolve, reject) => { answers.push(resolve); signal.addEventListener('abort', () => { stopped.push(1); reject(new Error('stopped')); }); });
  await js(win, `document.querySelectorAll('.tab')[0].click()`);
  await sleep(500);
  await panel();
  await click('#cutremove');
  await until('the model', () => answers.length === 1);
  await js(win, `document.querySelectorAll('.tab')[1].click()`);
  await sleep(500);
  check('another tab can be used while it works', await part() === 'cutstart' && await js(win, `document.querySelector('.sweeping').hidden`));
  answers[0](MASK);
  await sleep(400);
  check('and is left alone when it is done', await part() === 'cutstart' && near(await colour(100, 100), WALL, 6) && await cutout() === 'none');
  await js(win, `document.querySelectorAll('.tab')[0].click()`);
  await cut();
  check('its own tab has it when it is shown again', !near(await colour(100, 100), WALL, 25) && await cutout() === 'some');
  await js(win, `document.querySelectorAll('.tab')[1].click()`);
  await sleep(500);
  await js(win, `document.getElementById('cutremove').focus()`);
  await click('#cutremove');
  await until('the model', () => answers.length === 2);
  await click('#cutstop');
  await until('the start', async () => await part() === 'cutstart', 5000);
  check('Cancel stops it and changes nothing', stopped.length === 1 && await cutout() === 'none' && await js(win, `document.getElementById('cutnote').textContent === '' && document.activeElement.id === 'cutremove'`));
  for (const [how, note] of [[async () => null, 'No clear subject found'], [async () => { throw new Error('no'); }, "The background couldn't be removed"]]) {
    find = how;
    await click('#cutremove');
    await until('the note', () => js(win, `document.getElementById('cutnote').textContent !== '' && !document.getElementById('cutstart').hidden`), 5000);
    check(`"${note}" is said, and nothing changes`, await js(win, `document.getElementById('cutnote').textContent`) === note && await cutout() === 'none');
  }
  await shot('none');
  await closeAll(editor);

  console.log('without the engine');
  await start('dark');
  find = async () => { throw Object.assign(new Error('none'), { code: 'NO_ENGINE' }); };
  await panel();
  await click('#cutremove');
  await until('the card', async () => !!(await card()), 5000);
  check('a card offers to install it', (await card()).startsWith('Removing a background needs a component') && (await card()).includes('Install'));
  await sleep(300);
  await shot('dark-engine');
  await press('Escape');
  check('Not now changes nothing', !(await card()) && await part() === 'cutstart' && await cutout() === 'none');
  let told;
  install = async (engine, onNote) => { told = engine; onNote('Downloading', 0.5); await sleep(300); find = async () => MASK; return { ok: true }; };
  await click('#cutremove');
  await until('the card', async () => !!(await card()), 5000);
  await click('.card .btn.primary');
  check('Install says how far it is', (await card()).includes('Downloading') && told === 'cutout');
  await cut();
  check('and then the background is removed', !(await card()) && !near(await colour(100, 100), WALL, 25));
  await closeAll(editor);

  console.log('a small window');
  for (const theme of ['light', 'dark']) {
    await start(theme, { files: [ball, photo], size: [900, 600] });
    await panel();
    await click('#cutremove');
    await cut();
    const fits = await js(win, `(() => { const p = document.getElementById('background').getBoundingClientRect(); return [...document.querySelectorAll('#cuttouch > *')].every((n) => { const r = n.getBoundingClientRect(); return r.left >= p.left && r.right <= p.right && r.bottom <= innerHeight; }); })()`);
    check(`${theme}: everything in the panel fits`, fits);
    await shot(`${theme}-small`);
    await closeAll(editor);
  }

  console.log('the real model');
  detectEngines();
  if (!getEngines().cutout) console.log('  skip background removal not installed');
  else {
    await start('light');
    find = findSubject;
    await panel();
    await click('#cutremove');
    await until('the cut-out', async () => await part() === 'cuttouch', 40000);
    await sleep(700);
    check('it finds the ball', near(await colour(600, 450), BALL) && near(await colour(600, 230), BALL) && !near(await colour(600, 180), WALL, 25), `${await colour(600, 230)} ${await colour(600, 180)}`);
    await closeAll(editor);
  }
  check('no notice was shown but those of saving', notices.every((n) => !/can't|couldn't/i.test(n.title)), JSON.stringify(notices));

  finish();
})();
