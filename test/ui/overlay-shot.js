// SPDX-License-Identifier: AGPL-3.0-or-later
// Renders the real wheel page with sample data: segments, hover, drop-target behaviour, and per-kind icon colours.
//   npx electron test/ui/overlay-shot.js
const path = require('path');
const { app, ipcMain, nativeImage, nativeTheme } = require('electron');
const { targetsForFiles, extOf, groupOf, TARGET_ORDER } = require('../../src/features/conversion/catalog/formats');
const { createDropFlow } = require('../../src/app/drop-flow');
const { middleEllipsis } = require('../../src/shared/core/text');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { expect: check, failed } = require('../support/expect');
const finish = require('../support/finish');
const until = require('../support/until');
const { contrast, SEEN } = require('../support/contrast');
const { wheelPage, BAND, PILL_TEXT } = require('../support/wheel-page');

app.whenReady().then(async () => {
  const { win, page, shot } = await wheelPage({ focusable: false });
  const most = await page('pomeloWheelShapes.MOST');
  const dragover = (x, y) => win.webContents.executeJavaScript(`(() => { const e = new Event('dragover', { cancelable: true }); e.clientX = ${x}; e.clientY = ${y + BAND}; e.dataTransfer = { dropEffect: '' }; window.dispatchEvent(e); return e.dataTransfer.dropEffect; })()`);
  const segments = () => win.webContents.executeJavaScript(`document.querySelectorAll('.seg').length`);
  const insideDisc = () => win.webContents.executeJavaScript(`(() => {
    const disc = document.querySelector('#center .disc').getBoundingClientRect();
    const cx = disc.x + disc.width / 2, cy = disc.y + disc.height / 2, r = disc.width / 2;
    return [...document.querySelectorAll('#center .doc path, #center .doc circle, #center .doc rect, #center .name')].every((n) => {
      const b = n.getBoundingClientRect();
      return [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].every(([x, y]) => Math.hypot(x - cx, y - cy) <= r);
    });
  })()`);

  // pretend every engine is present, so the wheel is full
  const everything = () => true;
  for (const [file, info] of [
    ['docx', { name: 'Quarterly report final.docx', ext: 'docx', group: 'doc', count: 1 }],
    ['mp4', { name: 'holiday-clip.mp4', ext: 'mp4', group: 'video', count: 1 }],
    ['folder', { name: 'Project v1.2', ext: 'folder', group: 'folder', count: 1 }],
    ['zip', { name: 'backup-2026.zip', ext: 'zip', group: 'archive', count: 1 }],
  ]) {
    const targets = targetsForFiles([file === 'folder' ? 'x.zip' : `x.${file}`], everything);
    win.webContents.send('wheel:open', { info: { ...info, name: middleEllipsis(info.name, 15) }, targets });
    await sleep(700);
    check(`${file}: ${await segments()} segments drawn (${targets.map((t) => t.id).join(', ')})`, (await segments()) === Math.min(most, targets.length) && targets.length >= 2);
    check(`${file}: the centre content stays inside the disc`, await insideDisc());
    await shot(`wheel-${file}.png`);
  }

  const noPicture = [], outside = [], seen = new Map();
  const hasPicture = () => win.webContents.executeJavaScript(`document.querySelectorAll('#center .doc .g, #center .doc .gl, #center .doc .gt').length > 0 || !!document.querySelector('#center .edge')`);
  for (const ext of Object.keys(TARGET_ORDER)) {
    win.webContents.send('wheel:open', { info: { name: `file.${ext}`, ext, group: groupOf(ext), count: 1 }, targets: targetsForFiles([`x.${ext}`], everything) });
    await sleep(120);
    if (!(await hasPicture())) noPicture.push(ext);
    const picture = await win.webContents.executeJavaScript(`(() => { const c = document.querySelector('#center .doc').cloneNode(true); c.querySelector('.badge')?.remove(); return c.innerHTML.replace(/ fill="#[0-9a-f]{6}"/g, ''); })()`);
    (seen.get(picture) || seen.set(picture, []).get(picture)).push(ext);
    if (!(await insideDisc())) outside.push(ext);
  }
  check(`every format has a picture on its icon (${Object.keys(TARGET_ORDER).length} formats)`, !noPicture.length, noPicture.join(', '));
  const shared = [...seen.values()].filter((list) => list.length > 1).map((list) => list.join('=')).join(' ');
  check('no two formats share a picture', !shared, shared);
  check('every icon stays inside the disc', !outside.length, outside.join(', '));

  win.webContents.send('wheel:open', { info: { name: 'a.pdf', ext: 'pdf', group: 'pdf', count: 12 }, targets: targetsForFiles(['x.pdf'], everything) });
  await sleep(700);
  check('several files: the centre shows a stack with a count', (await win.webContents.executeJavaScript(`document.querySelector('#center .countText').textContent + '|' + document.querySelector('#center .name').textContent`)) === '12|12 files');
  await shot('wheel-many.png');
  check('several files: the stack stays inside the disc', await insideDisc());
  const badge = await win.webContents.executeJavaScript(`(() => { ${SEEN} const fill = seen(getComputedStyle(document.querySelector('#center .count')).fill);
    return { fill, text: seen(getComputedStyle(document.querySelector('#center .countText')).fill, \`rgb(\${fill})\`) }; })()`);
  const badgeRatio = +contrast(badge.text, badge.fill).toFixed(2);
  check(`several files: the count on the icon is white on the lit pink at ${badgeRatio}:1 (on the plain accent it was 3.67:1)`, badgeRatio >= 4.5, JSON.stringify(badge));
  win.webContents.send('wheel:open', { info: { name: middleEllipsis('تقرير المبيعات السنوي ٢٠٢٦.pdf', 15), ext: 'pdf', group: 'pdf', count: 1 }, targets: targetsForFiles(['x.pdf'], everything) });
  await sleep(700);
  check('a right-to-left name keeps its order when its middle is cut: its first letter is the rightmost (before, ".pdf" was)', await win.webContents.executeJavaScript(`(() => {
    const n = document.querySelector('#center .name'); const xs = Array.from({ length: n.getNumberOfChars() }, (_, i) => n.getStartPositionOfChar(i).x); return xs[0] === Math.max(...xs); })()`));
  for (const name of ['A'.repeat(40) + '.pdf', '📄 Notes 🌸 2026 ✅.pdf']) {
    win.webContents.send('wheel:open', { info: { name: middleEllipsis(name, 15), ext: 'pdf', group: 'pdf', count: 1 }, targets: targetsForFiles(['x.pdf'], everything) });
    await sleep(700);
    const fit = await win.webContents.executeJavaScript(`(() => { const n = document.querySelector('#center .name'); return { size: parseFloat(getComputedStyle(n).fontSize), width: n.getComputedTextLength(), text: n.textContent }; })()`);
    check(`"${fit.text}": a name of wide letters or emoji stays at 10 px or more and fits by losing more of its middle (they shrank to 9.0 and 9.8 px)`, fit.size >= 10 && fit.width <= 84 && fit.text.includes('…') && fit.text.endsWith('.pdf'), JSON.stringify(fit));
  }
  win.webContents.send('wheel:open', { info: { name: 'x', ext: 'folder', group: 'folder', count: 3 }, targets: targetsForFiles(['x.zip'], everything) });
  await sleep(700);
  check('several folders: the stack stays inside the disc', await insideDisc());
  await shot('wheel-many-folders.png');

  win.webContents.send('wheel:open', { info: { name: middleEllipsis('Quarterly report final.docx', 15), ext: 'docx', group: 'doc', count: 1 }, targets: targetsForFiles(['x.docx'], everything) });
  await sleep(700);
  check('dropping on a segment is allowed (copy)', (await dragover(330, 205)) === 'copy');
  await sleep(300);
  await shot('wheel-hover.png');
  check('dropping on the centre is refused', (await dragover(200, 200)) === 'none');
  check('dropping outside the ring is refused', (await dragover(5, 5)) === 'none');

  console.log('opened from the right-click menu: a click picks, nothing is dropped');
  const docx = targetsForFiles(['x.docx'], everything).slice(0, most);
  const picked = [], cancelled = [];
  ipcMain.on('wheel:pick', (_e, id) => picked.push(id));
  ipcMain.on('wheel:cancel', () => cancelled.push(1));
  const input = (event) => win.webContents.executeJavaScript(`window.dispatchEvent(${event})`);
  const mouse = (type, x, y) => input(`new MouseEvent('${type}', { clientX: ${x}, clientY: ${y + BAND} })`);
  const lit = () => win.webContents.executeJavaScript(`document.querySelectorAll('.seg.hot').length`);
  win.webContents.send('wheel:open', { info: { name: 'report.docx', ext: 'docx', group: 'doc', count: 1 }, targets: docx, pick: true });
  await sleep(700);
  await mouse('mousemove', 330, 205);
  check('pointing at a format lights it up', (await lit()) === 1);
  await shot('wheel-pick.png');
  await mouse('click', 330, 205);
  await sleep(100);
  check('clicking a format picks it', picked.join() === docx[2].id, picked.join());
  await mouse('click', 330, 205);
  await sleep(100);
  check('a second click while the files are being checked picks nothing more', picked.length === 1, String(picked.length));
  win.webContents.send('wheel:open', { info: { name: 'report.docx', ext: 'docx', group: 'doc', count: 1 }, targets: docx, pick: true });
  await sleep(700);
  await mouse('click', 200, 200);
  await input(`new KeyboardEvent('keydown', { key: 'Escape' })`);
  await sleep(100);
  check('a click on the centre or Esc asks to close', cancelled.length === 2, String(cancelled.length));
  win.webContents.send('wheel:open', { info: { name: 'report.docx', ext: 'docx', group: 'doc', count: 1 }, targets: docx });
  await sleep(700);
  await mouse('click', 330, 205);
  await sleep(100);
  check('in the drag gesture a click does nothing', picked.length === 1 && cancelled.length === 2);
  win.webContents.send('wheel:open', { info: { name: 'report.docx', ext: 'docx', group: 'doc', count: 1 }, targets: docx, pick: true });
  await sleep(700);
  const key = (k) => input(`new KeyboardEvent('keydown', { key: '${k}' })`);
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowRight']) await key(k);
  const aria = await win.webContents.executeJavaScript(`(() => { const w = document.getElementById('wheel'), hot = document.querySelector('.seg.hot');
    return { focused: document.activeElement === w, role: w.getAttribute('role'), options: document.querySelectorAll('.seg[role=option]').length, active: w.getAttribute('aria-activedescendant') === hot?.id,
      selected: hot?.getAttribute('aria-selected'), name: hot?.getAttribute('aria-label') }; })()`);
  check('from the right-click menu the arrow keys walk the formats, and the ring tells a screen reader which one', (await lit()) === 1 && aria.focused && aria.role === 'listbox' && aria.options === docx.length && aria.active && aria.selected === 'true' && aria.name.startsWith(docx[2].label), JSON.stringify(aria));
  await key('Enter');
  await sleep(100);
  check('Enter picks the lit format', picked.join() === `${docx[2].id},${docx[2].id}`, picked.join());
  win.webContents.send('wheel:open', { info: { name: 'report.docx', ext: 'docx', group: 'doc', count: 1 }, targets: docx, pick: true });
  await sleep(700);
  await key('End');
  await key(' ');
  await sleep(100);
  check('End lights the last format and Space picks it', picked.at(-1) === docx.at(-1).id, picked.join());

  console.log('the Open wheel, the pill and the turn, in both themes');
  const OPEN = [{ id: 'open', label: 'Open', icon: 'book' }];
  const TOOLS = [...OPEN, { id: 'compress', label: 'Compress', icon: 'shrink' }];
  const pdfInfo = { name: 'report.pdf', ext: 'pdf', group: 'pdf', count: 1 };
  const docxInfo = { name: 'report.docx', ext: 'docx', group: 'doc', count: 1 };
  const look = () => page(`({ wheel: document.getElementById('stage').dataset.wheel, segs: document.querySelectorAll('.seg').length, rings: document.querySelectorAll('.seg.ring').length,
    spins: document.querySelectorAll('#segments .spin').length, pill: ${PILL_TEXT},
    label: document.querySelector('.seg .label')?.textContent, name: document.querySelector('#center .name').textContent, icon: document.querySelectorAll('.seg.ring .ticon path').length })`);
  const turnEnd = () => page(`Math.max(0, ...document.getAnimations().map((a) => a.effect.getComputedTiming().endTime))`);
  win.webContents.debugger.attach('1.3');
  const motion = (value) => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  // The CI runner has Windows animations turned off, which Chromium reports as reduced motion.
  await motion('no-preference');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    await sleep(300);
    win.webContents.send('wheel:open', { info: docxInfo, targets: docx, switchable: true });
    await sleep(900);
    let l = await look();
    const box = await page(`(() => { const r = document.getElementById('tipsBack').getBoundingClientRect(); return [r.top, r.bottom, r.left, r.right, document.getElementById('plate').getBoundingClientRect().top]; })()`);
    check(`${theme}: the conversion wheel names Shift in a pill that floats at least 20 px above the plate, inside the window`, l.wheel === 'convert' && l.pill === 'Shift Tools' && box[0] >= 0 && box[1] - box[0] >= 36 && box[4] - box[1] >= 20 && box[2] >= 100 && box[3] <= 300, `${l.pill} ${box}`);
    await shot(`wheel-pill-${theme}.png`);
    win.webContents.send('wheel:open', { info: docxInfo, targets: docx });
    await sleep(500);
    check(`${theme}: without Shift there is no pill`, (await look()).pill === '');
    win.webContents.send('wheel:open', { info: docxInfo, targets: docx, pick: true, switchable: true });
    await sleep(500);
    check(`${theme}: from the right-click menu there is no pill`, (await look()).pill === '');

    win.webContents.send('wheel:open', { info: pdfInfo, targets: OPEN, wheel: 'open', switchable: true });
    await sleep(900);
    l = await look();
    check(`${theme}: the Open wheel is one ring with a book above the word Open, and names Ctrl`, l.wheel === 'open' && l.segs === 1 && l.rings === 1 && l.icon === 2 && l.label === 'Open' && l.pill === 'Ctrl Convert', JSON.stringify(l));
    const keyDown = () => page(`document.querySelector('.key.down kbd')?.textContent ?? ''`);
    win.webContents.send('wheel:open', { info: docxInfo, targets: docx, switchable: true, toolsKey: 'ctrl' });
    await sleep(900);
    check(`${theme}: with the tools on Ctrl the formats name Ctrl`, (await look()).pill === 'Ctrl Tools', (await look()).pill);
    await shot(`wheel-pill-swapped-${theme}.png`);
    win.webContents.send('wheel:switch', { targets: OPEN, wheel: 'open', switchable: true });
    check(`${theme}: turned to the tools, Ctrl is seen pressed and Shift converts`, await until('Ctrl pressed', async () => (await keyDown()) === 'Ctrl') && (await look()).pill === 'Shift Convert', (await look()).pill);
    win.webContents.send('wheel:open', { info: pdfInfo, targets: OPEN, wheel: 'open', switchable: true });
    await sleep(900);
    check(`${theme}: a screen reader hears the Open wheel as Tools (it said Formats for both)`, (await win.webContents.executeJavaScript(`document.getElementById('wheel').getAttribute('aria-label')`)) === 'Tools');
    await shot(`wheel-open-${theme}.png`);
    check(`${theme}: the whole ring takes a drop, the centre and the outside do not`, (await dragover(330, 205)) === 'copy' && (await dragover(200, 85)) === 'copy' && (await dragover(70, 250)) === 'copy' && (await dragover(200, 200)) === 'none' && (await dragover(5, 5)) === 'none');
    await dragover(330, 205);
    await sleep(300);
    check(`${theme}: over the ring the centre says Open, and the ring is lit as one piece`, (await look()).name === 'Open' && (await page(`document.querySelectorAll('.seg.hot').length`)) === 1, (await look()).name);
    await shot(`wheel-open-hover-${theme}.png`);
    const ink = await page(`(() => { ${SEEN} const css = (sel, prop) => getComputedStyle(document.querySelector(sel))[prop];
      const disc = seen(css('#center .disc', 'fill'), '${theme === 'dark' ? '#1c1c1e' : '#f6f4f1'}');
      return { lit: seen(css('.seg.hot path', 'fill')), label: seen(css('.seg.hot .label', 'fill')), disc, name: seen(css('#center .name', 'fill'), \`rgb(\${disc})\`) }; })()`);
    const inks = [contrast(ink.label, ink.lit), contrast(ink.name, ink.disc)].map((n) => +n.toFixed(2));
    check(`${theme}: the lit ring's white word and the pink word in the centre reach 4.5:1 (${inks.join(', ')})`, inks.every((n) => n >= 4.5), JSON.stringify(ink));
    await dragover(5, 5);

    win.webContents.send('wheel:open', { info: pdfInfo, targets: TOOLS, wheel: 'open', switchable: true });
    await sleep(900);
    l = await look();
    const halves = await page(`[...document.querySelectorAll('.seg')].map((s) => s.querySelector('.label').textContent + ':' + s.querySelectorAll('.ticon path').length + ':' + Math.round(s.querySelector('.label').getBoundingClientRect().top)).join()`);
    const [top, bottom] = halves.split(',').map((h) => h.split(':'));
    check(`${theme}: the Tools wheel is two halves, Open above Compress, each with its icon`, l.wheel === 'open' && l.segs === 2 && l.rings === 0 && top[0] === 'Open' && top[1] === '2' && bottom[0] === 'Compress' && bottom[1] === '4' && +top[2] < +bottom[2], halves);
    await dragover(200, 330);
    await sleep(300);
    check(`${theme}: over the lower half the centre says Compress, and only that half is lit`, (await look()).name === 'Compress' && (await page(`document.querySelectorAll('.seg.hot').length`)) === 1 && (await page(`document.querySelector('.seg.hot .label').textContent`)) === 'Compress');
    await shot(`wheel-tools-hover-${theme}.png`);
    const tools = await page(`(() => { ${SEEN} const css = (el, prop) => getComputedStyle(el)[prop];
      const plate = seen(css(document.getElementById('plate'), 'fill'));
      const lit = document.querySelector('.seg.hot'), idle = document.querySelector('.seg:not(.hot)');
      const litFill = seen(css(lit.querySelector('path'), 'fill')), idleFill = seen(css(idle.querySelector('path'), 'fill'), \`rgb(\${plate})\`);
      return { litFill, litIcon: seen(css(lit.querySelector('.ticon path'), 'stroke'), \`rgb(\${litFill})\`), litLabel: seen(css(lit.querySelector('.label'), 'fill'), \`rgb(\${litFill})\`),
        idleFill, idleIcon: seen(css(idle.querySelector('.ticon path'), 'stroke'), \`rgb(\${idleFill})\`), idleLabel: seen(css(idle.querySelector('.label'), 'fill'), \`rgb(\${idleFill})\`) }; })()`);
    const shown = [contrast(tools.litIcon, tools.litFill), contrast(tools.litLabel, tools.litFill), contrast(tools.idleIcon, tools.idleFill), contrast(tools.idleLabel, tools.idleFill)].map((n) => +n.toFixed(2));
    check(`${theme}: the icons and words of the lit half and of the other half reach 4.5:1 (${shown.join(', ')})`, shown.every((n) => n >= 4.5), JSON.stringify(tools));
    check(`${theme}: the plate has no outline`, await page(`getComputedStyle(document.getElementById('plate')).stroke === 'none'`));
    await page(`window.dispatchEvent(new DragEvent('dragleave', { relatedTarget: document.body }))`);
    const stays = await page(`document.querySelectorAll('.seg.hot').length`);
    await page(`window.dispatchEvent(new DragEvent('dragleave'))`);
    check(`${theme}: a drag that moves on inside the page keeps Compress lit, one that leaves the window puts it out (before, it stayed lit)`, stays === 1 && (await page(`document.querySelectorAll('.seg.hot').length`)) === 0 && (await look()).name === 'report.pdf', (await look()).name);

    win.webContents.send('wheel:open', { info: { name: 'harbour.jpg', ext: 'jpg', group: 'image', count: 1 }, targets: [{ id: 'edit', label: 'Edit', icon: 'pencil' }, { id: 'forensic', label: 'Forensic', icon: 'fingerprint' }, TOOLS[1]], wheel: 'open', switchable: true });
    await sleep(900);
    const thirds = await page(`[...document.querySelectorAll('.seg')].map((s) => s.querySelector('.label').textContent + ':' + s.querySelectorAll('.ticon path').length).join()`);
    check(`${theme}: three tools stand on the wheel, Forensic with its fingerprint`, thirds.includes('Forensic:9') && thirds.split(',').length === 3, thirds);
    const room = await page(`(() => { const plate = document.getElementById('plate').getBoundingClientRect(), cx = plate.x + plate.width / 2, cy = plate.y + plate.height / 2, { R_OUT, R_IN } = window.pomeloWheelShapes;
      return Math.round(Math.min(...[...document.querySelectorAll('.seg .label')].flatMap((n) => { const b = n.getBoundingClientRect();
        return [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].flatMap(([x, y]) => { const r = Math.hypot(x - cx, y - cy); return [R_OUT - r, r - R_IN]; }); }))); })()`);
    check(`${theme}: with three tools every word stays clear of the rim and of the centre (${room} px; Compress was up against the rim)`, room >= 5, String(room));
    await shot(`wheel-forensic-${theme}.png`);

    win.webContents.send('wheel:open', { info: docxInfo, targets: docx, pick: true });
    await sleep(700);
    await mouse('mousemove', 330, 205);
    await mouse('click', 330, 205);
    await sleep(100);
    const early = await page(`document.getElementById('stage').classList.contains('busy')`);
    await sleep(300);
    const busy = await page(`(() => { const p = document.querySelector('.seg.hot path'); return { busy: document.getElementById('stage').classList.contains('busy'), pulse: p.getAnimations().map((a) => a.animationName).join() }; })()`);
    check(`${theme}: while the answer to a pick takes longer than 300 ms the lit format pulses (before, nothing changed for up to 4 s)`, !early && busy.busy && busy.pulse === 'busy', JSON.stringify(busy));
    await motion('reduce');
    await sleep(100);
    const still = await page(`(() => { ${SEEN} const p = document.querySelector('.seg.hot path'), fill = seen(getComputedStyle(p).fill);
      return { running: p.getAnimations().length, fill, label: seen(getComputedStyle(document.querySelector('.seg.hot .label')).fill, \`rgb(\${fill})\`) }; })()`);
    const dim = +contrast(still.label, still.fill).toFixed(2);
    check(`${theme}: with reduced motion it stays at the darker end, where the white word is ${dim}:1`, still.running === 0 && dim >= 4.5, JSON.stringify(still));
    await motion('no-preference');
    win.webContents.send('wheel:open', { info: docxInfo, targets: docx });
    await sleep(300);
    check(`${theme}: the next wheel opens without the pulse`, !(await page(`document.getElementById('stage').classList.contains('busy')`)));

    console.log(`${theme}: turning from one wheel to the other`);
    win.webContents.send('wheel:open', { info: pdfInfo, targets: OPEN, wheel: 'open', switchable: true });
    await sleep(900);
    win.webContents.send('wheel:switch', { targets: docx, wheel: 'convert' });
    await sleep(40);
    const end = await turnEnd();
    check(`${theme}: the segments, the plate and the file finish turning within half a second (${Math.round(end)} ms)`, end > 0 && end < 500, String(end));
    check(`${theme}: the new segments take a drop at once`, (await dragover(330, 205)) === 'copy');
    await sleep(120);
    await shot(`wheel-turn-${theme}.png`);
    await sleep(800);
    l = await look();
    check(`${theme}: after the turn the ring is called Formats again`, (await win.webContents.executeJavaScript(`document.getElementById('wheel').getAttribute('aria-label')`)) === 'Formats');
    check(`${theme}: then there are only the conversion wheel's segments, and the pill names Shift`, l.wheel === 'convert' && l.segs === docx.length && l.spins === docx.length && l.rings === 0 && l.pill === 'Shift Tools', JSON.stringify(l));
    win.webContents.send('wheel:switch', { targets: OPEN, wheel: 'open' });
    await sleep(900);
    l = await look();
    check(`${theme}: and back to the ring, with Ctrl named`, l.wheel === 'open' && l.segs === 1 && l.spins === 1 && l.pill === 'Ctrl Convert', JSON.stringify(l));
    win.webContents.send('wheel:switch', { targets: docx, wheel: 'convert' });
    await sleep(100);
    win.webContents.send('wheel:switch', { targets: OPEN, wheel: 'open' });
    await sleep(1100);
    l = await look();
    check(`${theme}: a turn pressed during a turn leaves one wheel and no leftovers`, l.wheel === 'open' && l.segs === 1 && l.spins === 1 && l.pill === 'Ctrl Convert', JSON.stringify(l));
    check(`${theme}: and no animation is left running`, (await page(`document.getAnimations().length`)) === 0);

    await motion('reduce');
    win.webContents.send('wheel:switch', { targets: docx, wheel: 'convert' });
    await sleep(40);
    const kinds = await page(`[...new Set(document.getAnimations().flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k))))].filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))`);
    check(`${theme}: with reduced motion the segments only cross-fade (${kinds.join()})`, kinds.length === 1 && kinds[0] === 'opacity', kinds.join());
    await sleep(500);
    l = await look();
    check(`${theme}: and the pill changes at once`, l.wheel === 'convert' && l.segs === docx.length && l.pill === 'Shift Tools', JSON.stringify(l));
    await motion('no-preference');
  }

  console.log('the wheel without a file');
  const symbol = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'icon.png')).resize({ width: 80 }).toDataURL();
  const tools = (focus, top, awake, pale = false) => [['focus', 'Focus', focus, pale], ['top', 'On top', top, pale], ['snip', 'Snip'], ['colour', 'Colour'], ['stack', 'Stack'], ['music', 'Music'], ['awake', 'Awake', awake]].map(([id, label, on = false, disabled = false]) => ({ id, label, icon: id, on, disabled }));
  const openDesktop = async (targets, name = 'Notepad') => { win.webContents.send('wheel:open', { info: { name }, targets, wheel: 'desktop', pick: true }); win.webContents.send('wheel:picture', symbol); await sleep(900); };
  const press = async (...keys) => { for (const k of keys) win.webContents.send('wheel:key', k); await sleep(200); };
  const state = () => page(`({ hot: document.querySelector('.seg.hot .label')?.textContent ?? '', lit: [...document.querySelectorAll('.seg.lit .label')].map((l) => l.textContent).join(), pale: document.querySelectorAll('.seg.off').length,
    said: [...document.querySelectorAll('.seg')].map((s) => s.getAttribute('aria-label')).join('|'), name: document.querySelector('#center .name').textContent, pill: ${PILL_TEXT} })`);
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    await sleep(300);
    picked.length = cancelled.length = 0;
    await openDesktop(tools(true, false, false));
    let s = await state();
    check(`${theme}: the seven tools round the program in front, the one that is on is lit, and there is no pill`, s.lit === 'Focus' && s.name === 'Notepad' && s.pill === '' && s.said === 'Focus, on|On top|Snip|Colour|Stack|Music|Awake', JSON.stringify(s));
    await shot(`wheel-desktop-${theme}.png`);
    const look2 = await page(`(() => { ${SEEN} const css = (el, prop) => getComputedStyle(el)[prop], plate = seen(css(document.getElementById('plate'), 'fill'));
      const lit = document.querySelector('.seg.lit'), idle = document.querySelector('.seg:not(.lit)');
      const fill = seen(css(lit.querySelector('path'), 'fill'), \`rgb(\${plate})\`), other = seen(css(idle.querySelector('path'), 'fill'), \`rgb(\${plate})\`);
      return { fill, other, word: seen(css(lit.querySelector('.label'), 'fill'), \`rgb(\${fill})\`), icon: seen(css(lit.querySelector('.ticon path'), 'stroke'), \`rgb(\${fill})\`), dot: seen(css(lit.querySelector('.live'), 'fill'), \`rgb(\${fill})\`),
        dots: [...document.querySelectorAll('.live')].map((d) => css(d, 'scale')).join() }; })()`);
    const ratios = [contrast(look2.word, look2.fill), contrast(look2.icon, look2.fill), contrast(look2.dot, look2.fill)].map((n) => +n.toFixed(2));
    check(`${theme}: on the lit tool the word reaches 4.5:1, the icon and the dot 3:1 (${ratios.join(', ')}), and only it has a dot`, ratios[0] >= 4.5 && ratios[1] >= 3 && ratios[2] >= 3 && look2.dots === '1,0,0,0,0,0,0', JSON.stringify(look2));
    await mouse('mousemove', 290, 128);
    await sleep(300);
    s = await state();
    check(`${theme}: pointing at a tool lights it up and names it in the centre`, s.hot === 'On top' && s.name === 'On top', JSON.stringify(s));
    await shot(`wheel-desktop-hover-${theme}.png`);
    await mouse('click', 290, 128);
    win.webContents.send('wheel:targets', tools(true, true, false));
    await sleep(400);
    s = await state();
    check(`${theme}: a click picks it, and its new state is shown at once`, picked.join() === 'top' && s.hot === '' && s.lit === 'Focus,On top', JSON.stringify({ picked, s }));
    await shot(`wheel-desktop-picked-${theme}.png`);
    await openDesktop(tools(false, false, false, true), 'Pomelo');
    s = await state();
    check(`${theme}: over the desktop Focus and On top are pale`, s.pale === 2 && s.name === 'Pomelo', JSON.stringify(s));
    await shot(`wheel-desktop-empty-${theme}.png`);
    await mouse('mousemove', 200, 85);
    check(`${theme}: and cannot be pointed at`, (await state()).hot === '');
    await press('ArrowRight');
    const only = (await state()).hot;
    await press('ArrowRight', 'Home', 'End', 'ArrowLeft');
    check(`${theme}: nor reached with the keys`, only === 'Snip' && (await state()).hot === 'Music');
    await press('Space');
    check(`${theme}: Space picks`, picked.join() === 'top,music', picked.join());
    await openDesktop(tools(false, false, false));
    await press('ArrowLeft', 'Enter');
    check(`${theme}: so does Enter, on the tool the arrows chose`, picked.at(-1) === 'awake' && picked.length === 3, picked.join());
    await openDesktop(tools(false, false, false));
    await press('Escape');
    check(`${theme}: Esc asks to close`, cancelled.length === 1);
  }
  nativeTheme.themeSource = 'system';

  console.log('the tools as the user arranged them');
  let wheels = {};
  const flow = createDropFlow({
    conversion: { extOf, groupOf, targetsFor: (files) => targetsForFiles(files, everything), canConvert: everything }, getSettings: () => ({ wheels, fileTools: true }), keysSupported: everything, log: () => {},
    getWheel: () => ({ openWheel: (info, targets, _pick, view) => win.webContents.send('wheel:open', { info, targets, ...view }) }),
    canEdit: everything, canCollage: () => false, canExamine: everything, fromStack: () => false,
  });
  const names = () => page(`[...document.querySelectorAll('.seg .label')].map((n) => n.textContent).join()`);
  const next = async (saved, want) => { wheels = saved; await flow.onOpen(['C:\\a.jpg'], false, 'open'); return until(`the wheel ${want}`, async () => (await names()) === want); };
  check('without a change they stand as Pomelo ships them, without Forensic', await next({}, 'Edit,Compress,Stack'), await names());
  check('the next wheel has them in the new order, with Forensic and without a hidden one', await next({ tools: { on: ['stack', 'forensic', 'edit'], off: ['compress'] } }, 'Stack,Forensic,Edit'), await names());
  check('with everything hidden but what does not fit, the wheel is not empty', await next({ tools: { on: ['open'], off: ['edit', 'compress', 'stack', 'collage', 'forensic'] } }, 'Edit,Compress,Stack'), await names());

  win.webContents.send('wheel:close');
  await sleep(300);
  check('after closing, nothing can be dropped (no stale segments)', (await dragover(330, 205)) === 'none');

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
