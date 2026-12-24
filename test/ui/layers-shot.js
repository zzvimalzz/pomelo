// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the Layers panel in the real image editor: its rows, moving them with the mouse and the keys, deleting, choosing in both directions,
// Cancel and Undo, the picture that stays at the back, other pictures added as layers, the panels beside each other and in a small window,
// and 200 layers. Saves light and dark screenshots.
//   npx electron test/ui/layers-shot.js
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { contrast, SEEN } = require('../support/contrast');
const { dir } = require('../support/tmp');
const { stored, fresh, closeAll, windowOf, js, key, until, firstShown, hand, sleep, notices } = require('../support/editor-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = dir('layers-shot');
const INKS = { Black: [0, 0, 0], Red: [229, 32, 43], Blue: [31, 107, 255] };
// Where all the strokes cross, so the front one shows there.
const CROSSING = [500, 300];

(async () => {
  await app.whenReady();
  fs.mkdirSync(out, { recursive: true });
  const photo = path.join(root, 'photo.png');
  await sharp({ create: { width: 1200, height: 900, channels: 3, background: 'rgb(120,160,200)' } }).png().toFile(photo);

  const logo = path.join(root, 'logo.png'), wide = path.join(root, 'wide.jpg'), broken = path.join(root, 'broken.png'), words = path.join(root, 'words.txt');
  // Red on its left half and blue on its right.
  await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="200" height="200" fill="#e5202b"/><rect x="200" width="200" height="200" fill="#1f6bff"/></svg>')).png().toFile(logo);
  await sharp({ create: { width: 3000, height: 1000, channels: 3, background: 'rgb(0,0,0)' } }).jpeg().toFile(wide);
  for (const file of [broken, words]) fs.writeFileSync(file, 'not a picture');

  let suggested = null, picked = [], editor, win, errors;
  const start = async (theme, view = {}, size = [1240, 820]) => {
    nativeTheme.themeSource = theme;
    stored.settings = { imageView: { window: null, ...view } };
    editor = fresh(async (file) => (suggested = file), undefined, async () => picked);
    await editor.open([photo]);
    win = windowOf();
    win.setSize(...size);
    await firstShown(win);
    await sleep(400);
    errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  };
  const { place, mouse, drag, press, click, colourAt } = hand(() => win);
  // While Markup is open. A narrow well leaves more room under the picture, for options in two rows.
  const drawn = async (x, y) => place(x, y, 1200, 900, [16, await js(win, `document.getElementById('well').clientWidth`) < 840 ? 142 : 104]);
  const nearest = (c) => Object.entries(INKS).map(([name, ink]) => [Math.hypot(...ink.map((v, i) => v - c[i])), name]).sort((a, b) => a[0] - b[0])[0][1];
  const front = async (at = place) => nearest(await colourAt(await at(...CROSSING)));
  const rows = () => js(win, `[...document.querySelectorAll('.layer')].map((n) => n.querySelector('.name').textContent)`);
  // The inks of the rows from the front, read from their small drawings.
  const inks = () => js(win, `[...document.querySelectorAll('.layer:not(.base) .pic')].map((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = { Black: 0, Red: 0, Blue: 0 };
    for (let i = 0; i < d.length; i += 4) { const [r, g, b] = d.subarray(i, i + 3); if (r < 40 && g < 40 && b < 40) n.Black++; else if (r > 200 && g < 60) n.Red++; else if (b > 220 && r < 60) n.Blue++; }
    return Object.entries(n).sort((x, y) => y[1] - x[1])[0][0]; }).join()`);
  const rowAt = (i) => js(win, `(() => { const r = document.querySelectorAll('.layer')[${i}].getBoundingClientRect(); return [r.left + 90, r.top + r.height / 2]; })()`);
  const lift = async (i, by) => {
    const from = await rowAt(i);
    mouse('mouseMove', from);
    mouse('mouseDown', from);
    for (let n = 1; n <= 6; n++) { mouse('mouseMove', [from[0], from[1] + by * n / 6], true); await sleep(20); }
    await sleep(60);
    return async () => { mouse('mouseUp', [from[0], from[1] + by]); await sleep(400); };
  };
  const open = (id) => js(win, `document.getElementById('${id}').classList.contains('open') && !document.getElementById('${id}').inert`);
  const markup = () => js(win, `document.getElementById('well').dataset.tool === 'markup'`);
  const on = () => js(win, `[...document.querySelectorAll('.layer')].findIndex((n) => n.classList.contains('on'))`);
  const focusRow = (i) => js(win, `document.querySelectorAll('.layer')[${i}].focus()`);
  const focused = () => js(win, `[...document.querySelectorAll('.layer')].indexOf(document.activeElement)`);
  const tool = (name) => click(`#markupdock [aria-label="${name}"]`);
  const shot = async (name) => fs.promises.writeFile(path.join(out, `layers-${name}.png`), (await win.webContents.capturePage()).toPNG());
  const stroke = async (ink, from, to) => { await click(`#markupopts [aria-label="${ink}"]`); await drag([await drawn(...from), await drawn(...CROSSING), await drawn(...to)]); };
  const strokes = async () => {
    await tool('Pen');
    await stroke('Black', [300, 300], [700, 300]);
    await stroke('Red', [400, 150], [600, 450]);
    await stroke('Blue', [600, 150], [400, 450]);
  };

  console.log('opening');
  await start('light');
  check('the panel is shut at first', !(await open('layers')) && await open('panel'));
  await key(win, 'l');
  await sleep(500);
  check('L opens it beside Edit', await open('layers') && await open('panel'));
  await closeAll(editor);
  await start('light', stored.settings.imageView);
  check('the next window starts without it', !(await open('layers')) && await open('panel'), JSON.stringify(stored.settings.imageView));
  await key(win, 'l');
  await sleep(500);
  check('with nothing added there is only the picture and Add', (await rows()).join() === 'Picture' && await js(win, `!document.querySelector('#layerview .btn').hidden`));
  await key(win, 'm');
  await sleep(700);
  check('Markup keeps Layers', await markup() && await open('layers') && !(await open('panel')));

  console.log('the rows');
  await strokes();
  check('what is drawn appears at once, the front one first', (await rows()).join() === 'Pen,Pen,Pen,Picture' && await inks() === 'Blue,Red,Black' && await front(drawn) === 'Blue', `${await rows()} ${await inks()} ${await front(drawn)}`);
  check('each says its name and place', await js(win, `document.querySelectorAll('.layer')[1].getAttribute('aria-label')`) === 'Pen, 2 of 3');

  console.log('Cancel');
  await click('#tooldone');
  await sleep(700);
  await key(win, 'm');
  await sleep(700);
  await (await lift(0, 120))();
  check('a row can be moved while Markup is open', await inks() === 'Red,Black,Blue' && await front(drawn) === 'Red', `${await inks()} ${await front(drawn)}`);
  await js(win, `document.querySelectorAll('.layer')[1].querySelector('button').click()`);
  await sleep(300);
  check('and deleted', await inks() === 'Red,Blue');
  await click('#toolcancel');
  await sleep(700);
  check('Cancel takes both back', await inks() === 'Blue,Red,Black' && await front() === 'Blue', `${await inks()} ${await front()}`);

  console.log('moving with the mouse');
  const top = await rowAt(0);
  const drop = await lift(0, 58);
  check('the picture follows while a row is held', await front() === 'Red', await front());
  await shot('light-drag');
  await press('Escape');
  await sleep(300);
  check('Esc puts the row back, and nothing changed', (await rowAt(0))[1] === top[1] && await inks() === 'Blue,Red,Black' && await front() === 'Blue', `${await inks()} ${await front()}`);
  await drop();
  check('letting go after Esc does nothing', await inks() === 'Blue,Red,Black' && !(await markup()));
  await (await lift(0, 400))();
  check('dropped far under the picture it is the last one before it', await inks() === 'Red,Black,Blue' && (await rows()).at(-1) === 'Picture' && await front() === 'Red', `${await inks()} ${await front()}`);
  await key(win, 'z', true);
  await sleep(400);
  check('one Undo takes the move back', await inks() === 'Blue,Red,Black' && await front() === 'Blue');
  await (await lift(3, -120))();
  check('the picture cannot be dragged', (await rows()).at(-1) === 'Picture' && await inks() === 'Blue,Red,Black');

  console.log('the keys');
  await focusRow(0);
  await press('Down', ['alt']);
  await sleep(300);
  check('Alt+Down moves the row one place and keeps the focus on it', await inks() === 'Red,Blue,Black' && await focused() === 1 && await front() === 'Red', `${await inks()} ${await focused()}`);
  check('and says where it is', await js(win, `document.querySelector('#layerview [role="status"]').textContent`) === '2 of 3');
  await press('Down', ['alt']);
  await press('Down', ['alt']);
  await sleep(300);
  check('it never goes under the picture', await inks() === 'Red,Black,Blue' && (await rows()).at(-1) === 'Picture' && await focused() === 2);
  await press('Down');
  check('Down goes on to the picture', await focused() === 3);
  await press('Delete');
  await press('Up', ['alt']);
  await sleep(300);
  check('which can be neither deleted nor moved', (await rows()).length === 4 && (await rows()).at(-1) === 'Picture' && await inks() === 'Red,Black,Blue');
  await press('Up');
  await press('Up');
  await press('Delete');
  await sleep(300);
  check('Delete takes a layer away and the focus goes to the next', await inks() === 'Red,Blue' && await focused() === 1, `${await inks()} ${await focused()}`);
  await key(win, 'z', true);
  await sleep(400);
  check('Undo brings it back to its place', await inks() === 'Red,Black,Blue');

  console.log('pointing and choosing');
  mouse('mouseMove', await rowAt(1));
  await sleep(200);
  check('the layer under the pointer has a frame on the picture', await js(win, `!document.querySelector('.peek').hidden && document.querySelector('.peek').offsetWidth > 100`));
  await shot('light');
  await (await lift(1, 0))();
  await sleep(700);
  check('a click on a row opens Markup with that layer chosen', await markup() && await on() === 1 && await js(win, `!document.querySelectorAll('.sel')[1].hidden && document.querySelector('.peek').hidden`), String(await on()));
  await tool('Select');
  const spot = await drawn(420, 180);
  mouse('mouseDown', spot);
  mouse('mouseUp', spot);
  await sleep(300);
  check('a mark chosen on the picture has its row marked', await on() === 0, String(await on()));
  await tool('Text');
  const writes = await drawn(300, 700);
  mouse('mouseDown', writes);
  mouse('mouseUp', writes);
  await sleep(200);
  for (const c of 'Hello there') win.webContents.sendInputEvent({ type: 'char', keyCode: c });
  await sleep(300);
  check('a text is named by what it says, as it is typed', (await rows())[0] === 'Hello there', (await rows()).join());
  await press('Escape');
  await click('#tooldone');
  await sleep(700);
  await (await lift(0, 0))();
  await js(win, `document.querySelector('.layer').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(500);
  check('a double click on a text writes in it', await js(win, `document.activeElement.tagName === 'TEXTAREA' && document.activeElement.value === 'Hello there'`));
  await press('Escape');
  await click('#tooldone');
  await sleep(700);

  console.log('saving');
  await (await lift(0, 58))();
  const order = await inks(), seen = await front();
  await key(win, 'S', true, true);
  await until('the save card', () => js(win, `!!document.querySelector('.card')`), 3000);
  await sleep(200);
  await js(win, `[...document.querySelectorAll('.card .btn')].at(-1)?.click()`);
  await until('the copy', () => suggested && fs.existsSync(suggested), 20000);
  await sleep(500);
  const { data } = await sharp(suggested).removeAlpha().extract({ left: CROSSING[0], top: CROSSING[1], width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  check('the list, the screen and the saved file have the same layer in front', order.split(',')[0] === seen && nearest([...data]) === seen, `${order} ${seen} ${[...data]}`);
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  console.log('adding images');
  await start('light');
  await key(win, 'l');
  await sleep(500);
  const add = async (...files) => { picked = files; await click('#layerview > .btn'); await until('Add to be ready again', () => js(win, `!document.querySelector('#layerview > .btn').disabled`)); await sleep(500); };
  const frame = () => js(win, `(() => { const n = document.querySelectorAll('.sel')[1], r = n.getBoundingClientRect(); return n.hidden ? null : { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  await add();
  check('choosing nothing changes nothing', (await rows()).join() === 'Picture' && await js(win, `document.getElementById('undo').disabled`) && notices.length === 0);
  await add(logo);
  const halves = async (at) => [nearest(await colourAt(await at(400, 450))), nearest(await colourAt(await at(800, 450)))].join();
  check('an image is a layer named after its file, in the middle, and Markup stays shut', (await rows()).join() === 'logo.png,Picture' && !(await markup()) && await halves(place) === 'Red,Blue' && Math.hypot(...(await colourAt(await place(280, 450))).map((v, i) => v - [120, 160, 200][i])) < 20, `${await rows()} ${await halves(place)}`);
  check('its row has the focus, and no tab was opened for it', await focused() === 0 && await js(win, `document.querySelectorAll('#tabs .tab').length < 2 && document.getElementById('imgname').textContent === 'photo.png'`));
  await shot('light-image');
  await key(win, 'z', true);
  await sleep(300);
  check('one Undo takes it away', (await rows()).join() === 'Picture');
  await key(win, 'y', true);
  await sleep(300);
  check('and Redo brings it back', (await rows()).join() === 'logo.png,Picture' && await halves(place) === 'Red,Blue');
  await (await lift(0, 0))();
  await sleep(700);
  let box = await frame();
  check('a click on the row chooses it in Markup, with nothing but Flip in its options', await markup() && box && Math.abs(box.w / box.h - 2) < 0.02 && await js(win, `[...document.querySelectorAll('#markupopts button, #markupopts [role="slider"]')].map((n) => n.title).join()`) === 'Flip horizontal,Flip vertical' && !(await open('panel')), JSON.stringify(box));
  await click('#markupopts [title="Flip horizontal"]');
  check('Flip horizontal mirrors it on the picture and in its row', await halves(drawn) === 'Blue,Red', await halves(drawn));
  await shot('light-flipped');
  await click('#markupopts [title="Flip vertical"]');
  check('Flip vertical leaves its left and right alone', await halves(drawn) === 'Blue,Red', await halves(drawn));
  await key(win, 'z', true);
  await key(win, 'z', true);
  await sleep(300);
  check('each is one step of Undo', await halves(drawn) === 'Red,Blue' && await frame() !== null, await halves(drawn));
  await drag([[box.x + box.w, box.y + box.h], [box.x + box.w - 120, box.y + box.h - 10]]);
  const smaller = await frame();
  check('a corner resizes it and keeps its shape', smaller.w < box.w - 10 && Math.abs(smaller.w / smaller.h - 2) < 0.02, JSON.stringify(smaller));
  await drag([[smaller.x + 40, smaller.y + 40], [smaller.x + 10, smaller.y - 30]]);
  box = await frame();
  check('and it moves with the pointer', Math.abs(box.x - smaller.x + 30) < 8 && Math.abs(box.y - smaller.y + 70) < 8, JSON.stringify(box));
  await add(logo, words, broken, wide);
  check('in Markup the images of one choice are added together, the last one chosen', (await rows()).join() === 'wide.jpg,logo.png,logo.png,Picture' && await on() === 0 && await markup(), (await rows()).join());
  check('and what is not an image is refused, in one notice', notices.length === 1 && notices[0].title === "Can't add this file", JSON.stringify(notices));
  await shot('light-images');
  await click('#toolcancel');
  await sleep(700);
  check('Cancel takes back what was added since Markup was opened', (await rows()).join() === 'logo.png,Picture' && await halves(place) === 'Red,Blue', (await rows()).join());
  await add(broken);
  check('an image that cannot be read is refused with a reason', notices.length === 2 && notices[1].title === "Can't open this image" && (await rows()).length === 2, JSON.stringify(notices));
  suggested = null;
  await key(win, 'S', true, true);
  await until('the save card', () => js(win, `!!document.querySelector('.card')`), 3000);
  await sleep(200);
  await js(win, `[...document.querySelectorAll('.card .btn')].at(-1)?.click()`);
  await until('the copy', () => suggested && fs.existsSync(suggested), 20000);
  await sleep(500);
  const saved = await sharp(suggested).removeAlpha().raw().toBuffer({ resolveWithObject: true }), savedAt = (x, y) => [...saved.data.subarray((y * saved.info.width + x) * 3, (y * saved.info.width + x) * 3 + 3)];
  check('the saved file has it where it was', nearest(savedAt(400, 450)) === 'Red' && nearest(savedAt(800, 450)) === 'Blue' && Math.hypot(...savedAt(280, 450).map((v, i) => v - [120, 160, 200][i])) < 3 && saved.info.width === 1200, `${savedAt(400, 450)} ${savedAt(800, 450)}`);
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  console.log('two hundred layers');
  await start('light');
  await key(win, 'l');
  await sleep(500);
  await key(win, 'm');
  await sleep(700);
  await strokes();
  await tool('Select');
  await drag([await drawn(600, 450), await drawn(600, 450)]);
  const line = await drawn(400, 450);
  mouse('mouseDown', line);
  mouse('mouseUp', line);
  await sleep(200);
  for (let n = 0; n < 197; n++) await key(win, 'd', true);
  await click('#tooldone');
  await sleep(900);
  check('all are listed', (await rows()).length === 201, String((await rows()).length));
  await js(win, `document.getElementById('layerview').scrollTop = 0`);
  const first = await rowAt(0), end = await js(win, `document.getElementById('layerview').getBoundingClientRect().bottom - 8`);
  mouse('mouseMove', first);
  mouse('mouseDown', first);
  for (let n = 1; n <= 6; n++) { mouse('mouseMove', [first[0], first[1] + (end - first[1]) * n / 6], true); await sleep(20); }
  await until('the list to scroll', () => js(win, `document.getElementById('layerview').scrollTop > 200`), 8000);
  mouse('mouseUp', [first[0], end]);
  await sleep(500);
  const label = await js(win, `document.activeElement.getAttribute('aria-label')`);
  check('a row held at the end of the list scrolls it, and lands there', Number(/, (\d+) of 200$/.exec(label)?.[1]) > 10, label);
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  for (const theme of ['light', 'dark']) {
    console.log(theme);
    await start(theme, {}, [1200, 800]);
    await key(win, 'l');
    await sleep(500);
    await key(win, 'm');
    await sleep(700);
    await strokes();
    await tool('Shapes');
    await sleep(600);
    const wide = await js(win, `document.getElementById('well').getBoundingClientRect().width`);
    check(`${theme}: Shapes opens beside Layers at 1200 x 800`, await open('layers') && await open('panel') && wide > 560, String(wide));
    await tool('Select');
    await sleep(1000);
    const mark = await drawn(420, 180);
    mouse('mouseDown', mark);
    mouse('mouseUp', mark);
    await sleep(400);
    mouse('mouseMove', await rowAt(0));
    await sleep(300);
    const back = await colourAt([200, 60]);
    const looks = await js(win, `(() => { ${SEEN}
      const back = '${back}', of = (i) => { const n = document.querySelectorAll('.layer')[i], c = getComputedStyle(n); return { fill: seen(c.backgroundColor, 'rgb(' + back + ')'), text: seen(c.color), ring: c.boxShadow }; };
      return { hover: of(0), on: of([...document.querySelectorAll('.layer')].findIndex((n) => n.classList.contains('on'))), idle: of(3) }; })()`);
    check(`${theme}: the chosen, the pointed at and the other rows differ, and all can be read`, new Set([looks.hover, looks.on, looks.idle].map((l) => String(l.fill))).size === 3 && looks.on.ring !== 'none' && [looks.hover, looks.on, looks.idle].every((l) => contrast(l.text, l.fill) >= 4.5), JSON.stringify(looks));
    await shot(`${theme}-chosen`);
    await click('#tooldone');
    await sleep(700);

    win.setSize(...win.getMinimumSize());
    await sleep(700);
    check(`${theme}: in the smallest window Edit has the room`, await open('panel') && !(await open('layers')));
    await key(win, 'l');
    await sleep(600);
    check(`${theme}: L shuts it and brings Layers`, await open('layers') && !(await open('panel')));
    await key(win, 'm');
    await sleep(700);
    await tool('Shapes');
    await sleep(600);
    check(`${theme}: Shapes takes its place`, await open('panel') && !(await open('layers')));
    await tool('Text');
    await sleep(600);
    check(`${theme}: and gives it back`, await open('layers') && !(await open('panel')));
    const room = await js(win, `document.getElementById('markupopts').getBoundingClientRect().top`), left = await js(win, `document.getElementById('well').clientWidth`), high = await js(win, `document.getElementById('well').clientHeight`);
    const foot = (await drawn(600, 900))[1];
    check(`${theme}: the options of a text, in two rows, are clear of the picture`, room > foot && left < 700 && high > 400 && nearest(await colourAt([left / 2 + 272, foot + 3])) !== 'Red' && Math.hypot(...(await colourAt([left / 2 + 272, foot - 4])).map((v, i) => v - [120, 160, 200][i])) < 20, `${room} ${foot}`);
    await shot(`${theme}-small`);
    check(`${theme}: the page has no error`, errors.length === 0, errors.join('\n'));
    await closeAll(editor);
  }

  finish();
})();
