// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel with a lot on it: further pages with their pills, and long lines of text.
//   npx electron test/ui/wheel-full-shot.js
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { targetsForFiles } = require('../../src/features/conversion/catalog/formats');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const until = require('../support/until');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const out = path.join(__dirname, '..', 'shots');
const ui = path.join(__dirname, '..', '..', 'src', 'features', 'gesture', 'ui');
const TOOLS = [{ id: 'open', label: 'Open', icon: 'book' }, { id: 'compress', label: 'Compress', icon: 'compress' }];
const LOOK = `(() => {
  const box = (id) => document.getElementById(id).getBoundingClientRect(), shown = (id) => getComputedStyle(document.getElementById(id)).opacity === '1';
  const [tips, pill, next, pages, plate] = ['tips', 'pill', 'next', 'pages', 'plate'].map(box);
  return { next: shown('next') && document.querySelector('#next .pillin').textContent.replace('Next', ' Next'), page: shown('pages') && document.getElementById('pageCount').textContent,
    tips: shown('tips'), line: getComputedStyle(document.getElementById('pill'), '::after').opacity === '1', middle: (tips.left + tips.right) / 2 - innerWidth / 2, below: pages.top - plate.bottom,
    one: tips.left < pill.left && Math.abs(pill.right - next.left) < 1 && next.right < tips.right, inside: [tips, pages].every((b) => b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight),
    labels: [...document.querySelectorAll('.seg .label')].map((n) => n.textContent).join(), name: document.getElementById('wheel').getAttribute('aria-label'),
    still: document.getElementById('stage').classList.contains('open') && !document.getAnimations().length };
})()`;

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 400, height: 528, x: 200, y: 200, frame: false, transparent: true, focusable: false, skipTaskbar: true, alwaysOnTop: true,
    webPreferences: { preload: path.join(ui, 'preload.js'), contextIsolation: true, sandbox: true } });
  await win.loadFile(path.join(ui, 'wheel.html'));
  const page = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => fs.writeFileSync(path.join(out, name), await sharp((await win.webContents.capturePage()).toPNG()).flatten({ background: nativeTheme.shouldUseDarkColors ? '#1b1b1d' : '#d9d6d0' }).toBuffer());
  const calls = [];
  for (const channel of ['wheel:pick', 'wheel:cancel']) ipcMain.on(channel, () => calls.push(channel));
  const formats = targetsForFiles(['x.pdf'], () => true);
  const names = (list) => list.map((t) => t.label).join();
  const open = (more) => win.webContents.send('wheel:open', { info: { name: 'report.pdf', ext: 'pdf', group: 'pdf', count: 1 }, targets: formats, ...more });
  let l;
  const settled = (labels) => until(`the wheel with ${labels}`, async () => { l = await page(LOOK); return l.still && l.labels === labels; });
  const first = names(formats.slice(0, 8)), second = names(formats.slice(8));

  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    open({ switchable: true });
    await settled(first);
    check(`${theme}: a PDF has more formats than fit, so Ctrl Next stands beside Shift Tools and 1/2 below the wheel`, l.tips && formats.length > 8 && l.labels === first && l.next === 'Ctrl Next' && l.page === '1/2', JSON.stringify(l));
    check(`${theme}: the two share one pill in the middle with a line between them, the page 20 px or more below the plate, all inside the window`, l.one && l.line && Math.abs(l.middle) <= 1 && l.below >= 20 && l.inside, JSON.stringify(l));
    check(`${theme}: the ring says which page it is`, l.name === 'Formats, page 1 of 2', l.name);
    await shot(`wheel-page-1-${theme}.png`);
    win.webContents.send('wheel:next-page');
    await settled(second);
    check(`${theme}: the next page holds the formats that were left out`, l.labels === second && l.page === '2/2' && l.next === 'Ctrl Next' && l.name === 'Formats, page 2 of 2', JSON.stringify(l));
    await shot(`wheel-page-2-${theme}.png`);
  }
  win.webContents.send('wheel:next-page');
  await settled(first);
  check('after the last page comes the first', l.labels === first && l.page === '1/2', JSON.stringify(l));

  win.webContents.send('wheel:next-page');
  win.webContents.send('wheel:switch', { targets: TOOLS, wheel: 'open', switchable: true });
  await settled('Open,Compress');
  check('the tools wheel has one page, so Ctrl Convert stands alone in the middle', l.labels === 'Open,Compress' && l.tips && !l.next && !l.page && !l.line && Math.abs(l.middle) <= 1 && l.name === 'Tools', JSON.stringify(l));
  win.webContents.send('wheel:next-page');
  await settled('Open,Compress');
  check('and its key turns nothing', l.labels === 'Open,Compress' && !l.page, JSON.stringify(l));
  win.webContents.send('wheel:switch', { targets: formats, wheel: 'convert', switchable: true });
  await settled(first);
  check('back on the formats, the first page is showing', l.labels === first && l.page === '1/2', JSON.stringify(l));

  open({ pick: true });
  await settled(first);
  check('from the right-click menu Ctrl Next stands alone in the middle', l.next === 'Ctrl Next' && Math.abs(l.middle) <= 1, JSON.stringify(l));
  await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }))`);
  await settled(second);
  check('there Ctrl turns the page', l.labels === second, l.labels);
  await page(`document.querySelector('#next b').click()`);
  await settled(first);
  check('and so does a click on Next, and the wheel stays open', l.labels === first && !calls.length, `${l.labels} ${calls}`);

  const sheets = targetsForFiles(['x.xlsx'], () => true);
  win.webContents.send('wheel:open', { info: { name: 'budget.xlsx', ext: 'xlsx', group: 'sheet', count: 1 }, targets: sheets });
  await settled(names(sheets));
  check('a wheel with one page and no other wheel has no pill at all', !l.tips && !l.page, JSON.stringify(l));
  const [toCentre, toRim] = await page(`(() => {
    const { R_OUT, R_IN } = window.pomeloWheelShapes, plate = document.getElementById('plate').getBoundingClientRect(), cx = plate.x + plate.width / 2, cy = plate.y + plate.height / 2;
    const b = [...document.querySelectorAll('.seg .sub')].find((n) => n.textContent === 'Comma-separated').getBoundingClientRect();
    return [Math.hypot(b.left - cx, b.bottom - cy) - R_IN, R_OUT - Math.hypot(b.right - cx, b.top - cy)];
  })()`);
  check('a long line of text stands midway between the centre and the rim', Math.abs(toCentre - toRim) <= 2 && Math.min(toCentre, toRim) >= 4, `${toCentre.toFixed(1)} and ${toRim.toFixed(1)} px`);
  finish();
}).catch((e) => { console.error(e); finish(2); });
