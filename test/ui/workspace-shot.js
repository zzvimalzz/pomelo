// SPDX-License-Identifier: AGPL-3.0-or-later
// The PDF window itself: its size, place and look, tabs, passwords, the dock and focus reading. Saves screenshots.
const { app, BrowserWindow, nativeTheme, screen } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect: check, failed } = require('../support/expect');
const { encryptedPdf } = require('../support/encrypted-pdf');
const finish = require('../support/finish');
const { until, press } = require('../support/workspace-page');
const { state, sleep, root, notices, errors, calls, fresh, js, shot, makePdf, openAndWait, makeCommentsPdf, closeAndWait, dockState } = require('../support/workspace-suite');

const glassHere = Number(os.release().split('.')[2]) >= 22621;

const inkOnFirstPage = (win) => js(win, `(() => { const c = document.querySelector('.page canvas'); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100 && d[i + 1] < 100 && d[i + 2] < 100) dark++; return dark; })()`);
const DOCK_IN_VIEW = `(() => { const r = document.querySelector('.dock').getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth ? 1 : 0; })()`;

app.whenReady().then(async () => {
  const small = await makePdf('Small.pdf', 3);
  const twelve = await makePdf('Twelve.pdf', 12);
  const workArea = screen.getPrimaryDisplay().workArea;
  const size = { width: Math.min(1200, workArea.width), height: Math.min(800, workArea.height) };
  const atDefault = (b) => b.width === size.width && b.height === size.height && Math.abs(b.x - (workArea.x + (workArea.width - size.width) / 2)) <= 1 && Math.abs(b.y - (workArea.y + (workArea.height - size.height) / 2)) <= 1;

  console.log('the window opens on a PDF: size, place, title and page');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    state.settings = { pdfView: { window: null } };
    const workspace = fresh();
    const win = await openAndWait(workspace, small);
    const b = win.getBounds();
    check(`${theme}: it opens at 1200 x 800 in the middle of the main screen, or fills a screen that is smaller`, atDefault(b), JSON.stringify([b, workArea]));
    check(`${theme}: it is resizable down to 900 x 600 and shows the file's name`, win.isResizable() && win.getMinimumSize().join('x') === '900x600' && win.getTitle() === 'Small.pdf - Pomelo' && win.isVisible(), `${win.getMinimumSize()} ${win.getTitle()}`);
    await until('its text', () => js(win, `!!document.querySelector('.textLayer')?.textContent`));
    const ui = await js(win, `({ name: document.getElementById('docname').textContent, failure: document.getElementById('failure').hidden, pages: document.querySelectorAll('.page').length,
      text: document.querySelector('.textLayer')?.textContent || '', solid: document.documentElement.classList.contains('solid'), glass: getComputedStyle(document.querySelector('.window')).backgroundColor,
      fit: (() => { const p = document.querySelector('.page').getBoundingClientRect(); const s = document.getElementById('scroller').getBoundingClientRect(); return p.top >= s.top - 1 && p.bottom <= s.bottom + 1; })() })`);
    check(`${theme}: the title row names the file, there is no failure, and the document has its three pages`, ui.name === 'Small.pdf' && ui.failure && ui.pages === 3, JSON.stringify(ui));
    check(`${theme}: the first page is drawn with ink on it, its text is selectable, and it fits the window`, (await inkOnFirstPage(win)) > 100 && /Pomelo test page 1 of 3/.test(ui.text) && ui.fit, `${await inkOnFirstPage(win)} ${ui.text} fit ${ui.fit}`);
    if (glassHere) check(`${theme}: on Windows 11 the window is glass, tinted with the wheel's plate colour`, !ui.solid && ui.glass === (theme === 'light' ? 'rgba(255, 255, 255, 0.55)' : 'rgba(28, 28, 30, 0.5)'), `${ui.solid} ${ui.glass}`);
    else console.log('  skip the glass window: this PC has no acrylic');
    await shot(win, `workspace-${theme}.png`);
    await closeAndWait(win);
  }

  console.log('the opaque window that Windows 10 gets');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    state.settings = { pdfView: { window: null } };
    const win = await openAndWait(fresh({ solid: true }), small);
    const ui = await js(win, `({ solid: document.documentElement.classList.contains('solid'), background: getComputedStyle(document.querySelector('.window')).backgroundColor })`);
    check(`${theme}: the solid switch gives an opaque window in the colour of Settings' title bar`, ui.solid && ui.background === (theme === 'light' ? 'rgb(239, 236, 232)' : 'rgb(36, 36, 39)') && win.getBackgroundColor().toLowerCase() === (theme === 'light' ? '#efece8' : '#242427'), `${ui.background} ${win.getBackgroundColor()}`);
    check(`${theme}: and still shows the page`, (await inkOnFirstPage(win)) > 100);
    await shot(win, `workspace-solid-${theme}.png`);
    await closeAndWait(win);
  }
  nativeTheme.themeSource = 'light';

  console.log('what pdf.js is given');
  {
    const win = await openAndWait(fresh(), small);
    const o = await js(win, `(() => { const o = workspaceViewer.loadOptions('the transport'); const { range, ...rest } = o; return { range, rest }; })()`);
    const want = { rangeChunkSize: 65536, disableAutoFetch: true, disableStream: true, disableRange: false, enableScripting: false, isEvalSupported: false, useWorkerFetch: true, cMapPacked: true };
    check('bytes come through the transport, in 64 KiB chunks, with no automatic fetch, no stream and no scripting', o.range === 'the transport' && Object.entries(want).every(([k, v]) => o.rest[k] === v), JSON.stringify(o.rest));
    const urls = ['cMapUrl', 'standardFontDataUrl', 'wasmUrl', 'iccUrl'].map((k) => o.rest[k]);
    const folder = (f) => `/node_modules/pdfjs-dist/${f}/`;
    check('every asset is a local folder of pdfjs-dist, loaded by file URL', urls.every((u, i) => u.startsWith('file:///') && u.endsWith(folder(['cmaps', 'standard_fonts', 'wasm', 'iccs'][i]))) && urls.every((u) => fs.existsSync(new URL(u))), urls.join(' '));
    check('the console of every window so far has no error, so the page broke none of its content security rules', errors.length === 0, errors.join(' | '));

    console.log('cut off from the network, and from paths');
    const refusal = await win.webContents.session.fetch('https://pomelo-offline-check.invalid/').then(() => 'answered', (e) => e.message);
    check('the window session cancels a request to the web', /ERR_BLOCKED_BY_CLIENT/.test(refusal), refusal);
    check('the page cannot fetch the web either', (await js(win, `fetch('https://pomelo-offline-check.invalid/').then(() => 'answered', () => 'refused')`)) === 'refused');
    const state = await js(win, `workspaceApi.state().then((s) => JSON.stringify(s))`);
    check('the page is given a token, a name and a size, and no path', Object.keys(JSON.parse(state).documents[0]).sort().join() === 'added,canRedo,canUndo,dirty,name,size,token' && !state.includes(root.replace(/\\/g, '\\\\')) && !/[A-Za-z]:\\\\/.test(state), state);
    check('the page cannot read with a token it was not given', (await js(win, `workspaceApi.read('0'.repeat(64), 0, 10).then(() => 'read', () => 'refused')`)) === 'refused');
    check('the page cannot read more than 4 MiB in one call', (await js(win, `workspaceApi.state().then((s) => workspaceApi.read(s.documents[0].token, 0, 4 * 1048576 + 1)).then(() => 'read', () => 'refused')`)) === 'refused');
    await closeAndWait(win);
  }

  console.log('closing the window just after it moved');
  {
    const thrown = [];
    const caught = (e) => thrown.push(e.message);
    process.on('uncaughtException', caught);
    for (let round = 0; round < 3; round++) {
      const win = await openAndWait(fresh(), small);
      const b = win.getBounds();
      win.setBounds({ ...b, x: b.x + 10, width: b.width - 10 });
      win.on('close', () => win.emit('resize'));
      win.close();
      await sleep(900);
    }
    process.off('uncaughtException', caught);
    check('a move or resize that arrives while the window is closing leaves no timer behind to fail on a window that is gone', thrown.length === 0, thrown.join(' | '));
  }

  console.log('tabs: several PDFs in one window');
  {
    const tabState = (win) => js(win, `(() => { const strip = document.getElementById('tabs'); const tabs = [...strip.querySelectorAll('.tab')]; const name = document.getElementById('docname');
      return { strip: !strip.hidden, names: tabs.map((t) => t.firstChild.textContent).join('|'), on: tabs.filter((t) => t.classList.contains('on')).map((t) => t.firstChild.textContent).join(), selected: tabs.filter((t) => t.getAttribute('aria-selected') === 'true').length,
        stops: tabs.filter((t) => t.tabIndex === 0).length, name: name.textContent, nameShown: !document.getElementById('nameline').hidden, pages: document.querySelectorAll('.page').length, canvases: document.querySelectorAll('.page canvas').length, failure: document.getElementById('failure').hidden ? '' : document.getElementById('failure').textContent,
        text: document.querySelector('.page[data-loaded="true"] .textLayer')?.textContent ?? '', page: workspaceViewer.viewer.currentPageNumber, zoom: workspaceViewer.viewer.currentScaleValue, scroll: document.getElementById('scroller').scrollTop, dock: !document.querySelector('.dockwrap')?.hidden }; })()`);
    const showing = (win, text, pages) => until(`${text} on show`, async () => { const s = await tabState(win); return s.text.includes(text) && s.pages === pages; });
    const clickTab = (win, n) => js(win, `document.querySelectorAll('#tabs .tab')[${n}].click()`);
    const closeTab = (win, n) => js(win, `document.querySelectorAll('#tabs .tab')[${n}].querySelector('.x').click()`);
    const other = await makePdf('Other.pdf', 1);
    const notPdf = path.join(root, 'Not a PDF.pdf');
    fs.writeFileSync(notPdf, 'This is a text file with a .pdf name.');

    state.settings = { ...state.settings, pdfRecent: [] };
    let workspace = fresh();
    let win = await openAndWait(workspace, small);
    let s = await tabState(win);
    check('one PDF shows its name and no tabs', !s.strip && s.nameShown && s.name === 'Small.pdf', JSON.stringify(s));

    win.minimize();
    await workspace.open([other]);
    await showing(win, 'page 1 of 1', 1);
    s = await tabState(win);
    check('a second start brings the same window to the front and adds a tab, which is shown', workspace.getWindow() === win && !win.isMinimized() && BrowserWindow.getAllWindows().length === 1 && s.strip && s.names === 'Small.pdf|Other.pdf' && s.on === 'Other.pdf' && !s.nameShown, JSON.stringify(s));
    check('the window is named for the tab on show, and the tab strip is one tab stop', win.getTitle() === 'Other.pdf - Pomelo' && s.selected === 1 && s.stops === 1 && s.failure === '');
    check('the page is drawn with ink on it', (await inkOnFirstPage(win)) > 100);
    await shot(win, 'workspace-tabs.png');

    await workspace.open([small]);
    await sleep(500);
    s = await tabState(win);
    check('a file that is open already is shown, not opened a second time', s.names === 'Small.pdf|Other.pdf' && s.on === 'Small.pdf' && win.getTitle() === 'Small.pdf - Pomelo', JSON.stringify(s));
    await workspace.open([path.join(root, 'small.PDF')]);
    await sleep(300);
    check('whatever the case of its path', (await tabState(win)).names === 'Small.pdf|Other.pdf');
    check('both files are in the recent list, newest first, once each', JSON.stringify(state.settings.pdfRecent) === JSON.stringify([other, small]), JSON.stringify(state.settings.pdfRecent));

    console.log('tabs: one is dragged to another place');
    const dragTab = async (from, to) => {
      const [[x, y], [toX]] = await js(win, `[${from}, ${to}].map((n) => document.querySelectorAll('#tabs .tab')[n].getBoundingClientRect()).map((r) => [r.left + 20, r.top + r.height / 2])`);
      const mouse = (type, at) => win.webContents.sendInputEvent({ type, x: Math.round(at), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
      mouse('mouseDown', x);
      for (let n = 1; n <= 6; n++) { mouse('mouseMove', x + (toX - x) * n / 6); await sleep(20); }
      mouse('mouseUp', toX);
      await sleep(400);
    };
    await dragTab(0, 1);
    s = await tabState(win);
    check('it has its new place, and the document on show stays on show', s.names === 'Other.pdf|Small.pdf' && s.on === 'Small.pdf' && s.pages === 3, JSON.stringify(s));
    await clickTab(win, 0);
    await showing(win, 'page 1 of 1', 1);
    s = await tabState(win);
    check('the new order is kept when another tab is chosen', s.names === 'Other.pdf|Small.pdf' && s.on === 'Other.pdf', JSON.stringify(s));
    await clickTab(win, 1);
    await showing(win, 'page', 3);
    await dragTab(1, 0);
    check('and it can be dragged back', (await tabState(win)).names === 'Small.pdf|Other.pdf');

    console.log('tabs: a tab is left as it was');
    await js(win, `workspaceViewer.viewer.currentScaleValue = '1.5'`);
    await sleep(400);
    await js(win, `workspaceViewer.viewer.currentPageNumber = 3`);
    await sleep(400);
    const left = await tabState(win);
    await clickTab(win, 1);
    await showing(win, 'page 1 of 1', 1);
    s = await tabState(win);
    check('another tab shows its own document and only its pages are drawn: the tab left holds none', s.pages === 1 && s.canvases <= 1 && s.on === 'Other.pdf', JSON.stringify(s));
    await clickTab(win, 0);
    await showing(win, 'page', 3);
    await sleep(600);
    s = await tabState(win);
    check('coming back, the tab has the page, the zoom and the place it was left at', s.page === 3 && s.zoom === '1.5' && Math.abs(s.scroll - left.scroll) <= 2 && s.canvases >= 1, `${JSON.stringify(left)} ${JSON.stringify(s)}`);
    check('and the dock shows its page count', (await js(win, `document.querySelector('.pagecount').textContent.replace(/\\s/g, '')`)) === '/3' && s.dock);

    console.log('tabs: each keeps its own panels');
    const sides = (win) => js(win, `({ rail: document.getElementById('rail').classList.contains('open') ? document.querySelector('#rail [role="radio"][aria-checked="true"]').id : '', links: document.getElementById('hitpanel').classList.contains('open') && document.getElementById('tablinks').getAttribute('aria-checked') === 'true', doc: document.getElementById('docpanel').classList.contains('open') })`);
    const toggle = async (win, id) => { await js(win, `document.getElementById('${id}').click()`); await sleep(600); };
    await clickTab(win, 0);
    await showing(win, 'page', 3);
    await sleep(400);
    if (!(await sides(win)).rail) await toggle(win, 'pagesbtn');
    await js(win, `document.getElementById('tabpages').click()`);
    if (!(await sides(win)).links) await toggle(win, 'linksbtn');
    await sleep(400);
    s = await sides(win);
    check('the first tab has its pages and Links open', s.rail === 'tabpages' && s.links && !s.doc, JSON.stringify(s));

    await clickTab(win, 1);
    await showing(win, 'page 1 of 1', 1);
    await sleep(600);
    s = await sides(win);
    check('the second tab, which was left with its pages put away, has them put away, and nothing open on the right', s.rail === '' && !s.links && !s.doc, JSON.stringify(s));
    await toggle(win, 'pagesbtn');
    await js(win, `document.getElementById('taboutline').click()`);
    await toggle(win, 'docbtn');
    s = await sides(win);
    check('it can show the outline and Document info while the other tab shows its pages and Links', s.rail === 'taboutline' && s.doc && !s.links, JSON.stringify(s));

    await clickTab(win, 0);
    await showing(win, 'page', 3);
    const at = await js(win, `Math.round(document.getElementById('hitpanel').getBoundingClientRect().width)`);
    await sleep(600);
    s = await sides(win);
    check('going back, the first tab has its own again: pages and Links, no Document info', s.rail === 'tabpages' && s.links && !s.doc, JSON.stringify(s));
    check('and Links was already open when the page showed, not sliding in', at >= 290, String(at));

    await clickTab(win, 1);
    await showing(win, 'page 1 of 1', 1);
    await sleep(600);
    s = await sides(win);
    check('the second tab has its own too: the outline and Document info', s.rail === 'taboutline' && s.doc && !s.links, JSON.stringify(s));
    await shot(win, 'workspace-tabs-panels.png');
    await toggle(win, 'docbtn');
    await toggle(win, 'pagesbtn');
    await clickTab(win, 0);
    await showing(win, 'page', 3);
    await sleep(600);
    await toggle(win, 'linksbtn');
    await toggle(win, 'pagesbtn');
    s = await sides(win);
    check('with the panels put away in both tabs, nothing is left open', !s.rail && !s.links && !s.doc, JSON.stringify(s));

    console.log('tabs: the keyboard');
    await js(win, `document.querySelector('#tabs .tab.on').focus()`);
    await press(win, 'Right');
    await showing(win, 'page 1 of 1', 1);
    s = await tabState(win);
    check('Right moves to the next tab and shows it, and the focus stays in the strip', s.on === 'Other.pdf' && (await js(win, `document.activeElement.classList.contains('on') && document.activeElement.closest('#tabs') !== null`)));
    await press(win, 'Home');
    await showing(win, 'page', 3);
    check('Home goes to the first tab', (await tabState(win)).on === 'Small.pdf');
    await press(win, 'End');
    await showing(win, 'page 1 of 1', 1);
    check('End goes to the last', (await tabState(win)).on === 'Other.pdf');

    console.log('tabs: a file that cannot be shown among others');
    await workspace.open([notPdf]);
    await until('the failure', async () => (await tabState(win)).failure !== '');
    s = await tabState(win);
    check('a file that is not a PDF says so in its own tab and the others are untouched', s.on === 'Not a PDF.pdf' && s.failure === 'This file is damaged or is not a PDF' && s.pages === 0 && !s.dock && s.names === 'Small.pdf|Other.pdf|Not a PDF.pdf', JSON.stringify(s));
    await clickTab(win, 0);
    await showing(win, 'page', 3);
    s = await tabState(win);
    check('and the next tab hides the failure and shows its own pages', s.failure === '' && s.on === 'Small.pdf' && s.dock);
    await clickTab(win, 2);
    await until('the failure again', async () => (await tabState(win)).failure !== '');
    check('coming back to it shows the same failure', (await tabState(win)).failure === 'This file is damaged or is not a PDF');

    console.log('tabs: closing');
    const tokens = await js(win, `workspaceApi.state().then((st) => st.documents.map((d) => d.token))`);
    check('the main process knows all three documents', tokens.length === 3);
    await closeTab(win, 2);
    await showing(win, 'page 1 of 1', 1);
    s = await tabState(win);
    check('closing the rightmost tab, which was on show, shows the one before it', s.names === 'Small.pdf|Other.pdf' && s.on === 'Other.pdf' && s.strip && s.failure === '', JSON.stringify(s));
    check('the closed document can no longer be read, the others still can', await js(win, `Promise.all([workspaceApi.read(${JSON.stringify(tokens[2])}, 0, 10).then(() => 'read', () => 'refused'), workspaceApi.read(${JSON.stringify(tokens[1])}, 0, 10).then(() => 'read', () => 'refused')]).then((r) => r.join())`) === 'refused,read');
    await closeTab(win, 0);
    await sleep(500);
    s = await tabState(win);
    check('closing a tab that is not on show leaves the one on show, and one tab left shows its name alone', s.on === 'Other.pdf' && !s.strip && s.nameShown && s.name === 'Other.pdf' && s.pages === 1 && win.getTitle() === 'Other.pdf - Pomelo', JSON.stringify(s));
    check('the tab closed last can no longer be read either', await js(win, `workspaceApi.read(${JSON.stringify(tokens[0])}, 0, 10).then(() => 'read', () => 'refused')`) === 'refused');
    check('the window is still open', workspace.getWindow() === win && !win.isDestroyed());
    await win.webContents.executeJavaScript(`workspaceApi.state().then((st) => workspaceApi.close(st.documents[0].token))`);
    await sleep(800);
    check('closing the last tab closes the window and the file', win.isDestroyed() && workspace.getWindow() === null && workspace.served() === 0 && BrowserWindow.getAllWindows().length === 0);

    console.log('tabs: ten at most');
    const ten = [];
    for (let i = 1; i <= 11; i++) ten.push(await makePdf(`Ten ${String(i).padStart(2, '0')}.pdf`, 1));
    notices.length = 0;
    workspace = fresh();
    win = await openAndWait(workspace, ten[0]);
    await workspace.open(ten.slice(1, 10));
    await sleep(600);
    s = await tabState(win);
    check('ten files are ten tabs and the first of the last batch is on show', s.names.split('|').length === 10 && s.on === 'Ten 02.pdf' && notices.length === 0, JSON.stringify(s));
    win.setSize(1000, 700);
    await sleep(500);
    const room = () => js(win, `(() => { const strip = document.getElementById('tabs'); const box = strip.getBoundingClientRect(); const on = strip.querySelector('.on').getBoundingClientRect(); const right = [...document.querySelectorAll('.titletools > :not([hidden])')][0].getBoundingClientRect(); const left = [...document.querySelectorAll('.titleleft > *')].pop().getBoundingClientRect();
      return { tabs: [...strip.children].map((t) => Math.round(t.getBoundingClientRect().width)), names: Math.min(...[...strip.querySelectorAll('.tab span')].map((n) => Math.round(n.getBoundingClientRect().width))), before: Math.round(box.left - left.right), after: Math.round(right.left - box.right), scrolls: strip.scrollWidth > strip.clientWidth, onInView: on.left >= box.left + (strip.classList.contains('more-left') ? 24 : 0) - 1 && on.right <= box.right - (strip.classList.contains('more-right') ? 24 : 0) + 1, fade: ['more-left', 'more-right'].filter((c) => strip.classList.contains(c)).join() }; })()`);
    let r = await room();
    check('at 1 000 px ten tabs keep 96 px each, with room for about a dozen letters of the name, and the strip scrolls instead of squeezing them (they were 52 px with 11 px of name)', r.tabs.every((w) => w >= 96) && r.names >= 50 && r.scrolls, JSON.stringify(r));
    check('the strip keeps 12 px from the buttons on both sides, and fades on the side that has more tabs', r.before >= 12 && r.after >= 12 && r.fade === 'more-right' && r.onInView, JSON.stringify(r));
    check('a thin line stands between neighbouring tabs, and none beside the tab on show', await js(win, `(() => { const o = [...document.querySelectorAll('#tabs .tab')].map((t) => { const c = getComputedStyle(t, '::before'); return c.content === 'none' ? 'none' : c.opacity + ':' + c.width; }); return o.join(' '); })()`) === 'none 0:1px 0:1px 0.35:1px 0.35:1px 0.35:1px 0.35:1px 0.35:1px 0.35:1px 0.35:1px');
    await shot(win, 'workspace-tabs-ten.png');
    await js(win, `document.getElementById('savebtn').hidden = false`);
    await js(win, `(() => { for (const at of ['.titleleft', '.titletools']) { const b = document.createElement('button'); b.className = 'ib extra'; document.querySelector(at).prepend(b); } })()`);
    await sleep(300);
    r = await room();
    check('with Save showing and a button more on each side, the strip still keeps 12 px from them and the tabs keep their 96 px', r.tabs.every((w) => w >= 96) && r.before >= 12 && r.after >= 12, JSON.stringify(r));
    await shot(win, 'workspace-tabs-ten-save.png');
    await js(win, `(() => { document.getElementById('savebtn').hidden = true; for (const b of document.querySelectorAll('.extra')) b.remove(); })()`);
    await clickTab(win, 9);
    await sleep(500);
    r = await room();
    check('choosing the last tab scrolls it into view, clear of the fade, which moves to the left', r.onInView && r.fade === 'more-left', JSON.stringify(r));
    const wheelAt = await js(win, `(() => { const b = document.getElementById('tabs').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2), from: document.getElementById('tabs').scrollLeft }; })()`);
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: wheelAt.x, y: wheelAt.y, deltaX: 0, deltaY: 120, wheelTicksY: 1 });
    await sleep(400);
    check('the mouse wheel scrolls the strip sideways', (await js(win, `document.getElementById('tabs').scrollLeft`)) < wheelAt.from, JSON.stringify(wheelAt));
    await workspace.open([ten[10]]);
    await sleep(400);
    s = await tabState(win);
    check('an eleventh is refused in the corner notice and opens no tab', s.names.split('|').length === 10 && notices.length === 1 && notices[0].title === 'Too many PDFs open' && notices[0].detail === 'Close one to open another.', JSON.stringify([s.names, notices]));
    await closeTab(win, 0);
    await workspace.open([ten[10]]);
    await until('the new tab', async () => (await tabState(win)).names.includes('Ten 11.pdf'));
    check('with one closed there is room for it', (await tabState(win)).on === 'Ten 11.pdf');
    check('the recent list holds ten paths at most, newest first', state.settings.pdfRecent.length === 10 && state.settings.pdfRecent[0] === ten[10] && !state.settings.pdfRecent.includes(ten[0]), JSON.stringify(state.settings.pdfRecent.map((p) => path.basename(p))));
    await closeAndWait(win);

    console.log('tabs: files dropped on the window');
    workspace = fresh();
    win = await openAndWait(workspace, small);
    const drop = async (files, items = []) => {
      const dbg = win.webContents.debugger;
      if (!dbg.isAttached()) dbg.attach('1.3');
      const data = { items, files, dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, x: 300, y: 300, data });
      await sleep(900);
    };
    await drop([other]);
    s = await tabState(win);
    check('a PDF dropped on the window opens in a new tab and is shown', s.names === 'Small.pdf|Other.pdf' && s.on === 'Other.pdf' && win.getTitle() === 'Other.pdf - Pomelo', JSON.stringify(s));
    notices.length = 0;
    await drop([path.join(root, 'readme.txt')]);
    check('a file that is not a PDF opens nothing and says so', (await tabState(win)).names === 'Small.pdf|Other.pdf' && notices.length === 1 && notices[0].title === 'PDF files only', JSON.stringify(notices));
    await drop([], [{ mimeType: 'text/plain', data: 'some words' }]);
    check('dragged text, which is no file, opens nothing and says nothing', (await tabState(win)).names === 'Small.pdf|Other.pdf' && notices.length === 1, JSON.stringify(notices));
    check('a drop made up by the page does nothing', (await js(win, `(() => { const data = new DataTransfer(); data.items.add(new File(['x'], 'fake.pdf')); document.dispatchEvent(new DragEvent('drop', { dataTransfer: data })); return document.querySelectorAll('#tabs .tab').length; })()`)) === 2);
    win.webContents.debugger.detach();
    notices.length = 0;
    await closeAndWait(win);

    console.log('tabs: the Open dialog starts where the last PDF was');
    check('the newest file in the list gives the folder', require('../../src/features/pdf-workspace/recent').startFolder(state.settings.pdfRecent) === root);
  }

  console.log('the place of the window is remembered');
  {
    state.settings = { pdfView: { window: null } };
    let workspace = fresh();
    let win = await openAndWait(workspace, small);
    win.setBounds({ x: workArea.x + 100, y: workArea.y + 80, width: 1000, height: 700 });
    await sleep(800);
    const moved = win.getBounds();
    check('moving and resizing stores the place and the time, once the user pauses', JSON.stringify({ ...state.settings.pdfView.window, savedAt: 0 }) === JSON.stringify({ ...win.getNormalBounds(), maximised: false, savedAt: 0 }) && Math.abs(Date.now() - state.settings.pdfView.window.savedAt) < 5000 && moved.width === 1000, JSON.stringify(state.settings.pdfView.window));
    await closeAndWait(win);
    workspace = fresh();
    win = await openAndWait(workspace, small);
    const again = win.getBounds();
    check('the next window opens where the last one was', again.x === moved.x && again.y === moved.y && again.width === moved.width && again.height === moved.height, JSON.stringify([moved, again]));
    win.maximize();
    await sleep(800);
    const kept = state.settings.pdfView.window;
    check('maximised is stored with the place it returns to', kept.maximised === true && kept.width === 1000 && kept.x === moved.x, JSON.stringify(kept));
    await closeAndWait(win);
    win = await openAndWait(fresh(), small);
    check('and the window opens maximised', win.isMaximized());
    await closeAndWait(win);
    state.settings = { pdfView: { window: { ...moved, x: workArea.x + 100, y: workArea.y + 80, width: 1000, height: 700, maximised: true, savedAt: Date.now() - 25 * 3600 * 1000 } } };
    win = await openAndWait(fresh(), small);
    check('a place saved more than 24 hours ago is forgotten: the window opens at the default size, not maximised', atDefault(win.getBounds()) && !win.isMaximized(), JSON.stringify(win.getBounds()));
    await closeAndWait(win);
    state.settings = { pdfView: { window: { x: 90000, y: 90000, width: 1000, height: 700, maximised: false, savedAt: Date.now() } } };
    win = await openAndWait(fresh(), small);
    const lost = win.getBounds();
    check('a saved place that is on no screen opens in the middle of the main screen at the default size', atDefault(lost) && !win.isMaximized(), JSON.stringify(lost));
    await closeAndWait(win);
    state.settings = { pdfView: 'not a place' };
    win = await openAndWait(fresh(), small);
    check('a stored value that is not a place is ignored', atDefault(win.getBounds()), JSON.stringify(win.getBounds()));
    await closeAndWait(win);
  }

  console.log('comments a file already holds are markers beside the page');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    const win = await openAndWait(fresh(), await makeCommentsPdf('Comments.pdf'));
    await sleep(800);
    const look = () => js(win, `(() => {
      const page = document.querySelector('.page[data-page-number="1"]'); const p = page.getBoundingClientRect();
      const box = (n) => { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; };
      return { page: box(page), marks: [...page.querySelectorAll('.cmark')].map(box), others: document.querySelectorAll('.page:not([data-page-number="1"]) .cmark').length,
        sections: document.querySelectorAll('.annotationLayer section').length,
        shown: [...document.querySelectorAll('.textAnnotation, .popupAnnotation')].filter((n) => getComputedStyle(n).display !== 'none').length };
    })()`);
    const centreOf = (v, pdfY) => v.page.top + ((842 - pdfY) / 842) * v.page.height;
    const v = await look();
    check(`${theme}: pdf.js draws its annotation layer, and no note icon or popup of its own is shown`, v.sections > 0 && v.shown === 0, JSON.stringify([v.sections, v.shown]));
    check(`${theme}: three comments give three markers on the first page and none elsewhere`, v.marks.length === 3 && v.others === 0, JSON.stringify([v.marks.length, v.others]));
    check(`${theme}: the markers sit outside the right edge of the page`, v.marks.every((m) => m.left >= v.page.right + 8 && m.right <= v.page.right + 40), JSON.stringify(v.marks.map((m) => [m.left, v.page.right])));
    const [note, quiet, said] = v.marks;
    check(`${theme}: the marker of the commented highlight is level with it`, Math.abs((said.top + said.bottom) / 2 - centreOf(v, 510)) < 1.5, `${(said.top + said.bottom) / 2} vs ${centreOf(v, 510)}`);
    check(`${theme}: the note and the invisible highlight are almost at the same height, yet their markers do not overlap, the higher one level with its item`,
      Math.abs(note.top - quiet.top) >= 27 && Math.abs((quiet.top + quiet.bottom) / 2 - centreOf(v, 713)) < 1.5, JSON.stringify([note.top, quiet.top, centreOf(v, 713)]));
    const cardState = () => js(win, `({ cards: [...document.querySelectorAll('.ccard')].map((c) => (c.querySelector('small')?.textContent ?? '') + (c.querySelector('textarea')?.value ?? c.querySelector('p').textContent)), on: document.querySelectorAll('.cmark.on').length,
      lit: [...document.querySelectorAll('.clight')].filter((n) => getComputedStyle(n).opacity === '1').length })`);
    await js(win, `document.querySelectorAll('.page[data-page-number="1"] .cmark')[2].click()`);
    await sleep(400);
    let c = await cardState();
    const light = await js(win, `(() => { const r = document.querySelector('.clight.on').getBoundingClientRect(); return { left: r.left, width: r.width, top: r.top, height: r.height }; })()`);
    check(`${theme}: opening a marker shows its comment, tints the marker and lights what the comment is about`, c.cards.length === 1 && c.cards[0] === '5 Jan 2026, 10:30Check this figure\nwith the team' && c.on === 1 && c.lit === 1
      && Math.abs(light.left - (v.page.left + (100 / 595) * (v.page.right - v.page.left))) < 1.5 && Math.abs(light.width - (160 / 595) * (v.page.right - v.page.left)) < 1.5 && Math.abs(light.top - centreOf(v, 520)) < 1.5, JSON.stringify([c, light]));
    await shot(win, `workspace-comment-${theme}.png`);
    win.webContents.focus();
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Escape' });
    await sleep(400);
    c = await cardState();
    check(`${theme}: Esc closes the card and clears the light`, c.cards.length === 0 && c.on === 0 && c.lit === 0, JSON.stringify(c));
    await js(win, `document.querySelectorAll('.page[data-page-number="1"] .cmark')[0].click()`);
    await sleep(300);
    c = await cardState();
    check(`${theme}: a note shows who wrote it and when`, c.cards.length === 1 && c.cards[0] === 'Sam · 2 Mar 2025, 09:15A note from Sam', JSON.stringify(c.cards));
    await js(win, `document.querySelectorAll('.page[data-page-number="1"] .cmark')[1].click()`);
    await sleep(300);
    c = await cardState();
    check(`${theme}: opening another marker closes the first`, c.cards.length === 1 && c.cards[0] === 'Said before the meeting' && c.on === 1, JSON.stringify(c));
    await js(win, `document.querySelector('.page canvas').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    await sleep(300);
    check(`${theme}: a click anywhere else closes it`, (await cardState()).cards.length === 0);
    await js(win, `document.querySelectorAll('.page[data-page-number="1"] .cmark')[2].click()`);
    await js(win, `document.querySelectorAll('.page[data-page-number="1"] .cmark')[2].click()`);
    check(`${theme}: a second click on the same marker closes it`, (await cardState()).cards.length === 0);

    if (theme === 'light') {
      await js(win, 'workspaceViewer.viewer.spreadMode = 1');
      await sleep(900);
      const two = await look();
      check('in two-page view the left page has its markers on its left, outside it or, on a small screen, just inside its edge', two.marks.length === 3 && two.marks.every((m) => (m.left + m.right) / 2 < two.page.left + 30), JSON.stringify([two.marks.map((m) => m.right), two.page.left]));
      await js(win, 'workspaceViewer.viewer.spreadMode = 0');
      await sleep(900);
      await js(win, `workspaceViewer.viewer.currentScaleValue = 'page-width'`);
      await sleep(1200);
      const wide = await look();
      check('with no room beside the page the markers move just inside its edge', wide.marks.length === 3 && wide.marks.every((m) => m.right <= wide.page.right && m.left >= wide.page.left), JSON.stringify([wide.marks.map((m) => [m.left, m.right]), wide.page]));
      await js(win, `workspaceViewer.viewer.currentScaleValue = 'page-fit'`);
      await sleep(900);

      console.log('scroll bars');
      // The pointer may be over the window, which would show the thumb, so the colours are read from a scroller it cannot reach.
      const probe = await js(win, `(async () => { const n = document.createElement('div'); n.className = 'scroller'; n.style.pointerEvents = 'none'; document.querySelector('.well').append(n);
        const colour = () => getComputedStyle(n).scrollbarColor; const rest = colour(); n.classList.add('scrolling'); await new Promise((r) => setTimeout(r, 600)); const scrolling = colour(); n.remove(); return { rest, scrolling }; })()`);
      check('at rest the scroll bar thumb is transparent, and while the area scrolls it shows', /^rgba\(0, 0, 0, 0\) rgba\(0, 0, 0, 0\)$/.test(probe.rest) && !probe.scrolling.startsWith('rgba(0, 0, 0, 0)'), JSON.stringify(probe));
      await js(win, `document.getElementById('scroller').scrollTop = 120`);
      await sleep(300);
      const marked = await js(win, `document.getElementById('scroller').classList.contains('scrolling')`);
      await sleep(1500);
      check('scrolling the document marks it, and the mark is gone 0.9 s after it stops', marked && !(await js(win, `document.getElementById('scroller').classList.contains('scrolling')`)));
    }
    await closeAndWait(win);
  }
  nativeTheme.themeSource = 'light';

  console.log('a password-protected file');
  {
    const secret = `Pw-${crypto.randomBytes(6).toString('hex')}`;
    const locked = path.join(root, 'Locked.pdf');
    fs.writeFileSync(locked, encryptedPdf(secret));
    const askedFor = (win) => until('the password dialog', () => js(win, `!!document.querySelector('.veil input') && !document.querySelector('.veil input').disabled`));
    const submit = (win, text) => js(win, `(() => { const f = document.querySelector('.veil input'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input')); document.querySelector('.veil .primary').click(); })()`);

    let workspace = fresh();
    calls.length = 0;
    await workspace.open([locked]);
    let win = workspace.getWindow();
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    await askedFor(win);
    const dialog = await js(win, `({ title: document.querySelector('.veil h3').textContent, type: document.querySelector('.veil input').type, hint: document.querySelector('.veil input').placeholder,
      buttons: [...document.querySelectorAll('.veil .btn')].map((b) => b.textContent), focused: document.activeElement === document.querySelector('.veil input'), pages: document.querySelectorAll('.page').length })`);
    check('a protected file asks for its password, in a field that hides what is typed, and shows no page yet', dialog.title === 'Password protected' && dialog.type === 'password' && dialog.hint === 'Password' && dialog.buttons.join() === 'Cancel,Open' && dialog.focused && dialog.pages === 0, JSON.stringify(dialog));
    await sleep(500);
    await shot(win, 'workspace-password.png');
    const head = await js(win, `({ badge: document.querySelector('.veil .ico svg.f text.badge')?.textContent, lock: !!document.querySelector('.veil .ico .lk svg'), labelled: document.querySelector('.veil [role=dialog]').getAttribute('aria-labelledby') })`);
    check('the card shows the file as a PDF icon with a lock on it', head.badge === 'PDF' && head.lock && head.labelled === 'dialog-title', JSON.stringify(head));
    const primary = () => js(win, `document.querySelector('.veil .primary').disabled`);
    const emptyDisabled = await primary();
    await js(win, `(() => { const f = document.querySelector('.veil input'); f.value = 'x'; f.dispatchEvent(new Event('input')); })()`);
    const typedEnabled = !(await primary());
    await js(win, `(() => { const f = document.querySelector('.veil input'); f.value = ''; f.dispatchEvent(new Event('input')); })()`);
    check('the Open button is off until something is typed, and off again when the field is emptied', emptyDisabled && typedEnabled && (await primary()));
    const eye = () => js(win, `(() => { const f = document.querySelector('.veil input'); const b = document.querySelector('.veil .pw button'); return { type: f.type, label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), value: f.value, focused: document.activeElement === f, drawn: !!b.querySelector('svg') }; })()`);
    const before = await eye();
    await js(win, `(() => { document.querySelector('.veil input').value = 'typed text'; document.querySelector('.veil .pw button').click(); })()`);
    const shown = await eye();
    await shot(win, 'workspace-password-shown.png');
    await js(win, `document.querySelector('.veil .pw button').click()`);
    const hidden = await eye();
    check('an eye button in the field shows what was typed and hides it again, keeping the text and the focus', before.type === 'password' && before.label === 'Show password' && before.pressed === 'false' && before.drawn
      && shown.type === 'text' && shown.label === 'Hide password' && shown.pressed === 'true' && shown.value === 'typed text' && shown.focused && hidden.type === 'password' && hidden.label === 'Show password' && hidden.value === 'typed text', JSON.stringify([before, shown, hidden]));
    await js(win, `window.firstCard = document.querySelector('.veil')`);
    await submit(win, 'not the password');
    await until('the second ask', () => js(win, `!!document.querySelector('.veil .emsg.on') && !document.querySelector('.veil input').disabled`));
    const wrong = await js(win, `(() => { const f = document.querySelector('.veil input'); return { same: document.querySelector('.veil') === window.firstCard, message: document.querySelector('.veil .emsg p').textContent, button: document.querySelector('.veil .primary').textContent,
      value: f.value, selected: f.selectionStart === 0 && f.selectionEnd === f.value.length, invalid: f.getAttribute('aria-invalid'), red: document.querySelector('.veil .pw').classList.contains('bad'), focused: document.activeElement === f, enabled: !document.querySelector('.veil .primary').disabled }; })()`);
    await sleep(450);
    await shot(win, 'workspace-password-wrong.png');
    check('a wrong password is answered in the same card: the field turns red, says Wrong Password, keeps what was typed selected, and the button reads Try Again',
      wrong.same && wrong.message === 'Wrong Password' && wrong.button === 'Try Again' && wrong.value === 'not the password' && wrong.selected && wrong.invalid === 'true' && wrong.red && wrong.focused && wrong.enabled, JSON.stringify(wrong));
    await js(win, `window.keep = document.querySelector('.veil input')`);
    await submit(win, secret);
    await until('the first page', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas')`));
    check('the right password opens the file, and the field was emptied and removed', (await js(win, `({ veil: !!document.querySelector('.veil'), field: window.keep.value, failure: document.getElementById('failure').hidden })`)).veil === false
      && (await js(win, `window.keep.value`)) === '' && (await inkOnFirstPage(win)) > 100);
    const sent = calls.filter((call) => JSON.stringify(call.args).includes(secret));
    check('the password reached the main process once, through the unlock call only, and the wrong one never did', sent.length === 1 && sent[0].channel === 'pdfws:unlock' && sent[0].args[1] === secret && !JSON.stringify(calls).includes('not the password'), JSON.stringify(calls.map((c) => c.channel)));
    check('the window title does not carry it', !win.getTitle().includes(secret));
    await closeAndWait(win);

    workspace = fresh();
    calls.length = 0;
    await workspace.open([locked]);
    win = workspace.getWindow();
    await askedFor(win);
    await js(win, `document.querySelector('.veil .btn:not(.primary)').click()`);
    await until('the failure', () => js(win, `!document.getElementById('failure').hidden`));
    const panel = () => js(win, `({ text: document.getElementById('failure').firstChild.textContent, button: document.querySelector('#failure button')?.textContent || '' })`);
    check('cancelling shows that the file is password-protected with an Unlock button, and the main process was told nothing', JSON.stringify(await panel()) === '{"text":"This file is password-protected","button":"Unlock"}' && !calls.some((c) => c.channel === 'pdfws:unlock'));
    await shot(win, 'workspace-locked.png');
    await js(win, `document.querySelector('#failure button').click()`);
    await askedFor(win);
    check('Unlock asks for the password again, from the start', (await js(win, `({ panel: document.getElementById('failure').hidden, error: !!document.querySelector('.veil .bad'), submit: document.querySelector('.veil .primary').textContent })`)).submit === 'Open'
      && (await js(win, `document.getElementById('failure').hidden && !document.querySelector('.veil .bad')`)));
    await submit(win, secret);
    await until('the first page', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas')`));
    check('and the right password then opens the file', (await inkOnFirstPage(win)) > 100 && (await js(win, `document.getElementById('failure').hidden`)) && calls.filter((c) => c.channel === 'pdfws:unlock').length === 1);
    await closeAndWait(win);

    workspace = fresh();
    calls.length = 0;
    await workspace.open([locked]);
    win = workspace.getWindow();
    for (let attempt = 1; attempt <= 5; attempt++) {
      await askedFor(win);
      if (attempt > 1) check(`after ${attempt - 1} wrong passwords the question is still there`, (await js(win, `!!document.querySelector('.veil .bad')`)));
      await submit(win, `wrong ${attempt}`);
      await sleep(300);
    }
    await until('the failure', () => js(win, `!document.getElementById('failure').hidden`));
    check('five wrong passwords end in the same message and Unlock button, with no further question', JSON.stringify(await panel()) === '{"text":"This file is password-protected","button":"Unlock"}' && (await js(win, `!document.querySelector('.veil')`)) && !calls.some((c) => c.channel === 'pdfws:unlock'));
    await js(win, `document.querySelector('#failure button').click()`);
    await askedFor(win);
    check('Unlock after that asks again with a fresh count', !(await js(win, `!!document.querySelector('.veil .bad')`)));
    await closeAndWait(win);
  }

  console.log('the password card while a password is checked');
  {
    const win = await openAndWait(fresh(), small);
    const state = await js(win, `(async () => {
      let aborted = 0;
      const ask = workspaceDialogs.askPassword(false, () => { aborted++; });
      const field = document.querySelector('.veil input');
      field.value = 'x'; field.dispatchEvent(new Event('input'));
      document.querySelector('.veil .primary').click();
      const typed = await ask;
      const primary = document.querySelector('.veil .primary');
      const busy = { typed, field: field.disabled, eye: document.querySelector('.veil .pw button').disabled, primary: primary.disabled, aria: primary.getAttribute('aria-busy'), spinner: !!primary.querySelector('.spin'), label: primary.textContent, cancel: !document.querySelector('.veil .btn:not(.primary)').disabled };
      document.querySelector('.veil .btn:not(.primary)').click();
      workspaceDialogs.closePassword();
      return { busy, aborted, gone: !document.querySelector('.veil') };
    })()`);
    check('while the password is checked the field and the button rest with a spinner, and Cancel still works and stops the check', state.busy.typed === 'x' && state.busy.field && state.busy.eye && state.busy.primary && state.busy.aria === 'true' && state.busy.spinner && state.busy.label === '' && state.busy.cancel && state.aborted === 1 && state.gone, JSON.stringify(state));
    await closeAndWait(win);
  }

  console.log('the dock: pages, zoom and the View menu');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    const win = await openAndWait(fresh(), twelve);
    await sleep(900);
    let d = await dockState(win);
    check(`${theme}: the dock holds the page group, the tools, More and the zoom group and nothing else`, d.titles.join('|') === 'Drag to move|Previous page (Page Up)|Next page (Page Down)|Select (V)|Highlight (H)|Draw (D)|Text (T)|Comment (C)|Sign (S)|Eraser (E)|Pages (P)|More|Zoom out (Ctrl+−)|View options|Zoom in (Ctrl+=)'
      && d.page === '1' && d.count === '/ 12' && d.zoom === 'Fit page' && d.opacity === '1', JSON.stringify(d));
    await js(win, `document.querySelector('.dock [aria-label="Next page"]').click()`);
    await sleep(400);
    d = await dockState(win);
    check(`${theme}: Next goes to page 2, the page box follows and the dock stays`, d.current === 2 && d.page === '2' && !d.folded, JSON.stringify(d));
    const typeInBox = (text) => js(win, `(() => { const f = document.querySelector('.pageno'); f.focus(); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await typeInBox('7');
    await sleep(400);
    d = await dockState(win);
    check(`${theme}: a number and Enter in the page box goes to that page, and the focus returns to the document`, d.current === 7 && d.page === '7' && !d.folded && (await js(win, `document.activeElement === document.getElementById('scroller')`)), JSON.stringify(d));
    await typeInBox('99');
    await sleep(400);
    check(`${theme}: a number past the end goes to the last page`, (await dockState(win)).current === 12);
    await typeInBox('abc');
    await sleep(300);
    d = await dockState(win);
    check(`${theme}: text that is not a number changes nothing and the box shows the page again`, d.current === 12 && d.page === '12', JSON.stringify(d));
    await shot(win, `workspace-dock-${theme}.png`);

    await press(win, '=', ['control']);
    d = await dockState(win);
    check(`${theme}: Ctrl+= zooms in from Fit page to a percentage`, /^\d+%$/.test(d.zoom), JSON.stringify(d));
    await press(win, '0', ['control']);
    check(`${theme}: Ctrl+0 fits the width`, (await dockState(win)).zoom === 'Fit width');
    await press(win, '1', ['control']);
    check(`${theme}: Ctrl+1 is actual size`, (await dockState(win)).zoom === '100%');
    await press(win, '-', ['control']);
    check(`${theme}: Ctrl+minus zooms out`, (await dockState(win)).zoom === '90%');
    await press(win, '+', ['control', 'shift']);
    check(`${theme}: Ctrl+plus with Shift zooms in`, (await dockState(win)).zoom === '100%');
    await js(win, `document.querySelector('.dock [aria-label="Zoom in"]').click()`);
    await sleep(300);
    const zoomedIn = (await dockState(win)).zoom;
    await js(win, `document.querySelector('.dock [aria-label="Zoom out"]').click()`);
    await sleep(300);
    check(`${theme}: the plus and minus buttons zoom in and out`, zoomedIn === '110%' && (await dockState(win)).zoom === '100%', zoomedIn);

    await js(win, `document.querySelector('.dock .zoom').click()`);
    await sleep(500);
    const menu = await js(win, `(() => { const m = document.querySelector('.zoomgroup .menu'); return { shown: !m.hidden, caps: [...m.querySelectorAll('.cap')].map((n) => n.textContent), items: [...m.querySelectorAll('.mi')].map((n) => n.firstChild.textContent),
      keys: [...m.querySelectorAll('kbd')].map((n) => n.textContent), expanded: document.querySelector('.dock .zoom').getAttribute('aria-expanded') }; })()`);
    check(`${theme}: the zoom value opens the View menu with Zoom, Layout and Page colour`, menu.shown && menu.expanded === 'true' && menu.caps.join() === 'Zoom,Layout,Page colour'
      && menu.items.join() === 'Fit width,Fit page,Actual size,Continuous,Two pages side by side,Original,Sepia,Dark,Custom colours…' && menu.keys.join() === 'Ctrl+0,Ctrl+1', JSON.stringify(menu));
    await shot(win, `workspace-menu-${theme}.png`);
    await press(win, 'Escape');
    check(`${theme}: Esc closes the menu`, !(await dockState(win)).menu);
    await js(win, `document.querySelector('.dock .zoom').click()`);
    await js(win, `[...document.querySelectorAll('.menu .mi')].find((n) => n.textContent.startsWith('Two pages')).click()`);
    await sleep(500);
    d = await dockState(win);
    check(`${theme}: choosing Two pages side by side lays the pages out in pairs and closes the menu`, d.layout === 1 && !d.menu, JSON.stringify(d));
    await js(win, `document.querySelector('.dock .zoom').click()`);
    check(`${theme}: the menu marks the layout and the page colour in use`, (await js(win, `[...document.querySelectorAll('.menu .mi.on')].map((n) => n.firstChild.textContent).join()`)) === 'Two pages side by side,Original');
    await js(win, `document.querySelector('.page canvas').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    check(`${theme}: a click elsewhere closes it`, !(await dockState(win)).menu);
    await js(win, `document.querySelector('.dock .zoom').click()`);
    await js(win, `[...document.querySelectorAll('.menu .mi')].find((n) => n.textContent.startsWith('Continuous')).click()`);
    await js(win, `document.querySelector('.dock .zoom').click()`);
    await js(win, `[...document.querySelectorAll('.menu .mi')].find((n) => n.textContent.startsWith('Fit width')).click()`);
    await sleep(500);
    d = await dockState(win);
    check(`${theme}: Continuous and Fit width from the menu are applied`, d.layout === 0 && d.zoom === 'Fit width' && !d.menu, JSON.stringify(d));

    if (theme === 'light') {
      await js(win, `workspaceViewer.viewer.currentScaleValue = 'page-fit'`);
      await sleep(400);
      const scaleOf = () => js(win, `workspaceViewer.viewer.currentScale`);
      const fitScale = await scaleOf();
      win.setBounds({ ...win.getBounds(), width: 900, height: 600 });
      await sleep(900);
      check('a fit follows the window as it is resized', Math.abs((await scaleOf()) - fitScale) > 0.01, `${fitScale} -> ${await scaleOf()}`);
      await js(win, `workspaceViewer.viewer.currentScaleValue = '1.5'`);
      await sleep(300);
      win.setBounds({ ...win.getBounds(), width: 1100, height: 760 });
      await sleep(900);
      check('a zoom the user chose stays as it is when the window is resized', (await scaleOf()) === 1.5, String(await scaleOf()));
      win.setBounds({ ...win.getBounds(), width: 900, height: 600 });
      await sleep(900);
      const fits = await js(win, `(() => { const r = document.querySelector('.dock').getBoundingClientRect(); const w = document.querySelector('.well').getBoundingClientRect(); return r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom; })()`);
      check('in a window of the smallest size the dock is inside the document area', fits);
      win.setBounds({ ...win.getBounds(), width: size.width, height: size.height });
      await sleep(600);

      console.log('zoom keeps the point under the pointer');
      await js(win, `workspaceViewer.viewer.currentScaleValue = '2.5'`);
      await sleep(800);
      const at = await js(win, `(async () => { const s = document.getElementById('scroller'); const scaleBefore = workspaceViewer.viewer.currentScale; s.scrollLeft = 400; s.scrollTop = document.querySelector('.page[data-page-number="2"]').offsetTop + 300;
        await new Promise((r) => setTimeout(r, 400)); const c = s.getBoundingClientRect(); const x = c.left + 500; const y = c.top + 300;
        const page = [...document.querySelectorAll('.page')].find((p) => { const r = p.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }); const r = page.getBoundingClientRect();
        window.probe = { n: page.dataset.pageNumber, x, y, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height };
        s.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, clientX: x, clientY: y, bubbles: true, cancelable: true })); return { scale: scaleBefore, ...window.probe }; })()`);
      await sleep(900);
      const after = await js(win, `(() => { const p = window.probe; const r = document.querySelector('.page[data-page-number="' + p.n + '"]').getBoundingClientRect(); return { scale: workspaceViewer.viewer.currentScale, x: r.left + p.fx * r.width, y: r.top + p.fy * r.height }; })()`);
      check('Ctrl and the wheel zoom one step and the spot under the pointer stays under it', after.scale > at.scale && Math.abs(after.x - at.x) < 3 && Math.abs(after.y - at.y) < 3, JSON.stringify([at, after]));
      await js(win, `workspaceViewer.viewer.currentScaleValue = 'page-fit'`);
      await sleep(600);

      console.log('scrolling leaves the dock alone, and a round button folds it away and back');
      const scrollTo = async (top) => { await js(win, `document.getElementById('scroller').scrollTop = ${top}`); await sleep(500); };
      const foldState = () => js(win, `(() => { const d = document.querySelector('.dock'); const f = document.querySelector('.fold'); const dr = document.querySelector('.dockwrap').getBoundingClientRect(); const fr = f.getBoundingClientRect(); const br = d.getBoundingClientRect();
        const p = document.querySelector('.dock .zoom').getBoundingClientRect(); const hit = document.elementFromPoint((p.left + p.right) / 2, (p.top + p.bottom) / 2);
        return { folded: d.classList.contains('folded'), opacity: getComputedStyle(d).opacity, inert: d.inert, title: f.title, label: f.getAttribute('aria-label'), fx: (fr.left + fr.right) / 2 - (dr.left + dr.right) / 2,
          fy: (fr.top + fr.bottom) / 2 - (dr.top + dr.bottom) / 2, gap: fr.left - dr.right, button: getComputedStyle(f).opacity, reachable: !!hit && !!hit.closest('.dock'), away: br.top >= document.querySelector('.well').getBoundingClientRect().bottom, round: getComputedStyle(f).borderRadius,
          select: getComputedStyle(d).userSelect, alpha: Number(getComputedStyle(d).backgroundColor.match(/[0-9.]+/g)[3] ?? 1) }; })()`);
      await scrollTo(0);
      await scrollTo(300);
      let f = await foldState();
      check('scrolling down leaves the dock where it is', !f.folded && f.opacity === '1' && f.reachable, JSON.stringify(f));
      await scrollTo(600);
      await scrollTo(100);
      check('so does scrolling back up', (await foldState()).opacity === '1');
      check('a round button stands just past the end of the dock, level with it, and offers to hide it', Math.abs(f.fy) < 2 && f.gap > 6 && f.gap < 14 && f.title === 'Hide controls' && f.label === 'Hide controls' && f.round === '50%', JSON.stringify(f));
      check('the dock is opaque enough that text under it does not show through, and cannot be selected from it', f.alpha >= 0.95 && f.select === 'none', JSON.stringify(f));
      await js(win, `document.querySelector('.fold').click()`);
      // The button moves for .6 s after a .26 s delay, and its ease leaves it 2 px short at 700 ms.
      await sleep(1000);
      f = await foldState();
      check('the button slides the dock off the bottom edge, and then the button takes the middle of where the dock was', f.folded && f.away && f.opacity === '1' && f.inert && !f.reachable && f.button === '1' && Math.abs(f.fx) < 2 && Math.abs(f.fy) < 2 && f.title === 'Show controls' && f.label === 'Show controls', JSON.stringify(f));
      await shot(win, `workspace-dock-folded-${theme}.png`);
      await js(win, `workspaceViewer.viewer.currentPageNumber = 5`);
      await sleep(300);
      check('a folded dock still shows the page for a moment when it changes', await js(win, `(() => { const n = document.querySelector('.flash'); return n.classList.contains('show') && n.textContent === '5 / 12'; })()`));
      await scrollTo(400);
      check('scrolling does not bring it back', (await foldState()).folded);
      await js(win, `document.querySelector('.fold').click()`);
      await sleep(700);
      f = await foldState();
      check('pressing the button again brings the dock back, and the button returns beside it', !f.folded && !f.away && f.opacity === '1' && !f.inert && f.reachable && f.gap > 6 && f.gap < 14 && Math.abs(f.fy) < 2 && f.title === 'Hide controls', JSON.stringify(f));
      await js(win, `workspaceViewer.viewer.currentPageNumber = 1`);
    }
    await closeAndWait(win);
  }
  nativeTheme.themeSource = 'light';

  console.log('Ctrl and the wheel zoom anywhere in the window');
  {
    const win = await openAndWait(fresh(), twelve);
    await sleep(900);
    const height = await js(win, 'innerHeight');
    const percent = async () => Number.parseInt(await js(win, `document.querySelector('.zoom').textContent`), 10);
    const wheel = async (x, y, ticks) => {
      win.webContents.focus();
      for (let i = 0; i < Math.abs(ticks); i++) win.webContents.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: ticks > 0 ? 100 : -100, wheelTicksY: ticks > 0 ? 1 : -1, modifiers: ['control'] });
      await sleep(500);
    };
    for (const [name, x, y] of [['the page', 600, 300], ['the dock', 600, height - 40], ['the title row', 600, 20]]) {
      await press(win, '1', ['control']);
      await wheel(x, y, 1);
      const one = await percent();
      await press(win, '1', ['control']);
      await wheel(x, y, 3);
      const three = await percent();
      await wheel(x, y, -3);
      const back = await percent();
      check(`over ${name}: Ctrl and the wheel zoom in, and three quick turns go further than one`, one > 100 && three > one, `${one} ${three}`);
      check(`over ${name}: and the wheel the other way zooms out`, back < three, `${three} -> ${back}`);
    }
    await wheel(600, 300, -3);
    const small = await percent();
    check('the page is not scrolled by it and the browser does not zoom either', (await js(win, `document.getElementById('scroller').scrollTop`)) < 50 && win.webContents.getZoomFactor() === 1 && small > 0, String(small));
    await closeAndWait(win);
  }

  console.log('the dock can stand at the bottom, top, left or right, and stays there');
  {
    state.settings = { pdfView: { window: null } };
    calls.length = 0;
    const workspace = fresh();
    const win = await openAndWait(workspace, twelve);
    await sleep(900);
    const where = () => js(win, `(() => { const dock = document.querySelector('.dock'); const w = document.querySelector('.well').getBoundingClientRect(); const d = dock.getBoundingClientRect();
      return { side: document.querySelector('.well').dataset.dock, left: d.left - w.left, right: w.right - d.right, top: d.top - w.top, bottom: w.bottom - d.bottom, cx: (d.left + d.right) / 2 - (w.left + w.right) / 2, cy: (d.top + d.bottom) / 2 - (w.top + w.bottom) / 2,
        column: getComputedStyle(dock).flexDirection === 'column', dragging: document.querySelector('.dockwrap').classList.contains('dragging'), on: [...document.querySelectorAll('.snap.on')].map((n) => n.className.replace('snap ', '').replace(' on', '')), ghosts: document.querySelectorAll('.snap').length,
        opacity: getComputedStyle(dock).opacity, inside: d.left >= w.left && d.right <= w.right && d.top >= w.top && d.bottom <= w.bottom }; })()`);
    const grip = () => js(win, `(() => { const r = document.querySelector('.grip').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
    const box = await js(win, `(() => { const r = document.querySelector('.well').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; })()`);
    const dragTo = async (x, y, hold = false) => {
      win.webContents.focus();
      const g = await grip();
      mouse('mouseDown', g.x, g.y);
      for (let i = 1; i <= 8; i++) { mouse('mouseMove', g.x + ((x - g.x) * i) / 8, g.y + ((y - g.y) * i) / 8); await sleep(30); }
      await sleep(200);
      if (hold) return;
      mouse('mouseUp', x, y);
      await sleep(800);
    };
    const edges = { left: [box.l + 24, box.t + box.h / 2], right: [box.l + box.w - 24, box.t + box.h / 2], top: [box.l + box.w / 2, box.t + 24], bottom: [box.l + box.w / 2, box.t + box.h - 24] };

    const pager = () => js(win, `(() => { const d = document.querySelector('.dock'); const [prev, next] = [...d.querySelectorAll('.step')]; const no = document.querySelector('.pageno'); const count = document.querySelector('.pagecount');
      const turned = (b) => { const m = new DOMMatrixReadOnly(getComputedStyle(b.querySelector('.i')).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); };
      const cs = getComputedStyle(no); const inset = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
      const mid = (r) => (r.left + r.right) / 2; const dr = d.getBoundingClientRect(); const n = no.getBoundingClientRect(); const c = count.getBoundingClientRect(); const p = prev.getBoundingClientRect(); const x = next.getBoundingClientRect();
      return { prev: turned(prev), next: turned(next), before: n.left + inset - p.right, after: x.left - c.right, noX: mid(n) - mid(dr), countX: mid(c) - mid(dr), slash: getComputedStyle(count.querySelector('.of')).display, text: count.textContent,
        stacked: p.bottom <= n.top && n.bottom <= c.top + 1 && c.bottom <= x.top }; })()`);

    let v = await where();
    let pg = await pager();
    check('in a row the arrows point left and right and the page number sits in the middle between them', pg.prev === 0 && pg.next === 0 && Math.abs(pg.before - pg.after) < 1.5 && pg.slash !== 'none' && pg.text === '/ 12', JSON.stringify(pg));
    const ink = async (selector) => {
      const r = await js(win, `(() => { const b = document.querySelector('${selector}').getBoundingClientRect(); return [b.left + 3, b.top, b.right - 3, b.bottom]; })()`);
      const img = await win.webContents.capturePage();
      const k = img.getSize().width / win.getContentSize()[0];
      const bm = img.toBitmap();
      const px = (x, y) => { const o = (y * img.getSize().width + x) * 4; return (bm[o] + bm[o + 1] + bm[o + 2]) / 3; };
      const bg = px(Math.floor(r[0] * k), Math.floor(r[1] * k) + 1);
      let top = Infinity; let bottom = -1;
      for (let y = Math.floor(r[1] * k); y < Math.ceil(r[3] * k); y++) for (let x = Math.floor(r[0] * k); x < Math.ceil(r[2] * k); x++) if (Math.abs(px(x, y) - bg) > 70) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
      return { top: top / k, bottom: bottom / k };
    };
    const [digit, total] = [await ink('.pageno'), await ink('.pagecount')];
    check('the page number and the total stand on the same line', Math.abs(digit.top - total.top) <= 1 && Math.abs(digit.bottom - total.bottom) <= 1, JSON.stringify([digit, total]));
    check('the dock starts at the bottom middle, 16 px up, in a row', v.side === 'bottom' && Math.abs(v.cx) < 2 && Math.abs(v.bottom - 16) < 2 && !v.column, JSON.stringify(v));
    check('a grip leads the dock, ahead of the page buttons, with a tooltip', (await js(win, `(() => { const g = document.querySelector('.dock').firstElementChild; return g.className === 'grip' && g.title === 'Drag to move' && g.getAttribute('aria-label') === 'Drag to move'; })()`)));
    const dockSize = () => js(win, `(() => { const d = document.querySelector('.dockwrap'); return d.offsetWidth + 'x' + d.offsetHeight; })()`);
    const row = await dockSize();
    await dragTo(...edges.left, true);
    v = await where();
    check('while it is dragged the dock follows the pointer and four places are marked, the nearest in the accent', v.dragging && v.ghosts === 4 && v.on.join() === 'left' && v.left < 120, JSON.stringify(v));
    check(`held against the left edge it follows the pointer past the 16 px it rests at, and the area cuts it off (${v.left} px)`, v.left < 16, JSON.stringify(v));
    mouse('mouseMove', box.l + 4, edges.left[1]);
    await sleep(200);
    v = await where();
    check('and at the very edge of the area it is partly out of it, the nearest place still marked', v.dragging && v.left < 0 && v.on.join() === 'left', JSON.stringify(v));
    mouse('mouseMove', ...edges.left);
    await sleep(100);
    const places = await js(win, `(() => { const s = (side) => { const r = document.querySelector('.snap.' + side).getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }; return { row: [s('bottom'), s('top')], column: [s('left'), s('right')] }; })()`);
    await shot(win, 'workspace-dock-dragging.png');
    mouse('mouseUp', ...edges.left);
    await sleep(800);
    const upright = await dockSize();
    check(`each place marked while dragging is the size of the dock that lands there, ${row} in a row and ${upright} in a column (they were 326x50 and 76x260)`, places.row.every((s) => s === row) && places.column.every((s) => s === upright), JSON.stringify([places, row, upright]));
    v = await where();
    check('dropped near the left edge it stands at the left middle, as a column', v.side === 'left' && v.column && Math.abs(v.left - 16) < 2 && Math.abs(v.cy) < 2 && v.ghosts === 0 && !v.dragging && v.opacity === '1' && v.inside, JSON.stringify(v));
    check('and the main process was told once, with the side', JSON.stringify(calls.filter((c) => c.channel === 'pdfws:dock').map((c) => c.args)) === '[["left"]]' && state.settings.pdfView.dock === 'left');
    pg = await pager();
    check('in a column the arrows point up and down, and the page and the total are stacked in the middle without the slash', pg.prev === 90 && pg.next === 90 && pg.slash === 'none' && pg.text === '/ 12' && pg.stacked && Math.abs(pg.noX) < 1.5 && Math.abs(pg.countX) < 1.5, JSON.stringify(pg));
    await shot(win, 'workspace-dock-left.png');

    const menuBeside = async (side) => {
      await js(win, `document.querySelector('.dock .zoom').click()`);
      await sleep(500);
      const m = await js(win, `(() => { const r = document.querySelector('.zoomgroup .menu').getBoundingClientRect(); const d = document.querySelector('.dock').getBoundingClientRect(); const w = document.querySelector('.well').getBoundingClientRect();
        return { menu: { l: r.left, r: r.right, t: r.top, b: r.bottom }, dock: { l: d.left, r: d.right, t: d.top, b: d.bottom }, well: { l: w.left, r: w.right, t: w.top, b: w.bottom } }; })()`);
      if (side === 'left') return m.menu.l >= m.dock.r + 8 && m.menu.r <= m.well.r && m.menu.t >= m.well.t && m.menu.b <= m.well.b;
      if (side === 'right') return m.menu.r <= m.dock.l - 8 && m.menu.l >= m.well.l && m.menu.t >= m.well.t && m.menu.b <= m.well.b;
      if (side === 'top') return m.menu.t >= m.dock.b + 8 && m.menu.b <= m.well.b && m.menu.l >= m.well.l && m.menu.r <= m.well.r;
      return m.menu.b <= m.dock.t - 8 && m.menu.t >= m.well.t && m.menu.l >= m.well.l && m.menu.r <= m.well.r;
    };
    const closeMenu = () => press(win, 'Escape');
    check('at the left the View menu opens beside the dock, inside the window', await menuBeside('left'));
    await shot(win, 'workspace-dock-left-menu.png');
    await closeMenu();

    await dragTo(...edges.right);
    v = await where();
    check('dragged to the right edge it stands at the right middle', v.side === 'right' && v.column && Math.abs(v.right - 16) < 2 && Math.abs(v.cy) < 2 && v.inside, JSON.stringify(v));
    check('at the right the View menu opens to the dock\'s left', await menuBeside('right'));
    await closeMenu();
    await shot(win, 'workspace-dock-right.png');

    await dragTo(box.l + box.w - 120, box.t + box.h - 30);
    v = await where();
    check('a column dragged near the bottom edge lands at the bottom even though the pointer is far from the middle of that edge', v.side === 'bottom' && !v.column && v.inside && v.ghosts === 0, JSON.stringify(v));

    await dragTo(...edges.top);
    v = await where();
    check('dragged to the top edge it stands at the top middle, as a row', v.side === 'top' && !v.column && Math.abs(v.top - 16) < 2 && Math.abs(v.cx) < 2 && v.inside, JSON.stringify(v));
    check('at the top the View menu opens below the dock', await menuBeside('top'));
    await closeMenu();
    await shot(win, 'workspace-dock-top.png');

    await dragTo(...edges.bottom);
    v = await where();
    check('dragged back to the bottom edge it stands at the bottom middle again', v.side === 'bottom' && !v.column && Math.abs(v.bottom - 16) < 2 && Math.abs(v.cx) < 2, JSON.stringify(v));
    await js(win, `workspaceViewer.viewer.currentPageNumber = 10`);
    await sleep(500);
    pg = await pager();
    check('and with two digits the page number is still in the middle between the arrows', await js(win, `document.querySelector('.pageno').value`) === '10' && pg.prev === 0 && Math.abs(pg.before - pg.after) < 1.5, JSON.stringify(pg));
    await js(win, `workspaceViewer.viewer.currentPageNumber = 1`);
    check('at the bottom the View menu opens above it', await menuBeside('bottom'));
    await closeMenu();

    const stored = calls.filter((c) => c.channel === 'pdfws:dock').length;
    const g = await grip();
    win.webContents.focus();
    mouse('mouseDown', g.x, g.y);
    mouse('mouseUp', g.x, g.y);
    await sleep(700);
    v = await where();
    check('a click on the grip without a drag changes nothing and sends nothing', v.side === 'bottom' && !v.dragging && v.ghosts === 0 && calls.filter((c) => c.channel === 'pdfws:dock').length === stored, JSON.stringify(v));

    await dragTo(...edges.left, true);
    await js(win, `window.dispatchEvent(new Event('blur'))`);
    await sleep(800);
    v = await where();
    check('when the window loses focus in the middle of a drag, the dock settles at the nearest place and no place stays marked', v.side === 'left' && !v.dragging && v.ghosts === 0 && v.inside, JSON.stringify(v));
    mouse('mouseUp', ...edges.left);
    await dragTo(...edges.bottom);

    await js(win, `document.querySelector('.grip').focus()`);
    await press(win, 'Left');
    await sleep(500);
    check('with the grip focused the arrow keys move the dock: Left', (await where()).side === 'left');
    await press(win, 'Up');
    await sleep(400);
    check('Up', (await where()).side === 'top');
    await press(win, 'Right');
    await sleep(400);
    check('Right', (await where()).side === 'right');
    await press(win, 'Down');
    await sleep(400);
    check('and Down brings it back to the bottom, without turning a page', (await where()).side === 'bottom' && (await js(win, 'workspaceViewer.viewer.currentPageNumber')) === 1);

    const before = state.settings.pdfView.dock;
    for (const bad of ['elsewhere', 5, null, {}, 'LEFT', ['left']]) await js(win, `workspaceApi.setDock(${JSON.stringify(bad)})`);
    check('the page cannot store a place that is not one of the four', state.settings.pdfView.dock === before, `${before} -> ${state.settings.pdfView.dock}`);

    await dragTo(...edges.left);
    check('the window kept its own stored place beside the dock\'s', state.settings.pdfView.dock === 'left' && !!state.settings.pdfView.window && state.settings.pdfView.window.width > 0, JSON.stringify(state.settings.pdfView));

    console.log('reading with the dock at the side');
    win.webContents.sendInputEvent({ type: 'mouseMove', x: box.l + box.w / 2, y: box.t + 200 });
    await js(win, `document.getElementById('scroller').focus()`);
    await js(win, `document.getElementById('scroller').scrollTop = 0`);
    await sleep(400);
    await js(win, `document.getElementById('scroller').scrollTop = 400`);
    await sleep(600);
    v = await where();
    check('scrolling down leaves a dock at the left where it is', v.opacity === '1' && Math.abs(v.left - 16) < 2, JSON.stringify(v));
    const column = () => js(win, `(() => { const d = document.querySelector('.dockwrap').getBoundingClientRect(); const b = document.querySelector('.dock').getBoundingClientRect(); const f = document.querySelector('.fold').getBoundingClientRect(); return { fx: (f.left + f.right) / 2 - (d.left + d.right) / 2, fy: (f.top + f.bottom) / 2 - (d.top + d.bottom) / 2, below: f.top - d.bottom, folded: document.querySelector('.dock').classList.contains('folded'), away: b.right <= document.querySelector('.well').getBoundingClientRect().left }; })()`);
    let col = await column();
    check('its round button is centred just below the column', Math.abs(col.fx) < 2 && col.below > 6 && col.below < 14, JSON.stringify(col));
    await js(win, `document.querySelector('.fold').click()`);
    await sleep(700);
    col = await column();
    check('folded, the column has slid off the left edge and the button is in the middle of its place', col.folded && col.away && Math.abs(col.fx) < 2 && Math.abs(col.fy) < 2, JSON.stringify(col));
    await js(win, `document.querySelector('.fold').click()`);
    await sleep(700);
    check('and it comes back', !(await column()).folded);
    await js(win, `document.getElementById('scroller').scrollTop = 100`);
    await sleep(600);
    win.setBounds({ ...win.getBounds(), width: 900, height: 600 });
    await sleep(900);
    check('at the smallest window a column dock is inside the document area', (await where()).inside);
    win.setBounds({ ...win.getBounds(), width: size.width, height: size.height });
    await sleep(600);
    await closeAndWait(win);

    const again = await openAndWait(fresh(), twelve);
    await sleep(900);
    check('the next window opens with the dock where it was left', (await js(again, `document.querySelector('.well').dataset.dock`)) === 'left');
    await closeAndWait(again);
    state.settings = { pdfView: { window: null, dock: 'diagonal' } };
    const odd = await openAndWait(fresh(), twelve);
    check('a stored place that is not one of the four is ignored: the dock is at the bottom', (await js(odd, `document.querySelector('.well').dataset.dock`)) === 'bottom');
    await closeAndWait(odd);
    state.settings = { pdfView: { window: null, dock: 'top' } };
    const top = await openAndWait(fresh(), twelve);
    await sleep(900);
    await js(top, `document.getElementById('focus').click()`);
    await until('full screen', () => top.isFullScreen());
    await sleep(1000);
    const dockVisible = () => js(top, DOCK_IN_VIEW);
    check('in focus reading a dock at the top is hidden until the pointer is near the top', (await dockVisible()) === 0);
    await js(top, `document.getElementById('scroller').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 600, clientY: 90 }))`);
    await sleep(600);
    const topFocus = await js(top, `(() => { const d = document.querySelector('.dock').getBoundingClientRect(); const t = document.querySelector('.titlerow').getBoundingClientRect(); return { dock: Number(${DOCK_IN_VIEW}), clear: d.top >= t.bottom }; })()`);
    check('and then shows, below the title row', topFocus.dock === 1, JSON.stringify(topFocus));
    await shot(top, 'workspace-focus-dock-top.png');
    await press(top, 'Escape');
    await until('windowed', () => !top.isFullScreen());
    await closeAndWait(top);
    state.settings = { pdfView: { window: null } };
  }

  console.log('focus reading');
  {
    state.settings = { pdfView: { window: null } };
    const workspace = fresh();
    const win = await openAndWait(workspace, twelve);
    await sleep(900);
    const placed = JSON.stringify(state.settings.pdfView.window);
    await js(win, `workspaceViewer.viewer.currentScaleValue = '1.5'`);
    const look = () => js(win, `(() => { const t = document.querySelector('.titlerow').getBoundingClientRect(); const dock = getComputedStyle(document.querySelector('.dock'));
      const b = document.getElementById('focus'); return { full: document.body.classList.contains('focus'), title: b.title, label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'),
        titleBottom: t.bottom, dock: ${DOCK_IN_VIEW}, dockClick: dock.pointerEvents, hint: Number(getComputedStyle(document.querySelector('.edgehint')).opacity), scale: workspaceViewer.viewer.currentScaleValue,
        page: workspaceViewer.viewer.currentPageNumber, pill: document.querySelector('.flash').classList.contains('show'), pillText: document.querySelector('.flash').textContent }; })()`);
    let v = await look();
    check('the title row has a Focus reading button with its shortcut', v.title === 'Focus reading (F11)' && v.label === 'Focus reading' && v.pressed === 'false' && !v.full && v.titleBottom > 40, JSON.stringify(v));
    await js(win, `document.getElementById('focus').click()`);
    check('the button puts the window full screen', await until('full screen', () => win.isFullScreen()));
    await sleep(900);
    v = await look();
    check('in focus reading the title row and the dock are out of sight, a handle hints at the dock, and the zoom is Fit page', v.full && v.titleBottom <= 0 && v.dock === 0 && v.dockClick === 'none' && v.hint > 0.4 && v.scale === 'page-fit', JSON.stringify(v));
    check('the button now leaves focus reading', v.title === 'Leave focus reading (Esc)' && v.label === 'Leave focus reading' && v.pressed === 'true', JSON.stringify(v));
    await shot(win, 'workspace-focus.png');
    const at = (x, y) => js(win, `document.getElementById('scroller').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: ${x}, clientY: ${y} }))`);
    await at(300, 20);
    await sleep(500);
    check('the pointer at the top edge brings the title row back', (await look()).titleBottom >= 40);
    await shot(win, 'workspace-focus-title.png');
    await at(300, 400);
    await sleep(500);
    check('and it goes away with the pointer', (await look()).titleBottom <= 0);
    await at(300, await js(win, 'innerHeight - 40'));
    await sleep(600);
    v = await look();
    check('the pointer near the bottom edge brings the dock back', v.dock === 1 && v.dockClick !== 'none' && v.hint === 0, JSON.stringify(v));
    await shot(win, 'workspace-focus-dock.png');
    await at(300, 300);
    await sleep(500);
    check('and it goes away with the pointer', (await look()).dock === 0);
    await js(win, `document.querySelector('.dock .sm').focus()`);
    await sleep(500);
    check('Tab brings the dock back and keeps it while the focus is inside it', (await look()).dock === 1);
    await js(win, `document.getElementById('scroller').focus()`);
    await sleep(500);

    console.log('focus reading keeps the bar and its button in step, open or folded');
    const spacing = () => js(win, `(() => { const d = document.querySelector('.dockwrap').getBoundingClientRect(); const b = document.querySelector('.dock').getBoundingClientRect(); const f = document.querySelector('.fold').getBoundingClientRect(); const full = document.body.classList.contains('focus');
      const w = full ? { l: 0, r: innerWidth, b: innerHeight } : (() => { const r = document.querySelector('.well').getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom }; })();
      return { gap: f.left - d.right, fx: (f.left + f.right) / 2 - (d.left + d.right) / 2, fy: (f.top + f.bottom) / 2 - (d.top + d.bottom) / 2, cx: (d.left + d.right) / 2 - (w.l + w.r) / 2, bottom: w.b - d.bottom, seen: ${DOCK_IN_VIEW},
        away: b.top >= w.b, button: getComputedStyle(document.querySelector('.fold')).pointerEvents }; })()`);
    await at(300, await js(win, 'innerHeight - 40'));
    await sleep(900);
    let sp = await spacing();
    check('in focus reading the open bar is centred 16 px above the bottom edge with its button 10 px beside it', Math.abs(sp.cx) < 2 && Math.abs(sp.bottom - 16) < 2 && Math.abs(sp.gap - 10) < 2 && Math.abs(sp.fy) < 2 && sp.button !== 'none', JSON.stringify(sp));
    await js(win, `document.querySelector('.fold').click()`);
    await sleep(1000);
    sp = await spacing();
    check('folded, the bar is off the edge and the button is in the middle of its place', sp.away && Math.abs(sp.fx) < 2 && Math.abs(sp.fy) < 2 && Math.abs(sp.cx) < 2 && sp.button !== 'none', JSON.stringify(sp));
    await shot(win, 'workspace-focus-folded.png');
    await at(300, 300);
    await sleep(900);
    sp = await spacing();
    check('moving the pointer away takes the folded button off the screen with it', sp.button === 'none' && (await js(win, `(() => { const r = document.querySelector('.fold').getBoundingClientRect(); return r.top >= innerHeight; })()`)), JSON.stringify(sp));
    await at(300, await js(win, 'innerHeight - 40'));
    await sleep(900);
    sp = await spacing();
    check('and the edge brings it back in the same place', sp.away && Math.abs(sp.fx) < 2 && Math.abs(sp.fy) < 2 && Math.abs(sp.cx) < 2 && sp.button !== 'none', JSON.stringify(sp));
    await js(win, `document.getElementById('focus').click()`);
    check('leaving focus reading with the bar folded', await until('windowed', () => !win.isFullScreen()));
    await sleep(1200);
    sp = await spacing();
    check('keeps the button in the middle of the bar\'s place, inside the document area', sp.away && Math.abs(sp.fx) < 2 && Math.abs(sp.fy) < 2 && Math.abs(sp.cx) < 2 && Math.abs(sp.bottom - 16) < 2, JSON.stringify(sp));
    await js(win, `document.querySelector('.fold').click()`);
    await sleep(1000);
    sp = await spacing();
    check('and unfolded, the bar and the button are as they were before focus reading', !sp.away && Math.abs(sp.cx) < 2 && Math.abs(sp.bottom - 16) < 2 && Math.abs(sp.gap - 10) < 2 && Math.abs(sp.fy) < 2, JSON.stringify(sp));
    await js(win, `document.getElementById('focus').click()`);
    check('focus reading again', await until('full screen', () => win.isFullScreen()));
    await sleep(1000);
    await js(win, `document.getElementById('scroller').focus()`);

    const page = (await look()).page;
    await press(win, 'PageDown');
    v = await look();
    check('Page Down turns to the next page and a small pill says which', v.page === page + 1 && v.pill && v.pillText === `${page + 1} / 12`, JSON.stringify(v));
    await press(win, 'Right');
    check('the right arrow turns to the next page too', (await look()).page === page + 2);
    await press(win, 'PageUp');
    await press(win, 'Left');
    check('Page Up and the left arrow turn back', (await look()).page === page);
    await sleep(1000);
    check('the pill goes after a moment', !(await look()).pill);

    await press(win, 'F11');
    check('F11 leaves focus reading', await until('windowed', () => !win.isFullScreen()));
    await sleep(900);
    v = await look();
    check('and the zoom the user had comes back', !v.full && v.scale === '1.5' && v.title === 'Focus reading (F11)' && v.titleBottom > 40, JSON.stringify(v));
    const place = (w) => JSON.stringify({ ...w, savedAt: 0 });
    check('entering and leaving full screen did not change the saved place', place(state.settings.pdfView.window) === place(JSON.parse(placed)), `${placed} vs ${JSON.stringify(state.settings.pdfView.window)}`);
    await press(win, 'F11');
    check('F11 enters it', await until('full screen', () => win.isFullScreen()));
    await sleep(900);
    await press(win, 'Escape');
    check('Esc leaves it', await until('windowed', () => !win.isFullScreen()));
    await sleep(600);
    await press(win, 'Escape');
    check('Esc in the window does nothing else', !win.isFullScreen() && !(await look()).full);
    await closeAndWait(win);

    const commented = await openAndWait(fresh(), await makeCommentsPdf('CommentsFocus.pdf'));
    await sleep(800);
    await js(commented, `document.getElementById('focus').click()`);
    await until('full screen', () => commented.isFullScreen());
    await sleep(1500);
    await js(commented, `document.querySelectorAll('.page[data-page-number="1"] .cmark')[2].click()`);
    await sleep(400);
    check('a comment opens in focus reading', (await js(commented, `document.querySelectorAll('.ccard').length`)) === 1);
    await press(commented, 'Escape');
    check('Esc closes an open comment first and stays in focus reading', commented.isFullScreen() && (await js(commented, `document.querySelectorAll('.ccard').length`)) === 0);
    await press(commented, 'Escape');
    check('the next Esc leaves focus reading', await until('windowed', () => !commented.isFullScreen()));
    await closeAndWait(commented);
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
