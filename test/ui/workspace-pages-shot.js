// SPDX-License-Identifier: AGPL-3.0-or-later
// The Pages grid and the Document panel of the PDF window, and files that cannot be shown. Saves screenshots.
const { app, BrowserWindow, dialog, nativeImage, nativeTheme } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } = require('pdf-lib');
const { runPdfTool, detectEngines, probeLocked } = require('../../src/features/conversion');
const { expect: check, failed } = require('../support/expect');
const { encryptedPdf } = require('../support/encrypted-pdf');
const finish = require('../support/finish');
const { until, press } = require('../support/workspace-page');
const { sleep, root, notices, calls, shown, fresh, forgetSize, js, shot, inkContrast, makePdf, openAndWait, makeOutlinePdf, closeAndWait, dockState } = require('../support/workspace-suite');

// The window drops these animations when Windows asks for less motion, as the CI runners do.
const calm = (win) => js(win, `matchMedia('(prefers-reduced-motion: reduce)').matches`);

app.whenReady().then(async () => {
  console.log('the Pages grid');
  {
    const twelve = await makePdf('Grid twelve.pdf', 12);
    const second = await makePdf('Grid two.pdf', 2);
    const grid = (win) => js(win, `(() => { const g = document.querySelector('.pgrid'); const b = document.querySelector('.dock .tool[aria-label="Pages"]'); const bar = document.querySelector('.optbar'); const cells = [...document.querySelectorAll('.cell:not(.hole):not(.leaving)')];
      return { shown: !g.hidden, organising: document.querySelector('.well').classList.contains('organising'), scroller: getComputedStyle(document.getElementById('scroller')).visibility, cells: cells.length,
        labels: cells.slice(0, 2).map((c) => c.getAttribute('aria-label')).join(), canvases: document.querySelectorAll('.cell canvas').length, selected: cells.filter((c) => c.classList.contains('sel')).map((c) => c.dataset.n).join(),
        aria: cells.filter((c) => c.getAttribute('aria-selected') === 'true').length, focused: document.activeElement.classList.contains('cell') ? document.activeElement.dataset.n : document.activeElement.id,
        stops: cells.filter((c) => c.tabIndex === 0).length, bar: bar.hidden ? '' : (() => { const s = bar.querySelector('.selchip'); return s.checkVisibility({ visibilityProperty: true }) ? s.querySelector('.count').textContent : bar.querySelector('.hint').textContent; })(), title: b.title, label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), on: b.classList.contains('on'),
        dot: !b.querySelector('.engdot').hidden, labelWidth: b.querySelector('.lbl').getBoundingClientRect().width, tooling: document.body.classList.contains('tooling'), page: workspaceViewer.viewer.currentPageNumber,
        card: document.querySelector('.card h3')?.textContent ?? '', role: g.getAttribute('role') }; })()`);
    const centre = (win, n) => js(win, `(() => { const c = document.querySelector('.cell[data-n="${n}"] .sheet'); c.scrollIntoView({ block: 'nearest' }); const r = c.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const click = async (win, p, modifiers = [], times = 1) => {
      win.webContents.focus();
      win.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      for (let clickCount = 1; clickCount <= times; clickCount++) for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: p.x, y: p.y, button: 'left', clickCount, modifiers });
      await sleep(200);
    };
    // Just after the grid is scrolled by script, Chromium can still hit-test sent input at the old scroll position, so a press meant
    // for one page lands on the page that was there before. The pointer is moved over the page until it is the one under it. Hover can
    // update a frame before a press does, so the press waits two frames and 150 ms more.
    const over = (win, n, p) => until(`page ${n} under the pointer`, async () => {
      win.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      return js(win, `document.querySelector('.cell[data-n="${n}"]').matches(':hover')`);
    }, 3000);
    const frames = (win) => js(win, `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
    const clickCell = async (win, n, modifiers = [], times = 1) => { const p = await centre(win, n); await over(win, n, p); await frames(win); await sleep(150); await click(win, p, modifiers, times); };
    const sheetsDrawn = (win, n) => until(`${n} thumbnails`, async () => (await grid(win)).canvases >= n);
    const across = (win) => js(win, `(() => { const top = document.querySelector('.cell').offsetTop; return [...document.querySelectorAll('.cell')].filter((c) => c.offsetTop === top).length; })()`);
    const openGrid = async (win, wait = 500) => { await js(win, `document.querySelector('.dock .tool[aria-label="Pages"]').click()`); await sleep(wait); };

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const win = await openAndWait(fresh({ solid: true, hasPdfEngine: () => true }), twelve);
      win.setSize(900, 600);
      await sleep(600);
      let g = await grid(win);
      check(`${theme}: the dock has a Pages button with its key in the tooltip, not pressed, with no engine dot and no grid`, g.title === 'Pages (P)' && g.label === 'Pages' && g.pressed === 'false' && !g.dot && !g.shown && g.cells === 0 && g.role === 'listbox', JSON.stringify(g));
      await openGrid(win);
      await sheetsDrawn(win, 12);
      g = await grid(win);
      check(`${theme}: the button opens a grid of every page that takes the place of the reading view, with its name beside the icon`, g.shown && g.organising && g.scroller === 'hidden' && g.cells === 12 && g.labels === 'Page 1,Page 2' && g.pressed === 'true' && g.on && g.labelWidth > 20 && g.tooling, JSON.stringify(g));
      const ink = await js(win, `(() => { const c = document.querySelector('.cell[data-n="1"] canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] < 200) dark++; return dark; })()`);
      check(`${theme}: every thumbnail is drawn, with ink on it, and the page in view has the focus as the one Tab stop`, g.canvases === 12 && g.focused === '1' && g.stops === 1 && g.selected === '' && g.bar === 'Select pages to turn, delete or extract' && ink > 500, JSON.stringify([ink, g]));
      const widths = await js(win, `[...document.querySelectorAll('.cell .sheet')].slice(0, 3).map((s) => Math.round(s.getBoundingClientRect().width)).join()`);
      check(`${theme}: a thumbnail is 160 px wide`, widths === '160,160,160', widths);

      await clickCell(win, 3);
      g = await grid(win);
      check(`${theme}: a click selects one page and the bar says so`, g.selected === '3' && g.aria === 1 && g.bar === '1 page' && g.focused === '3', JSON.stringify(g));
      await clickCell(win, 5, ['control']);
      await clickCell(win, 7, ['control']);
      g = await grid(win);
      check(`${theme}: Ctrl and a click adds a page`, g.selected === '3,5,7' && g.bar === '3 pages', JSON.stringify(g));
      await clickCell(win, 5, ['control']);
      check(`${theme}: Ctrl and a click on a selected page takes it out`, (await grid(win)).selected === '3,7');
      await clickCell(win, 9, ['shift']);
      g = await grid(win);
      check(`${theme}: Shift and a click selects from the page last clicked to this one`, g.selected === '5,6,7,8,9' || g.selected === '7,8,9', JSON.stringify(g));
      await clickCell(win, 2, ['control', 'shift']);
      g = await grid(win);
      check(`${theme}: Ctrl and Shift adds that range to what is selected`, g.aria >= 8 && g.selected.split(',').includes('2') && g.selected.split(',').includes('9'), JSON.stringify(g));
      await press(win, 'A', ['control']);
      g = await grid(win);
      check(`${theme}: Ctrl+A selects every page`, g.aria === 12 && g.bar === '12 pages', JSON.stringify(g));
      await shot(win, `workspace-grid-all-${theme}.png`);

      await js(win, `document.querySelector('.pgrid').scrollTop = 0`);
      await clickCell(win, 3);
      const hover = await centre(win, 2);
      win.webContents.sendInputEvent({ type: 'mouseMove', x: hover.x, y: hover.y });
      await sleep(400);
      const looks = await js(win, `(() => { const o = (n) => getComputedStyle(document.querySelector('.cell[data-n="' + n + '"] .sheet')).outlineColor; const c = (n) => getComputedStyle(document.querySelector('.cell[data-n="' + n + '"]'));
        return { selected: o(3), hovered: o(2), plain: o(1), label: c(3).color, plainLabel: c(1).color, weight: c(3).fontWeight, plainWeight: c(1).fontWeight, halo: getComputedStyle(document.querySelector('.cell[data-n="3"] .sheet'), '::before').content, width: getComputedStyle(document.querySelector('.cell[data-n="3"] .sheet')).outlineWidth }; })()`);
      check(`${theme}: a selected page, one the pointer is over and one that is neither each look different: one accent ring and a bold accent number, a grey ring, and nothing`,
        looks.selected !== looks.hovered && looks.hovered !== looks.plain && looks.selected !== looks.plain && looks.label !== looks.plainLabel && Number(looks.weight) > Number(looks.plainWeight) && looks.halo === 'none' && looks.width === '3px', JSON.stringify(looks));
      const image = await win.webContents.capturePage();
      const bitmap = image.toBitmap();
      const width = image.getSize().width;
      const scale = width / (await js(win, `innerWidth`));
      const pixel = (x, y) => { const i = (Math.round(y * scale) * width + Math.round(x * scale)) * 4; return [bitmap[i + 2], bitmap[i + 1], bitmap[i]]; };
      const lum = (rgb) => rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
      const probe = await js(win, `(() => { const s = document.querySelector('.cell[data-n="3"] .sheet').getBoundingClientRect(); const w = document.querySelector('.well').getBoundingClientRect(); const p = document.querySelector('.cell[data-n="1"] .sheet').getBoundingClientRect();
        const h = document.querySelector('.cell[data-n="2"] .sheet').getBoundingClientRect();
        return { ring: [s.left - 4, s.top + s.height / 2], hover: [h.left - 3, h.top + h.height / 2], well: [w.left + 6, w.top + 12], plain: [p.left - 4, p.top + p.height / 2], label: getComputedStyle(document.querySelector('.cell[data-n="3"]')).color }; })()`);
      const wellPixel = pixel(...probe.well);
      const ringPixel = pixel(...probe.ring);
      const labelRgb = probe.label.match(/\d+/g).slice(0, 3).map(Number);
      check(`${theme}: the ring of a selected page is at least 3 to 1 against the area behind it, and its bold number at least 4.5 to 1`, ratio(ringPixel, wellPixel) >= 3 && ratio(labelRgb, wellPixel) >= 4.5, `ring ${ratio(ringPixel, wellPixel).toFixed(2)} label ${ratio(labelRgb, wellPixel).toFixed(2)} ${ringPixel} ${wellPixel}`);
      check(`${theme}: a page that is not selected has no ring`, ratio(pixel(...probe.plain), wellPixel) < 1.2, `${pixel(...probe.plain)} ${wellPixel}`);
      const hoverPixel = pixel(...probe.hover);
      check(`${theme}: the ring of a page under the pointer shows but is weaker than the selection ring and differs from it by more than hue (was 3.75 against 3.89 in light and 6.18 against 4.74 in dark, 1.04 and 1.31 apart)`,
        ratio(hoverPixel, wellPixel) >= 1.5 && ratio(hoverPixel, wellPixel) < ratio(ringPixel, wellPixel) && ratio(hoverPixel, ringPixel) >= 1.5 && looks.width === '3px',
        `hover ${ratio(hoverPixel, wellPixel).toFixed(2)} ring ${ratio(ringPixel, wellPixel).toFixed(2)} apart ${ratio(hoverPixel, ringPixel).toFixed(2)} ${hoverPixel}`);
      await shot(win, `workspace-grid-${theme}.png`);

      await clickCell(win, 4);
      await press(win, 'Right');
      g = await grid(win);
      check(`${theme}: Right moves to the next page and selects only it`, g.selected === '5' && g.focused === '5', JSON.stringify(g));
      const columns = await across(win);
      await press(win, 'Down');
      g = await grid(win);
      check(`${theme}: Down moves a row (${columns} pages across)`, 5 + columns <= 12 ? g.selected === String(5 + columns) && g.focused === String(5 + columns) : g.selected === '5', JSON.stringify(g));
      await press(win, 'Right', ['shift']);
      await press(win, 'Right', ['shift']);
      g = await grid(win);
      check(`${theme}: Shift and an arrow extends the selection from where it began`, g.aria === 3 && g.bar === '3 pages', JSON.stringify(g));
      const halo = await js(win, `(() => { const r = document.activeElement.querySelector('.sheet').getBoundingClientRect(); const o = document.querySelector('.cell.sel:not(:focus) .sheet').getBoundingClientRect(); return { focus: [r.left - 8, r.top + 30], gap: [r.left - 6, r.top + 30], other: [o.left - 8, o.top + 30], selected: document.activeElement.classList.contains('sel') }; })()`);
      const now = await win.webContents.capturePage();
      const nowBitmap = now.toBitmap();
      const seen = (x, y) => { const i = (Math.round(y * scale) * width + Math.round(x * scale)) * 4; return [nowBitmap[i + 2], nowBitmap[i + 1], nowBitmap[i]]; };
      check(`${theme}: the page the keyboard is on stands out inside the selection, with a ring in the text colour outside the selection ring, apart from it, that the other selected pages do not have (its ring was the selection colour, the same pixel as theirs)`,
        halo.selected && ratio(seen(...halo.focus), wellPixel) >= 3 && ratio(seen(...halo.focus), ringPixel) >= 3 && ratio(seen(...halo.gap), wellPixel) < 1.2 && ratio(seen(...halo.other), wellPixel) < 1.2,
        `focus ${ratio(seen(...halo.focus), wellPixel).toFixed(2)} against the area, ${ratio(seen(...halo.focus), ringPixel).toFixed(2)} against the selection ring, gap ${ratio(seen(...halo.gap), wellPixel).toFixed(2)} against the area, other ${ratio(seen(...halo.other), wellPixel).toFixed(2)}`);
      await shot(win, `workspace-grid-keyboard-${theme}.png`);
      await press(win, 'Home');
      g = await grid(win);
      await press(win, 'End');
      const end = await grid(win);
      check(`${theme}: Home goes to the first page and End to the last`, g.selected === '1' && g.focused === '1' && end.selected === '12' && end.focused === '12', JSON.stringify([g, end]));
      await press(win, 'Home');
      await press(win, 'Space');
      g = await grid(win);
      await press(win, 'Space');
      check(`${theme}: Space takes the focused page out of the selection and puts it back`, g.selected === '' && (await grid(win)).selected === '1', JSON.stringify(g));
      await press(win, 'Escape');
      g = await grid(win);
      const inside = await js(win, `document.getElementById('scroller').contains(document.activeElement)`);
      check(`${theme}: Esc leaves the grid for the reading view, with the keys back in the document`, !g.shown && !g.organising && g.scroller === 'visible' && g.pressed === 'false' && !g.on && !g.tooling && inside && g.cells === 0, JSON.stringify(g));
      await press(win, 'P');
      await sleep(500);
      check(`${theme}: P opens the grid again`, (await grid(win)).shown);
      await press(win, 'P');
      check(`${theme}: and P closes it`, !(await grid(win)).shown);
      await closeAndWait(win);
      forgetSize();
    }
    nativeTheme.themeSource = 'light';

    console.log('the grid: a double click, Enter, the rubber band');
    {
      const win = await openAndWait(fresh({ hasPdfEngine: () => true }), twelve);
      await openGrid(win);
      await sheetsDrawn(win, 12);
      await clickCell(win, 4, [], 2);
      let g = await grid(win);
      check('a double click on a page returns to reading at that page', !g.shown && g.page === 4 && g.pressed === 'false', JSON.stringify(g));
      await openGrid(win);
      await press(win, 'Right');
      await press(win, 'Return');
      g = await grid(win);
      check('Enter on a focused page does the same (the grid opened on page 4, Right moved to 5)', !g.shown && g.page === 5, JSON.stringify(g));

      await openGrid(win);
      const box = await js(win, `(() => { const g = document.querySelector('.pgrid').getBoundingClientRect(); return { x: Math.round(g.left + 10), y: Math.round(g.top + 10) }; })()`);
      const mouse = (type, x, y, modifiers = []) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? modifiers : ['leftButtonDown', ...modifiers] });
      const dragTo = async (to, modifiers = []) => {
        mouse('mouseDown', box.x, box.y, modifiers);
        for (let i = 1; i <= 10; i++) { mouse('mouseMove', box.x + (to.x - box.x) * i / 10, box.y + (to.y - box.y) * i / 10, modifiers); await sleep(20); }
        await sleep(100);
      };
      const two = await centre(win, 2);
      const six = await centre(win, 6);
      win.webContents.focus();
      await dragTo(two);
      const during = await js(win, `(() => { const b = document.querySelector('.band'); const r = b.getBoundingClientRect(); return { shown: !b.hidden, width: Math.round(r.width), height: Math.round(r.height), selected: [...document.querySelectorAll('.cell.sel')].map((c) => c.dataset.n).join() }; })()`);
      check('a rubber band dragged from empty paper over two pages in a row draws a rectangle and selects them', during.shown && during.width > 100 && during.height > 20 && during.selected === '1,2', JSON.stringify(during));
      await shot(win, 'workspace-grid-band.png');
      mouse('mouseUp', two.x, two.y);
      await sleep(200);
      g = await grid(win);
      check('letting go keeps them selected and removes the rectangle', g.selected === '1,2' && (await js(win, `document.querySelector('.band').hidden`)) && g.bar === '2 pages', JSON.stringify(g));
      await dragTo(six);
      mouse('mouseUp', six.x, six.y);
      await sleep(200);
      const columns = await across(win);
      const wanted = [];
      for (let n = 1; n <= 6; n++) if (Math.floor((n - 1) / columns) <= Math.floor(5 / columns) && (n - 1) % columns <= 5 % columns) wanted.push(n);
      g = await grid(win);
      check(`a band over a block of pages selects the pages it touches and replaces the old selection (${columns} across)`, g.selected === wanted.join(), `${g.selected} ${wanted}`);
      await clickCell(win, 12, ['control']);
      await dragTo(two, ['control']);
      mouse('mouseUp', two.x, two.y, ['control']);
      await sleep(200);
      g = await grid(win);
      check('a band with Ctrl held adds to the selection', g.selected.split(',').includes('12') && g.selected.split(',').includes('1') && g.selected.split(',').includes('2'), g.selected);
      await click(win, box);
      g = await grid(win);
      check('a click on empty paper clears the selection and the bar shows its hint again', g.selected === '' && g.bar === 'Select pages to turn, delete or extract' && g.aria === 0, JSON.stringify(g));
      const bars = await js(win, `(() => { const l = document.querySelector('.pgrid'); return { overflow: getComputedStyle(l).overflowY, track: getComputedStyle(l).scrollbarColor }; })()`);
      check('the grid scrolls with the same thin scroll bar as the pages', bars.overflow === 'auto' && /transparent|rgba\(0, 0, 0, 0\)/.test(bars.track), JSON.stringify(bars));

      const dock = () => js(win, `(() => { const z = document.querySelector('.dock .zoom'); return { widths: [...document.querySelectorAll('.cell .sheet')].slice(0, 2).map((s) => Math.round(s.getBoundingClientRect().width)).join(), zoom: z.textContent, off: z.disabled,
        scale: workspaceViewer.viewer.currentScale, box: document.querySelector('.dock .pageno').value, reading: workspaceViewer.viewer.currentPageNumber, focused: document.activeElement.dataset?.n ?? '' }; })()`);
      const pressDock = (label) => js(win, `document.querySelector('.dock [aria-label="${label}"]').click()`);
      const reading = await dock();
      check('while the grid is up the zoom value gives the size of the pages in it and does not open the View menu', reading.zoom === '100%' && reading.off && reading.widths === '160,160', JSON.stringify(reading));
      await pressDock('Zoom in');
      await sleep(400);
      let d = await dock();
      check(`Zoom in makes the pages in the grid bigger and leaves the reading view as it was (it zoomed the hidden view, from 0.477 to 0.6, while the cells stayed 160 px)`, d.widths === '200,200' && d.zoom === '125%' && d.scale === reading.scale, JSON.stringify(d));
      for (let i = 0; i < 3; i++) await pressDock('Zoom out');
      await sleep(400);
      d = await dock();
      check('Zoom out makes them smaller, down to 120 px', d.widths === '120,120' && d.zoom === '75%' && d.scale === reading.scale, JSON.stringify(d));
      await pressDock('Zoom in');
      await clickCell(win, 2);
      await pressDock('Next page');
      await sleep(200);
      d = await dock();
      check('the page buttons move through the grid and the page box shows the page they reach, leaving the reading view where it was (Next turned the hidden view a page)', d.focused === '3' && d.box === '3' && d.reading === reading.reading && d.widths === '160,160', JSON.stringify(d));
      await press(win, 'Escape');
      await sleep(400);
      d = await dock();
      check('leaving the grid gives the zoom value and the page box back to the reading view', !d.off && (/^Fit /.test(d.zoom) || d.zoom === `${Math.round(d.scale * 100)}%`) && d.box === String(d.reading), JSON.stringify(d));
      await closeAndWait(win);
    }

    console.log('the grid: tabs, focus reading, the dock on each side');
    {
      const workspace = fresh({ hasPdfEngine: () => true });
      const win = await openAndWait(workspace, twelve);
      await workspace.open([second]);
      await sleep(1500);
      await js(win, `document.querySelectorAll('#tabs .tab')[0].click()`);
      await sleep(1000);
      await openGrid(win);
      await js(win, `document.querySelectorAll('#tabs .tab')[1].click()`);
      await sleep(1500);
      let g = await grid(win);
      check('choosing another tab leaves the grid for that tab\'s pages', !g.shown && g.cells === 0 && g.pressed === 'false' && g.scroller === 'visible', JSON.stringify(g));
      await js(win, `document.querySelectorAll('#tabs .tab')[0].click()`);
      await sleep(1500);
      await openGrid(win, 600);
      await js(win, `document.getElementById('focus').click()`);
      await until('full screen', async () => (await dockState(win)).full);
      await sleep(900);
      const wrap = await js(win, `(() => { const w = document.querySelector('.dockwrap'); const r = w.getBoundingClientRect(); return { transform: getComputedStyle(w).transform, bottom: r.bottom, height: innerHeight }; })()`);
      check('in focus reading the dock stays while the grid is up, though the pointer is not at the edge', wrap.transform === 'none' && wrap.bottom <= wrap.height, JSON.stringify(wrap));
      await press(win, 'Escape');
      await sleep(900);
      g = await grid(win);
      check('Esc leaves the grid first and focus reading second', !g.shown && (await dockState(win)).full);
      await press(win, 'Escape');
      await until('the window leaves full screen', async () => !(await dockState(win)).full);
      check('and the second Esc leaves focus reading', !(await dockState(win)).full);
      await openGrid(win, 600);
      await clickCell(win, 3);
      for (const side of ['bottom', 'top', 'left', 'right']) {
        await js(win, `document.querySelector('.well').dataset.dock = '${side}'`);
        await sleep(700);
        const place = await js(win, `(() => { const d = document.querySelector('.dock').getBoundingClientRect(); const o = document.querySelector('.optbar').getBoundingClientRect(); const w = document.querySelector('.well').getBoundingClientRect(); const s = document.querySelector('.optbar .sep').getBoundingClientRect();
          return { above: o.bottom <= d.top, below: o.top >= d.bottom, apart: o.right <= d.left || o.left >= d.right || o.bottom <= d.top || o.top >= d.bottom, inside: o.left >= w.left && o.right <= w.right && o.top >= w.top && o.bottom <= w.bottom,
            centre: Math.abs((o.left + o.right) / 2 - (d.left + d.right) / 2) < 2, wellCentre: Math.abs((o.left + o.right) / 2 - (w.left + w.right) / 2) < 2, low: Math.round(w.bottom - o.bottom), sep: Math.round(s.width) + 'x' + Math.round(s.height),
            label: document.querySelector('.dock .tool[aria-label="Pages"] .lbl').getBoundingClientRect().width }; })()`);
        const placed = { bottom: place.above && place.centre, top: place.below && place.centre, left: place.wellCentre && place.low === 16, right: place.wellCentre && place.low === 16 }[side];
        const named = side === 'left' || side === 'right' ? place.label < 2 : place.label > 20;
        check(`with the dock at the ${side}, the bar of selected pages stands ${{ bottom: 'above it', top: 'below it', left: 'at the bottom middle, clear of the grid\'s middle (it floated across it, at y 297 to 339)', right: 'at the bottom middle' }[side]}, its divider upright (it lay flat, 22x1, beside a column), and the tool's name shows only in a row`,
          placed && place.apart && place.inside && place.sep === '1x22' && named, JSON.stringify(place));
      }
      const slide = () => js(win, `(() => { const o = document.querySelector('.optbar'); const style = getComputedStyle(o); return { y: Math.round(new DOMMatrix(style.transform).m42), opacity: Number(style.opacity), clickable: style.pointerEvents !== 'none' }; })()`);
      // The transition is read as it starts, in the frames after the click: a position sampled part way is lost on a slow runner, where the
      // whole slide can be over before the sample is taken, and there the style can change a frame after the click.
      const fold = () => js(win, `(async () => { document.querySelector('.fold').click(); const o = document.querySelector('.optbar'); const y = (f) => Math.round(new DOMMatrix(f?.transform ?? 'none').m42);
        for (let i = 0; i < 20; i++) { const style = getComputedStyle(o); const t = o.getAnimations().find((a) => a.transitionProperty === 'transform'); const k = t?.effect.getKeyframes() ?? [];
          if (t) return { ms: t.effect.getTiming().duration, from: y(k[0]), to: y(k.at(-1)) };
          if (i === 19) return { none: true, folded: document.querySelector('.dock').classList.contains('folded'), y: y(style), transition: style.transition, animations: o.getAnimations().map((a) => a.transitionProperty ?? a.animationName).join() };
          await new Promise((resolve) => requestAnimationFrame(resolve)); } })()`);
      const still = await js(win, `matchMedia('(prefers-reduced-motion: reduce)').matches`);
      for (const side of ['bottom', 'top']) {
        await js(win, `document.querySelector('.well').dataset.dock = '${side}'`);
        await sleep(700);
        const going = await fold();
        await sleep(1100);
        const away = await slide();
        const coming = await fold();
        await sleep(1200);
        const back = await slide();
        const sign = side === 'top' ? -1 : 1;
        check(`with the dock at the ${side}, hiding the controls slides the bar of selected pages away with the dock, toward that edge, as it fades, and showing them brings it back the same way (it went and came back at once)`,
          (still ? going?.none && coming?.none : going?.ms >= 400 && going.from === 0 && going.to === 130 * sign && coming?.ms >= 400 && coming.from === 130 * sign && coming.to === 0) && away.y === 130 * sign && away.opacity === 0 && !away.clickable && back.y === 0 && back.opacity === 1 && back.clickable, JSON.stringify({ still, going, away, coming, back }));
      }
      const motion = win.webContents.debugger;
      if (!motion.isAttached()) motion.attach('1.3');
      await motion.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await js(win, `document.querySelector('.well').dataset.dock = 'bottom'`);
      await sleep(700);
      const calm = { going: await fold() };
      await sleep(300);
      calm.away = await slide();
      calm.dock = await js(win, `getComputedStyle(document.querySelector('.dock')).transitionDuration`);
      calm.coming = await fold();
      await sleep(300);
      calm.back = await slide();
      check('with reduced motion the dock and the bar go and come back without sliding (they slid away and jumped back)', calm.going?.none && calm.away.y === 130 && calm.coming?.none && calm.back.y === 0 && calm.dock === '0s', JSON.stringify(calm));
      await motion.sendCommand('Emulation.setEmulatedMedia', { features: [] });
      motion.detach();
      await js(win, `document.querySelector('.well').dataset.dock = 'bottom'`);
      win.setSize(900, 600);
      await js(win, `document.getElementById('pagesbtn').click(); document.getElementById('docbtn').click()`);
      await sleep(1200);
      await press(win, 'A', ['control']);
      for (const side of ['bottom', 'left']) {
        await js(win, `document.querySelector('.well').dataset.dock = '${side}'`);
        await sleep(900);
        const fit = await js(win, `(() => { const w = document.querySelector('.well').getBoundingClientRect(); const box = (s) => document.querySelector(s).getBoundingClientRect(); const within = (r) => r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom;
          const o = box('.optbar'); const d = box('.dock'); const f = box('.fold'); const meet = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
          return { well: Math.round(w.width), bar: within(o), dock: within(d), fold: within(f), clear: !meet(o, d) && !meet(o, f) && !meet(d, f), words: getComputedStyle(document.querySelector('.optbar .opt')).fontSize }; })()`);
        check(`at 900 x 600 with both side panels open (${fit.well} px between them) and the dock at the ${side}, the bar keeps its buttons as icons, and the bar, the dock and its fold button are all inside the area without meeting (the bar was cut by 128 and 149 px, the dock by 21 px with its fold button hidden)`,
          fit.bar && fit.dock && fit.fold && fit.clear && fit.words === '0px', JSON.stringify(fit));
        if (side === 'bottom') await shot(win, 'workspace-grid-narrow.png');
      }
      await js(win, `document.querySelector('.well').dataset.dock = 'bottom'`);
      await closeAndWait(win);
    }

    console.log('the grid: a big file draws only what is in view');
    {
      const big = await makePdf('Grid big.pdf', 3000);
      const win = await openAndWait(fresh({ hasPdfEngine: () => true }), big);
      await openGrid(win, 1500);
      const first = await js(win, `({ cells: document.querySelectorAll('.cell').length, canvases: document.querySelectorAll('.cell canvas').length })`);
      await js(win, `document.querySelector('.pgrid').scrollTop = document.querySelector('.pgrid').scrollHeight`);
      await sleep(2500);
      const last = await js(win, `({ canvases: document.querySelectorAll('.cell canvas').length, end: !!document.querySelector('.cell[data-n="3000"] canvas') })`);
      check(`3 000 pages make 3 000 cells but draw only the few in view (${first.canvases} at the start, ${last.canvases} at the end)`, first.cells === 3000 && first.canvases > 0 && first.canvases < 80 && last.canvases < 80 && last.end, JSON.stringify([first, last]));
      await js(win, `document.querySelector('.cell[data-n="3000"]').click()`);
      await press(win, 'A', ['control']);
      check('Ctrl+A on 3 000 pages selects them all', (await js(win, `document.querySelectorAll('.cell.sel').length`)) === 3000 && (await grid(win)).bar === '3000 pages');
      await closeAndWait(win);
      fs.rmSync(big, { force: true });
    }

    console.log('the grid without the PDF engine');
    {
      let installed = false;
      const asked = [];
      const outcomes = [{ ok: false, message: 'There is no network connection' }, { ok: true }];
      const workspace = fresh({
        hasPdfEngine: () => installed,
        installEngine: async (key, onNote) => {
          asked.push(key);
          onNote('Downloading 40%', 0.4);
          await sleep(1500);
          const outcome = outcomes.shift();
          installed = outcome.ok;
          return outcome;
        },
      });
      const win = await openAndWait(workspace, twelve);
      await sleep(500);
      let g = await grid(win);
      check('the Pages button carries a small dot while the engine is missing', g.dot && g.title === 'Pages (P)', JSON.stringify(g));
      const mark = calls.length;
      await openGrid(win, 600);
      g = await grid(win);
      const card = await js(win, `(() => { const c = document.querySelector('.card'); return { text: c.querySelector('.note').textContent, buttons: [...c.querySelectorAll('.row button')].map((b) => b.textContent).join(), focus: document.activeElement.textContent, modal: c.getAttribute('aria-modal') }; })()`);
      check('without the engine the button opens one card, and no grid', !g.shown && g.card === 'Editing needs the PDF engine' && card.text === 'A one-time download. It runs on this PC and works offline.' && card.buttons === 'Not now,Install' && card.focus === 'Install' && card.modal === 'true', JSON.stringify([g, card]));
      await shot(win, 'workspace-grid-engine-card.png');
      await js(win, `[...document.querySelectorAll('.card button')].find((b) => b.textContent === 'Not now').click()`);
      await sleep(300);
      g = await grid(win);
      check('Not now closes the card and leaves the reading view, the dot and the document as they were', !g.shown && g.card === '' && g.dot && g.scroller === 'visible' && asked.length === 0, JSON.stringify(g));
      await press(win, 'P');
      await sleep(500);
      check('the P key shows the same card', (await grid(win)).card === 'Editing needs the PDF engine');
      await press(win, 'Escape');
      await sleep(300);
      check('and Esc is Not now', (await grid(win)).card === '');
      await openGrid(win, 400);
      await js(win, `[...document.querySelectorAll('.card button')].find((b) => b.textContent === 'Install').click()`);
      await sleep(500);
      const working = await js(win, `(() => { const c = document.querySelector('.card'); const b = [...c.querySelectorAll('.row button')]; return { note: c.querySelector('.note').textContent, disabled: b.map((x) => x.disabled).join(), spinning: !!c.querySelector('.row .spin'), meter: !c.querySelector('.meter').hidden, done: c.querySelector('.meter .scanline').style.getPropertyValue('--done') }; })()`);
      check('Install asks for the PDF engine and shows its progress inside the card, with both buttons resting', asked.join() === 'pdf' && working.note === 'Downloading 40%' && working.disabled === 'true,true' && working.spinning && working.meter && working.done === '40%', JSON.stringify(working));
      await press(win, 'Escape');
      check('Esc does not close the card while it installs', (await grid(win)).card === 'Editing needs the PDF engine');
      await shot(win, 'workspace-grid-engine-installing.png');
      await sleep(1500);
      const failed = await js(win, `(() => { const c = document.querySelector('.card'); return { message: c.querySelector('.emsg p').textContent, shown: c.querySelector('.emsg').classList.contains('on'), button: [...c.querySelectorAll('.row button')].map((b) => b.textContent + (b.disabled ? '!' : '')).join(), meter: c.querySelector('.meter').hidden, note: c.querySelector('.note').textContent }; })()`);
      check('a failed install says why in the card and offers Retry', failed.message === 'There is no network connection' && failed.shown && failed.button === 'Not now,Retry' && failed.meter && failed.note === 'A one-time download. It runs on this PC and works offline.' && !installed, JSON.stringify(failed));
      await shot(win, 'workspace-grid-engine-failed.png');
      await js(win, `[...document.querySelectorAll('.card button')].find((b) => b.textContent === 'Retry').click()`);
      await until('the card to close', async () => (await grid(win)).card === '', 8000);
      await sleep(600);
      g = await grid(win);
      check('when it installs, the card closes and the grid opens at once, with no restart and no dot', asked.join() === 'pdf,pdf' && g.shown && g.cells === 12 && !g.dot && g.pressed === 'true', JSON.stringify(g));
      const ran = calls.slice(mark).map((c) => c.channel).filter((c) => ['pdfws:apply', 'pdfws:put-revision', 'pdfws:save'].includes(c));
      check('none of this changed the document', ran.length === 0 && (await js(win, `document.getElementById('savebtn').hidden`)), ran.join());
      await closeAndWait(win);
    }

    console.log('the grid: turning, deleting and moving pages');
    if (!detectEngines().pdf) console.log('  PDF engine not installed: skipped');
    else {
      const reading = (win, code) => Promise.race([js(win, code), new Promise((resolve) => setTimeout(() => resolve(''), 3000))]);
      const pages = (win) => reading(win, `(async () => { const d = workspaceViewer.viewer.pdfDocument; if (!d) return ''; const out = []; for (let i = 1; i <= d.numPages; i++) out.push((await (await d.getPage(i)).getTextContent()).items.map((x) => x.str).join('').match(/page (\\d+)/)[1]); return out.join(','); })()`);
      const turns = (win) => reading(win, `(async () => { const d = workspaceViewer.viewer.pdfDocument; if (!d) return ''; const out = []; for (let i = 1; i <= Math.min(d.numPages, 12); i++) out.push((await d.getPage(i)).rotate); return out.join(','); })()`);
      const bar = (win) => js(win, `(() => { const b = document.querySelector('.optbar'); const buttons = [...b.querySelectorAll('button:not(.mi)')].filter((x) => x.checkVisibility({ visibilityProperty: true })); return { shown: !b.hidden, titles: buttons.map((x) => x.title).join('|'), disabled: buttons.map((x) => x.disabled ? 1 : 0).join(''),
        count: (() => { const s = b.querySelector('.selchip'); return s.checkVisibility({ visibilityProperty: true }) ? s.querySelector('.count').textContent : b.querySelector('.hint').textContent; })(), busy: document.querySelector('.pgrid').classList.contains('busy'), save: !document.getElementById('savebtn').hidden, cells: document.querySelectorAll('.cell:not(.hole):not(.leaving)').length, shape: [...document.querySelectorAll('.cell:not(.hole):not(.leaving)')].map((c) => c.style.getPropertyValue('--r') < 1 ? 'w' : 't').join('') }; })()`);
      const settled = (win) => until('the change to be read back', () => js(win, `(() => { const g = document.querySelector('.pgrid'); return !g.hidden && !g.classList.contains('busy') && document.querySelectorAll('.cell').length > 0 && document.querySelectorAll('.cell canvas').length > 0; })()`));
      const push = (win, name) => js(win, `[...document.querySelectorAll('.optbar button')].find((b) => b.getAttribute('aria-label') === ${JSON.stringify(name)}).click()`);
      const mouse = (win, type, p, modifiers = []) => win.webContents.sendInputEvent({ type, x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? modifiers : ['leftButtonDown', ...modifiers] });
      const edge = async (win, n, side) => { const c = await centre(win, n); return js(win, `(() => { const r = document.querySelector('.cell[data-n="${n}"] .sheet').getBoundingClientRect(); return { x: ${side === 'left'} ? r.left + 10 : r.right - 10, y: ${c.y} }; })()`); };
      // Presses page `from`, pulls to the left or right half of page `n` as the grid has it once the others have made way, and lets go
      // unless asked not to. Resolves when it let go.
      const pull = async (win, from, [side, n], { release = true } = {}) => {
        win.webContents.focus();
        await edge(win, n, side);
        const start = await centre(win, from);
        await over(win, from, start);
        await frames(win);
        await sleep(150);
        mouse(win, 'mouseMove', start);
        await js(win, `window.__pressed = false; window.addEventListener('pointerdown', () => { window.__pressed = true; }, { once: true, capture: true }); 0`);
        mouse(win, 'mouseDown', start);
        await until('the press to arrive', () => js(win, 'window.__pressed'));
        const to = await edge(win, n, side);
        await sleep(150);
        for (let i = 1; i <= 8; i++) { mouse(win, 'mouseMove', { x: start.x + (to.x - start.x) * i / 8, y: start.y + (to.y - start.y) * i / 8 }); await sleep(25); }
        await sleep(350);
        const end = await edge(win, n, side);
        await frames(win);
        await sleep(150);
        mouse(win, 'mouseMove', end);
        await sleep(150);
        if (!release) return null;
        mouse(win, 'mouseUp', end);
        return Date.now();
      };
      const applied = () => calls.filter((c) => c.channel === 'pdfws:apply').length;
      const frame = (win) => js(win, `(() => { const b = document.querySelector('.optbar'); const u = [...b.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Undo').getBoundingClientRect(); return { width: Math.round(b.getBoundingClientRect().width), undo: Math.round(u.left), shown: !b.hidden }; })()`);
      const watching = (win, least) => js(win, `(() => { window.__blank = 0; window.__first = document.querySelector('.cell[data-n="1"]'); cancelAnimationFrame(window.__tick); const tick = () => { if (document.querySelectorAll('.cell canvas').length < ${least}) window.__blank++; window.__tick = requestAnimationFrame(tick); }; tick(); })()`);
      const watched = (win) => js(win, `({ blank: window.__blank, kept: document.querySelector('.cell[data-n="1"]') === window.__first && window.__first.isConnected })`);
      const changed = (win, wanted) => until(`the pages to be ${wanted}`, async () => (await pages(win)) === wanted);

      for (const theme of ['light', 'dark']) {
        nativeTheme.themeSource = theme;
        const file = await makePdf('Grid change.pdf', 12);
        const win = await openAndWait(fresh({ solid: true }), file);
        win.setSize(900, 600);
        await sleep(600);
        await openGrid(win);
        await sheetsDrawn(win, 12);
        let b = await bar(win);
        const empty = await frame(win);
        check(`${theme}: with nothing selected the bar has Add, Split…, a hint and Undo and Redo, which are off`, b.shown && b.titles === 'Add|Split…|Undo (Ctrl+Z)|Redo (Ctrl+Y)' && b.disabled === '0011' && b.count === 'Select pages to turn, delete or extract', JSON.stringify(b));
        const hintLook = await inkContrast(win, '.optbar .hint');
        check(`${theme}: the hint fits its place in the bar and reads at ${hintLook.ratio.toFixed(2)}:1, at least 4.5`, hintLook.text <= hintLook.box && hintLook.ratio >= 4.5, JSON.stringify(hintLook));

        await press(win, 'Right');
        const focus = await js(win, `(() => { const c = document.activeElement; const s = c.querySelector('.sheet'); return { cell: c.classList.contains('cell'), box: getComputedStyle(c).outlineStyle, ring: getComputedStyle(s).outlineStyle, halo: getComputedStyle(s, '::before').border, inset: getComputedStyle(s, '::before').inset, text: getComputedStyle(document.body).color, focusVisible: c.matches(':focus-visible') }; })()`);
        check(`${theme}: a page reached with the keyboard has its selection ring and, outside it, a ring in the text colour, with no box round the sheet and its number`, focus.cell && focus.focusVisible && focus.box === 'none' && focus.ring === 'solid' && focus.halo === `2px solid ${focus.text}` && focus.inset === '-9px', JSON.stringify(focus));
        await clickCell(win, 3);
        await clickCell(win, 5, ['control']);
        b = await bar(win);
        check(`${theme}: with pages selected the hint gives way to a chip naming them, beside turning, extracting and deleting, all on, and undo and redo are still off`, b.titles === 'Add|Split…|Clear the selection|Rotate left|Rotate right|Extract|Delete (Del)|Undo (Ctrl+Z)|Redo (Ctrl+Y)' && b.disabled === '000000011' && b.count === '2 pages', JSON.stringify(b));
        const full = await frame(win);
        check(`${theme}: selecting pages does not change the bar's width or move Undo and Redo (${full.width} px, Undo at ${full.undo} px, as with nothing selected)`, full.width === empty.width && full.undo === empty.undo, JSON.stringify([empty, full]));
        const chipLook = await inkContrast(win, '.optbar .selchip .count');
        check(`${theme}: the count in the chip fits and reads at ${chipLook.ratio.toFixed(2)}:1, at least 4.5`, chipLook.text <= chipLook.box && chipLook.ratio >= 4.5, JSON.stringify(chipLook));
        const before = applied();
        await js(win, `document.querySelector('.cell[data-n="2"]').__kept = true; window.__wiggles = 0; (() => { const original = Element.prototype.animate; Element.prototype.animate = function (keys, options) { if (Array.isArray(keys) && keys.some((k) => String(k.transform ?? '').includes('translateX'))) window.__wiggles++; return original.call(this, keys, options); }; })()`);
        await watching(win, 12);
        await push(win, 'Rotate right');
        const working = await js(win, `({ busy: document.querySelector('.pgrid').classList.contains('busy'), aria: document.querySelector('.pgrid').getAttribute('aria-busy'), dims: getComputedStyle(document.querySelector('.pgrid .cells')).transitionDelay, look: [...document.querySelectorAll('.optbar button:not(.mi)')].map((x) => getComputedStyle(x).opacity + (x.disabled ? 'off' : '')).join(), shown: !document.querySelector('.optbar').hidden })`);
        check(`${theme}: while the engine works the grid is marked busy, also for screen readers, its pages fade if it takes longer than 0.4 s (there was only the cursor), and the bar keeps its look, with only the buttons that have nothing to do dimmed`, working.busy && working.aria === 'true' && working.dims === '0.4s' && working.shown && working.look === '1,1,1,1,1,1,1,0.35off,0.35off', JSON.stringify(working));
        await settled(win);
        await until('the turned pages to be drawn turned', async () => (await bar(win)).shape === 'ttwtwttttttt');
        b = await bar(win);
        let selected = (await grid(win)).selected;
        check(`${theme}: Rotate right turns the two pages, the grid is built again with them still selected, and the file has changes to save`, applied() === before + 1 && (await turns(win)) === '0,0,90,0,90,0,0,0,0,0,0,0' && b.shape === 'ttwtwttttttt' && selected === '3,5' && b.save && b.disabled === '000000001', JSON.stringify([await turns(win), b, selected]));
        await shot(win, `workspace-grid-changed-${theme}.png`);
        let seenNow = await watched(win);
        check(`${theme}: turning the pages did not blank the grid or build it again (no frame with fewer pictures than before, the same cells kept)`, seenNow.blank === 0 && seenNow.kept && (await js(win, `document.querySelector('.cell[data-n="2"]').__kept === true`)), JSON.stringify(seenNow));
        await push(win, 'Rotate left');
        await settled(win);
        await until('the pages to be drawn upright', async () => (await bar(win)).shape === 'tttttttttttt');
        check(`${theme}: Rotate left turns them back, and with the pages as they were opened there is nothing left to save`, (await turns(win)) === '0,0,0,0,0,0,0,0,0,0,0,0' && (await bar(win)).shape === 'tttttttttttt' && !(await bar(win)).save, JSON.stringify(await bar(win)));
        await push(win, 'Undo');
        await settled(win);
        check(`${theme}: Undo brings the turn back, with redo on`, (await turns(win)) === '0,0,90,0,90,0,0,0,0,0,0,0' && (await bar(win)).disabled === '0000');
        await press(win, 'Z', ['control']);
        await settled(win);
        check(`${theme}: Ctrl+Z goes back once more, to the file as it was opened, and there is nothing left to save`, (await turns(win)) === '0,0,0,0,0,0,0,0,0,0,0,0' && !(await bar(win)).save && (await bar(win)).disabled === '0010');
        await press(win, 'Y', ['control']);
        await settled(win);
        check(`${theme}: Ctrl+Y does the turn again`, (await turns(win)) === '0,0,90,0,90,0,0,0,0,0,0,0');
        await press(win, 'Z', ['control']);
        await settled(win);

        await clickCell(win, 3);
        await push(win, 'Rotate right');
        await settled(win);
        await push(win, 'Rotate right');
        await settled(win);
        const undone = calls.filter((c) => c.channel === 'pdfws:undo').length;
        const beforeSpam = await frame(win);
        for (let i = 0; i < 4; i++) await push(win, 'Undo');
        await until('the presses to be worked through', async () => (await turns(win)) === '0,0,0,0,0,0,0,0,0,0,0,0' && (await bar(win)).shape === 'tttttttttttt' && !(await bar(win)).busy);
        await settled(win);
        const afterSpam = await frame(win);
        check(`${theme}: four quick presses on Undo after two turns step back twice and stop at the file as it was opened, the bar staying where it was (${beforeSpam.width} px, Undo at ${beforeSpam.undo} px)`, calls.filter((c) => c.channel === 'pdfws:undo').length === undone + 2 && !(await bar(win)).save && afterSpam.width === beforeSpam.width && afterSpam.undo === beforeSpam.undo && afterSpam.shown, JSON.stringify([beforeSpam, afterSpam, await bar(win)]));

        await clickCell(win, 2);
        await watching(win, 11);
        await press(win, 'Delete');
        await js(win, `new Promise((resolve) => setTimeout(resolve, 0))`);
        const closing = await js(win, `({ leaving: document.querySelectorAll('.cell.leaving').length, left: document.querySelectorAll('.cell:not(.leaving)').length })`);
        await changed(win, '1,3,4,5,6,7,8,9,10,11,12');
        await settled(win);
        b = await bar(win);
        selected = await grid(win);
        check(`${theme}: Delete takes the selected page out, nothing is selected after it and the page that took its place has the focus`, (await pages(win)) === '1,3,4,5,6,7,8,9,10,11,12' && b.cells === 11 && selected.selected === '' && selected.focused === '2' && b.save, JSON.stringify([b, selected]));
        seenNow = await watched(win);
        check(`${theme}: the grid shows the deletion at once, the page fading where it was while the others close up, and never blanks (${JSON.stringify(closing)})`, closing.left === 11 && closing.leaving <= 1 && seenNow.blank === 0, JSON.stringify([closing, seenNow]));
        await push(win, 'Undo');
        await changed(win, '1,2,3,4,5,6,7,8,9,10,11,12');
        check(`${theme}: Undo puts the page back where it was`, (await bar(win)).cells === 12);
        await press(win, 'A', ['control']);
        const asked = applied();
        await press(win, 'Delete');
        await sleep(300);
        const card = await js(win, `({ title: document.querySelector('.card h3')?.textContent ?? '', buttons: [...document.querySelectorAll('.card .row button')].map((x) => x.textContent).join() })`);
        check(`${theme}: deleting every page is refused with a card, and nothing is sent to the engine`, card.title === 'A PDF needs at least one page' && card.buttons === 'OK' && applied() === asked, JSON.stringify(card));
        await js(win, `[...document.querySelectorAll('.card button')].find((x) => x.textContent === 'OK').click()`);
        await sleep(300);
        check(`${theme}: OK closes it and the keys are back in the grid`, (await grid(win)).card === '' && (await grid(win)).focused === '2' && (await grid(win)).selected.split(',').length === 12, JSON.stringify(await grid(win)));

        await clickCell(win, 2);
        const ring = await js(win, `getComputedStyle(document.querySelector('.cell[data-n="2"] .sheet')).outlineColor`);
        await js(win, `window.__wiggles = 0`);
        await watching(win, 12);
        await pull(win, 2, ['left', 5], { release: false });
        const moving = await js(win, `(() => { const h = document.querySelector('.cell.hole'); const g = document.querySelector('.ghost'); const sheet = h?.querySelector('.sheet'); const style = sheet && getComputedStyle(sheet); const other = document.querySelector('.cell[data-n="3"] .sheet').getBoundingClientRect();
          return { hole: !!h, before: h?.nextElementSibling?.dataset.n ?? '', text: sheet?.textContent ?? '', dashed: style?.borderTopStyle ?? '', border: style?.borderTopColor ?? '', fits: !!sheet && Math.abs(sheet.getBoundingClientRect().width - other.width) < 1.5 && Math.abs(sheet.getBoundingClientRect().height - other.height) < 1.5,
            lifted: [...document.querySelectorAll('.cell.lifted')].map((x) => x.dataset.n).join(), hidden: getComputedStyle(document.querySelector('.cell[data-n="2"]')).display, ghost: !!g, drawn: g ? g.querySelectorAll('canvas').length : 0, ghostFits: !!g && Math.abs(g.getBoundingClientRect().width - other.width) < 8,
            cursor: getComputedStyle(document.querySelector('.pgrid')).cursor, shaken: window.__wiggles, line: !!document.querySelector('.slot') }; })()`);
        check(`${theme}: pulling page 2 over the left half of page 5 takes it out of the grid, opens a dashed Drop here space the size of a page before page 5, and a copy of the page follows the pointer`, moving.hole && moving.before === '5' && moving.text === 'Drop here' && moving.dashed === 'dashed' && moving.fits && moving.lifted === '2' && moving.hidden === 'none' && moving.ghost && moving.drawn === 1 && moving.ghostFits && moving.cursor === 'grabbing' && !moving.line, JSON.stringify(moving));
        check(`${theme}: the dashed edge of the space is the selection colour, and the pages that made way shook from side to side (${moving.shaken} shakes)`, moving.border === ring && (moving.shaken > 0) !== (await calm(win)), JSON.stringify([moving.border, ring, moving.shaken]));
        await shot(win, `workspace-grid-moving-${theme}.png`);
        mouse(win, 'mouseUp', await edge(win, 5, 'left'));
        await changed(win, '1,3,4,2,5,6,7,8,9,10,11,12');
        await settled(win);
        selected = await grid(win);
        seenNow = await watched(win);
        check(`${theme}: letting go moves the page in front of page 5, it stays selected where it landed, and the grid was never blank or built again`, selected.selected === '4' && selected.focused === '4' && selected.cells === 12 && seenNow.blank === 0 && seenNow.kept && (await js(win, `!document.querySelector('.cell.hole') && !document.querySelector('.ghost')`)), JSON.stringify([selected, seenNow]));

        const mark = applied();
        await pull(win, 4, ['left', 5]);
        await sleep(400);
        check(`${theme}: dropping a page where it already is changes nothing`, applied() === mark && (await pages(win)) === '1,3,4,2,5,6,7,8,9,10,11,12');
        await clickCell(win, 1);
        // Shift and an arrow, not a second click: just after a drop a press can still land on the page that stood there before.
        await press(win, 'Right', ['shift']);
        await pull(win, 1, ['right', 12]);
        await changed(win, '4,2,5,6,7,8,9,10,11,12,1,3');
        await settled(win);
        check(`${theme}: two selected pages move together, in their order, to the end when dropped on the right half of the last page`, (await grid(win)).selected === '11,12', JSON.stringify(await grid(win)));

        await clickCell(win, 3);
        const cancelled = applied();
        await pull(win, 3, ['left', 8], { release: false });
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
        mouse(win, 'mouseUp', await edge(win, 8, 'left'));
        await sleep(500);
        const open = await grid(win);
        check(`${theme}: Esc in the middle of a pull puts the page down where it was, and the grid stays open`, applied() === cancelled && open.shown && (await pages(win)) === '4,2,5,6,7,8,9,10,11,12,1,3' && (await js(win, `document.querySelectorAll('.cell.lifted').length + (document.querySelector('.cell.hole') ? 10 : 0) + (document.querySelector('.ghost') ? 100 : 0)`)) === 0, JSON.stringify(open));
        await clickCell(win, 11);
        await press(win, 'Right', ['shift']);
        await pull(win, 11, ['left', 1]);
        await changed(win, '1,3,4,2,5,6,7,8,9,10,11,12');
        await settled(win);
        check(`${theme}: the two pages moved back to the front still leave the second page out of its place, so there is something to save`, (await bar(win)).save, JSON.stringify(await bar(win)));
        await pull(win, 4, ['left', 2]);
        await changed(win, '1,2,3,4,5,6,7,8,9,10,11,12');
        await settled(win);
        check(`${theme}: moving the page back where it was leaves the pages as they were opened, and the Save button goes`, !(await bar(win)).save && (await bar(win)).disabled === '000000001', JSON.stringify(await bar(win)));
        await clickCell(win, 3);
        await press(win, 'Right', ['control', 'shift']);
        await changed(win, '1,2,4,3,5,6,7,8,9,10,11,12');
        await settled(win);
        let keyed = await grid(win);
        check(`${theme}: Ctrl+Shift+Right moves the selected page one place on, and it keeps the selection and the focus (pages could only be moved with the pointer)`, keyed.selected === '4' && keyed.focused === '4', JSON.stringify(keyed));
        await press(win, 'Home', ['control', 'shift']);
        await changed(win, '3,1,2,4,5,6,7,8,9,10,11,12');
        await settled(win);
        keyed = await grid(win);
        check(`${theme}: Ctrl+Shift+Home moves it to the front`, keyed.selected === '1' && keyed.focused === '1', JSON.stringify(keyed));
        const still = applied();
        await press(win, 'Left', ['control', 'shift']);
        await sleep(400);
        check(`${theme}: Ctrl+Shift+Left on the first page changes nothing`, applied() === still && (await pages(win)) === '3,1,2,4,5,6,7,8,9,10,11,12');
        win.destroy();
        await sleep(500);
        forgetSize();
      }
      nativeTheme.themeSource = 'light';

      console.log('the grid: a change that fails, and a file that was changed by another program');
      {
        const file = await makePdf('Grid fails.pdf', 12);
        const win = await openAndWait(fresh({ runPdfTool: async () => { throw new Error('This PDF has a problem'); } }), file);
        await openGrid(win);
        await sheetsDrawn(win, 12);
        await clickCell(win, 4);
        notices.length = 0;
        await push(win, 'Rotate left');
        await until('the notice', async () => notices.length > 0, 5000);
        await sleep(300);
        const b = await bar(win);
        check('a change the engine cannot make says so in the corner and leaves the grid as it was, with the page still selected and the bar on again', notices.at(-1)?.title === "Can't make this change" && notices.at(-1).detail === 'This PDF has a problem' && !b.busy && b.disabled === '000000011' && (await grid(win)).selected === '4' && !b.save, JSON.stringify([notices, b]));
        notices.length = 0;
        await closeAndWait(win);
      }

      console.log('the grid: inserting and extracting pages');
      {
        const picture = (name, colour) => {
          const buffer = Buffer.alloc(80 * 40 * 4);
          for (let i = 0; i < 80 * 40; i++) buffer.set([...colour, 255], i * 4);
          const file = path.join(root, name);
          fs.writeFileSync(file, nativeImage.createFromBitmap(buffer, { width: 80, height: 40 }).toPNG());
          return file;
        };
        const secret = `Pw-${crypto.randomBytes(6).toString('hex')}`;
        const protectedFile = path.join(root, 'Grid protected.pdf');
        fs.writeFileSync(protectedFile, encryptedPdf(secret));
        const notAPdf = path.join(root, 'Grid notes.zip');
        fs.writeFileSync(notAPdf, 'not a pdf');
        const first = picture('Grid picture one.png', [200, 40, 40]);
        const second = picture('Grid picture two.png', [40, 40, 200]);
        const order = (win) => reading(win, `(async () => { const d = workspaceViewer.viewer.pdfDocument; if (!d) return ''; const out = []; for (let i = 1; i <= d.numPages; i++) { const m = (await (await d.getPage(i)).getTextContent()).items.map((x) => x.str).join('').match(/page (\\d+) of (\\d+)/); out.push(m ? m[1] + (m[2] === '6' ? '' : 's') : '-'); } return out.join(','); })()`);
        const tagged = (win) => js(win, `[...document.querySelectorAll('.cell.added')].map((c) => c.dataset.n).join()`);
        const tagLook = (win, n) => js(win, `(() => { const channel = (c) => { const v = Number(c) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
          const lum = (css) => { const [r, g, b] = css.match(/[\\d.]+/g).slice(0, 3).map((x) => Number(x) * (css.startsWith('color(') ? 255 : 1)); return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
          const cell = document.querySelector('.cell[data-n="${n}"]'); const sheet = cell.querySelector('.sheet'); const tag = getComputedStyle(sheet, '::after');
          const a = lum(tag.color); const b = lum(tag.backgroundColor); const sheetBox = sheet.getBoundingClientRect();
          return { text: tag.content, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), label: cell.getAttribute('aria-label'), width: parseFloat(tag.width), fits: parseFloat(tag.width) + 14 < sheetBox.width }; })()`);
        const arrives = (win, wanted) => until(`the pages to be ${wanted}`, async () => (await order(win)) === wanted);
        const menu = (win) => js(win, `(() => { const m = document.querySelector('.addgroup .menu'); const b = document.querySelector('.addgroup .opt'); const r = m.getBoundingClientRect(); return { open: !m.hidden, expanded: b.getAttribute('aria-expanded'), items: [...m.querySelectorAll('.mi')].map((x) => x.textContent).join('|'), focused: document.activeElement?.textContent ?? '',
          inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, wide: r.width }; })()`);
        const choose = (win, label) => js(win, `[...document.querySelectorAll('.addgroup .mi')].find((x) => x.textContent === ${JSON.stringify(label)}).click()`);
        const addMenu = (win) => js(win, `document.querySelector('.addgroup .opt').click()`);
        const addFiles = async (win) => { await addMenu(win); await choose(win, 'Files…'); await until('the Add files card', () => js(win, `document.querySelector('.veil h3')?.textContent === 'Add files'`)); };
        const CHOOSE = 'Drop PDFs, pictures or documents, or choose files';
        const inCard = (win, label) => js(win, `[...document.querySelectorAll('.veil .btn, .veil .addfiles')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
        const listed = (win) => js(win, `[...document.querySelectorAll('.veil .cfile .cname')].map((n) => n.title).join('|')`);
        const extractButton = (win) => js(win, `[...document.querySelectorAll('.optbar button')].find((x) => x.getAttribute('aria-label') === 'Extract').click()`);
        const submit = (win, text) => js(win, `(() => { const f = document.querySelector('.veil input'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input')); f.closest('.card').querySelector('.primary').click(); })()`);
        const askedFor = (win) => until('the password card', () => js(win, `!!document.querySelector('.veil input') && !document.querySelector('.veil input').disabled`));
        const picked = [];
        const realOpen = dialog.showOpenDialog;
        const realSave = dialog.showSaveDialog;
        const answer = (...files) => { dialog.showOpenDialog = async (_win, options) => { picked.push(options); return files.length ? { canceled: false, filePaths: files } : { canceled: true, filePaths: [] }; }; };
        let delay = 0;
        const slowTool = async (...args) => { await sleep(delay); return runPdfTool(...args); };
        const tapOn = async (win, selector) => {
          const p = await js(win, `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
          mouse(win, 'mouseMove', p);
          mouse(win, 'mouseDown', p);
          mouse(win, 'mouseUp', p);
          await sleep(300);
        };
        const ring = (win) => js(win, `document.activeElement.matches(':focus-visible')`);

        for (const theme of ['light', 'dark']) {
          nativeTheme.themeSource = theme;
          const doc = await makePdf(`Grid insert ${theme}.pdf`, 6);
          const source = await makePdf(`Grid source ${theme}.pdf`, 2);
          const win = await openAndWait(fresh({ solid: true, runPdfTool: slowTool }), doc);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win);
          await sheetsDrawn(win, 6);

          const looks = await js(win, `(() => { const o = document.querySelector('.addgroup .opt'); const s = [...document.querySelectorAll('.optbar .opt')].find((x) => x.title === 'Split…'); return { add: o.textContent, addColour: getComputedStyle(o).color, split: s.textContent, splitColour: getComputedStyle(s).color, text: getComputedStyle(document.body).color, icons: o.querySelectorAll('svg').length + '+' + s.querySelectorAll('svg').length, height: o.getBoundingClientRect().height, haspopup: o.getAttribute('aria-haspopup') }; })()`);
          check(`${theme}: Add and Split… carry an icon and their words, Add with a small arrow for its menu, in the full text colour, 30 px high`, looks.add === 'Add' && looks.split === 'Split…' && looks.addColour === looks.text && looks.splitColour === looks.text && looks.icons === '2+1' && looks.height === 30 && looks.haspopup === 'menu', JSON.stringify(looks));

          await clickCell(win, 1);
          await press(win, 'Right');
          await tapOn(win, '.addgroup .opt');
          let m = await menu(win);
          check(`${theme}: Add opens a menu with Files… and Blank page inside the window, the first item focused`, m.open && m.expanded === 'true' && m.items === 'Files…|Blank page' && m.focused === 'Files…' && m.inside, JSON.stringify(m));
          check(`${theme}: opened with the mouse after the keyboard moved through the grid, the menu shows no focus ring (it took on the grid's)`, !(await ring(win)));
          await shot(win, `workspace-grid-insert-menu-${theme}.png`);
          await press(win, 'Down');
          check(`${theme}: the arrow keys move through the items, and the ring shows once the keyboard is used`, (await menu(win)).focused === 'Blank page' && (await ring(win)));
          await press(win, 'Escape');
          check(`${theme}: Esc gives the focus back to Add`, await js(win, `document.activeElement === document.querySelector('.addgroup .opt')`));
          await press(win, 'Space');
          check(`${theme}: opened from the keyboard, the menu shows the ring on its first item`, (await menu(win)).focused === 'Files…' && (await ring(win)));
          answer();
          await press(win, 'Space');
          await until('the Add files card', () => js(win, `document.querySelector('.veil h3')?.textContent === 'Add files'`));
          check(`${theme}: Files… chosen from the keyboard opens the card with the ring on its first button`, (await js(win, `document.activeElement.textContent`)) === CHOOSE && (await ring(win)));
          await press(win, 'Escape');
          await until('the card to close', () => js(win, `!document.querySelector('.veil')`));
          await tapOn(win, '.addgroup .opt');
          await tapOn(win, '.addgroup .mi');
          await until('the Add files card', () => js(win, `document.querySelector('.veil h3')?.textContent === 'Add files'`));
          check(`${theme}: Files… chosen with the mouse opens the card with its first button focused but no ring`, (await js(win, `document.activeElement.textContent`)) === CHOOSE && !(await ring(win)));
          await press(win, 'Escape');
          await until('the card to close', () => js(win, `!document.querySelector('.veil')`));
          await tapOn(win, '.addgroup .opt');
          await press(win, 'Escape');
          m = await menu(win);
          check(`${theme}: Esc closes the menu and the grid stays open`, !m.open && m.expanded === 'false' && (await grid(win)).shown, JSON.stringify(m));
          await addMenu(win);
          mouse(win, 'mouseDown', { x: 450, y: 300 });
          mouse(win, 'mouseUp', { x: 450, y: 300 });
          await sleep(200);
          check(`${theme}: a click outside the menu closes it`, !(await menu(win)).open);

          await clickCell(win, 2);
          let mark = applied();
          await addMenu(win);
          await choose(win, 'Blank page');
          await arrives(win, '1,2,-,3,4,5,6');
          await settled(win);
          let g = await grid(win);
          let last = calls.filter((c) => c.channel === 'pdfws:apply').at(-1);
          check(`${theme}: Blank page puts a page after the selected one, selects it, closes the menu, and the file has changes to save`, applied() === mark + 1 && JSON.stringify(last.args[1]) === '[{"op":"pages.blank","before":3}]' && g.selected === '3' && g.cells === 7 && (await bar(win)).save && !(await menu(win)).open, JSON.stringify([g, last.args]));
          check(`${theme}: the blank page wears the Added tag, and no other page does`, (await tagged(win)) === '3' && (await js(win, `document.querySelector('.cell[data-n="3"]').getAttribute('aria-label')`)) === 'Page 3, added', await tagged(win));
          await push(win, 'Undo');
          await arrives(win, '1,2,3,4,5,6');
          await settled(win);
          check(`${theme}: Undo takes it away again, and the pages are as they were opened`, !(await bar(win)).save && (await bar(win)).cells === 6);
          check(`${theme}: with the page gone no page wears the tag`, (await tagged(win)) === '');

          answer(source);
          mark = applied();
          await addFiles(win);
          check(`${theme}: Files… opens the Add files card with the document listed and Add to document off`, (await listed(win)) === path.basename(doc) && (await js(win, `document.querySelector('.veil .primary').disabled`)), await listed(win));
          await inCard(win, CHOOSE);
          await until('the file in the list', async () => (await listed(win)).includes(path.basename(source)));
          check(`${theme}: choosing files asks once for PDFs, pictures and documents, several at a time, and lists them after the document`, picked.at(-1).title === 'Add files' && picked.at(-1).properties.includes('multiSelections') && ['pdf', 'png', 'docx'].every((e) => picked.at(-1).filters[0].extensions.includes(e)) && (await listed(win)) === `${path.basename(doc)}|${path.basename(source)}`, JSON.stringify([picked.at(-1), await listed(win)]));
          await inCard(win, 'Add to document');
          await arrives(win, '1,2,3,4,5,6,1s,2s');
          await settled(win);
          g = await grid(win);
          last = calls.filter((c) => c.channel === 'pdfws:apply').at(-1);
          check(`${theme}: Add to document puts the pages of a file listed after the document at its end in one change, selects them, closes the card, and sends the engine no path`, applied() === mark + 1 && JSON.stringify(last.args[1].map((o) => [o.op, o.before, o.sources.length])) === '[["pages.insert",7,1]]' && !JSON.stringify(last.args).includes(source) && g.selected === '7,8' && g.cells === 8 && (await bar(win)).save && (await js(win, `!document.querySelector('.veil')`)), JSON.stringify([g, last.args]));
          await shot(win, `workspace-grid-inserted-${theme}.png`);
          const tag = await tagLook(win, 7);
          check(`${theme}: the pages added from a PDF wear an Added tag and the pages before them do not; the tag reads at 4.5:1 or better and fits the page (${tag.ratio.toFixed(1)}:1)`, (await tagged(win)) === '7,8' && tag.text === '"Added"' && tag.ratio >= 4.5 && tag.fits && tag.label === 'Page 7, added' && (await js(win, `document.querySelector('.cell[data-n="6"]').getAttribute('aria-label')`)) === 'Page 6', JSON.stringify([await tagged(win), tag]));

          answer(first, second);
          mark = applied();
          await addFiles(win);
          await inCard(win, CHOOSE);
          await until('the pictures in the list', async () => (await listed(win)).split('|').length === 3);
          await js(win, `document.querySelector('.veil .cfile.me .grip').focus()`);
          await press(win, 'Down', ['alt']);
          const moved = await js(win, `({ names: [...document.querySelectorAll('.veil .cfile .cname')].map((n) => n.title).join('|'), focused: document.activeElement === document.querySelector('.veil .cfile.me .grip') })`);
          check(`${theme}: Alt+Down moves the document below the first picture and keeps the focus on its handle`, moved.names === [first, doc, second].map((f) => path.basename(f)).join('|') && moved.focused, JSON.stringify(moved));
          await inCard(win, 'Add to document');
          await arrives(win, '-,1,2,3,4,5,6,1s,2s,-');
          await settled(win);
          last = calls.filter((c) => c.channel === 'pdfws:apply').at(-1);
          check(`${theme}: a file above the document goes in front of page 1 and one below it at the end, both in one change`, applied() === mark + 1 && JSON.stringify(last.args[1].map((o) => [o.before, o.sources.length])) === '[[9,1],[1,1]]' && (await grid(win)).cells === 10, JSON.stringify(last.args));
          check(`${theme}: pictures added wear the tag too, beside the pages from the PDF`, (await tagged(win)) === '1,8,9,10', await tagged(win));
          await push(win, 'Undo');
          await arrives(win, '1,2,3,4,5,6,1s,2s');
          await settled(win);
          check(`${theme}: one Undo takes both pictures away`, (await grid(win)).cells === 8 && (await tagged(win)) === '7,8', await tagged(win));
          await push(win, 'Redo');
          await arrives(win, '-,1,2,3,4,5,6,1s,2s,-');
          await settled(win);

          mark = applied();
          answer();
          await addFiles(win);
          await inCard(win, CHOOSE);
          await sleep(400);
          check(`${theme}: closing the file dialog with nothing chosen leaves only the document in the card, and Add to document off`, (await listed(win)) === path.basename(doc) && (await js(win, `document.querySelector('.veil .primary').disabled`)));
          notices.length = 0;
          answer(notAPdf);
          await inCard(win, CHOOSE);
          await until('the notice', async () => notices.length > 0, 5000);
          check(`${theme}: a file that is not a PDF, a picture or a document says so in the corner and is not listed`, notices.at(-1).title === "Can't add these files" && notices.at(-1).detail === 'Only PDFs, pictures and documents can be added.' && (await listed(win)) === path.basename(doc), JSON.stringify(notices));
          notices.length = 0;
          await inCard(win, 'Cancel');
          await sleep(300);
          check(`${theme}: Cancel closes the card and changes nothing`, (await js(win, `!document.querySelector('.veil')`)) && applied() === mark && (await order(win)) === '-,1,2,3,4,5,6,1s,2s,-');

          answer(protectedFile);
          await addFiles(win);
          await inCard(win, CHOOSE);
          await askedFor(win);
          const ask = await js(win, `(() => { const top = document.querySelector('.veil input').closest('.card'); const under = [...document.querySelectorAll('.veil .card')].find((c) => c !== top); return { title: top.querySelector('h3').textContent, type: top.querySelector('input').type, buttons: [...top.querySelectorAll('.btn')].map((b) => b.textContent).join(), under: under?.querySelector('h3').textContent, inert: !!under?.closest('[inert]') }; })()`);
          check(`${theme}: a protected PDF asks for its password in the usual card, over the Add files card, which cannot be used meanwhile, and nothing is sent yet`, ask.title === 'Password protected' && ask.type === 'password' && ask.buttons === 'Cancel,Open' && ask.under === 'Add files' && ask.inert && applied() === mark, JSON.stringify(ask));
          const named = await js(win, `(() => { const n = document.querySelector('.veil .fname'); return { text: n.textContent, shown: !n.hidden, title: n.title, colour: getComputedStyle(n).color, body: getComputedStyle(document.body).color }; })()`);
          check(`${theme}: the card says which file it is asking about, in the full text colour, under the title`, named.shown && named.text === 'Grid protected.pdf' && named.title === 'Grid protected.pdf' && named.colour === named.body, JSON.stringify(named));
          await sleep(450);
          await shot(win, `workspace-grid-insert-password-${theme}.png`);
          await submit(win, 'not the password');
          await until('the second ask', () => js(win, `!!document.querySelector('.veil .emsg.on') && !document.querySelector('.veil input').disabled`));
          check(`${theme}: a wrong password is answered in the same card`, (await js(win, `document.querySelector('.veil .emsg p').textContent`)) === 'Wrong Password' && applied() === mark);
          await submit(win, secret);
          await until('the protected file in the list', async () => (await listed(win)).endsWith('Grid protected.pdf'));
          check(`${theme}: the right password closes its card and lists the file in the Add files card`, (await js(win, `document.querySelectorAll('.veil').length === 1 && !document.querySelector('.veil input')`)) && applied() === mark);
          await inCard(win, 'Add to document');
          await arrives(win, '-,1,2,3,4,5,6,1s,2s,-,-');
          await settled(win);
          check(`${theme}: Add to document puts its page in at the end`, (await grid(win)).cells === 11 && applied() === mark + 1, JSON.stringify(await grid(win)));
          check(`${theme}: and that page wears the tag`, (await tagged(win)) === '1,8,9,10,11', await tagged(win));

          answer(protectedFile);
          await addFiles(win);
          await inCard(win, CHOOSE);
          await askedFor(win);
          await js(win, `[...document.querySelector('.veil input').closest('.card').querySelectorAll('.btn')].find((b) => !b.classList.contains('primary')).click()`);
          await sleep(500);
          check(`${theme}: Cancel on the password card leaves the file out of the list`, (await listed(win)) === path.basename(doc) && (await js(win, `document.querySelectorAll('.veil').length`)) === 1);
          await inCard(win, 'Cancel');
          await sleep(300);
          check(`${theme}: and nothing is added`, (await js(win, `!document.querySelector('.veil')`)) && applied() === mark + 1 && (await grid(win)).cells === 11);

          await clickCell(win, 2);
          await clickCell(win, 3, ['control']);
          const saved = path.join(root, `Grid extracted ${theme}.pdf`);
          const asked = [];
          dialog.showSaveDialog = async (_win, options) => { asked.push(options); return { canceled: false, filePath: saved }; };
          notices.length = 0;
          const before = applied();
          await extractButton(win);
          await until('the extracted file', async () => fs.existsSync(saved) && notices.length > 0, 20000);
          const extracted = await PDFDocument.load(fs.readFileSync(saved));
          g = await grid(win);
          check(`${theme}: Extract asks where to save, writes the two pages as a new file, says so in the corner, and leaves the document and its selection alone`, asked[0].title === 'Extract pages' && /\(pages 2-3\)\.pdf$/.test(asked[0].defaultPath) && extracted.getPageCount() === 2 && notices.at(-1).title === 'Pages extracted' && notices.at(-1).detail === path.basename(saved) && applied() === before && g.selected === '2,3' && g.cells === 11 && !(await bar(win)).busy, JSON.stringify([asked[0], notices, g]));
          notices.length = 0;
          fs.rmSync(saved);
          dialog.showSaveDialog = async () => ({ canceled: true });
          await extractButton(win);
          await sleep(500);
          check(`${theme}: closing the save dialog writes nothing and says nothing`, !fs.existsSync(saved) && notices.length === 0 && !(await bar(win)).busy);
          dialog.showSaveDialog = realSave;

          const drops = win.webContents.debugger;
          if (!drops.isAttached()) drops.attach('1.3');
          const dropOn = async (n, side, files) => {
            const c = await centre(win, n);
            const width = await js(win, `document.querySelector('.cell[data-n="${n}"] .sheet').getBoundingClientRect().width`);
            const x = Math.round(c.x + (side === 'right' ? width / 4 : -width / 4));
            const data = { items: [], files, dragOperationsMask: 1 };
            for (const type of ['dragEnter', 'dragOver', 'drop']) await drops.sendCommand('Input.dispatchDragEvent', { type, x, y: c.y, data });
            await sleep(900);
          };
          const tabs = () => js(win, `document.querySelectorAll('#tabs .tab').length`);
          const tabsBefore = await tabs();
          await dropOn(1, 'left', [first]);
          await arrives(win, '-,-,1,2,3,4,5,6,1s,2s,-,-');
          await settled(win);
          g = await grid(win);
          check(`${theme}: a picture dropped on the left half of page 1 goes in front of it, is selected, and no new tab opens`, g.selected === '1' && g.cells === 12 && (await tabs()) === tabsBefore, JSON.stringify([g, await tabs()]));
          check(`${theme}: the tags follow the pages when more go in before them`, (await tagged(win)) === '1,2,9,10,11,12', await tagged(win));
          delay = 1500;
          await dropOn(12, 'right', [source]);
          const spinning = await js(win, `(() => { const b = document.querySelector('.addgroup .opt'); const s = getComputedStyle(b, '::before'); return { adding: b.classList.contains('adding'), turning: s.animationName, size: s.width, plus: getComputedStyle(b.querySelector('.i')).display, word: b.textContent }; })()`);
          check(`${theme}: while a dropped file is added, the plus of Add turns into a spinner and the word stays`, spinning.adding && spinning.turning === 'rot' && spinning.size === '12px' && spinning.plus === 'none' && spinning.word === 'Add', JSON.stringify(spinning));
          delay = 0;
          await arrives(win, '-,-,1,2,3,4,5,6,1s,2s,-,-,1s,2s');
          check(`${theme}: and turns back into the plus once the pages are in`, await js(win, `!document.querySelector('.addgroup .opt').classList.contains('adding') && getComputedStyle(document.querySelector('.addgroup .opt .i')).display !== 'none'`));
          await settled(win);
          check(`${theme}: a PDF dropped on the right half of the last page goes after it`, (await grid(win)).selected === '13,14' && (await grid(win)).cells === 14, JSON.stringify(await grid(win)));
          check(`${theme}: and the pages dropped at the end are tagged`, (await tagged(win)) === '1,2,9,10,11,12,13,14', await tagged(win));
          await shot(win, `workspace-grid-dropped-${theme}.png`);
          await dropOn(3, 'right', [notAPdf]);
          await sleep(500);
          check(`${theme}: a file dropped on the grid that is not a PDF, a picture or a document changes nothing, and Add does not keep spinning`, (await grid(win)).cells === 14 && (await tabs()) === tabsBefore && (await js(win, `!document.querySelector('.addgroup .opt').classList.contains('adding')`)));
          notices.length = 0;
          drops.detach();
          await js(win, `document.querySelector('.cell').focus()`);
          await press(win, 's', ['control']);
          await until('the question', () => js(win, `document.querySelector('.veil h3')?.textContent === 'Replace the original?'`));
          await js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Replace').click()`);
          await until('the save', async () => !(await bar(win)).save);
          await sleep(300);
          check(`${theme}: Replace saves the file with its new pages, and the Added tags go, the grid staying as it is`, (await tagged(win)) === '' && (await grid(win)).cells === 14 && (await grid(win)).shown && (await PDFDocument.load(fs.readFileSync(doc), { ignoreEncryption: true, updateMetadata: false })).getPageCount() === 14, JSON.stringify([await tagged(win), (await grid(win)).cells]));
          await clickCell(win, 3);
          await addMenu(win);
          await choose(win, 'Blank page');
          await until('the blank page', async () => (await grid(win)).cells === 15);
          await settled(win);
          check(`${theme}: a page put in after the save is the only one tagged`, (await tagged(win)) === '4', await tagged(win));
          await push(win, 'Undo');
          await settled(win);
          check(`${theme}: undoing it goes back to the file as saved, with no tag and nothing to save`, (await tagged(win)) === '' && !(await bar(win)).save && (await grid(win)).cells === 14);
          dialog.showOpenDialog = realOpen;
          win.destroy();
          await sleep(500);
          forgetSize();
        }
        nativeTheme.themeSource = 'light';
      }

      console.log('the grid: splitting and adding files');
      {
        const sized = async (name, pages, [width, height]) => {
          const made = await PDFDocument.create();
          for (let n = 0; n < pages; n++) made.addPage([width, height]);
          const file = path.join(root, name);
          fs.writeFileSync(file, await made.save({ useObjectStreams: false }));
          return file;
        };
        const counted = async (file) => (await PDFDocument.load(fs.readFileSync(file))).getPageCount();
        const pushed = (win, title) => js(win, `[...document.querySelectorAll('.optbar .opt')].find((x) => x.title === ${JSON.stringify(title)}).click()`);
        const veil = (win) => js(win, `(() => { const c = document.querySelector('.veil .card'); if (!c) return null; const go = c.querySelector('.btn.primary'); const field = c.querySelector('input.fld');
          return { title: c.querySelector('h3').textContent, files: [...c.querySelectorAll('.cfile:not(.loading)')].map((f) => f.querySelector('.cname').title + (f.classList.contains('me') ? '*' : '')).join('|'),
            radios: [...c.querySelectorAll('[role="radio"]')].map((r) => r.textContent + '=' + r.getAttribute('aria-checked')).join('|'), field: field ? [field.hidden, field.placeholder, field.value, field.getAttribute('aria-invalid')].join('|') : '',
            go: go.textContent, goOff: go.disabled, note: c.querySelector('.note')?.textContent ?? '', error: c.querySelector('.cnote.bad')?.textContent ?? '', line: c.querySelector('.cnote')?.textContent ?? '', addOff: c.querySelector('.addfiles')?.disabled ?? null, focusedField: document.activeElement === field,
            height: Math.round(c.getBoundingClientRect().height), described: field ? document.getElementById(field.getAttribute('aria-describedby'))?.textContent ?? '' : '', mark: [...c.querySelectorAll('.cfile')].findIndex((f) => f.classList.contains('me')),
            wide: c.scrollWidth <= c.clientWidth, inside: c.getBoundingClientRect().left >= 0 && c.getBoundingClientRect().right <= innerWidth && c.getBoundingClientRect().bottom <= innerHeight }; })()`);
        const gone = (win) => until('the card to close', () => js(win, `!document.querySelector('.veil')`));
        const typed = (win, text) => js(win, `(() => { const f = document.querySelector('.veil input.fld'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input')); })()`);
        const radio = (win, label) => js(win, `[...document.querySelectorAll('.veil [role="radio"]')].find((r) => r.textContent === ${JSON.stringify(label)}).click()`);
        const cardButton = (win, label) => js(win, `[...document.querySelectorAll('.veil .btn, .veil .addfiles')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
        const removeRow = (win, name) => js(win, `[...document.querySelectorAll('.veil .cfile')].find((f) => f.querySelector('.cname').title === ${JSON.stringify(name)}).querySelector('.cremove').click()`);
        const addFiles = async (win) => { await js(win, `document.querySelector('.addgroup .opt').click()`); await js(win, `[...document.querySelectorAll('.addgroup .mi')].find((x) => x.textContent === 'Files…').click()`); await until('the Add files card', () => js(win, `document.querySelector('.veil h3')?.textContent === 'Add files'`)); };
        const CHOOSE = 'Drop PDFs, pictures or documents, or choose files';
        const strip = async (win) => { await sleep(250); return js(win, `(() => { const s = document.querySelector('.veil .sstrip'); const b = s.getBoundingClientRect(); const parts = [...s.children].map((p) => { const r = p.getBoundingClientRect(); return { text: p.textContent, left: (r.left - b.left) / b.width, width: r.width / b.width, px: r.width, top: Math.round(r.top - b.top), bottom: Math.round(b.bottom - r.bottom), colour: getComputedStyle(p).backgroundColor, ink: getComputedStyle(p).color }; });
          const look = getComputedStyle(s); return { label: s.getAttribute('aria-label') ?? '', role: s.getAttribute('role'), parts, height: Math.round(b.height), shown: s.checkVisibility(), bare: look.backgroundColor === 'rgba(0, 0, 0, 0)' && look.boxShadow === 'none' && look.borderTopStyle === 'none' }; })()`); };
        // Each part stands where its pages are in the document and is as wide as their share of it, within 1 % of the strip, in one row.
        const spans = (s, total, ...expected) => s.parts.length === expected.length && s.parts.every((p) => p.top === 0 && p.bottom === 0) && expected.every(([from, to], i) => Math.abs(s.parts[i].left - (from - 1) / total) < 0.01 && Math.abs(s.parts[i].width - (to - from + 1) / total) < 0.01);
        const lum = (css) => css.match(/[\d.]+/g).slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, n) => sum + v * [0.2126, 0.7152, 0.0722][n], 0);
        const legible = (s) => s.parts.every((p) => { const [a, b] = [lum(p.colour), lum(p.ink)]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5; });
        const realOpen = dialog.showOpenDialog;
        const realSave = dialog.showSaveDialog;
        const secret = `Pw-${crypto.randomBytes(6).toString('hex')}`;
        const protectedFile = path.join(root, 'Grid join protected.pdf');
        fs.writeFileSync(protectedFile, encryptedPdf(secret));

        const split = await makePdf('Grid split.pdf', 12);
        const outlined = await makeOutlinePdf('Grid split outline.pdf');
        const partsOf = (name) => fs.readdirSync(root).filter((f) => f.startsWith(`${name} (`) && f.endsWith('.pdf')).sort();

        for (const theme of ['light', 'dark']) {
          nativeTheme.themeSource = theme;
          const win = await openAndWait(fresh({ solid: true }), split);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win);
          await sheetsDrawn(win, 6);
          const buttons = await js(win, `[...document.querySelectorAll('.optbar .opt')].filter((x) => x.title === 'Split…').map((x) => ({ text: x.textContent, icons: x.querySelectorAll('svg').length, off: x.disabled, height: x.getBoundingClientRect().height, colour: getComputedStyle(x).color === getComputedStyle(document.body).color }))`);
          check(`${theme}: Split… carries an icon and its word, and is on with nothing selected`, JSON.stringify(buttons) === JSON.stringify([{ text: 'Split…', icons: 1, off: false, height: 30, colour: true }]), JSON.stringify(buttons));
          check(`${theme}: the bar fits a 900 px window`, await js(win, `(() => { const b = document.querySelector('.optbar').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; })()`));

          await pushed(win, 'Split…');
          await sleep(400);
          let c = await veil(win);
          check(`${theme}: Split opens a card with By ranges, Every N pages and At bookmarks, By ranges on, the field focused with its hint, and Split off until something is typed`, c.title === 'Split' && c.radios === 'By ranges=true|Every N pages=false|At bookmarks=false' && c.field === 'false|1-3, 4-9, 10-||' && c.focusedField && c.goOff && c.go === 'Split' && c.note === 'The files are saved in the same folder' && c.wide && c.inside, JSON.stringify(c));
          check(`${theme}: under the field a line that stays while typing says what to type, and the field is described by it (the placeholder was the only hint)`, c.line === 'One file for each range, separated by commas' && c.described === c.line, JSON.stringify(c));
          let s = await strip(win);
          check(`${theme}: under the field an empty row is kept for the strip, read out as a picture, with nothing drawn in it (it looked like a second field)`, s.shown && s.role === 'img' && s.parts.length === 0 && s.height === 22 && s.bare, JSON.stringify(s));
          const heights = [c.height];
          await shot(win, `workspace-split-${theme}.png`);
          await typed(win, 'x');
          await press(win, 'Return');
          await sleep(500);
          c = await veil(win);
          heights.push(c.height);
          check(`${theme}: a range that is not page numbers is answered in the card, which stays, with the field marked and selected`, c.error === 'Use page numbers such as 1-3, 7' && c.field.endsWith('|x|true') && c.focusedField && !c.goOff, JSON.stringify(c));
          await shot(win, `workspace-split-error-${theme}.png`);
          await typed(win, '1-3, 13-20');
          await press(win, 'Return');
          await sleep(500);
          c = await veil(win);
          check(`${theme}: ranges that run past the end are answered with the number of pages (they were told to use page numbers)`, c.error === 'This document has 12 pages' && c.field.endsWith('|true'), JSON.stringify(c));
          s = await strip(win);
          check(`${theme}: ranges the document cannot give draw nothing in the strip`, s.parts.length === 0, JSON.stringify(s));
          await typed(win, '1-3, 4-9, 10-');
          await sleep(80);
          const coming = await js(win, `[...document.querySelectorAll('.veil .spart')].map((p) => p.getAnimations().length).join()`);
          s = await strip(win);
          check(`${theme}: the boxes fade in as the ranges are typed`, coming.split(',').some((n) => Number(n) > 0) !== (await calm(win)), coming);
          check(`${theme}: as ranges are typed the strip shows a box for each file, in its own colour, over the pages it takes, with its pages written in it`, spans(s, 12, [1, 3], [4, 9], [10, 12]) && s.parts.map((p) => p.text).join('|') === '1-3|4-9|10-12' && new Set(s.parts.map((p) => p.colour)).size === 3 && s.label === '1-3, 4-9, 10-12', JSON.stringify(s));
          check(`${theme}: the pages written in the boxes read at 4.5:1 or better on every colour`, legible(s), JSON.stringify(s.parts));
          await shot(win, `workspace-split-preview-${theme}.png`);
          await typed(win, '1-3, 4-9,');
          await sleep(150);
          const held = await js(win, `document.querySelectorAll('.veil .spart').length`);
          await sleep(700);
          const after = await js(win, `document.querySelectorAll('.veil .spart').length`);
          check(`${theme}: half-typed ranges (\`1-3, 4-9,\`) keep the boxes a moment before they fade, so typing does not make them blink`, held >= 2 && after === 0, JSON.stringify([held, after]));
          await typed(win, '2, 5-6');
          s = await strip(win);
          check(`${theme}: pages no file takes are left empty in the strip, and a box under 30 px carries no number`, spans(s, 12, [2, 2], [5, 6]) && s.parts[0].text === '' && s.parts[1].text === '5-6', JSON.stringify(s));
          await radio(win, 'Every N pages');
          c = await veil(win);
          heights.push(c.height);
          check(`${theme}: another way of splitting clears the message and changes the hint`, c.error === '' && c.radios === 'By ranges=false|Every N pages=true|At bookmarks=false' && c.field.startsWith('false|Pages in each file|') && c.line === 'The last file takes the pages left over', JSON.stringify(c));
          await typed(win, '5');
          s = await strip(win);
          check(`${theme}: every 5 pages shows files of 5, 5 and 2 pages in the strip`, spans(s, 12, [1, 5], [6, 10], [11, 12]) && s.label === '1-5, 6-10, 11-12', JSON.stringify(s));
          await radio(win, 'At bookmarks');
          await sleep(400);
          c = await veil(win);
          heights.push(c.height);
          check(`${theme}: At bookmarks in a document with none leaves the strip empty`, (await strip(win)).parts.length === 0);
          check(`${theme}: the card keeps one height in every mode and with a message, so its buttons stay under the pointer (${heights.join(', ')} px; it was 239, 263, 239 and 207)`, heights.every((h) => h === heights[0]), JSON.stringify(heights));
          await press(win, 'Escape');
          await gone(win);
          check(`${theme}: Esc closes the card and writes nothing`, partsOf('Grid split').length === 0 && notices.length === 0);
          win.destroy();
          await sleep(500);
          forgetSize();
        }
        nativeTheme.themeSource = 'light';

        {
          const win = await openAndWait(fresh({ solid: true }), split);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win);
          await sheetsDrawn(win, 6);
          const before = applied();
          notices.length = 0;
          await pushed(win, 'Split…');
          await sleep(300);
          await typed(win, '1-3, 4-9, 10-');
          await cardButton(win, 'Split');
          await gone(win);
          const names = partsOf('Grid split');
          check('ranges make one file each, named by their pages, next to the document, with those pages', JSON.stringify(names) === '["Grid split (1-3).pdf","Grid split (10-12).pdf","Grid split (4-9).pdf"]' && (await counted(path.join(root, names[0]))) === 3 && (await counted(path.join(root, names[1]))) === 3 && (await counted(path.join(root, names[2]))) === 6, JSON.stringify(names));
          check('the corner says how many files were made and where, and the document, its tab and its Save button are as they were', notices.at(-1)?.title === 'Split into 3 files' && notices.at(-1).detail === 'Saved next to Grid split.pdf' && applied() === before && !(await bar(win)).save && (await grid(win)).cells === 12, JSON.stringify([notices, await bar(win)]));
          notices.length = 0;
          await pushed(win, 'Split…');
          await sleep(300);
          await typed(win, '1-3');
          await cardButton(win, 'Split');
          await gone(win);
          check('splitting into a name that is taken makes another file and leaves the first alone', partsOf('Grid split').length === 4 && notices.at(-1)?.title === 'Split into 1 file', JSON.stringify([partsOf('Grid split'), notices]));
          for (const name of partsOf('Grid split')) fs.rmSync(path.join(root, name));
          notices.length = 0;

          await pushed(win, 'Split…');
          await sleep(300);
          await radio(win, 'Every N pages');
          await typed(win, '12');
          await cardButton(win, 'Split');
          await sleep(500);
          let c = await veil(win);
          check('every 12 pages in a document of 12 is answered in the card and writes nothing', c.error === 'Use a number of pages such as 5' && partsOf('Grid split').length === 0, JSON.stringify(c));
          await typed(win, '5');
          await press(win, 'Return');
          await gone(win);
          const fives = partsOf('Grid split');
          check('every 5 pages makes files of 5, 5 and 2 pages', JSON.stringify(fives) === '["Grid split (1-5).pdf","Grid split (11-12).pdf","Grid split (6-10).pdf"]' && (await counted(path.join(root, fives[1]))) === 2 && notices.at(-1)?.title === 'Split into 3 files', JSON.stringify(fives));
          for (const name of fives) fs.rmSync(path.join(root, name));
          notices.length = 0;

          await pushed(win, 'Split…');
          await sleep(300);
          await radio(win, 'At bookmarks');
          await sleep(400);
          c = await veil(win);
          check('At bookmarks in a document with none says so in place of the field, which it hides, and leaves Split off', c.line === 'No bookmarks to split at.' && c.note === 'The files are saved in the same folder' && c.field.startsWith('true|') && c.goOff, JSON.stringify(c));
          await press(win, 'Escape');
          await gone(win);
          win.destroy();
          await sleep(500);
          forgetSize();
        }

        {
          const win = await openAndWait(fresh({ solid: true }), outlined);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win);
          await sheetsDrawn(win, 5);
          await pushed(win, 'Split…');
          await sleep(300);
          await radio(win, 'At bookmarks');
          await until('the bookmarks to be read', async () => (await veil(win)).line.startsWith('3 files'));
          const c = await veil(win);
          check('At bookmarks counts a file for each top-level bookmark that has a page, and the first file starts at page 1', c.line === '3 files, one for each top-level bookmark.' && !c.goOff && c.field.startsWith('true|'), JSON.stringify(c));
          const s = await strip(win);
          check('the strip shows the files the bookmarks make, where the field would be', spans(s, 5, [1, 1], [2, 3], [4, 5]) && s.parts.map((p) => p.text).join('|') === '1|2-3|4-5', JSON.stringify(s));
          await shot(win, 'workspace-split-bookmarks.png');
          await cardButton(win, 'Split');
          await gone(win);
          const names = partsOf('Grid split outline');
          check('and splits there, into pages 1, 2 to 3 and 4 to 5', JSON.stringify(names) === '["Grid split outline (1).pdf","Grid split outline (2-3).pdf","Grid split outline (4-5).pdf"]' && (await counted(path.join(root, names[1]))) === 2 && (await counted(path.join(root, names[2]))) === 2, JSON.stringify(names));
          notices.length = 0;
          win.destroy();
          await sleep(500);
          forgetSize();
        }

        {
          const long = await makePdf('Grid split long.pdf', 500);
          const win = await openAndWait(fresh({ solid: true }), long);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win, 1500);
          await pushed(win, 'Split…');
          await sleep(300);
          await typed(win, '1, 2-250, 251-');
          const s = await strip(win);
          check(`500 pages still make one row: a file of one page is a sliver in its place, too narrow for its number, and the others are true to their share (${s.parts.map((p) => p.px.toFixed(1)).join(', ')} px)`, spans(s, 500, [1, 1], [2, 250], [251, 500]) && s.parts[0].px >= 2 && s.parts[0].text === '' && s.parts[1].text === '2-250' && s.label === '1, 2-250, 251-500', JSON.stringify(s));
          await shot(win, 'workspace-split-long.png');
          await press(win, 'Escape');
          await gone(win);
          win.destroy();
          await sleep(500);
          forgetSize();
          fs.rmSync(long, { force: true });
        }

        for (const theme of ['light', 'dark']) {
          nativeTheme.themeSource = theme;
          const doc = await makePdf(`Grid add ${theme}.pdf`, 3);
          const first = await sized(`Grid join A ${theme}.pdf`, 2, [400, 300]);
          const second = await sized(`Grid join B ${theme}.pdf`, 2, [300, 400]);
          let lag = 0;
          const win = await openAndWait(fresh({ solid: true, probeLocked: async (file) => { await sleep(lag); return probeLocked(file); }, runPdfTool: async (...args) => { await sleep(lag); return runPdfTool(...args); } }), doc);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win);
          await sheetsDrawn(win, 3);
          const before = applied();
          await addFiles(win);
          await sleep(300);
          let c = await veil(win);
          check(`${theme}: Files… opens the Add files card with the open document alone, and Add to document off`, c.title === 'Add files' && c.files === `Grid add ${theme}.pdf*` && c.goOff && c.go === 'Add to document' && c.addOff === false && c.wide && c.inside, JSON.stringify(c));
          const row = await js(win, `(() => { const r = document.querySelector('.veil .cfile.me'); return { edge: getComputedStyle(r).borderTopColor, current: r.getAttribute('aria-current'), tag: r.querySelector('.ctag')?.textContent, remove: !!r.querySelector('.cremove'), grip: r.querySelector('.grip').getAttribute('aria-label'), meta: r.querySelector('.cmeta').textContent }; })()`);
          check(`${theme}: the document's row has an accent edge, the This document tag, its number of pages and a handle to move it, and no Remove button`, row.current === 'true' && row.edge === 'rgb(232, 77, 111)' && row.tag === 'This document' && !row.remove && row.grip === `Move Grid add ${theme}.pdf (Alt+Up, Alt+Down)` && row.meta === '3 pages', JSON.stringify(row));
          const tagInk = await inkContrast(win, '.veil .cfile.me .ctag');
          check(`${theme}: the tag fits and reads at ${tagInk.ratio.toFixed(2)}:1, at least 4.5`, tagInk.text <= tagInk.box && tagInk.ratio >= 4.5, JSON.stringify(tagInk));
          const picked = [];
          dialog.showOpenDialog = async (_win, options) => { picked.push(options); return { canceled: false, filePaths: [first, second] }; };
          lag = 700;
          await cardButton(win, CHOOSE);
          await sleep(500);
          const reading = await js(win, `(() => { const rows = [...document.querySelectorAll('.veil .cfile.loading')]; const go = document.querySelector('.veil .primary'); return { rows: rows.length, shown: rows.every((r) => Number(getComputedStyle(r).opacity) > 0.9), pulse: rows.every((r) => [...r.querySelectorAll('.sk')].length === 3 && getComputedStyle(r.querySelector('.sk')).animationName === 'pulse'), busy: document.querySelector('.veil .files').getAttribute('aria-busy'), goOff: go.disabled, chooseOff: document.querySelector('.veil .addfiles').disabled }; })()`);
          check(`${theme}: while the files chosen are read, a pulsing row stands in for each, and Add to document and the choose button wait`, reading.rows === 2 && reading.shown && reading.pulse !== (await calm(win)) && reading.busy === 'true' && reading.goOff && reading.chooseOff, JSON.stringify(reading));
          await shot(win, `workspace-add-files-reading-${theme}.png`);
          await until('the files to be listed', async () => (await veil(win)).files.split('|').length === 3);
          lag = 0;
          check(`${theme}: the rows give way to the files once they are read`, await js(win, `!document.querySelector('.veil .cfile.loading') && document.querySelector('.veil .files').getAttribute('aria-busy') === 'false'`));
          c = await veil(win);
          check(`${theme}: the files chosen are listed after the document in the order chosen, with Add to document on`, c.files === `Grid add ${theme}.pdf*|Grid join A ${theme}.pdf|Grid join B ${theme}.pdf` && !c.goOff, JSON.stringify(c));
          const icons = await js(win, `[...document.querySelectorAll('.veil .cfile')].map((r) => ({ shapes: r.querySelectorAll('.cicon .picon *').length, meta: r.querySelector('.cmeta').textContent, remove: r.querySelector('.cremove')?.getAttribute('aria-label') ?? '', whole: (() => { const n = r.querySelector('.cname'); const probe = document.createElement('span'); probe.style.cssText = 'position: absolute; white-space: pre; font: ' + getComputedStyle(n).font; probe.textContent = n.title; document.body.append(probe); const full = probe.getBoundingClientRect().width; probe.remove(); return Math.abs(full - (n.querySelector('.head').scrollWidth + n.querySelector('.tail').getBoundingClientRect().width)) < 1.5; })() }))`);
          check(`${theme}: a name cut next to a space keeps the space (Grid add read Gridadd)`, icons.every((i) => i.whole), JSON.stringify(icons));
          check(`${theme}: every row shows Pomelo's file icon, its number of pages, and a Remove button named for its file`, icons.every((i) => i.shapes > 2) && icons.map((i) => i.meta).join() === '3 pages,2 pages,2 pages' && icons[1].remove === `Remove: Grid join A ${theme}.pdf`, JSON.stringify(icons));
          const gripAt = await js(win, `(() => { const r = document.querySelector('.veil .cfile.me .grip').getBoundingClientRect(); const rows = [...document.querySelectorAll('.veil .cfile')].map((x) => x.getBoundingClientRect()); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), step: Math.round(rows[1].top - rows[0].top) }; })()`);
          mouse(win, 'mouseMove', gripAt);
          mouse(win, 'mouseDown', gripAt);
          for (let y = gripAt.y; y <= gripAt.y + gripAt.step + 8; y += 6) { mouse(win, 'mouseMove', { x: gripAt.x, y }); await sleep(16); }
          await sleep(300);
          const held = await js(win, `(() => { const r = document.querySelector('.veil .cfile.held'); return { lifted: !!r, name: r?.querySelector('.cname').title, order: [...document.querySelectorAll('.veil .cfile')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((n) => n.querySelector('.cname').title).join('|'), shadow: r ? getComputedStyle(r).boxShadow !== 'none' : false }; })()`);
          check(`${theme}: the document's row follows the pointer, lifted with a shadow, and the row below makes way while it is dragged`, held.lifted && held.name === `Grid add ${theme}.pdf` && held.shadow && held.order === `Grid join A ${theme}.pdf|Grid add ${theme}.pdf|Grid join B ${theme}.pdf`, JSON.stringify(held));
          await shot(win, `workspace-add-files-drag-${theme}.png`);
          mouse(win, 'mouseUp', { x: gripAt.x, y: gripAt.y + gripAt.step + 8 });
          await sleep(400);
          c = await veil(win);
          check(`${theme}: letting go keeps the new order and nothing is lifted any more`, c.files === `Grid join A ${theme}.pdf|Grid add ${theme}.pdf*|Grid join B ${theme}.pdf` && (await js(win, `!document.querySelector('.veil .cfile.held')`)), JSON.stringify(c));
          await shot(win, `workspace-add-files-${theme}.png`);
          lag = 1500;
          await cardButton(win, 'Add to document');
          await sleep(400);
          const adding = await js(win, `(() => { const go = document.querySelector('.veil .primary'); return { open: !!go, spin: !!go?.querySelector('.spin'), word: go?.textContent, busy: go?.getAttribute('aria-busy'), focused: document.activeElement === go, still: document.querySelector('.veil .files').inert, dim: Number(getComputedStyle(document.querySelector('.veil .files')).opacity) < 0.7, cancelOff: [...document.querySelectorAll('.veil .btn')].find((b) => b.textContent === 'Cancel').disabled }; })()`);
          check(`${theme}: while the files are added, the card stays with a spinner beside Add to document, the list dimmed and still, and Cancel off`, adding.open && adding.spin && adding.word === 'Add to document' && adding.busy === 'true' && adding.focused && adding.still && adding.dim && adding.cancelOff, JSON.stringify(adding));
          await shot(win, `workspace-add-files-adding-${theme}.png`);
          await press(win, 'Escape');
          check(`${theme}: Esc does not close the card while the files are added`, await js(win, `!!document.querySelector('.veil .primary .spin')`));
          lag = 0;
          await gone(win);
          await until('the pages to be added', async () => (await grid(win)).cells === 7);
          await settled(win);
          const last = calls.filter((x) => x.channel === 'pdfws:apply').at(-1);
          const added = await js(win, `[...document.querySelectorAll('.cell.added')].map((x) => x.dataset.n).join()`);
          check(`${theme}: Add to document puts the file above the document in front of page 1 and the one below it at the end, in one change, and those pages wear the Added tag`, applied() === before + 1 && JSON.stringify(last.args[1].map((o) => [o.op, o.before, o.sources.length])) === '[["pages.insert",4,1],["pages.insert",1,1]]' && added === '1,2,6,7' && (await bar(win)).save, JSON.stringify([last.args, added]));
          const sizes = await js(win, `(async () => { const d = workspaceViewer.viewer.pdfDocument; const out = []; for (let i = 1; i <= d.numPages; i++) { const v = (await d.getPage(i)).view; out.push(Math.round(v[2] - v[0]) + 'x' + Math.round(v[3] - v[1])); } return out.join(); })()`);
          check(`${theme}: and the pages keep their sizes, in the order of the list`, sizes === '400x300,400x300,595x842,595x842,595x842,300x400,300x400', sizes);
          dialog.showOpenDialog = realOpen;
          win.destroy();
          await sleep(500);
          forgetSize();
        }
        nativeTheme.themeSource = 'light';

        {
          const doc = await makePdf('Grid add more.pdf', 2);
          const plain = await sized('Grid join C.pdf', 1, [500, 500]);
          const win = await openAndWait(fresh({ solid: true }), doc);
          win.setSize(900, 600);
          await sleep(600);
          await openGrid(win);
          await sheetsDrawn(win, 2);
          await addFiles(win);
          await sleep(300);
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [protectedFile, plain] });
          await cardButton(win, CHOOSE);
          await until('the password card', () => js(win, `!!document.querySelector('.veil input[type="password"]')`));
          check('a protected file asks for its password, by name, before it is listed', (await js(win, `document.querySelector('.veil .fname')?.textContent`)) === 'Grid join protected.pdf');
          await js(win, `(() => { const f = document.querySelector('.veil input'); f.value = ${JSON.stringify(secret)}; f.dispatchEvent(new Event('input')); f.closest('.card').querySelector('.primary').click(); })()`);
          await until('both files to be listed', async () => (await veil(win))?.files?.split('|').length === 3);
          let c = await veil(win);
          check('with the right password it is listed, and the file after it as well', c.files === 'Grid add more.pdf*|Grid join protected.pdf|Grid join C.pdf', JSON.stringify(c));
          await removeRow(win, 'Grid join protected.pdf');
          c = await veil(win);
          check('Remove takes a file out of the list and the focus goes to the row now in its place', c.files === 'Grid add more.pdf*|Grid join C.pdf' && (await js(win, `document.activeElement.closest('.cfile')?.querySelector('.cname').title`)) === 'Grid join C.pdf', JSON.stringify(c));
          await js(win, `document.querySelector('.veil .cfile:not(.me) .grip').focus()`);
          await press(win, 'Up', ['alt']);
          c = await veil(win);
          check('Alt+Up moves a file above the document', c.files === 'Grid join C.pdf|Grid add more.pdf*', JSON.stringify(c));
          const gripAt = await js(win, `(() => { const r = document.querySelector('.veil .cfile .grip').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
          mouse(win, 'mouseMove', gripAt);
          mouse(win, 'mouseDown', gripAt);
          for (let y = gripAt.y; y <= gripAt.y + 60; y += 6) { mouse(win, 'mouseMove', { x: gripAt.x, y }); await sleep(16); }
          await press(win, 'Escape');
          await sleep(300);
          c = await veil(win);
          check('Esc while dragging puts the rows back as they were and keeps the card open', c && c.files === 'Grid join C.pdf|Grid add more.pdf*' && (await js(win, `!document.querySelector('.veil .cfile.held')`)), JSON.stringify(c));
          mouse(win, 'mouseUp', { x: gripAt.x, y: gripAt.y + 60 });
          await sleep(200);

          const debug = win.webContents.debugger;
          debug.attach('1.3');
          const middle = await js(win, `(() => { const r = document.querySelector('.veil .card').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30) }; })()`);
          const drag = (type, files, at = middle) => debug.sendCommand('Input.dispatchDragEvent', { type, ...at, data: { items: [], files, dragOperationsMask: 1 } });
          const over = () => js(win, `(() => { const c = document.querySelector('.veil .card'); const o = c.querySelector('.dropover'); const a = c.getBoundingClientRect(); const b = o.getBoundingClientRect(); return { on: c.classList.contains('dropping'), text: o.textContent, opacity: getComputedStyle(o).opacity, covers: b.left - a.left <= 7 && a.right - b.right <= 7 && b.top - a.top <= 7 && a.bottom - b.bottom <= 7 }; })()`);
          await drag('dragEnter', [plain]);
          await drag('dragOver', [plain]);
          await sleep(300);
          let o = await over();
          check('a file dragged over the card turns the whole card into one place that says Drop here', o.on && o.text === 'Drop here' && o.opacity === '1' && o.covers, JSON.stringify(o));
          await shot(win, 'workspace-add-files-drop.png');
          await drag('dragOver', [plain], { x: 60, y: middle.y });
          await sleep(400);
          o = await over();
          check('a drag that moves off the card without dropping puts the card back as it was', !o.on && o.opacity === '0', JSON.stringify(o));
          await drag('dragCancel', [plain]);
          await drag('dragEnter', [plain]);
          await drag('dragOver', [plain]);
          await drag('dragCancel', [plain]);
          await sleep(1500);
          o = await over();
          check('a drag cancelled over the card puts the card back within a second, though no dragleave comes', !o.on && o.opacity === '0', JSON.stringify(o));
          await drag('dragEnter', [plain]);
          await drag('dragOver', [plain]);
          await drag('drop', [plain]);
          await until('the dropped file to be listed', async () => (await veil(win))?.files?.split('|').length === 3);
          c = await veil(win);
          check('a PDF dropped on the card is listed last, the card is itself again, and nothing more is said', c.files === 'Grid join C.pdf|Grid add more.pdf*|Grid join C.pdf' && !(await over()).on && c.line === '', JSON.stringify(c));
          const zipped = path.join(root, 'Grid join notes.zip');
          fs.writeFileSync(zipped, 'not a pdf');
          const letter = path.join(root, 'Grid join letter.docx');
          const { Document, Packer, Paragraph } = require('docx');
          fs.writeFileSync(letter, await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('A letter in Word')] }] })));
          await drag('dragEnter', [zipped, letter]);
          await drag('dragOver', [zipped, letter]);
          await drag('drop', [zipped, letter]);
          await until('the document of the two to be listed', async () => (await veil(win))?.files?.split('|').length === 4);
          c = await veil(win);
          const word = await js(win, `(() => { const r = [...document.querySelectorAll('.veil .cfile')].at(-1); return { meta: r.querySelector('.cmeta').textContent, shapes: r.querySelectorAll('.cicon .picon *').length }; })()`);
          check('a Word document is listed, with its icon, to be made into PDF pages', c.files.endsWith('|Grid join letter.docx') && word.meta === 'Made into PDF pages' && word.shapes > 2, JSON.stringify([c, word]));
          check('a file that cannot be added, dropped with one that can, is left out and the card says so', c.line === 'Only PDFs, pictures and documents can be added', JSON.stringify(c));
          debug.detach();
          await removeRow(win, 'Grid join C.pdf');
          await removeRow(win, 'Grid join C.pdf');
          const before = applied();
          await cardButton(win, 'Add to document');
          await gone(win);
          await until('the pages of the letter', async () => (await grid(win)).cells > 2, 60000);
          await settled(win);
          const last = calls.filter((x) => x.channel === 'pdfws:apply').at(-1);
          check('the document is made into a PDF and its pages go in at the end, tagged, and the engine is sent no path', applied() === before + 1 && last.args[1].length === 1 && last.args[1][0].before === 3 && !JSON.stringify(last.args).includes(letter) && (await js(win, `[...document.querySelectorAll('.cell.added')].map((x) => x.dataset.n).join()`)) === Array.from({ length: (await grid(win)).cells - 2 }, (_, i) => i + 3).join(), JSON.stringify([last.args, await grid(win)]));
          check('the PDF it was made into is not left beside the letter', fs.readdirSync(root).filter((f) => f.startsWith('Grid join letter') && f.endsWith('.pdf')).length === 0);

          const long = await sized('Annual statements and the auditors report for the year ended 31 December 2026 final.pdf', 1, [500, 500]);
          const arabic = await sized('تقرير الميزانية السنوية للعام المالي ألفين وستة النهائي.pdf', 1, [500, 500]);
          await addFiles(win);
          await sleep(300);
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [long, arabic, plain, plain, plain, plain] });
          await cardButton(win, CHOOSE);
          await until('the seven files to be listed', async () => (await veil(win))?.files?.split('|').length === 7);
          const listed = () => js(win, `(() => { const l = document.querySelector('.veil .files'); const rows = [...l.children].map((r) => r.getBoundingClientRect()); const box = l.getBoundingClientRect(); const name = l.children[1].querySelector('.cname');
            return { height: Math.round(l.clientHeight), whole: rows.filter((r) => r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5).length, cut: rows.filter((r) => r.top < box.bottom - 0.5 && r.bottom > box.bottom + 0.5).length, more: l.classList.contains('more'),
              shown: name.querySelector('.tail').textContent, cutsMiddle: name.querySelector('.head').scrollWidth > name.querySelector('.head').clientWidth, full: name.textContent, title: name.title, rtl: (() => { const n = l.children[2].querySelector('.cname'); return n.querySelector('.head').getBoundingClientRect().left > n.querySelector('.tail').getBoundingClientRect().left; })() }; })()`);
          let list = await listed();
          check(`seven files show as five whole rows with the last fading, no row cut in half (232 px showed four rows and half of the fifth) (${list.height} px)`, list.whole === 5 && list.cut === 0 && list.more, JSON.stringify(list));
          check('a long name loses its middle, so its end and the extension stay in view, and the whole name is in its tooltip and read out (the end was cut)', list.shown === '2026 final.pdf' && list.cutsMiddle && list.full === path.basename(long) && list.title === path.basename(long), JSON.stringify(list));
          check('a long right-to-left name is cut in its middle too, with its start on the right, so it reads in order (the cut put its start on the left)', list.rtl, JSON.stringify(list));
          await js(win, `document.querySelector('.veil .files').scrollTop = 10000`);
          await sleep(200);
          list = await listed();
          check('scrolled to the end the last row no longer fades', !list.more, JSON.stringify(list));
          await press(win, 'Escape');
          await gone(win);
          dialog.showSaveDialog = realSave;
          dialog.showOpenDialog = realOpen;
          win.destroy();
          await sleep(500);
          forgetSize();
        }
        {
          const win = await openAndWait(fresh({ solid: true }), await makePdf('Grid drop clean.pdf', 2));
          await openGrid(win);
          await sheetsDrawn(win, 2);
          await addFiles(win);
          await sleep(300);
          const debug = win.webContents.debugger;
          debug.attach('1.3');
          const at = await js(win, `(() => { const r = document.querySelector('.veil .card').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30) }; })()`);
          const photo = path.join(__dirname, '..', '..', 'assets', 'icon.png');
          for (const type of ['dragEnter', 'dragOver', 'drop']) await debug.sendCommand('Input.dispatchDragEvent', { type, ...at, data: { items: [], files: [photo], dragOperationsMask: 1 } });
          await until('the photo to be listed', async () => (await veil(win))?.files?.includes('icon.png'));
          await sleep(500);
          const now = await js(win, `({ dot: !document.getElementById('docdot').hidden, save: !document.getElementById('savebtn').hidden, over: document.querySelector('.veil .card').classList.contains('dropping') })`);
          check('a photo dropped on the card changes nothing in the document yet, and the card is itself again', !now.dot && !now.save && !now.over, JSON.stringify(now));
          debug.detach();
          win.destroy();
          await sleep(500);
          forgetSize();
        }
        notices.length = 0;
      }

      console.log('the grid: 3 000 pages');
      {
        const big = await makePdf('Grid change big.pdf', 3000);
        const win = await openAndWait(fresh({ solid: true }), big);
        await openGrid(win, 1500);
        await sheetsDrawn(win, 6);
        await clickCell(win, 1);
        const released = await pull(win, 1, ['left', 8]);
        await settled(win);
        const moved = Date.now() - released;
        check(`a page moved in a file of 3 000 pages is in place in under 6 seconds (${moved} ms)`, moved < 6000 && (await js(win, `document.querySelectorAll('.cell:not(.leaving)').length`)) === 3000 && (await grid(win)).selected === '7', JSON.stringify(await grid(win)));
        await press(win, 'A', ['control']);
        await clickCell(win, 1, ['control']);
        const began = Date.now();
        await press(win, 'Delete');
        await until('the one page', async () => (await js(win, `document.querySelectorAll('.cell:not(.leaving)').length`)) === 1, 20000);
        await settled(win);
        const deleted = Date.now() - began;
        check(`deleting 2 999 pages of 3 000 leaves the one page in under 6 seconds (${deleted} ms)`, deleted < 6000 && (await pages(win)) === '2', `${deleted} ${await pages(win)}`);
        win.destroy();
        await sleep(500);
        fs.rmSync(big, { force: true });
      }
    }
  }

  console.log('the Document panel');
  {
    const engine = !!detectEngines().pdf;
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage([595, 842]).drawText('Document panel page', { x: 60, y: 700, size: 22, font });
    doc.setTitle('Annual report');
    doc.setAuthor('Mina Okafor');
    doc.setCreator('Writer');
    const named = path.join(root, 'Report one.pdf');
    fs.writeFileSync(named, await doc.save({ useObjectStreams: false }));
    fs.copyFileSync(named, path.join(root, 'Report two.pdf'));
    const CARDS = engine ? 'File,Description,Document,Security,Fonts' : 'File,Description';

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const win = await openAndWait(fresh(), named);
      const state = () => js(win, `(() => { const g = (id) => document.getElementById(id); const p = g('docpanel'); const b = g('docbtn'); const cards = [...g('docbody').querySelectorAll('section')];
        const card = (title) => cards.find((c) => c.querySelector('h4').textContent === title);
        const facts = (title) => { const s = card(title); return s ? [...s.querySelectorAll('.facts > span')].map((x) => x.textContent).join('|') : null; };
        const name = g('docbody').querySelector('.namefld input');
        return { width: p.getBoundingClientRect().width, pressed: b.getAttribute('aria-pressed'), disabled: b.disabled, title: b.title, head: p.querySelector('h3').textContent, cards: cards.map((c) => c.querySelector('h4').textContent).join(),
          nameValue: name ? name.value : null, ext: name ? name.parentElement.querySelector('span').textContent : null, nameFocused: !!name && document.activeElement === name,
          file: facts('File'), description: facts('Description'), document: facts('Document'), security: facts('Security'), fonts: card('Fonts') ? card('Fonts').querySelector('summary').textContent : null,
          fields: [...g('docbody').querySelectorAll('.fld')].map((i) => i.getAttribute('aria-label') + '=' + i.value).join(), other: g('hitpanel').getBoundingClientRect().width, show: [...g('docbody').querySelectorAll('.pillbtn')].map((x) => x.textContent).join() }; })()`);
      let s = await state();
      check(`${theme}: the title row has a Document info button with its key in the tooltip, and the panel is shut`, s.pressed === 'false' && !s.disabled && s.title === 'Document info (Ctrl+D)' && s.width === 0 && s.cards === '', JSON.stringify(s));
      await js(win, `window.seen = new Set(); new MutationObserver(() => window.seen.add(document.getElementById('docbody').children.length)).observe(document.getElementById('docbody'), { childList: true })`);
      await js(win, `document.getElementById('docbtn').click()`);
      await until('the cards', async () => (await state()).cards === CARDS);
      await sleep(500);
      s = await state();
      check(`${theme}: the button opens a panel headed Document, 312 px wide, with ${CARDS.replace(/,/g, ', ')}`, s.width === 312 && s.pressed === 'true' && s.head === 'Document' && s.cards === CARDS, JSON.stringify(s));
      check(`${theme}: the File card has the name without its extension, the extension beside it, the place, the size, the date and Show`, s.nameValue === 'Report one' && s.ext === '.pdf' && s.file.startsWith('Location|') && s.file.includes('|Size|') && s.file.includes('|Modified|') && s.show === (engine ? 'Show,Remove…' : 'Show'), JSON.stringify(s));
      check(`${theme}: the Description card holds the four texts of the file, as fields to type in with the engine and as plain text without it`, engine ? s.fields === 'Title=Annual report,Author=Mina Okafor,Subject=,Keywords=' && s.description === 'Title|Author|Subject|Keywords' : s.fields === '' && s.description === 'Title|Annual report|Author|Mina Okafor|Subject|Not set|Keywords|Not set', JSON.stringify([s.fields, s.description]));
      if (engine) {
        const parts = s.document.split('|');
        check(`${theme}: the Document card says the pages, the paper, the version and who made it`, parts[0] === 'Pages' && parts[1] === '1' && parts[3] === 'A4 · 210 × 297 mm' && parts[4] === 'PDF version' && /^\d\.\d$/.test(parts[5]) && parts[7].endsWith('Writer'), JSON.stringify(s.document));
        check(`${theme}: the Security card says there is no password, nothing is held back and there are no signatures, and the Fonts card counts the fonts`, s.security === 'Password|None|Permissions|Everything allowed|Signatures|None|Hidden information|Remove…' && /^1 font, /.test(s.fonts), JSON.stringify([s.security, s.fonts]));
      }
      const grid = await js(win, `(() => { const cards = [...document.querySelectorAll('#docbody section')]; const rows = []; let lefts = new Set(); for (const c of cards) { const cells = [...c.querySelectorAll('.facts > *')]; for (let i = 0; i + 1 < cells.length; i += 2) { const a = cells[i].getBoundingClientRect(); const b = cells[i + 1].getBoundingClientRect(); if (!cells[i + 1].matches('.kvbtn')) rows.push(Math.abs(a.top - b.top)); const cs = getComputedStyle(cells[i + 1]); lefts.add(Math.round(cells[i + 1].matches('.fld') ? b.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) : b.left)); } } const field = document.querySelector('#docbody .namefld').getBoundingClientRect(); const next = document.querySelector('#docbody .facts').getBoundingClientRect(); return { worst: Math.max(...rows), lefts: [...lefts], gap: Math.round(next.top - field.bottom) }; })()`);
      check(`${theme}: in every card a label is level with its value, every value starts at the same left edge (a button is centred on its label instead), the text in a Description field too, and the name field has 10 px of air below it`, grid.worst < 1 && grid.lefts.length === 1 && grid.gap === 10, JSON.stringify(grid));
      const ink = await js(win, `(() => { const c = (q) => { const e = document.querySelector(q); return e ? getComputedStyle(e) : null; }; return { heading: c('#docbody section > h4').color, ext: c('#docbody .namefld span').color, nameEdge: c('#docbody .namefld').borderBottomColor, fieldEdge: c('#docbody .fld')?.borderBottomColor ?? null, fieldSide: c('#docbody .fld')?.borderLeftColor ?? null, unset: [...document.querySelectorAll('#docbody .unset')].map((e) => getComputedStyle(e).color) }; })()`);
      const muted = theme === 'light' ? 'rgba(0, 0, 0, 0.64)' : 'rgba(255, 255, 255, 0.76)';
      const edge = theme === 'light' ? 'rgba(0, 0, 0, 0.44)' : 'rgba(255, 255, 255, 0.4)';
      check(`${theme}: card headings and the .pdf beside the name are the muted text (measured 6.6:1 light, 8.0:1 dark on the card, where the faint text was 4.0:1 and 5.1:1)`, ink.heading === muted && ink.ext === muted, JSON.stringify(ink));
      check(`${theme}: the name field and the Description fields have a darker bottom edge, at least 3:1 against the field and the card (measured 3.1:1 light and dark, where the line all round was 1.4:1 and 1.65:1), and keep the faint line on their other sides`, ink.nameEdge === edge && (engine ? ink.fieldEdge === edge && ink.fieldSide !== edge : ink.fieldEdge === null), JSON.stringify(ink));
      check(`${theme}: without the engine an empty entry says Not set in the muted text, not in the colour of a value`, engine ? ink.unset.length === 0 : ink.unset.length === 2 && ink.unset.every((c) => c === muted), JSON.stringify(ink));
      const seen = await js(win, `[...window.seen]`);
      check(`${theme}: the cards arrive together, never one and then the rest`, seen.length > 0 && seen.every((n) => n === 0 || n === CARDS.split(',').length), JSON.stringify(seen));
      await shot(win, `workspace-document-${theme}.png`);

      await js(win, `document.getElementById('linksbtn').click()`);
      await sleep(600);
      s = await state();
      check(`${theme}: opening Links shuts the Document panel, so two panels never share the right edge`, s.pressed === 'false' && s.width === 0 && s.other === 300, JSON.stringify(s));
      await js(win, `document.getElementById('linksbtn').click()`);
      await sleep(600);
      await press(win, 'D', ['control']);
      await until('the panel by key', async () => (await state()).width === 312);
      check(`${theme}: Ctrl+D opens the panel`, (await state()).pressed === 'true');
      await press(win, 'D', ['control']);
      await sleep(500);
      s = await state();
      check(`${theme}: and the same key shuts it`, s.pressed === 'false' && s.width === 0, JSON.stringify(s));

      await js(win, `document.getElementById('docname').click()`);
      await until('the name field', async () => (await state()).nameFocused);
      s = await state();
      check(`${theme}: a click on the file name opens the panel with the name ready to type over`, s.pressed === 'true' && s.nameFocused && s.nameValue === 'Report one', JSON.stringify(s));
      const go = () => js(win, `(() => { const b = document.querySelector('#docbody .namefld button'); const c = getComputedStyle(b); return { shown: !b.hidden, text: b.textContent, colour: c.color, height: b.getBoundingClientRect().height, name: document.querySelector('#docbody .namefld input').value }; })()`);
      const before = await go();
      await js(win, `document.execCommand('insertText', false, 'Report one draft')`);
      const typed = await go();
      check(`${theme}: a Rename button shows in the name field only once the name differs, its text at 4.7:1 on its tint in light and 5.9:1 in dark (the accent ink alone was 3.7:1 there)`, !before.shown && typed.shown && typed.text === 'Rename' && typed.height === 24 && typed.colour === (theme === 'light' ? 'rgb(194, 43, 79)' : 'color(srgb 1 0.790196 0.839216)'), JSON.stringify([before, typed]));
      await shot(win, `workspace-document-rename-${theme}.png`);
      await press(win, 'Escape');
      await sleep(200);
      const dropped = await go();
      check(`${theme}: Esc puts the name back and hides Rename`, !dropped.shown && dropped.name === 'Report one', JSON.stringify(dropped));
      await closeAndWait(win);
    }

    nativeTheme.themeSource = 'light';
    const ws = fresh();
    const win = await openAndWait(ws, named);
    const typeName = async (text) => {
      await js(win, `(() => { const i = document.querySelector('#docbody .namefld input'); i.focus(); i.select(); })()`);
      await js(win, `document.execCommand('insertText', false, ${JSON.stringify(text)})`);
      await press(win, 'Return');
    };
    const hint = () => js(win, `document.querySelector('#docbody .hintline') ? document.querySelector('#docbody .hintline').textContent : ''`);
    const shownName = () => js(win, `document.getElementById('docname').textContent`);
    await js(win, `document.getElementById('docbtn').click()`);
    await until('the name field', () => js(win, `!!document.querySelector('#docbody .namefld input')`));
    await typeName('Report two');
    await sleep(300);
    check('a name another file has is refused in words and nothing is renamed', (await hint()) === 'A file with that name is already there' && fs.existsSync(named) && (await shownName()) === 'Report one.pdf', await hint());
    await typeName('bad:name');
    await sleep(300);
    check('a name Windows cannot hold is refused in words', (await hint()) === "That name can't be used" && fs.existsSync(named), await hint());
    await js(win, `(() => { const i = document.querySelector('#docbody .namefld input'); i.focus(); i.select(); })()`);
    await js(win, `document.execCommand('insertText', false, 'Report middle')`);
    await js(win, `document.querySelector('#docbody .namefld input').blur()`);
    await sleep(300);
    check('a typed name stays in the field when the field is left without Enter, with Rename still showing', await js(win, `document.querySelector('#docbody .namefld input').value === 'Report middle' && !document.querySelector('#docbody .namefld button').hidden`) && fs.existsSync(named));
    await js(win, `document.querySelector('#docbody .namefld button').click()`);
    await until('the name from the button', async () => (await shownName()) === 'Report middle.pdf');
    check('the Rename button renames the file', fs.existsSync(path.join(root, 'Report middle.pdf')) && !fs.existsSync(named));
    await sleep(300);
    await typeName('Report final');
    await until('the new name', async () => (await shownName()) === 'Report final.pdf');
    await sleep(500);
    const renamed = await js(win, `({ title: document.title, field: document.querySelector('#docbody .namefld input').value, said: document.querySelector('#docbody .hintline').textContent })`);
    check('a new name renames the file, the title row and the window, and the panel says Renamed', fs.existsSync(path.join(root, 'Report final.pdf')) && !fs.existsSync(named) && renamed.title === 'Report final.pdf - Pomelo' && renamed.field === 'Report final' && renamed.said === 'Renamed', JSON.stringify(renamed));
    await js(win, `document.querySelector('#docbody .pillbtn').click()`);
    await sleep(300);
    check('Show asks Explorer for the renamed file and no other', shown.length === 1 && shown[0] === path.join(root, 'Report final.pdf'), JSON.stringify(shown));
    check('no message about the panel carries a path', calls.filter((c) => /^pdfws:(properties|details|rename|show)$/.test(c.channel)).every((c) => c.args.every((a) => typeof a !== 'string' || !a.includes(root))));

    if (engine) {
      await until('the fields', () => js(win, `!!document.querySelector('#docbody .fld')`));
      await js(win, `window.keptPage = document.querySelector(".page"); window.keptPdf = workspaceViewer.viewer.pdfDocument; 0`);
      await js(win, `(() => { const i = document.querySelector('#docbody .fld'); i.focus(); i.select(); })()`);
      await js(win, `document.execCommand('insertText', false, 'Quarterly report')`);
      await press(win, 'Tab');
      await js(win, `window.author = document.querySelectorAll('#docbody .fld')[1]; document.execCommand('insertText', false, 'Mina Okafor Lee')`);
      await until('the unsaved mark', async () => (await js(win, `!document.getElementById('docdot').hidden`)), 15000);
      await sleep(800);
      const edited = await js(win, `({ dot: !document.getElementById('docdot').hidden, save: !document.getElementById('savebtn').hidden, title: document.querySelector('#docbody .fld').value, author: window.author.value, kept: document.querySelectorAll('#docbody .fld')[1] === window.author, focused: document.activeElement === window.author })`);
      check('a changed Title is a change to the document: the unsaved mark and Save show, and the field keeps what was typed', edited.dot && edited.save && edited.title === 'Quarterly report', JSON.stringify(edited));
      check('text typed in the next field while the change is made stays there, and so does the focus', edited.author === 'Mina Okafor Lee' && edited.kept && edited.focused, JSON.stringify(edited));
      check('the pages are not read again for it: the same page and the same document are still on show', await js(win, `document.querySelector('.page') === window.keptPage && workspaceViewer.viewer.pdfDocument === window.keptPdf`));
      await shot(win, 'workspace-document-edited.png');
      await press(win, 'Escape');
      await sleep(300);
      const backed = await js(win, `({ author: window.author.value, focused: document.activeElement === window.author, open: document.getElementById('docbtn').getAttribute('aria-pressed') })`);
      check('Esc in a Description field puts back its saved text and leaves the field, and the panel stays open', backed.author === 'Mina Okafor' && !backed.focused && backed.open === 'true', JSON.stringify(backed));
      await js(win, `(() => { const i = document.querySelector('#docbody .fld'); i.focus(); i.select(); })()`);
      await js(win, `document.execCommand('insertText', false, 'Annual report')`);
      await press(win, 'Tab');
      await until('no unsaved mark', async () => (await js(win, `document.getElementById('docdot').hidden`)), 15000);
      const reverted = await js(win, `({ save: !document.getElementById('savebtn').hidden, title: document.querySelector('#docbody .fld').value })`);
      check('typing the Title back as the file had it leaves nothing to save: the mark and Save go', !reverted.save && reverted.title === 'Annual report', JSON.stringify(reverted));

      await ws.open([path.join(root, 'Report two.pdf')]);
      await until('the second tab', () => js(win, `document.querySelectorAll('#tabs .tab').length === 2`));
      await js(win, `document.querySelectorAll('#tabs .tab')[0].click()`);
      await until('the first tab\'s fields', () => js(win, `document.querySelectorAll('#docbody .fld').length === 4 && document.querySelector('#docbody .namefld input').value === 'Report final'`));
      await js(win, `(() => { const i = document.querySelectorAll('#docbody .fld')[2]; i.focus(); i.select(); })()`);
      await js(win, `document.execCommand('insertText', false, 'Plans')`);
      await press(win, 'Tab');
      await js(win, `document.querySelectorAll('#tabs .tab')[1].click()`);
      await sleep(3000);
      const other = await js(win, `({ cards: [...document.querySelectorAll('#docbody section h4')].map((h) => h.textContent).join(), name: document.querySelector('#docbody .namefld input')?.value })`);
      check('changing tab while a change is made shows the other document\'s cards, all of them', other.cards === CARDS && other.name === 'Report two', JSON.stringify(other));
      await js(win, `document.querySelectorAll('#tabs .tab')[0].click()`);
      await until('the first tab again', () => js(win, `document.querySelectorAll('#docbody .fld').length === 4 && document.querySelector('#docbody .namefld input').value === 'Report final'`));
      check('and the change was made', (await js(win, `document.querySelectorAll('#docbody .fld')[2].value`)) === 'Plans');
    }
    await js(win, `document.getElementById('docbtn').click()`);
    await sleep(500);
    check('the button that opened the panel shuts it', (await js(win, `document.getElementById('docbtn').getAttribute('aria-pressed')`)) === 'false');
    win.close();
    await sleep(500);
    if (engine) {
      check('closing with the changed Subject asks first', await js(win, `!!document.querySelector('.card') && document.querySelector('.card h3').textContent === 'Save changes to Report final.pdf?'`));
      await js(win, `[...document.querySelectorAll('.card button')].find((b) => b.textContent === "Don't save").click()`);
      await sleep(500);
    }

    const deep = path.join(root, 'Computer Science Coursework 2026 Semester Two', 'Assignment submissions and marked feedback from the tutors');
    fs.mkdirSync(deep, { recursive: true });
    const longPlace = path.join(deep, 'Report two.pdf');
    fs.copyFileSync(path.join(root, 'Report two.pdf'), longPlace);
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      const far = await openAndWait(fresh(), longPlace);
      await js(far, `document.getElementById('docbtn').click()`);
      await until('the folder', () => js(far, `!!document.querySelector('#docbody .folder') && document.querySelector('#docbody .folder').textContent !== ''`));
      await sleep(500);
      const place = await js(far, `(() => { const f = document.querySelector('#docbody .folder').getBoundingClientRect(); const b = document.querySelector('#docbody .pillbtn').getBoundingClientRect(); const panel = document.getElementById('docpanel').getBoundingClientRect(); const row = document.querySelector('#docbody .where').getBoundingClientRect(); const label = document.querySelector('#docbody .facts > span').getBoundingClientRect(); return { height: Math.round(f.height), button: Math.round(b.height), inside: b.right <= panel.right && f.right <= b.left, level: Math.abs(label.top - row.top) < 1, full: document.querySelector('#docbody .folder').title, text: document.querySelector('#docbody .folder').textContent, lines: [...document.querySelectorAll('#docbody .folder > span')].map((s) => Math.round(s.getBoundingClientRect().height / 20)) }; })()`);
      check(`${theme}: a long place wraps beside Show, stops at three lines and keeps its label level with the first line`, place.height <= 68 && place.height > 28 && place.button === 24 && place.inside && place.level, JSON.stringify(place));
      check(`${theme}: the outer folder takes one line and the folder that holds the file the other two, so a long outer folder can no longer hide it, and the tooltip has both`, place.lines.join() === '1,2' && place.text === 'Computer Science Coursework 2026 Semester Two › Assignment submissions and marked feedback from the tutors' && place.full === place.text, JSON.stringify(place));
      await shot(far, `workspace-document-long-place-${theme}.png`);
      await closeAndWait(far);
    }
    nativeTheme.themeSource = 'light';

    const slowly = fresh({ runPdfTool: async (script, ...rest) => { if (script === 'pdf_info.py') await sleep(3000); return runPdfTool(script, ...rest); } });
    const slow = await openAndWait(slowly, path.join(root, 'Report two.pdf'));
    await js(slow, `document.getElementById('docbtn').click()`);
    await sleep(700);
    const waiting = await js(slow, `({ line: !document.getElementById('docloading').hidden, moving: getComputedStyle(document.getElementById('docloading'), '::after').animationName, cards: document.querySelectorAll('#docbody section').length })`);
    check('while a slow engine is asked about the document, a moving line under the heading says the panel is loading (it stayed blank for 2.2 s)', waiting.line && waiting.moving === 'scan' && waiting.cards === 0, JSON.stringify(waiting));
    await shot(slow, 'workspace-document-loading.png');
    await until('the cards after a slow engine', () => js(slow, `[...document.querySelectorAll('#docbody section h4')].map((h) => h.textContent).join() === ${JSON.stringify(CARDS)}`), 15000);
    check('and the line goes once the cards are in', await js(slow, `document.getElementById('docloading').hidden`));
    await closeAndWait(slow);

    const fit = await openAndWait(fresh(), path.join(root, 'Report two.pdf'));
    await press(fit, '0', ['control']);
    await sleep(800);
    await js(fit, `window.renders = 0; workspaceViewer.viewer.eventBus.on('pagerendered', () => window.renders++); document.getElementById('docbtn').click()`);
    await sleep(1200);
    const drawn = await js(fit, `({ renders: window.renders, zoom: workspaceViewer.viewer.currentScaleValue })`);
    check('at Fit width the page is drawn again once the panel has slid in, not on every frame of the slide (it was 21 times)', drawn.zoom === 'page-width' && drawn.renders >= 1 && drawn.renders <= 2, JSON.stringify(drawn));
    await closeAndWait(fit);
  }

  console.log('a file that cannot be shown');
  {
    const notPdf = path.join(root, 'Notes.pdf');
    fs.writeFileSync(notPdf, 'This is a text file with a .pdf name.');
    const win = await openAndWait(fresh(), notPdf);
    const ui = await js(win, `({ failure: document.getElementById('failure').hidden ? '' : document.getElementById('failure').firstChild.textContent, pages: document.querySelectorAll('.page').length })`);
    check('a text file with a .pdf name says it is damaged or not a PDF', ui.failure === 'This file is damaged or is not a PDF' && ui.pages === 0, JSON.stringify(ui));
    await sleep(2500);
    check('and, as the engine cannot read it either, offers no repair', await js(win, `document.querySelectorAll('#failure button').length === 0 && !document.getElementById('failure').textContent.includes('repair')`));
    await shot(win, 'workspace-failure.png');
    await closeAndWait(win);
    const looped = path.join(root, 'Looped.pdf');
    fs.writeFileSync(looped, '%PDF-1.7\n1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj\n2 0 obj <</Type/Pages/Kids[2 0 R]/Count 1>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF\n');
    const loopWin = await openAndWait(fresh(), looped);
    const loop = await js(loopWin, `({ failure: document.getElementById('failure').hidden ? '' : document.getElementById('failure').firstChild.textContent, pages: document.querySelectorAll('.page').length })`);
    check('a PDF that opens but whose first page cannot be read says it is damaged (the window stayed empty)', loop.failure === 'This file is damaged or is not a PDF' && loop.pages === 0, JSON.stringify(loop));
    await closeAndWait(loopWin);

    if (!detectEngines().pdf) console.log('  PDF engine not installed: skipped');
    else {
      const whole = await makePdf('Whole.pdf', 6);
      const cut = path.join(root, 'Cut.pdf');
      fs.writeFileSync(cut, fs.readFileSync(whole).subarray(0, fs.statSync(whole).size - 200));
      const repairing = await openAndWait(fresh(), cut);
      const offered = await until('the offer to repair', () => js(repairing, `!!document.querySelector('#failure button')`), 15000);
      const words = await js(repairing, `document.getElementById('failure').textContent`);
      check('a PDF with its end cut off, which the engine can read, is offered a repair, in those words', offered && words === 'This file is damaged or is not a PDFDo you want to try to repair this PDF?Repair', words);
      await shot(repairing, 'workspace-repair-offer.png');
      await js(repairing, `document.querySelector('#failure button').click()`);
      await until('the repaired pages', () => js(repairing, `!!document.querySelector('.page[data-loaded="true"] canvas')`));
      const repaired = await js(repairing, `({ failure: !document.getElementById('failure').hidden, pages: workspaceViewer.viewer.pagesCount, save: !document.getElementById('savebtn').hidden, notes: [...document.querySelectorAll('.docnote')].map((n) => n.textContent).join() })`);
      check('Repair shows the pages, marks the document as changed and says to save it', !repaired.failure && repaired.pages > 0 && repaired.save && repaired.notes === 'Pomelo repaired this PDF. Save it to keep the repaired version.', JSON.stringify(repaired));
      await shot(repairing, 'workspace-repaired.png');
      await js(repairing, `document.getElementById('savebtn').click()`);
      await until('the question', () => js(repairing, `!!document.querySelector('.veil .row button')`));
      await js(repairing, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === 'Replace').click()`);
      await until('saved', () => js(repairing, `document.getElementById('savebtn').hidden`));
      const onDisk = await PDFDocument.load(fs.readFileSync(cut)).then((doc) => doc.getPageCount(), () => 0);
      check('saving puts the repaired file in place of the cut-off one, and it reads whole', onDisk === repaired.pages && fs.readFileSync(cut).includes('%%EOF'), `${onDisk} ${repaired.pages}`);
      await closeAndWait(repairing);

      const fontKid = path.join(root, 'Font file in the pages.pdf');
      const fontDoc = await PDFDocument.load(fs.readFileSync(await makePdf('Kids.pdf', 3)));
      const fontRef = fontDoc.context.register(PDFRawStream.of(fontDoc.context.obj({ Length1: 200 }), Buffer.alloc(200, 7)));
      fontDoc.catalog.Pages().lookup(PDFName.of('Kids'), PDFArray).set(0, fontRef);
      fs.writeFileSync(fontKid, await fontDoc.save({ useObjectStreams: false }));
      const stubborn = await openAndWait(fresh(), fontKid);
      const stubbornOffer = await until('the offer to repair', () => js(stubborn, `!!document.querySelector('#failure button')`), 15000);
      notices.length = 0;
      await js(stubborn, `document.querySelector('#failure button').click()`);
      await until('the repair taken back', () => js(stubborn, `!document.getElementById('failure').hidden && [...document.querySelectorAll('.docnote')].some((n) => n.textContent === 'Pomelo could not repair this PDF.')`), 20000);
      const taken = await js(stubborn, `({ failure: !document.getElementById('failure').hidden, save: !document.getElementById('savebtn').hidden, repair: !!document.querySelector('#failure button'), notes: [...document.querySelectorAll('.docnote')].map((n) => n.textContent).join() })`);
      check('a repair after which pdf.js still cannot show the file is taken back, with nothing to save and no second offer', stubbornOffer && taken.failure && !taken.save && !taken.repair && taken.notes === 'Pomelo could not repair this PDF.', JSON.stringify(taken));
      await closeAndWait(stubborn);

      const badLock = path.join(root, 'Broken lock.pdf');
      fs.writeFileSync(badLock, fs.readFileSync(await makePdf('Lock.pdf', 2), 'latin1').replace('/Root', '/Encrypt<</Filter/Standard/V 2/R 3/Length 128/O(short)/U(short)/P -4>>/ID[<00><00>]/Root'), 'latin1');
      const lockWorkspace = fresh();
      await lockWorkspace.open([badLock]);
      const lockWin = lockWorkspace.getWindow();
      const lockAsked = await until('the password dialog', () => js(lockWin, `!!document.querySelector('.veil input') && !document.querySelector('.veil input').disabled`));
      await js(lockWin, `(() => { const f = document.querySelector('.veil input'); f.value = 'anything'; f.dispatchEvent(new Event('input')); document.querySelector('.veil .primary').click(); })()`);
      await until('the damaged message', () => js(lockWin, `!document.getElementById('failure').hidden`), 20000);
      const lockUi = await js(lockWin, `({ failure: document.getElementById('failure').hidden ? '' : document.getElementById('failure').firstChild.textContent, asking: !!document.querySelector('.veil input') })`);
      check('a file whose encryption is itself damaged is called damaged after the first password, instead of asking again', lockAsked && lockUi.failure === 'This file is damaged or is not a PDF' && !lockUi.asking, JSON.stringify(lockUi));
      await closeAndWait(lockWin);

      const lying = path.join(root, 'Count lies.pdf');
      fs.writeFileSync(lying, fs.readFileSync(await makePdf('Count.pdf', 12), 'latin1').replace('/Count 12', '/Count 99'), 'latin1');
      const lyingWin = await openAndWait(fresh(), lying);
      notices.length = 0;
      const shownPages = await js(lyingWin, `workspaceViewer.viewer.pagesCount`);
      const token = (await js(lyingWin, `workspaceApi.state()`)).documents[0].token;
      const turned = await js(lyingWin, `workspaceApi.apply(${JSON.stringify(token)}, [{ op: 'pages.rotate', pages: [1], by: 90 }])`);
      check('a PDF the window shows but the engine cannot read says it is too damaged to change, with no engine code', shownPages > 0 && turned.stop === 'failed' && notices.length === 1 && notices[0].detail === 'Pomelo can show this PDF, but it is too damaged to change.', JSON.stringify([shownPages, turned, notices]));
      notices.length = 0;
      await closeAndWait(lyingWin);
    }

    const workspace = fresh();
    await workspace.open([path.join(root, 'nope.pdf')]);
    check('a file that is not there opens no window and says so in the corner notice', workspace.getWindow() === null && BrowserWindow.getAllWindows().length === 0 && notices.length === 1 && notices[0].title === "Can't open this file" && notices[0].detail === 'The file is no longer there.', JSON.stringify(notices));
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
