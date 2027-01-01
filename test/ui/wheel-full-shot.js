// SPDX-License-Identifier: AGPL-3.0-or-later
// The wheel with a lot on it: further pages with their pills, and long lines of text.
//   npx electron test/ui/wheel-full-shot.js
const { app, ipcMain, nativeTheme } = require('electron');
const { arrange } = require('../../src/app/wheels');
const { targetsForFiles } = require('../../src/features/conversion/catalog/formats');
const { expect: check } = require('../support/expect');
const finish = require('../support/finish');
const until = require('../support/until');
const { wheelPage, PILL_TEXT } = require('../support/wheel-page');

const TOOLS = [{ id: 'open', label: 'Open', icon: 'book' }, { id: 'compress', label: 'Compress', icon: 'shrink' }];
const LOOK = `(() => {
  const box = (id) => document.getElementById(id).getBoundingClientRect(), shown = (id) => getComputedStyle(document.getElementById(id)).opacity === '1';
  const [tips, shift, ctrl, pages, plate] = ['tipsBack', 'shiftTip', 'ctrlTip', 'pages', 'plate'].map(box);
  return { pill: ${PILL_TEXT}, page: shown('pages') && document.getElementById('pageCount').textContent,
    tips: shown('tips'), line: getComputedStyle(document.getElementById('ctrlTip'), '::before').opacity === '1', middle: (tips.left + tips.right) / 2 - innerWidth / 2, below: pages.top - plate.bottom,
    one: tips.left < shift.left && Math.abs(shift.right - ctrl.left) < 1 && ctrl.right < tips.right, inside: [tips, pages].every((b) => b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight),
    labels: [...document.querySelectorAll('.seg .label')].map((n) => n.textContent).join(), name: document.getElementById('wheel').getAttribute('aria-label'),
    still: document.getElementById('stage').classList.contains('open') && !document.getAnimations().length };
})()`;

const pillEvery40ms = (wheel, pages) => `(() => {
  const back = document.getElementById('tipsBack'), widths = [back.getBoundingClientRect().width], out = [];
  window.pomeloPills.turnWheel({ wheel: '${wheel}', page: 0, pages: ${pages} });
  const moves = document.getElementById('tips').getAnimations({ subtree: true });
  for (const move of moves) move.pause();
  for (let at = 0; at <= 440; at += 40) {
    for (const move of moves) move.currentTime = at;
    const box = back.getBoundingClientRect();
    widths.push(Math.round(box.width * 10) / 10);
    for (const part of document.querySelectorAll('.tip .key, .tip b')) {
      const r = part.getBoundingClientRect(), seen = getComputedStyle(part).opacity * getComputedStyle(part.parentElement).opacity;
      if (seen > 0.05 && (r.left < box.left || r.right > box.right)) out.push(at + ' ' + part.textContent);
    }
  }
  for (const move of moves) move.finish();
  return { widths, out };
})()`;

