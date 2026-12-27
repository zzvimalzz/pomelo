// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives the Text panel in the real image editor: the lines and codes on the picture and in the list, the button of a code, selecting and copying them, the card before an address is opened,
// a crop, a turn, a flip and a redaction after reading, the engine that is not installed, and a picture that cannot be read. The answers of the reader are made up,
// but for one picture that the real one reads when its engine is installed. Saves light and dark screenshots.
//   npx electron test/ui/read-text-shot.js
const { app, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { detectEngines, getEngines, readPicture } = require('../../src/features/conversion');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const { contrast, SEEN } = require('../support/contrast');
const { dir } = require('../support/tmp');
const { stored, fresh, closeAll, windowOf, js, key, until, firstShown, hand, sleep, notices } = require('../support/editor-window');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const root = dir('read-text-shot');
const W = 1200, H = 900;
const ADDRESS = 'https://example.com/a?b=1';
// The middle of each line and its size, as drawn below.
const LINES = [['Opening hours', 300, 120, 400, 60], ['Monday to Friday', 300, 240, 400, 50], ['9 to 5', 850, 240, 150, 50], ['Closed on Sunday', 300, 360, 400, 50]];
const GAPS = ['', '\n\n', '\t', '\n'];
// A cut-out that keeps the top left of the sign, with the first two lines.
const MASK = { width: W / 4, height: H / 4, data: Buffer.from(Array.from({ length: W * H / 16 }, (_, i) => (i % (W / 4) < 150 && i < W / 4 * 75 ? 255 : 0))) };
const line = ([text, cx, cy, w, h], i) => ({ text, before: GAPS[i], cx, cy, w, h, angle: 0 });
const HOURS = {
  lines: LINES.map(line),
  codes: [{ kind: 'qr', text: ADDRESS, cx: 250, cy: 650, w: 200, h: 200, angle: 0 }, { kind: 'qr', text: 'WIFI:T:WPA;S:Home;P:secret;;', cx: 850, cy: 650, w: 200, h: 200, angle: 0 }],
};
const WHOLE = 'Opening hours\n\nMonday to Friday\t9 to 5\nClosed on Sunday';

(async () => {
  await app.whenReady();
  fs.mkdirSync(out, { recursive: true });
  const sign = path.join(root, 'sign.png'), other = path.join(root, 'other.png');
  const letters = LINES.map(([text, cx, cy, , h]) => `<text x="${cx}" y="${cy + h * 0.27}" font-family="Arial" font-size="${h * 0.8}" text-anchor="middle">${text}</text>`).join('');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#f4efe4"/>${letters}<rect x="150" y="550" width="200" height="200" fill="#222"/><rect x="750" y="550" width="200" height="200" fill="#222"/></svg>`)).png().toFile(sign);
  await sharp({ create: { width: 7500, height: 2500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toFile(other);

  let editor, win, errors, asked, copied, opened, read, install;
  const start = async (theme, { files = [sign], view = {}, size = [1240, 820] } = {}) => {
    nativeTheme.themeSource = theme;
    stored.settings = { imageView: { window: null, ...view } };
    [asked, copied, opened, read, install] = [[], [], [], async () => HOURS, async () => ({ ok: true })];
    editor = fresh(undefined, undefined, undefined, {
      readPicture: (jpg) => { asked.push(jpg); return read(jpg); }, copyText: (text) => copied.push(text), openExternal: async (url) => { opened.push(url); }, findSubject: async () => MASK, installEngine: (...args) => install(...args),
    });
    await editor.open(files);
    win = windowOf();
    win.setSize(...size);
    await firstShown(win);
    await sleep(400);
    errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  };
  const { place, mouse, drag, press, click } = hand(() => win);
  const open = (id) => js(win, `document.getElementById('${id}').getAttribute('aria-pressed') === 'true'`);
  const found = () => js(win, `[...document.querySelectorAll('.para p')].map((n) => n.textContent).join('\\n\\n')`);
  const over = () => js(win, `document.getElementById('lines').hidden ? 'hidden' : [...document.querySelectorAll('#lines span')].map((n) => n.textContent).join('|')`);
  const boxOf = (selector, i = 0) => js(win, `(() => { const r = document.querySelectorAll(${JSON.stringify(selector)})[${i}].getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()`);
  const shows = () => until('the text', async () => !!(await found()), 5000);
  const selected = () => js(win, 'getSelection().toString()');
  const shot = async (name) => fs.promises.writeFile(path.join(out, `read-text-${name}.png`), (await win.webContents.capturePage()).toPNG());
  const close = (a, b, by = 2.5) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  // Where a line should be on screen while the picture is as it was opened.
  const drawn = async ([, cx, cy, w, h]) => [...await place(cx - w / 2, cy - h / 2), ...await place(cx + w / 2, cy + h / 2)];
  const card = () => js(win, `document.querySelector('.card')?.textContent ?? ''`);

  for (const theme of ['light', 'dark']) {
    console.log(`the panel, ${theme}`);
    await start(theme);
    check(`${theme}: the button stands after Edit, with its key in its name`, await js(win, `[...document.querySelectorAll('.titleleft .ib')].map((n) => n.title).join()`) === 'Undo (Ctrl+Z),Redo (Ctrl+Y),Layers (L),Edit (A),Background (B),Text (T)');
    check(`${theme}: nothing is read before the panel is opened`, asked.length === 0 && await over() === 'hidden');
    let answer;
    read = () => new Promise((resolve) => { answer = () => resolve(HOURS); });
    await click('#textbtn');
    await until('the reader', () => !!answer);
    check(`${theme}: it takes the place of Edit and says it is reading`, await open('textbtn') && !(await open('editbtn')) && await js(win, `document.getElementById('textview').textContent === 'Reading…' && !!document.querySelector('.sweep')`));
    await shot(`${theme}-reading`);
    answer();
    await shows();
    await sleep(500);
    check(`${theme}: the list has the paragraphs in reading order, with a row of a table in one line`, await found() === WHOLE, await found());
    check(`${theme}: and the codes above them with what they hold; only an address can be opened`, await js(win, `[...document.querySelectorAll('.entry.code')].map((s) => [...s.querySelectorAll('p, .sm')].map((n) => n.textContent).join(' ')).join('|')`) === 'example.com/a?b=1 Copy Open link|WIFI:T:WPA;S:Home;P:secret;; Copy');
    check(`${theme}: the buttons of a row stand in the middle of its height, also with several lines`, await js(win, `[...document.querySelectorAll('.entry')].every((row) => { const [r, b] = [row, row.querySelector('.sm')].map((n) => n.getBoundingClientRect()); return Math.abs(r.top + r.bottom - b.top - b.bottom) < 2; })`));
    for (const i of LINES.keys()) check(`${theme}: "${LINES[i][0]}" is highlighted where it stands`, close(await boxOf('#lines span', i), await drawn(LINES[i])), `${await boxOf('#lines span', i)} for ${await drawn(LINES[i])}`);
    check(`${theme}: and a code has a ring round it`, close(await boxOf('#lines .codering'), [...await place(150, 550), ...await place(350, 750)]));
    check(`${theme}: what the codes hold stands under them on the picture`, await js(win, `[...document.querySelectorAll('.tag')].map((n) => n.textContent).join('|')`) === 'example.com|WIFI:T:WPA;S:Home;P:secret;;');
    for (const [i, x] of [250, 850].entries()) { const [left, top, right] = await boxOf('.tag', i), [cx, end] = await place(x, 750); check(`${theme}: in the middle, clear of the code`, Math.abs((left + right) / 2 - cx) < 2 && top > end && top < end + 20, `${left} ${top} ${right} for ${cx} ${end}`); }
    const inks = await js(win, `(() => { ${SEEN} return ['.code p b', '.code p', '.para p', '.tag', '#text h3'].map((s) => { const n = document.querySelector(s); return [s, ink(n)]; }); })()`);
    for (const [name, { text, back }] of inks) check(`${theme}: ${name} can be read`, contrast(text, back) >= 4.5, contrast(text, back).toFixed(1));
    await shot(theme);

    console.log('copying and opening');
    await click('#text .sidehead .btn');
    check(`${theme}: Copy all copies all of it and says so`, copied.join() === WHOLE && await js(win, `document.querySelector('#text .sidehead .btn').textContent === 'Copied'`));
    const [px, py] = await js(win, `(() => { const r = document.querySelectorAll('.para')[1].getBoundingClientRect(); return [r.left + 60, r.top + 14]; })()`);
    mouse('mouseMove', [px, py]);
    await sleep(350);
    check(`${theme}: a paragraph under the pointer marks its lines on the picture and shows a button`, await js(win, `[...document.querySelectorAll('#lines .on')].map((n) => n.textContent).join() === 'Monday to Friday,9 to 5,Closed on Sunday' && getComputedStyle(document.querySelectorAll('.para .acts')[1]).opacity === '1'`));
    const lit = await js(win, `(() => { ${SEEN} const n = document.querySelectorAll('.para')[1]; return [ink(n.querySelector('p')), ink(n.querySelector('.sm'))]; })()`);
    for (const { text, back } of lit) check(`${theme}: and both can be read there`, contrast(text, back) >= 4.5, contrast(text, back).toFixed(1));
    await shot(`${theme}-hover`);
    await js(win, `document.querySelectorAll('.para .sm')[1].click()`);
    await sleep(100);
    check(`${theme}: which copies that paragraph alone`, copied.at(-1) === 'Monday to Friday\t9 to 5\nClosed on Sunday', JSON.stringify(copied.at(-1)));
    mouse('mouseMove', await place(850, 240));
    await sleep(350);
    check(`${theme}: a line under the pointer is marked in the list`, await js(win, `[...document.querySelectorAll('.para p .on')].map((n) => n.textContent).join() === '9 to 5'`));
    await js(win, `[...document.querySelectorAll('.code .sm')].at(-1).click()`);
    await sleep(100);
    check(`${theme}: Copy copies what a code holds`, copied.at(-1) === 'WIFI:T:WPA;S:Home;P:secret;;');
    copied.pop();
    const wide = await boxOf('.tag', 1);
    await click('.tag:last-child');
    check(`${theme}: so does its button on the picture, which says so and keeps its place`, copied.at(-1) === 'WIFI:T:WPA;S:Home;P:secret;;' && await js(win, `document.querySelector('.tag:last-child').textContent === 'Copied'`) && (await boxOf('.tag', 1)).join() === wide.join());
    await js(win, `document.querySelectorAll('.para p')[1].click()`);
    mouse('mouseMove', [5, 300]);
    await sleep(350);
    check(`${theme}: a paragraph that was clicked stays marked, in the list and on the picture`, await js(win, `[...document.querySelectorAll('.now')].map((n) => n.className.split(' ')[0] + ':' + n.textContent.slice(0, 6)).join()`) === 'now:Monday,now:9 to 5,now:Closed,entry:Monday');
    const raised = await js(win, `(() => { ${SEEN} return ink(document.querySelector('.entry.now p')); })()`);
    check(`${theme}: and can be read`, contrast(raised.text, raised.back) >= 4.5, contrast(raised.text, raised.back).toFixed(1));
    await shot(`${theme}-current`);
    await js(win, `document.querySelector('.entry.code').click()`);
    check(`${theme}: until another row is`, await js(win, `[...document.querySelectorAll('.now')].map((n) => n.className).join()`) === 'codering now,tag now,entry code now');
    await click('.tag');
    check(`${theme}: the button of an address opens nothing by itself and shows the whole address`, (await card()).includes('Open this link?') && (await card()).includes(ADDRESS) && opened.length === 0);
    await shot(`${theme}-tag`);
    await press('Escape');
    await js(win, `document.querySelector('.code .sm:last-child').click()`);
    await sleep(100);
    check(`${theme}: Open link shows the whole address first`, (await card()).includes('Open this link?') && (await card()).includes(ADDRESS) && opened.length === 0);
    await shot(`${theme}-link`);
    await press('Escape');
    check(`${theme}: Esc opens nothing and gives the focus back`, !(await card()) && opened.length === 0 && await js(win, `document.activeElement.textContent === 'Open link'`));
    await click('.tag');
    await js(win, `document.querySelector('.card .btn.primary').click()`);
    await sleep(150);
    check(`${theme}: Open in the card opens it`, opened.join() === ADDRESS && !(await card()));

    console.log('selecting on the picture');
    const [first, last] = [await boxOf('#lines span', 0), await boxOf('#lines span', 3)];
    await drag([[first[0] + 2, (first[1] + first[3]) / 2], [last[2] + 40, (first[3] + last[1]) / 2], [last[2] - 1, (last[1] + last[3]) / 2]]);
    check(`${theme}: a drag from the first line to the last selects the lines between, as on a page`, (await selected()) === WHOLE, JSON.stringify(await selected()));
    await shot(`${theme}-selected`);
    check(`${theme}: and nothing is marked where there is no line`, await js(win, `getComputedStyle(document.getElementById('lines'), '::selection').backgroundColor === 'rgba(0, 0, 0, 0)'`));
    check(`${theme}: with a button to copy it beside it, inside the picture's area`, await js(win, `(() => { const r = document.querySelector('.selbar .btn')?.getBoundingClientRect(), w = document.getElementById('well').getBoundingClientRect(); return !!r && r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom; })()`));
    await click('.selbar .btn');
    check(`${theme}: which copies it and leaves it selected`, copied.at(-1) === WHOLE && (await selected()) === WHOLE, JSON.stringify(copied.at(-1)));
    const zoom = await js(win, `document.getElementById('zoomval').textContent`), word = [first[0] + 20, (first[1] + first[3]) / 2];
    for (const clickCount of [1, 2]) for (const type of ['mouseDown', 'mouseUp']) mouse(type, word, false, { clickCount });
    await sleep(400);
    check(`${theme}: a double click selects a word and leaves the zoom`, (await selected()).trim() === 'Opening' && await js(win, `document.getElementById('zoomval').textContent`) === zoom, `${await selected()} ${zoom}`);
    await key(win, '1', true);
    await sleep(500);
    const before = await boxOf('#lines span', 0);
    const gap = await js(win, `(() => { const r = document.getElementById('well').getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 90]; })()`);
    await drag([gap, [gap[0] - 40, gap[1] - 30]]);
    const after = await boxOf('#lines span', 0);
    check(`${theme}: a drag beside the text still moves the picture, and the lines go with it`, after[0] < before[0] && Math.abs((after[0] - before[0]) - (await boxOf('#lines .codering'))[0] + (await boxOf('#lines .codering'))[0]) < 60 && after[2] - after[0] > first[2] - first[0], `${before} ${after}`);
    for (let i = 0; i < 4; i++) { await key(win, '=', true); await sleep(300); }
    await js(win, 'getSelection().removeAllRanges()');
    await click('.para');
    await sleep(700);
    const top = await boxOf('#lines span', 0);
    await click('.entry.code + .entry.code');
    await sleep(700);
    const [cl, ct, cr, cb] = await boxOf('#lines .codering', 1), wellBox = await boxOf('#well');
    check(`${theme}: a row whose place is out of sight brings it into sight`, (cl + cr) / 2 > wellBox[0] && (cl + cr) / 2 < wellBox[2] && (ct + cb) / 2 > wellBox[1] && (ct + cb) / 2 < wellBox[3] && (await boxOf('#lines span', 0))[1] !== top[1], `${[cl, ct, cr, cb]} in ${wellBox}`);
    const tagBox = await boxOf('.tag', 1);
    check(`${theme}: with its button inside the picture's area, no larger than before`, tagBox[0] >= wellBox[0] && tagBox[2] <= wellBox[2] && tagBox[3] <= wellBox[3] && Math.round(tagBox[3] - tagBox[1]) === 32, `${tagBox}`);
    await click('.tag:last-child');
    check(`${theme}: which still works on a zoomed picture`, await js(win, `document.querySelector('.tag:last-child').textContent === 'Copied'`));
    check(`${theme}: the page has no error`, errors.length === 0, errors.join('\n'));
    await closeAll(editor);
  }

  console.log('one panel at a time');
  await start('light');
  await key(win, 't');
  await shows();
  await key(win, 't');
  check('T opens and shuts it, and the highlights go with it', !(await open('textbtn')) && await over() === 'hidden');
  await key(win, 't');
  check('opened again it does not read again', await found() === WHOLE && asked.length === 1);
  await key(win, 'a');
  check('A puts Edit in its place', await open('editbtn') && !(await open('textbtn')) && await over() === 'hidden');
  await key(win, 't');
  await key(win, 'x');
  await sleep(600);
  check('a tool hides it, and its highlights', await over() === 'hidden' && !(await open('textbtn')));
  await click('#tooldone');
  await sleep(600);
  check('and gives it back', await open('textbtn') && await found() === WHOLE && asked.length === 1);
  await click('#textbtn');
  check('its button shuts it, and the panel has no cross', !(await open('textbtn')) && await js(win, `!document.querySelector('#text .sidehead [aria-label="Hide panel"]')`));
  await key(win, 't');
  const kept = stored.settings.imageView;
  await closeAll(editor);
  await start('light', { view: kept });
  check('a new window starts with Edit, not with Text', await open('editbtn') && !(await open('textbtn')) && asked.length === 0, JSON.stringify(kept));

  console.log('changes after reading');
  await key(win, 't');
  await shows();
  await js(win, `document.activeElement.blur()`);
  await key(win, 'r');
  await sleep(700);
  const wide = await boxOf('#lines span', 0), [tx, ty] = await place(H - LINES[0][2], LINES[0][1], H, W);
  check('turned, the lines stand where the text is, without another reading', asked.length === 1 && close([(wide[0] + wide[2]) / 2, (wide[1] + wide[3]) / 2], [tx, ty]) && wide[3] - wide[1] > wide[2] - wide[0], `${wide} ${tx},${ty}`);
  await key(win, 'z', true);
  await sleep(600);
  await key(win, 'x');
  await sleep(600);
  await drag([await place(560, 330), await place(480, 380)]);
  await click('#tooldone');
  await sleep(700);
  check('a redaction over part of a line takes the whole line away, in the list and on the picture', await found() === 'Opening hours\n\nMonday to Friday\t9 to 5' && await over() === 'Opening hours|Monday to Friday|9 to 5', `${await found()} ${await over()}`);
  await js(win, `document.getElementById('compare').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }))`);
  await sleep(200);
  check('Compare hides the lines and the buttons', await js(win, `['.lines', '.tag'].every((s) => getComputedStyle(document.querySelector(s)).visibility === 'hidden')`));
  await js(win, `window.editorView.setCompare(false)`);
  await key(win, 'z', true);
  await sleep(600);
  check('Undo brings the line back', await found() === WHOLE && asked.length === 1);
  await key(win, 'b');
  await click('#backtabs [data-view=cutview]');
  await click('#cutremove');
  await until('the cut-out', () => js(win, `!document.getElementById('cuttouch').hidden`));
  await key(win, 't');
  await sleep(700);
  check('what the cut-out takes away is not listed, and no code is left on the picture', await found() === 'Opening hours\n\nMonday to Friday' && await js(win, `!document.querySelector('.tag')`), await found());
  await key(win, 'b');
  await click('#cutbrush [data-keep]');
  await drag([await place(780, 240), await place(920, 240)]);
  await sleep(500);
  await key(win, 't');
  await sleep(700);
  check('a line painted back is listed again', await found() === 'Opening hours\n\nMonday to Friday\t9 to 5', await found());
  await key(win, 'z', true);
  await key(win, 'z', true);
  await sleep(700);
  check('and without the cut-out the whole text is back, without another reading', await found() === WHOLE && asked.length === 1, await found());
  await key(win, 'c');
  await sleep(700);
  const top = await js(win, `(() => { const r = document.querySelector('.h.n').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await drag([top, [top[0], top[1] + 130]]);
  await sleep(700);
  await click('#tooldone');
  await sleep(700);
  check('what is cropped away is not listed', !(await found()).includes('Opening') && (await found()).includes('Closed on Sunday'), await found());
  await key(win, 'z', true);
  await sleep(600);
  const once = await sharp(Buffer.from(asked[0])).raw().toBuffer();
  await key(win, 'c');
  await sleep(700);
  await click('#cropdock [aria-label="Flip horizontal"]');
  await click('#tooldone');
  await until('another reading', () => asked.length === 2, 5000);
  await shows();
  await sleep(500);
  const back = await sharp(Buffer.from(asked[1])).flop().raw().toBuffer();
  check('flipped, it is read again from a mirrored copy', once.length === back.length && once.reduce((sum, v, i) => sum + Math.abs(v - back[i]), 0) / once.length < 2);
  check('whose lines stand where they were found', close(await boxOf('#lines span', 0), await drawn(LINES[0])), `${await boxOf('#lines span', 0)}`);
  await key(win, 'z', true);
  await sleep(500);
  check('and neither way is read a third time', asked.length === 2 && await found() === WHOLE);
  check('the page has no error', errors.length === 0, errors.join('\n'));
  await closeAll(editor);

  console.log('large and clear pictures, and another tab');
  await start('light', { files: [other, sign] });
  let release;
  read = () => new Promise((resolve) => { release = () => resolve({ lines: [], codes: [] }); });
  await js(win, `document.querySelectorAll('.tab')[0].click()`);
  await sleep(700);
  await key(win, 't');
  await until('the reader', () => !!release, 15000);
  const size = await sharp(Buffer.from(asked[0])).metadata(), corner = await sharp(Buffer.from(asked[0])).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  check('a large picture is sent with 16 million pixels, as a JPG on white', size.format === 'jpeg' && size.width === 6928 && size.height === 2309 && corner[0] > 250, `${size.width}x${size.height} ${[...corner]}`);
  read = async () => HOURS;
  await js(win, `document.querySelectorAll('.tab')[1].click()`);
  await sleep(700);
  check('a second picture waits for the first', asked.length === 1 && await js(win, `document.getElementById('textview').textContent === 'Reading…'`));
  release();
  await shows();
  check('and is read after it', asked.length === 2 && await found() === WHOLE);
  await js(win, `document.querySelectorAll('.tab')[0].click()`);
  await sleep(700);
  check('one with nothing in it says so', await js(win, `document.getElementById('textview').textContent === 'No text or codes in this picture'`));
  await closeAll(editor);

  console.log('without the engine');
  await start('dark');
  read = async () => { throw Object.assign(new Error('none'), { code: 'NO_ENGINE' }); };
  await key(win, 't');
  await until('the card', async () => !!(await card()), 5000);
  check('a card offers to install it', (await card()).startsWith('Reading text needs the PDF engine') && (await card()).includes('Install'));
  await sleep(300);
  await shot('dark-engine');
  await press('Escape');
  check('Not now leaves the offer in the panel', !(await card()) && await js(win, `document.querySelector('#textview .waiting').textContent === 'Reading text needs the PDF engineInstall'`));
  let told;
  install = async (engine, onNote) => { told = engine; onNote('Downloading', 0.5); await sleep(300); read = async () => HOURS; return { ok: true }; };
  await click('#textview .waiting .btn');
  await js(win, `document.querySelector('.card .btn.primary').click()`);
  await sleep(150);
  check('Install says how far it is', (await card()).includes('Downloading') && told === 'ocr');
  await shows();
  check('and then the picture is read', await found() === WHOLE && !(await card()));
  await closeAll(editor);

  await start('light');
  read = async () => { throw new Error('no'); };
  await key(win, 't');
  await until('the note', () => js(win, `!!document.querySelector('#textview .waiting .btn')`), 5000);
  check('a picture that cannot be read says so', await js(win, `document.querySelector('#textview .waiting').textContent === "This picture couldn't be readTry again"`));
  read = async () => HOURS;
  await click('#textview .waiting .btn');
  await shows();
  check('and Try again reads it', await found() === WHOLE);
  await closeAll(editor);

  console.log('a small window');
  for (const theme of ['light', 'dark']) {
    await start(theme, { size: [900, 600] });
    await key(win, 'l');
    await key(win, 't');
    await shows();
    await sleep(500);
    check(`${theme}: Text takes the place of Layers`, await open('textbtn') && !(await open('layersbtn')));
    const fits = await js(win, `(() => { const p = document.getElementById('text').getBoundingClientRect(); return [...document.querySelectorAll('.entry, .entry > *, #text .sidehead .btn')].every((n) => { const r = n.getBoundingClientRect(); return r.left >= p.left && r.right <= p.right; }) && p.right <= innerWidth; })()`);
    check(`${theme}: and everything in it fits`, fits);
    await shot(`${theme}-small`);
    await closeAll(editor);
  }

  console.log('the real reader');
  detectEngines();
  if (!getEngines().ocr) console.log('  skip OCR engine not installed');
  else {
    await start('light');
    read = readPicture;
    await key(win, 't');
    await until('the text', async () => !!(await found()), 30000);
    await sleep(400);
    check('it finds the lines of the picture', await found() === WHOLE.replace('\nClosed', '\n\nClosed'), await found());
    const middle = ([left, top, right, bottom]) => [(left + right) / 2, (top + bottom) / 2], off = [];
    for (const i of LINES.keys()) { const [a, b] = [middle(await boxOf('#lines span', i)), middle(await drawn(LINES[i]))]; off.push(Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]))); }
    check('and where they stand, level', off.every((d) => d < 6) && await js(win, `[...document.querySelectorAll('#lines span')].every((n) => n.style.transform.includes('rotate(0deg)'))`), off.join());
    await shot('real');
    await closeAll(editor);
  }
  check('no notice was shown', notices.length === 0, JSON.stringify(notices));

  finish();
})();
