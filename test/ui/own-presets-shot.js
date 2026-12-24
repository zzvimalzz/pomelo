// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the user's own presets in the real image editor: saving the look on show, choosing it on another picture, renaming, updating and
// deleting it, and a settings file edited by hand. Saves light and dark screenshots.
//   npx electron test/ui/own-presets-shot.js
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { contrast, SEEN } = require('../support/contrast');
const { dir } = require('../support/tmp');
const { stored, fresh, closeAll, windowOf, js, key, until, firstShown, hand, sleep } = require('../support/editor-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = dir('own-presets-shot');

(async () => {
  await app.whenReady();
  fs.mkdirSync(out, { recursive: true });
  const [first, second] = ['first.png', 'second.png'].map((name) => path.join(root, name));
  for (const file of [first, second]) await sharp({ create: { width: 1200, height: 900, channels: 3, background: 'rgb(120,160,200)' } }).png().toFile(file);

  let editor, win, errors;
  const start = async (theme, view = {}) => {
    nativeTheme.themeSource = theme;
    stored.settings = { imageView: { window: null, ...view } };
    editor = fresh();
    await editor.open([first, second]);
    win = windowOf();
    win.setSize(1200, 800);
    await firstShown(win);
    await sleep(400);
    errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  };
  const { place, press, click, colourAt } = hand(() => win);
  const near = (a, b, tolerance = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
  const middle = async () => colourAt(await place(600, 450));
  const mine = () => stored.settings.imageView.mine ?? [];
  const names = () => js(win, `[...document.querySelectorAll('#view-presets .looks')[0].querySelectorAll('.pick')].map((n) => n.textContent).join('')`);
  const on = () => js(win, `[...document.querySelectorAll('.look.on .pick')].map((n) => n.textContent).join()`);
  const own = (i) => `#view-presets .looks .look:nth-child(${i})`;
  const slide = async (label, text) => {
    await js(win, `(() => { const row = [...document.querySelectorAll('#view-adjust .srow')].find((r) => r.querySelector('label').textContent === '${label}'); row.querySelector('.val').click(); const i = row.querySelector('input.val'); i.value = '${text}';
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
    await sleep(300);
  };
  const type = async (text) => { for (const c of text) win.webContents.sendInputEvent({ type: 'char', keyCode: c }); await sleep(150); };
  const menu = async (i, text) => { await click(`${own(i)} .dotsbtn`); await js(win, `[...document.querySelectorAll('.tilemenu .mi')].find((n) => n.textContent === '${text}').click()`); await sleep(400); };
  const card = () => js(win, `document.querySelector('.card h3')?.textContent ?? ''`);
  const note = () => js(win, `document.querySelector('.undonote').hidden ? '' : document.querySelector('.undonote span').textContent`);
  const shot = async (name) => fs.promises.writeFile(path.join(out, `own-presets-${name}.png`), (await win.webContents.capturePage()).toPNG());

  console.log('saving a look');
  await start('light');
  await key(win, 'p');
  await sleep(600);
  check('with nothing adjusted there is nothing to save', await names() === 'Save this look' && await js(win, `document.querySelector('.savelook .pick').disabled`));
  await key(win, 'a');
  await slide('Temperature', '70');
  await slide('Exposure', '-0.5');
  await key(win, 'r');
  await sleep(700);
  await key(win, 'p');
  await sleep(600);
  await click('.savelook .pick');
  check('a card asks for its name', await card() === 'Save this look' && await js(win, `document.activeElement.value`) === 'My look');
  await sleep(300);
  await shot('light-card');
  await press('Escape');
  check('Esc saves nothing', await card() === '' && !mine().length);
  await click('.savelook .pick');
  await type('Sunset');
  await press('Enter');
  await sleep(600);
  check('Enter saves it, its tile is on and Original is not', await names() === 'SunsetSave this look' && await on() === 'Sunset' && mine().length === 1 && mine()[0].name === 'Sunset', `${await names()} ${await on()}`);
  check('it holds what the sliders do, and not the turn of the picture', mine()[0]?.look.temperature === 70 && mine()[0].look.exposure === -0.5 && !['geometry', 'marks', 'redact'].some((k) => k in mine()[0].look), Object.keys(mine()[0]?.look ?? {}).join());
  const made = await colourAt(await place(450, 600, 900, 1200));

  console.log('choosing it');
  await click('.tab:not([aria-selected="true"])');
  await sleep(900);
  const plain = await middle();
  check('the other picture is as it was', near(plain, [120, 160, 200]) && await on() === 'Original', `${plain} ${await on()}`);
  await click(`${own(1)} .pick`);
  await sleep(700);
  check('it gives the same pixels there, without the turn', near(await middle(), made, 1) && !near(made, plain, 10) && await on() === 'Sunset', `${await middle()} ${made}`);
  const slider = await js(win, `[...document.querySelectorAll('#view-adjust .srow')].find((r) => r.querySelector('label').textContent === 'Temperature').querySelector('.val').textContent`);
  check('and sets the sliders', slider === '+70', slider);
  await key(win, 'z', true);
  await sleep(400);
  check('as one step', near(await middle(), plain) && await js(win, `document.getElementById('undo').disabled`));
  await key(win, 'y', true);
  await sleep(400);
  await js(win, `[...document.querySelectorAll('.look')].find((n) => n.textContent === 'Original').querySelector('.pick').click()`);
  await sleep(600);
  check('Original takes it away again', near(await middle(), plain) && await on() === 'Original', `${await middle()} ${await on()}`);

  console.log('its menu');
  await click(`${own(1)} .dotsbtn`);
  check('there is no look to update it to', await js(win, `document.querySelectorAll('.tilemenu .mi')[1].disabled`));
  await press('Escape');
  check('Esc closes the menu and the focus goes back', await js(win, `document.querySelector('.tilemenu').hidden && document.activeElement.className === 'dotsbtn'`));
  await menu(1, 'Rename');
  await type('Dusk');
  await press('Enter');
  await sleep(300);
  check('Rename gives it another name', await names() === 'DuskSave this look' && mine()[0].name === 'Dusk', await names());
  await key(win, 'a');
  await slide('Temperature', '-50');
  await key(win, 'p');
  await sleep(500);
  await menu(1, 'Update to current look');
  check('Update gives it the look on show', mine()[0].look.temperature === -50 && mine()[0].look.exposure === 0 && await on() === 'Dusk' && await note() === 'Dusk updated', `${await on()} ${await note()}`);
  await click('.undonote button');
  check('which can be undone', mine()[0].look.temperature === 70 && await note() === '');
  await menu(1, 'Delete');
  check('Delete takes it away, and says so', !mine().length && await names() === 'Save this look' && await note() === 'Dusk deleted', await note());
  await shot('light-deleted');
  await click('.undonote button');
  check('which can be undone too', mine()[0]?.name === 'Dusk' && await names() === 'DuskSave this look');
  await menu(1, 'Delete');
  await sleep(6200);
  check('the way back goes after a few seconds', await note() === '' && !mine().length);
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  for (const theme of ['light', 'dark']) {
    console.log(theme);
    const good = { name: '<b>Warm</b> evening by the river', look: { temperature: 60, exposure: 'x', grain: 900, curve: { rgb: [[0, 0], [0.5]] }, geometry: { rotate: 90 }, marks: [{ kind: 'pen' }], redact: [{}] } };
    await start(theme, { mine: [good, { name: 'Empty', look: { temperature: 'hot' } }, 5, { name: 'No look' }] });
    await key(win, 'p');
    await until('the tiles', () => js(win, `document.querySelectorAll('.look canvas.ready').length === 17`));
    check(`${theme}: of a file edited by hand only what makes sense is shown, a name as plain text`, await names() === `${good.name}Save this look`, await names());
    await click(`${own(1)} .pick`);
    await sleep(700);
    check(`${theme}: and a look from it changes only the colours`, await on() === good.name && await js(win, `document.querySelectorAll('.layer:not(.base)').length`) === 0 && !near(await middle(), [120, 160, 200], 10));
    await click(`${own(1)} .dotsbtn`);
    await sleep(400);
    const inks = await js(win, `(() => { ${SEEN} return [...document.querySelectorAll('.tilemenu .mi:not(:disabled)'), document.querySelector('.grouphead'), document.querySelector('.savelook .pick')].map(ink); })()`);
    check(`${theme}: its menu, the headings and the tile can be read`, inks.every(({ text, back }) => contrast(text, back) >= 4.5), JSON.stringify(inks));
    await shot(theme);
    check(`${theme}: the page has no error`, errors.length === 0, errors.join('\n'));
    await closeAll(editor);
  }

  finish();
})();