app.whenReady().then(async () => {
  const { win, page, shot } = await wheelPage({ focusable: false });
  const calls = [];
  for (const channel of ['wheel:pick', 'wheel:cancel']) ipcMain.on(channel, () => calls.push(channel));
  const formats = targetsForFiles(['x.pdf'], () => true);
  const names = (list) => list.map((t) => t.label).join();
  const open = (more) => win.webContents.send('wheel:open', { info: { name: 'report.pdf', ext: 'pdf', group: 'pdf', count: 1 }, targets: formats, ...more });
  let l;
  const settled = (labels) => until(`the wheel with ${labels}`, async () => { l = await page(LOOK); return l.still && l.labels === labels; });
  const most = await page('pomeloWheelShapes.MOST'), first = names(formats.slice(0, most)), second = names(formats.slice(most));

  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    open({ switchable: true });
    await settled(first);
    check(`${theme}: a PDF has more formats than fit, so Ctrl Next stands beside Shift Tools and 1/2 below the wheel`, l.tips && formats.length > most && l.labels === first && l.pill === 'Shift Tools, Ctrl Next' && l.page === '1/2', JSON.stringify(l));
    check(`${theme}: the two share one pill in the middle with a line between them, the page 20 px or more below the plate, all inside the window`, l.one && l.line && Math.abs(l.middle) <= 1 && l.below >= 20 && l.inside, JSON.stringify(l));
    check(`${theme}: the ring says which page it is`, l.name === 'Formats, page 1 of 2', l.name);
    await shot(`wheel-page-1-${theme}.png`);
    win.webContents.send('wheel:next-page');
    await settled(second);
    check(`${theme}: the next page holds the formats that were left out`, l.labels === second && l.page === '2/2' && l.pill === 'Shift Tools, Ctrl Next' && l.name === 'Formats, page 2 of 2', JSON.stringify(l));
    await shot(`wheel-page-2-${theme}.png`);
  }
  win.webContents.send('wheel:next-page');
  await settled(first);
  check('after the last page comes the first', l.labels === first && l.page === '1/2', JSON.stringify(l));

  win.webContents.send('wheel:next-page');
  win.webContents.send('wheel:switch', { targets: TOOLS, wheel: 'open', switchable: true });
  await settled('Open,Compress');
  check('the tools wheel has one page, so Ctrl Convert stands alone in the middle', l.labels === 'Open,Compress' && l.pill === 'Ctrl Convert' && l.tips && !l.page && !l.line && Math.abs(l.middle) <= 1 && l.name === 'Tools', JSON.stringify(l));
  win.webContents.send('wheel:next-page');
  await settled('Open,Compress');
  check('and its key turns nothing', l.labels === 'Open,Compress' && !l.page, JSON.stringify(l));
  win.webContents.send('wheel:switch', { targets: formats, wheel: 'convert', switchable: true });
  await settled(first);
  check('back on the formats, the first page is showing', l.labels === first && l.page === '1/2', JSON.stringify(l));

  open({ pick: true });
  await settled(first);
  check('from the right-click menu Ctrl Next stands alone in the middle', l.pill === 'Ctrl Next' && Math.abs(l.middle) <= 1, JSON.stringify(l));
  await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }))`);
  await settled(second);
  check('there Ctrl turns the page', l.labels === second, l.labels);
  await page(`document.querySelector('#ctrlTip .turns').click()`);
  await settled(first);
  check('and so does a click on Next, and the wheel stays open', l.labels === first && !calls.length, `${l.labels} ${calls}`);

  open({ switchable: true, toolsKey: 'ctrl' });
  await settled(first);
  check('with the tools on Ctrl, Shift turns the page and Ctrl shows the tools', l.pill === 'Shift Next, Ctrl Tools' && l.one && l.line && Math.abs(l.middle) <= 1 && l.inside, JSON.stringify(l));
  await shot('wheel-page-1-swapped.png');
  open({ pick: true, toolsKey: 'ctrl' });
  await settled(first);
  check('and so it is from the right-click menu', l.pill === 'Shift Next', l.pill);
  for (const key of ['Control', 'Shift']) await page(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}' }))`);
  await settled(second);
  check('where Shift alone turns the page', l.page === '2/2', l.page);

  await win.webContents.debugger.attach('1.3');
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  for (const [what, targets, pages] of [['with a second page', formats, 2], ['with one page', formats.slice(0, most), 1]]) {
    open({ targets, switchable: true });
    await settled(first);
    for (const to of ['open', 'convert']) {
      const { widths, out } = await page(pillEvery40ms(to, to === 'open' ? 1 : pages));
      const [from, ...rest] = widths, end = rest.at(-1), steps = rest.map((w, i) => Math.abs(w - widths[i]));
      check(`${what}, turning to ${to === 'open' ? 'the tools' : 'the formats'}: the pill goes from one width to the other without a jump, its words inside it all the way`,
        Math.abs(end - from) > 10 && Math.max(...steps) < Math.abs(end - from) / 2 && !out.length, JSON.stringify({ widths, out }));
    }
  }

  const ids = formats.map(({ id }) => id), mine = arrange(formats, { on: ids.slice(3).reverse(), off: ids.slice(0, 3) }).on;
  open({ targets: mine, switchable: true });
  await settled(names(mine));
  check('with three formats hidden the rest stand as the user put them, on one page', l.labels === names(formats.slice(3).reverse()) && !l.page && l.pill === 'Shift Tools', JSON.stringify(l));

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
