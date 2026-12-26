// SPDX-License-Identifier: AGPL-3.0-or-later
// Reading in the PDF window: the panels, comments, finding, links and page colours. Saves screenshots.
const { app, BrowserWindow, clipboard, nativeImage, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { PDFDocument, PDFName, PDFString, PDFHexString, StandardFonts, clip, endPath, popGraphicsState, pushGraphicsState, rectangle } = require('pdf-lib');
const { expect: check, failed } = require('../support/expect');
const finish = require('../support/finish');
const { until, press } = require('../support/workspace-page');
const { state, sleep, root, calls, opened, fresh, forgetSize, js, shot, inkContrast, makePdf, openAndWait, makeCommentsPdf, makeOutlinePdf, closeAndWait, dockState, clickPagesButton, typeInto } = require('../support/workspace-suite');

// A hundred pages of twenty annotations each: the first of every page is a highlight with no words, the others are notes. The first
// note's words look like markup.
const MARKUP = '<img src=x onerror="window.ran = 1"><b>bold</b>';

async function makeBusyPdf(name) {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= 100; n++) {
    const page = doc.addPage([595, 842]);
    page.node.set(PDFName.of('Annots'), doc.context.obj(Array.from({ length: 20 }, (_, i) => {
      const rect = [60, 780 - i * 36, 82, 802 - i * 36];
      const fields = i === 0 ? { Subtype: 'Highlight', QuadPoints: [60, 802, 82, 802, 60, 780, 82, 780], C: [1, 1, 0], CA: 0.4 }
        : { Subtype: 'Text', Contents: PDFHexString.fromText(n === 1 && i === 1 ? MARKUP : `Note ${n}.${i}`) };
      return doc.context.register(doc.context.obj({ Type: 'Annot', F: 4, Rect: rect, ...fields }));
    })));
  }
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

// Page 1 has a line of text under each link, from the top: a web page, a mail address, a file, a script, an ftp address, page 3, an
// action that goes to the next page, a link to another file and a program to launch. Pages 2 and 3 say which they are.
async function makeLinksPdf(name) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [first, second, third] = [doc.addPage([595, 842]), doc.addPage([595, 842]), doc.addPage([595, 842])];
  second.drawText('Page two', { x: 80, y: 700, size: 20, font });
  third.drawText('Page three', { x: 80, y: 700, size: 20, font });
  const actions = [
    ['Web page', { S: 'URI', URI: PDFString.of('HTTPS://Example.COM/Docs?a=1#top') }],
    ['Mail', { S: 'URI', URI: PDFString.of('mailto:team@example.com') }],
    ['File', { S: 'URI', URI: PDFString.of('file:///C:/Windows/System32/calc.exe') }],
    ['Script', { S: 'URI', URI: PDFString.of('javascript:alert(1)') }],
    ['Ftp', { S: 'URI', URI: PDFString.of('ftp://example.com/x') }],
    ['Go to page 3', { S: 'GoTo', D: [third.ref, 'Fit'] }],
    ['Next page', { S: 'Named', N: 'NextPage' }],
    ['Another file', { S: 'GoToR', F: PDFString.of('other.pdf'), D: [0, 'Fit'] }],
    ['Launch', { S: 'Launch', F: PDFString.of('calc.exe') }],
  ];
  const links = actions.map(([text, A], i) => {
    const y = 760 - i * 40;
    first.drawText(text, { x: 80, y, size: 16, font });
    return doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [70, y - 6, 260, y + 20], Border: [0, 0, 0], F: 4, A }));
  });
  first.node.set(PDFName.of('Annots'), doc.context.obj(links));
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

// "delivery" is on every page: with a capital on the first, plainly on the second, and twice on the third, once inside "redelivery".
// A phrase breaks over two lines on the second.
async function makeSearchPdf(name) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [['Delivery of the goods', 'will happen on Monday.'], ['The quick brown', 'fox jumps over the lazy dog.', null, 'You can ask for delivery here.'], ['Delivery', 'redelivery']];
  for (const lines of pages) {
    const page = doc.addPage([595, 842]);
    lines.forEach((line, i) => { if (line) page.drawText(line, { x: 80, y: 700 - i * 20, size: 14, font }); });
  }
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

// Two pages of forty lines, each line six times 'alpha'.
async function makeManyPdf(name) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 0; n < 2; n++) {
    const page = doc.addPage([595, 842]);
    for (let line = 0; line < 40; line++) page.drawText('alpha alpha alpha alpha alpha alpha', { x: 60, y: 800 - line * 18, size: 12, font });
  }
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

const panelState = (win) => js(win, `(() => { const p = document.getElementById('rail'); const b = document.getElementById('pagesbtn'); const w = document.querySelector('.well').getBoundingClientRect(); const items = [...document.querySelectorAll('.thumb')];
  return { width: p.getBoundingClientRect().width, display: getComputedStyle(p).display, hidden: document.getElementById('railinner').hidden, title: b.title, label: b.getAttribute('aria-label'), pressed: b.getAttribute('aria-pressed'), disabled: b.disabled,
    wellLeft: w.left, wellWidth: w.width, items: items.length, canvases: document.querySelectorAll('.thumb canvas').length, on: items.filter((i) => i.classList.contains('on')).map((i) => i.dataset.n).join(),
    labels: items.slice(0, 3).map((i) => i.getAttribute('aria-label')).join(), kept: window.workspaceSidebar.thumbs ? window.workspaceSidebar.thumbs.kept() : -1, current: workspaceViewer.viewer.currentPageNumber, page: document.querySelector('.pageno').value }; })()`);
const outlineState = (win) => js(win, `(() => { const rows = [...document.querySelectorAll('#outline .orow')].filter((r) => !r.closest('[hidden]'));
  const folds = {}; for (const r of document.querySelectorAll('#outline .orow')) if (r.parentElement.hasAttribute('aria-expanded')) folds[r.textContent] = r.parentElement.getAttribute('aria-expanded');
  return { checked: [...document.querySelectorAll('#rail .seg3 button')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(), thumbsHidden: document.getElementById('thumbs').hidden, outlineHidden: document.getElementById('outline').hidden,
    rows: rows.map((r) => r.textContent).join('|'), folds: JSON.stringify(folds), empty: document.querySelector('#outline .empty')?.textContent ?? '', trees: document.querySelectorAll('#outline .tree').length, markup: document.querySelectorAll('#outline b').length,
    tabstops: document.querySelectorAll('#outline .orow[tabindex="0"]').length, focused: document.activeElement.classList.contains('orow') ? document.activeElement.textContent : document.activeElement.id, current: workspaceViewer.viewer.currentPageNumber, canvases: document.querySelectorAll('.thumb canvas').length, inScroller: document.getElementById('scroller').contains(document.activeElement) }; })()`);
const clickRow = (win, title, part = 'span:last-child') => js(win, `[...document.querySelectorAll('#outline .orow')].find((r) => r.textContent === ${JSON.stringify(title)}).querySelector('${part}').click()`);
const commentList = (win) => js(win, `(() => { const view = document.getElementById('commentsview'); const rows = [...view.querySelectorAll('.crow')]; const seen = rows.filter((r) => !r.hidden); const empty = view.querySelector('.sideempty'); const chips = view.querySelector('.cchips');
  return { checked: [...document.querySelectorAll('#rail .seg3 button')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(), shown: !view.hidden, others: document.getElementById('thumbs').hidden && document.getElementById('outline').hidden,
    total: rows.length, seen: seen.length, cards: seen.slice(0, 6).map((r) => r.dataset.kind + ' | ' + r.querySelector('b').textContent + ' | ' + r.querySelector('.cwhere').textContent + ' | ' + (r.querySelector('.ctitle small')?.textContent ?? '') + ' | ' + (r.querySelector('.cbody')?.textContent ?? '') + ' | ' + (r.querySelector('.cquote')?.textContent ?? '')), empty: empty.hidden ? '' : empty.textContent, reading: !document.getElementById('commentprogress').hidden,
    chips: [...chips.children].map((c) => c.textContent + '=' + c.getAttribute('aria-checked')).join(), field: document.getElementById('commentfind').value, placeholder: document.getElementById('commentfind').placeholder,
    now: rows.filter((r) => r.classList.contains('now') && r.getAttribute('aria-current') === 'true').map((r) => r.querySelector('.cbody').textContent).join('|'),
    open: [...document.querySelectorAll('.ccard p')].map((p) => p.textContent).join('|'), marked: document.querySelectorAll('.cmark.on').length, lit: [...document.querySelectorAll('.clight')].filter((n) => getComputedStyle(n).opacity === '1').length,
    current: workspaceViewer.viewer.currentPageNumber, focus: document.activeElement.id, markup: view.querySelectorAll('img, script, .cbody b, .cquote *').length, ran: window.ran ?? 0,
    fits: chips.scrollWidth <= chips.clientWidth && [...document.querySelectorAll('#rail .seg3 button, .cchips button')].every((b) => b.scrollWidth <= b.clientWidth) }; })()`);
const showComments = async (win) => { await js(win, `document.getElementById('tabcomments').click()`); await sleep(400); };
const clickCard = async (win, body) => { await js(win, `[...document.querySelectorAll('#comments .crow')].find((r) => r.querySelector('.cbody').textContent === ${JSON.stringify(body)}).click()`); await sleep(700); };
const chip = (win, name) => js(win, `document.querySelector('.cchips [data-show="${name}"]').click()`);
const barState = (win) => js(win, `(() => { const s = document.querySelector('.findbar'); const b = document.getElementById('findbtn'); const q = s.querySelector('input'); const hits = [...document.querySelectorAll('.textLayer .highlight')];
  return { hidden: s.hidden, count: s.querySelector('.count').textContent, query: q.value, focused: document.activeElement === q, pressed: b.getAttribute('aria-pressed'), title: b.title, hits: hits.length, selected: hits.filter((h) => h.classList.contains('selected')).length,
    page: workspaceViewer.viewer.currentPageNumber, opts: [...s.querySelectorAll('.opt')].map((o) => o.title + '=' + o.getAttribute('aria-pressed')).join(), inScroller: document.getElementById('scroller').contains(document.activeElement), disabled: b.disabled,
    tips: [...s.querySelectorAll('.sm')].map((o) => o.title).join(), placeholder: q.placeholder, titleLeft: [...document.querySelector('.titleleft').children].map((c) => c.id).join() }; })()`);
const countIs = (win, what) => until(String(what), async () => { const c = (await barState(win)).count; return what instanceof RegExp ? what.test(c) : c === what; }, 8000);

app.whenReady().then(async () => {
  const small = await makePdf('Small.pdf', 3);
  const twelve = await makePdf('Twelve.pdf', 12);

  console.log('the pages panel');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    const win = await openAndWait(fresh(), twelve);
    await sleep(800);
    let v = await panelState(win);
    check(`${theme}: the title row has a Pages button, and the panel is shut with nothing built or drawn`, v.title === 'Pages, outline and comments' && v.label === 'Pages, outline and comments' && v.pressed === 'false' && !v.disabled && v.width === 0 && v.hidden && v.items === 0 && v.canvases === 0 && v.kept === 0, JSON.stringify(v));
    const closedWidth = v.wellWidth;
    await clickPagesButton(win);
    v = await panelState(win);
    check(`${theme}: it slides a 214 px panel in beside the pages, and the document area gives up that room`, v.width === 214 && v.pressed === 'true' && !v.hidden && Math.abs(closedWidth - v.wellWidth - 206) <= 1, JSON.stringify(v));
    check(`${theme}: every page has an entry, named by its number, and the page in view is the one outlined`, v.items === 12 && v.labels === 'Page 1,Page 2,Page 3' && v.on === '1', JSON.stringify(v));
    await until('thumbnails', async () => (await panelState(win)).canvases >= 3);
    const thumb = await js(win, `(() => { const c = document.querySelector('.thumb[data-n="1"] canvas'); const r = document.querySelector('.thumb[data-n="1"] .sheet').getBoundingClientRect(); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let pink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 150 && d[i + 2] < 180) pink++; return { w: c.width, h: c.height, cssW: r.width, cssH: r.height, pink, canvases: document.querySelectorAll('.thumb canvas').length, dpr: devicePixelRatio }; })()`);
    check(`${theme}: the visible pages are drawn as thumbnails 120 px wide in the page's proportions, not all twelve at once`, thumb.pink > 20 && Math.abs(thumb.cssW - 120) < 1 && Math.abs(thumb.cssH / thumb.cssW - 842 / 595) < 0.02 && Math.abs(thumb.h / thumb.w - 842 / 595) < 0.02 && thumb.w === Math.ceil(120 * Math.min(thumb.dpr, 2)) && thumb.canvases < 12, JSON.stringify(thumb));
    await shot(win, `workspace-pages-panel-${theme}.png`);
    await js(win, `document.querySelector('.thumb[data-n="7"]').scrollIntoView({ block: 'center' })`);
    await sleep(500);
    await js(win, `document.querySelector('.thumb[data-n="7"]').click()`);
    await sleep(500);
    v = await panelState(win);
    check(`${theme}: a click on a thumbnail goes to that page, outlines it and returns the keys to the document`, v.current === 7 && v.page === '7' && v.on === '7' && (await js(win, `document.activeElement.id`)) === 'scroller', JSON.stringify(v));
    await js(win, `workspaceViewer.viewer.currentPageNumber = 11`);
    await sleep(500);
    v = await js(win, `(() => { const l = document.getElementById('thumbs').getBoundingClientRect(); const t = document.querySelector('.thumb[data-n="11"]').getBoundingClientRect(); return { on: document.querySelector('.thumb.on').dataset.n, inside: t.top >= l.top && t.bottom <= l.bottom, list: [l.top, l.bottom], thumb: [t.top, t.bottom] }; })()`);
    check(`${theme}: when the document moves to another page the outline follows and the panel scrolls to keep it in view`, v.on === '11' && v.inside, JSON.stringify(v));
    await clickPagesButton(win);
    v = await panelState(win);
    check(`${theme}: the button shuts it again: the room comes back, the drawn thumbnails are let go and the bitmaps are kept`, v.width === 0 && v.hidden && v.pressed === 'false' && v.canvases === 0 && v.kept >= 3 && Math.abs(v.wellWidth - closedWidth) <= 1, JSON.stringify(v));
    await clickPagesButton(win);
    await sleep(200);
    v = await panelState(win);
    check(`${theme}: opened again it shows the page in view at once, from the bitmaps it kept`, v.width === 214 && v.canvases >= 3 && v.on === '11', JSON.stringify(v));
    await closeAndWait(win);
  }
  nativeTheme.themeSource = 'light';
  {
    const win = await openAndWait(fresh(), twelve);
    await sleep(800);
    await clickPagesButton(win);
    await js(win, `document.getElementById('focus').click()`);
    check('focus reading with the panel open', await until('full screen', () => win.isFullScreen()));
    await sleep(900);
    const tint = (id) => js(win, `getComputedStyle(document.getElementById('${id}')).backgroundColor`);
    const at = (x, y) => js(win, `document.getElementById('scroller').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: ${x}, clientY: ${y} }))`);
    const full = await js(win, `innerWidth`);
    let v = await panelState(win);
    check('in focus reading the open panel floats over the left edge, the pages keep the whole width, and its thumbnails are drawn', v.width === 214 && v.wellLeft === 0 && v.wellWidth === full && v.canvases >= 3 && (await js(win, `getComputedStyle(document.getElementById('rail')).position`)) === 'absolute', JSON.stringify(v));
    check('the Focus reading button is not tinted as selected, while the Pages button, which is on, is', (await tint('focus')) === 'rgba(0, 0, 0, 0)' && (await tint('pagesbtn')) !== 'rgba(0, 0, 0, 0)', `${await tint('focus')} ${await tint('pagesbtn')}`);
    await shot(win, 'workspace-focus-pages.png');
    await js(win, `document.querySelector('.thumb[data-n="3"]').click()`);
    await sleep(500);
    v = await panelState(win);
    check('a click on a thumbnail in focus reading goes to that page and the panel stays', v.current === 3 && v.on === '3' && v.width === 214, JSON.stringify(v));
    await at(300, 20);
    await sleep(500);
    await js(win, `document.getElementById('pagesbtn').click()`);
    await sleep(900);
    v = await panelState(win);
    check('the Pages button, brought back by the top edge, shuts the panel in focus reading', v.width === 0 && v.pressed === 'false' && v.canvases === 0, JSON.stringify(v));
    await js(win, `document.getElementById('pagesbtn').click()`);
    await sleep(900);
    v = await panelState(win);
    check('and opens it again', v.width === 214 && v.pressed === 'true' && v.canvases >= 3, JSON.stringify(v));
    await js(win, `document.getElementById('focus').click()`);
    check('leaving focus reading', await until('windowed', () => !win.isFullScreen()));
    await sleep(900);
    v = await panelState(win);
    check('puts the panel back beside the pages as it was, with its thumbnails', v.width === 214 && v.wellLeft === 214 && v.canvases >= 3 && v.pressed === 'true', JSON.stringify(v));
    check('and no title-row button is tinted but the Pages button', (await tint('focus')) === 'rgba(0, 0, 0, 0)');
    win.setSize(900, 600);
    await sleep(900);
    v = await js(win, `(() => { const w = document.querySelector('.well').getBoundingClientRect(); const s = document.getElementById('scroller'); return { wellWidth: w.width, sheet: document.querySelector('.page').getBoundingClientRect().width, scroller: s.clientWidth }; })()`);
    check('in a window of the smallest size the pages still fit beside the panel', v.wellWidth > 600 && v.sheet <= v.scroller, JSON.stringify(v));
    await closeAndWait(win);
  }

  console.log('the outline');
  {
    const win = await openAndWait(fresh(), await makeOutlinePdf('Outline.pdf'));
    await sleep(800);
    await clickPagesButton(win);
    let v = await outlineState(win);
    check('the panel opens on its Pages tab, and no bookmark is read until the Outline tab is shown', v.checked === 'Pages=true,Outline=false,Comments=false' && !v.thumbsHidden && v.outlineHidden && v.trees === 0 && v.canvases >= 3, JSON.stringify(v));
    await js(win, `document.getElementById('taboutline').click()`);
    await sleep(500);
    v = await outlineState(win);
    check('the Outline tab shows the bookmarks, the closed one without its children, and puts the thumbnails away', v.checked === 'Pages=false,Outline=true,Comments=false' && v.thumbsHidden && !v.outlineHidden && v.rows === 'Chapter 1|Section 1.1|Section 1.2|Chapter 2|<b>Bold?</b> & more|Appendix', JSON.stringify(v));
    check('a bookmark with children is open, unless the file says it is closed', v.folds === JSON.stringify({ 'Chapter 1': 'true', 'Chapter 2': 'false' }), v.folds);
    check('a title that looks like markup is text, not an element', v.markup === 0, JSON.stringify(v));
    await shot(win, 'workspace-outline-light.png');
    nativeTheme.themeSource = 'dark';
    await sleep(500);
    await shot(win, 'workspace-outline-dark.png');
    nativeTheme.themeSource = 'light';
    await clickRow(win, 'Chapter 2', '.otog');
    await sleep(300);
    v = await outlineState(win);
    check('the chevron opens a closed bookmark and shows its children, and goes nowhere', v.rows.includes('Chapter 2|Hidden child') && v.folds.includes('"Chapter 2":"true"') && v.current === 1, JSON.stringify(v));
    await clickRow(win, 'Chapter 2', '.otog');
    await sleep(300);
    check('and closes it again', !(await outlineState(win)).rows.includes('Hidden child'));
    await clickRow(win, 'Section 1.2');
    await sleep(600);
    v = await outlineState(win);
    check('a click on a bookmark goes to its page and returns the keys to the document', v.current === 3 && v.inScroller, JSON.stringify(v));
    await clickRow(win, 'Chapter 2', '.otog');
    await clickRow(win, 'Hidden child');
    await sleep(600);
    check('a bookmark under an opened one goes to its page', (await outlineState(win)).current === 5);
    await clickRow(win, '<b>Bold?</b> & more');
    await sleep(600);
    check('a title with markup in it goes to its page too', (await outlineState(win)).current === 2);
    await js(win, `workspaceViewer.viewer.currentPageNumber = 4`);
    await sleep(400);
    await clickRow(win, 'Appendix');
    await sleep(400);
    check('a bookmark with no destination is shown and does nothing', (await outlineState(win)).current === 4);
    await js(win, `document.querySelector('#outline .orow').focus()`);
    v = await outlineState(win);
    check('one bookmark is in the Tab order, and the arrow keys move between them', v.tabstops === 1 && v.focused === 'Chapter 1', JSON.stringify(v));
    await press(win, 'Down');
    check('Down moves to the next bookmark', (await outlineState(win)).focused === 'Section 1.1');
    await press(win, 'Left');
    check('Left on a child goes to its parent', (await outlineState(win)).focused === 'Chapter 1');
    await press(win, 'Left');
    v = await outlineState(win);
    check('Left on an open bookmark closes it', v.folds.includes('"Chapter 1":"false"') && !v.rows.includes('Section 1.1') && v.tabstops === 1, JSON.stringify(v));
    await press(win, 'Right');
    check('Right opens it', (await outlineState(win)).rows.startsWith('Chapter 1|Section 1.1'));
    await press(win, 'Right');
    check('and Right again goes to its first child', (await outlineState(win)).focused === 'Section 1.1');
    await press(win, 'Return');
    await sleep(500);
    v = await outlineState(win);
    check('Enter goes to the bookmark page', v.current === 2 && v.inScroller, JSON.stringify(v));
    await js(win, `document.getElementById('tabpages').click()`);
    await sleep(600);
    v = await outlineState(win);
    check('the Pages tab brings the thumbnails back, drawn, and puts the outline away', v.checked === 'Pages=true,Outline=false,Comments=false' && !v.thumbsHidden && v.outlineHidden && v.canvases >= 3, JSON.stringify(v));
    await js(win, `document.getElementById('taboutline').click()`);
    await clickPagesButton(win);
    await clickPagesButton(win);
    v = await outlineState(win);
    check('the tab in use is the one the panel opens on again', v.checked === 'Pages=false,Outline=true,Comments=false' && !v.outlineHidden && v.rows.startsWith('Chapter 1'), JSON.stringify(v));
    await closeAndWait(win);

    const bare = await openAndWait(fresh(), twelve);
    await sleep(800);
    await clickPagesButton(bare);
    await js(bare, `document.getElementById('taboutline').click()`);
    await sleep(500);
    v = await outlineState(bare);
    check('a document with no bookmarks says so', v.empty === 'This document has no bookmarks' && v.trees === 0, JSON.stringify(v));
    await closeAndWait(bare);
  }

  console.log('the comments list');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    const win = await openAndWait(fresh({ solid: true }), await makeCommentsPdf('Listed.pdf'));
    await sleep(800);
    await clickPagesButton(win);
    check(`${theme}: nothing is listed until the Comments tab is shown`, (await commentList(win)).total === 0);
    await showComments(win);
    await until('the cards', async () => !(await commentList(win)).reading);
    let v = await commentList(win);
    check(`${theme}: the Comments tab takes the place of the thumbnails and the outline`, v.checked === 'Pages=false,Outline=false,Comments=true' && v.shown && v.others, JSON.stringify(v));
    check(`${theme}: every comment and highlight has a card with its kind, page and text, in reading order`, v.total === 4 && v.seen === 4 && !v.empty
      && JSON.stringify(v.cards.map((c) => c.split(' | ').slice(1, 5).join(' | '))) === JSON.stringify(['Comment | Page 1 |  | Said before the meeting', 'Comment | Page 1 | 2 Mar 2025, 09:15 | A note from Sam', 'Comment | Page 1 | 5 Jan 2026, 10:30 | Check this figure\nwith the team', 'Highlight | Page 1 |  | No comment here'])
      && JSON.stringify(v.cards.map((c) => c.split(' | ')[0])) === JSON.stringify(['comment', 'comment', 'comment', 'highlight']), JSON.stringify(v));
    check(`${theme}: a comment on text shows the words it is about under its own, and a note on a spot has none`, v.cards[0].endsWith(' | Said before the meeting | Quarterly figures') && v.cards[1].endsWith(' | A note from Sam | '), JSON.stringify(v.cards));
    check(`${theme}: the tabs, the search field and the filter fit the panel at its narrowest`, v.fits && v.placeholder === 'Search comments' && v.chips === 'All=true,Comments=false,Highlights=false', JSON.stringify(v));
    await clickCard(win, 'Check this figure\nwith the team');
    v = await commentList(win);
    check(`${theme}: a click on a comment's card opens the comment beside the page, lights its item and returns the keys to the document`, v.open === 'Check this figure\nwith the team' && v.marked === 1 && v.lit === 1 && v.now === 'Check this figure\nwith the team' && v.focus === 'scroller', JSON.stringify(v));
    await shot(win, `workspace-comments-panel-${theme}.png`);
    // The coloured badge is hidden while the words beside it are measured.
    const dots = (visibility) => js(win, `document.querySelectorAll('#comments .cbadge').forEach((dot) => { dot.style.visibility = '${visibility}'; })`);
    await dots('hidden');
    await sleep(300);
    const inks = {};
    for (const [name, selector] of [['kind', '#comments .crow:not(.now) b'], ['date', '#comments .crow:not(.now) .ctitle small'], ['page', '#comments .crow:not(.now) .cwhere'], ['words', '#comments .crow:not(.now) .cbody'], ['quote', '#comments .crow:not(.now) .cquote'], ['current', '#comments .crow.now b'], ['chip', '.cchips [aria-checked="true"]'], ['other', '.cchips [aria-checked="false"]']]) inks[name] = +(await inkContrast(win, selector)).ratio.toFixed(2);
    await js(win, `document.querySelector('#comments .crow[data-kind="highlight"]').scrollIntoView({ block: 'nearest' })`);
    await sleep(200);
    inks.marked = +(await inkContrast(win, '#comments .crow[data-kind="highlight"] .cword')).ratio.toFixed(2);
    await js(win, `document.querySelector('#comments .crow').scrollIntoView({ block: 'start' })`);
    await dots('');
    check(`${theme}: the words of the cards and the filter read at 4.5:1 or better`, Object.values(inks).every((ratio) => ratio >= 4.5), JSON.stringify(inks));
    const looks = await js(win, `(() => { const of = (s) => { const c = getComputedStyle(document.querySelector(s)); return c.backgroundColor + ' ' + c.borderTopColor; }; return [of('#comments .crow:not(.now)'), of('#comments .crow.now'), of('.cchips [aria-checked="true"]'), of('.cchips [aria-checked="false"]')]; })()`);
    check(`${theme}: the card last chosen and the filter in use differ from the others in fill and edge`, looks[0] !== looks[1] && looks[2] !== looks[3], JSON.stringify(looks));
    if (theme === 'dark') check('dark: the current card and the chosen filter are edged in the accent', looks[1].endsWith('rgb(232, 77, 111)') && looks[2].endsWith('rgb(232, 77, 111)'), JSON.stringify(looks));
    await clickCard(win, 'No comment here');
    v = await commentList(win);
    check(`${theme}: a highlight's card goes to it and opens no comment`, v.now === 'No comment here' && v.open === '' && v.marked === 0, JSON.stringify(v));

    await chip(win, 'comments');
    v = await commentList(win);
    check(`${theme}: Comments leaves the cards that hold a comment`, v.seen === 3 && v.total === 4 && v.chips === 'All=false,Comments=true,Highlights=false', JSON.stringify(v));
    await chip(win, 'highlights');
    v = await commentList(win);
    check(`${theme}: Highlights leaves the marks that hold none`, v.seen === 1 && v.cards[0].startsWith('highlight | Highlight | Page 1 |') && v.cards[0].endsWith(' | No comment here | '), JSON.stringify(v));
    await js(win, `document.getElementById('commentfind').focus()`);
    await typeInto(win, 'figure');
    v = await commentList(win);
    check(`${theme}: the search and the filter work together, and say when nothing is left`, v.seen === 0 && v.empty === 'No matches', JSON.stringify(v));
    await chip(win, 'all');
    v = await commentList(win);
    check(`${theme}: the search keeps the cards whose text, or the words they are about, hold the words, whatever their case`, v.seen === 2 && v.cards[0].endsWith(' | Quarterly figures') && v.cards[1].includes('with the team'), JSON.stringify(v));
    await js(win, `document.getElementById('commentfind').focus()`);
    await press(win, 'Escape');
    v = await commentList(win);
    check(`${theme}: Esc empties the search field and keeps the keys in it`, v.field === '' && v.seen === 4 && v.focus === 'commentfind', JSON.stringify(v));
    await press(win, 'Escape');
    check(`${theme}: a second Esc returns the keys to the document`, (await commentList(win)).focus === 'scroller');
    await js(win, `document.querySelector('#comments .crow').focus()`);
    await press(win, 'Down');
    check(`${theme}: the arrow keys move between the cards`, (await js(win, `document.activeElement.querySelector('.cbody').textContent`)) === 'A note from Sam');
    await closeAndWait(win);

    const bare = await openAndWait(fresh({ solid: true }), twelve);
    await sleep(800);
    await clickPagesButton(bare);
    await showComments(bare);
    await until('the end of the reading', async () => !(await commentList(bare)).reading);
    v = await commentList(bare);
    check(`${theme}: a document with neither says so`, v.total === 0 && v.empty === 'No comments or highlights', JSON.stringify(v));
    const told = await inkContrast(bare, '#comments .sideempty p');
    check(`${theme}: and the words read at 4.5:1 or better`, told.ratio >= 4.5, String(told.ratio));
    await shot(bare, `workspace-comments-none-${theme}.png`);
    await closeAndWait(bare);
  }
  nativeTheme.themeSource = 'light';
  {
    const win = await openAndWait(fresh(), await makeBusyPdf('Busy.pdf'));
    await sleep(800);
    await js(win, `[...document.querySelectorAll('.dock .tool')].find((b) => b.getAttribute('aria-label') === 'Comment').click()`);
    await sleep(500);
    await js(win, `window.longest = 0; let last = performance.now(); window.beat = setInterval(() => { const now = performance.now(); window.longest = Math.max(window.longest, now - last); last = now; }, 20); null`);
    const from = Date.now();
    await js(win, `[...document.querySelectorAll('.optbar button')].find((b) => b.textContent === 'All comments' || b.title === 'All comments').click()`);
    await sleep(100);
    check('All comments, in the bar of the Comment tool, opens the left panel on the list', (await commentList(win)).checked === 'Pages=false,Outline=false,Comments=true' && (await panelState(win)).pressed === 'true');
    const listed = await until('2 000 cards', async () => { const v = await commentList(win); return v.total === 2000 && !v.reading; }, 60000);
    const longest = await js(win, `clearInterval(window.beat); window.longest`);
    console.log(`  (2 000 annotations on 100 pages listed in ${Date.now() - from} ms, longest pause ${Math.round(longest)} ms)`);
    check('2 000 annotations are listed, and the window keeps answering while the pages are read', listed && longest < 500, String(longest));
    check('rows out of view are not laid out', (await js(win, `getComputedStyle(document.querySelector('#comments .crow')).contentVisibility`)) === 'auto');
    let v = await commentList(win);
    check('words that look like markup are listed as text', v.markup === 0 && v.ran === 0 && (await js(win, `[...document.querySelectorAll('#comments .cbody')].some((n) => n.textContent === ${JSON.stringify(MARKUP)})`)), JSON.stringify([v.markup, v.ran]));
    await clickCard(win, 'Note 100.19');
    await until('the comment at the end', async () => (await commentList(win)).open === 'Note 100.19', 15000);
    v = await commentList(win);
    check('the card of the last comment scrolls to the last page and opens it there', v.current === 100 && v.open === 'Note 100.19' && v.marked === 1 && v.lit === 1, JSON.stringify(v));
    await js(win, `document.querySelector('#comments .cpage[data-page="50"] .crow').click()`);
    await sleep(900);
    v = await commentList(win);
    check('and a highlight card goes to its page', v.current === 50 && v.open === '', JSON.stringify(v));
    await clickPagesButton(win);
    await clickPagesButton(win);
    check('shut and opened again, the panel shows the list it had', (await commentList(win)).total === 2000 && (await commentList(win)).shown);
    await sleep(600);
    await closeAndWait(win);

    const again = await openAndWait(fresh({ keepView: true }), await makeCommentsPdf('Listed again.pdf'));
    await until('the list at the next start', async () => (await commentList(again)).total === 4, 15000);
    check('the next start opens on the Comments tab and lists the document', (await commentList(again)).checked === 'Pages=false,Outline=false,Comments=true' && (await commentList(again)).total === 4);
    await closeAndWait(again);
  }

  console.log('resizing the panel');
  {
    const win = await openAndWait(fresh(), twelve);
    await sleep(800);
    await clickPagesButton(win);
    await until('thumbnails', async () => (await panelState(win)).canvases >= 3);
    const geo = () => js(win, `(() => { const p = document.getElementById('rail'); const g = document.getElementById('railgrip'); const gr = g.getBoundingClientRect(); const c = document.querySelector('.thumb[data-n="1"] canvas'); const w = document.querySelector('.well').getBoundingClientRect();
      return { panel: p.getBoundingClientRect().width, gripRight: gr.right, cursor: getComputedStyle(g).cursor, now: g.getAttribute('aria-valuenow'), min: g.getAttribute('aria-valuemin'), max: g.getAttribute('aria-valuemax'), dragging: p.classList.contains('dragging'),
        sheet: document.querySelector('.thumb[data-n="1"] .sheet').getBoundingClientRect().width, canvasW: c ? c.width : 0, wellLeft: w.left, wellWidth: w.width, current: workspaceViewer.viewer.currentPageNumber, dpr: devicePixelRatio, page: document.querySelector('.page').getBoundingClientRect().width, scroller: document.getElementById('scroller').clientWidth }; })()`);
    const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
    const grabAt = () => js(win, `(() => { const r = document.getElementById('railgrip').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 300 }; })()`);
    const drag = async (to, release = true) => {
      const g = await grabAt();
      mouse('mouseDown', g.x, g.y);
      for (let i = 1; i <= 8; i++) { mouse('mouseMove', g.x + ((to - g.x) * i) / 8, g.y); await sleep(30); }
      if (!release) return g;
      mouse('mouseUp', to, g.y);
      await sleep(900);
      return g;
    };
    let v = await geo();
    check('the panel has a grip on its right edge with a resize cursor and its range, and starts at the narrowest, 214 px', v.panel === 214 && Math.abs(v.gripRight - 214) < 1 && v.cursor === 'col-resize' && v.min === '214' && v.max === '320' && v.now === '214' && Math.abs(v.sheet - 120) < 0.5, JSON.stringify(v));
    const g = await drag(295, false);
    v = await geo();
    check('while the grip is dragged the panel follows the pointer at once and the sheets with it, the pictures not yet redrawn', v.dragging && Math.abs(v.panel - 300) <= 1 && Math.abs(v.sheet - 206) <= 1 && v.canvasW === Math.ceil(120 * Math.min(v.dpr, 2)), JSON.stringify(v));
    await shot(win, 'workspace-panel-drag.png');
    mouse('mouseUp', 295, g.y);
    await sleep(900);
    v = await geo();
    check('let go, it keeps that width, the document area has the rest, and the thumbnails are drawn again at the new size', !v.dragging && Math.abs(v.panel - 300) <= 1 && Math.abs(v.wellLeft - v.panel) <= 1 && Math.abs(v.sheet - 206) <= 1 && v.canvasW === Math.ceil(206 * Math.min(v.dpr, 2)) && v.now === String(Math.round(v.panel)) && v.current === 1, JSON.stringify(v));
    await drag(900);
    v = await geo();
    check('dragged far to the right it stops at 320 px, with the thumbnails at their largest', v.panel === 320 && v.now === '320' && Math.abs(v.sheet - 226) <= 1, JSON.stringify(v));
    await shot(win, 'workspace-panel-wide.png');
    win.setSize(900, 600);
    await sleep(900);
    v = await geo();
    check('in a window of the smallest size the widest panel still leaves the pages room', v.wellWidth >= 550 && v.page <= v.scroller, JSON.stringify(v));
    win.setSize(1200, 800);
    await sleep(600);
    await drag(5);
    v = await geo();
    check('dragged far to the left it stops at 214 px, the size it had, with the thumbnails at 120 px', v.panel === 214 && v.now === '214' && Math.abs(v.sheet - 120) <= 1 && v.canvasW === Math.ceil(120 * Math.min(v.dpr, 2)), JSON.stringify(v));
    await js(win, `document.getElementById('railgrip').focus()`);
    await press(win, 'Right');
    await sleep(500);
    check('Right on the focused grip widens it by 16 px', (await geo()).panel === 230);
    await press(win, 'Left');
    await press(win, 'Left');
    await sleep(500);
    check('Left narrows it, and never below 214 px', (await geo()).panel === 214);
    await drag(295);
    await clickPagesButton(win);
    check('shut, the panel gives all its room back', (await geo()).panel === 0);
    await clickPagesButton(win);
    v = await geo();
    check('and it opens again at the width it had', Math.abs(v.panel - 300) <= 1 && v.canvasW === Math.ceil(206 * Math.min(v.dpr, 2)), JSON.stringify(v));
    await js(win, `document.querySelector('.thumb[data-n="3"]').click()`);
    await sleep(500);
    check('a click on a thumbnail still goes to its page', (await geo()).current === 3);
    await closeAndWait(win);
  }

  console.log('finding text and copying it');
  {
    const win = await openAndWait(fresh(), await makeSearchPdf('Search.pdf'));
    await sleep(500);
    const bar = () => barState(win);
    const typeText = (text) => typeInto(win, text);
    const count = (what) => countIs(win, what);
    let v = await bar();
    check('the title row has a Find button after the panel button, ready once the pages are known, and the bar is shut', v.titleLeft === 'pagesbtn,findbtn,linksbtn' && v.title === 'Find (Ctrl+F)' && !v.disabled && v.hidden && v.pressed === 'false', JSON.stringify(v));
    await press(win, 'F', ['control']);
    v = await bar();
    check('Ctrl+F opens the bar with the focus in its field, and the button is pressed', !v.hidden && v.focused && v.pressed === 'true' && v.placeholder === 'Find in document', JSON.stringify(v));
    check('the bar names its buttons, Aa for Match case and W for Whole words, neither on', v.opts === 'Match case=false,Whole words=false' && v.tips === 'Show all results,Previous (Shift+Enter),Next (Enter),Close (Esc)', JSON.stringify(v));
    await typeText('delivery');
    check('searching a word counts the hits in the whole document, 1 of 4', await count('1 of 4'), JSON.stringify(await bar()));
    v = await bar();
    check('the hit on the page in view is marked, and it is the current hit', v.hits >= 1 && v.selected === 1 && v.page === 1, JSON.stringify(v));
    await shot(win, 'workspace-search.png');
    await press(win, 'Return');
    await count('2 of 4');
    v = await bar();
    check('Enter goes to the next hit, on another page', v.count === '2 of 4' && v.page === 2 && v.selected === 1, JSON.stringify(v));
    await press(win, 'Return', ['shift']);
    check('Shift+Enter goes back', await count('1 of 4') && (await bar()).page === 1, JSON.stringify(await bar()));
    for (let i = 0; i < 3; i++) await press(win, 'Return');
    await count('4 of 4');
    v = await bar();
    check('stepping on reaches the last hit, two on page 3', v.count === '4 of 4' && v.page === 3, JSON.stringify(v));
    await press(win, 'Return');
    check('and one more starts again from the first', await count('1 of 4') && (await bar()).page === 1, JSON.stringify(await bar()));
    await js(win, `document.querySelector('.findbar .opt[title="Match case"]').click()`);
    check('Match case leaves the two hits whose capitals are the same, and the button is on', await count('1 of 2') && (await bar()).opts === 'Match case=true,Whole words=false', JSON.stringify(await bar()));
    await js(win, `document.querySelector('.findbar .opt[title="Match case"]').click()`);
    await js(win, `document.querySelector('.findbar .opt[title="Whole words"]').click()`);
    check('Whole words leaves the three hits that are words of their own', await count(/ of 3$/) && (await bar()).opts === 'Match case=false,Whole words=true', JSON.stringify(await bar()));
    await js(win, `document.querySelector('.findbar .opt[title="Whole words"]').click()`);
    await js(win, `document.querySelector('.findbar input').select()`);
    await typeText('brown fox');
    check('a phrase that runs over a line break is found, and both lines are marked', await count('1 of 1') && (await bar()).hits >= 2, JSON.stringify(await bar()));
    await js(win, `document.querySelector('.findbar input').select()`);
    await typeText('zzzz');
    check('a word the file does not have says No results', await count('No results'), JSON.stringify(await bar()));
    await js(win, `document.querySelector('.findbar input').select()`);
    await typeText('delivery');
    await count(/ of 4$/);
    await press(win, 'Escape');
    v = await bar();
    check('Esc closes the bar, takes the marks off the page and puts the focus back in the document', v.hidden && v.hits === 0 && v.pressed === 'false' && v.inScroller, JSON.stringify(v));
    await js(win, `document.getElementById('findbtn').click()`);
    v = await bar();
    check('the button opens it again with the last words selected, and finds them again', !v.hidden && v.query === 'delivery' && v.focused && await until('the marks', async () => (await bar()).hits >= 1), JSON.stringify(await bar()));
    await js(win, `document.getElementById('findbtn').click()`);
    check('and closes it', (await bar()).hidden);

    await js(win, `workspaceViewer.viewer.currentPageNumber = 1`);
    await sleep(800);
    const rects = await js(win, `(() => { const spans = [...document.querySelectorAll('.page[data-page-number="1"] .textLayer span')].filter((s) => /Delivery of the goods|will happen/.test(s.textContent)).map((s) => s.getBoundingClientRect());
      return spans.map((r) => ({ l: r.left, r: r.right, y: r.top + r.height / 2 })); })()`);
    const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
    const saved = await clipboard.readText();
    await clipboard.writeText('');
    mouse('mouseDown', rects[0].l + 1, rects[0].y);
    await sleep(100);
    for (let i = 1; i <= 8; i++) { mouse('mouseMove', rects[0].l + 1 + ((rects[1].r - rects[0].l - 3) * i) / 8, rects[0].y + ((rects[1].y - rects[0].y) * i) / 8); await sleep(30); }
    mouse('mouseUp', rects[1].r - 2, rects[1].y);
    await sleep(300);
    const selected = await js(win, `getSelection().toString()`);
    await press(win, 'C', ['control']);
    const copied = (await clipboard.readText()).replace(/\r\n/g, '\n');
    await clipboard.writeText(saved);
    check('dragging over two lines and Ctrl+C copies them in reading order, one line after the other', /^Delivery of the goods\s*\n+\s*will happen on Monday\.?\s*$/.test(copied), `${JSON.stringify(copied)} selected ${JSON.stringify(selected)} ${JSON.stringify(rects)}`);
    await closeAndWait(win);
  }

  console.log('selecting from empty paper');
  {
    const win = await openAndWait(fresh(), await makeSearchPdf('Search select.pdf'));
    win.setSize(900, 600);
    await sleep(900);
    const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
    const geometry = await js(win, `(() => { const spans = [...document.querySelectorAll('.page[data-page-number="1"] .textLayer span')].filter((s) => /Delivery of the goods|will happen/.test(s.textContent)).map((s) => s.getBoundingClientRect());
      const p = document.querySelector('.page[data-page-number="1"]').getBoundingClientRect(); return { lines: spans.map((r) => ({ l: r.left, r: r.right, y: r.top + r.height / 2 })), page: { l: p.left, r: p.right, b: Math.min(p.bottom, document.querySelector('.dock').getBoundingClientRect().top - 12) } }; })()`);
    const [one, two] = geometry.lines;
    const drag = async (from, to) => {
      mouse('mouseDown', from[0], from[1]);
      await sleep(100);
      for (let i = 1; i <= 10; i++) { mouse('mouseMove', from[0] + ((to[0] - from[0]) * i) / 10, from[1] + ((to[1] - from[1]) * i) / 10); await sleep(30); }
      mouse('mouseUp', to[0], to[1]);
      await sleep(300);
      return js(win, `getSelection().toString().replace(/\\s+/g, ' ').trim()`);
    };
    let picked = await drag([one.l - 40, one.y], [(two.l + two.r) / 2, two.y]);
    check('a press in the blank before a line and a drag into the next one select from the start of the first line', /^Delivery of the goods will \w+/.test(picked) && !/Monday/.test(picked), JSON.stringify(picked));
    picked = await drag([one.r + 60, one.y], [(two.l + two.r) / 2, two.y]);
    check('a press in the blank after a line selects from the end of that line, so only the next line is picked', /^will \w+/.test(picked) && !/Delivery/.test(picked), JSON.stringify(picked));
    picked = await drag([geometry.page.r - 30, geometry.page.b - 30], [(one.l + one.r) / 2, one.y]);
    check('a press far below the text and a drag up into the first line select the lines between them, to the end of the last', /goods will happen on Monday\.$/.test(picked) && !/^Delivery/.test(picked), JSON.stringify(picked));
    await closeAndWait(win);
    forgetSize();
  }

  console.log('finding: the hits listed, marked and coloured');
  {
    const win = await openAndWait(fresh(), await makeSearchPdf('Search hits.pdf'));
    await sleep(500);
    const resultsState = () => js(win, `(() => { const rows = [...document.querySelectorAll('#results .hitrow')]; const sel = document.querySelector('.textLayer .highlight.selected'); const hp = document.getElementById('hitpanel'); const head = document.querySelector('.viewhead'); const first = document.querySelector('#results .hitrow .snip'); const x = document.getElementById('hitclose').getBoundingClientRect(); const well = document.querySelector('.well').getBoundingClientRect();
      return { panelOpen: hp.classList.contains('open'), panelWidth: hp.getBoundingClientRect().width, panelRight: hp.getBoundingClientRect().right, win: innerWidth, listHidden: document.getElementById('hitinner').hidden, railOpen: document.getElementById('rail').classList.contains('open'), railWidth: document.getElementById('rail').getBoundingClientRect().width,
        pagesPressed: document.getElementById('pagesbtn').getAttribute('aria-pressed'), thumbs: document.querySelectorAll('.thumb').length, tabs: [...document.querySelectorAll('#rail .seg3 button')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(),
        side: [...document.querySelectorAll('#hitpanel .seg3 button')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(), total: head.querySelector('.total').textContent, headHeight: head.getBoundingClientRect().height, titleLeft: head.querySelector('.total').getBoundingClientRect().left, rowLeft: first ? first.getBoundingClientRect().left : -1,
        closeRight: x.right, listRight: document.getElementById('results').getBoundingClientRect().right, closeLabel: document.getElementById('hitclose').title, wellRight: well.right, wellLeft: well.left, rows: rows.length, pages: rows.map((r) => r.querySelector('.pg').textContent).join(), marks: rows.map((r) => r.querySelector('mark') ? r.querySelector('mark').textContent : '').join(),
        heads: [...document.querySelectorAll('#results .hitpage')].map((h) => h.firstChild.textContent + '=' + h.lastChild.textContent).join(), snips: rows.map((r) => r.querySelector('.snip').textContent), on: rows.filter((r) => r.classList.contains('on')).map((r) => rows.indexOf(r)).join(), space: parseFloat(document.querySelector('.rowspace').style.height) || 0,
        pressed: document.querySelector('.findbar button[title="Show all results"]').getAttribute('aria-pressed'), selectedText: sel ? sel.textContent : '', selectedPage: sel && sel.closest('.page') ? sel.closest('.page').dataset.pageNumber : '' }; })()`);
    const ticks = () => js(win, `(() => { const c = document.querySelector('.ticks'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const x = Math.floor(c.width / 2); const bands = []; let cur = null;
      for (let y = 0; y < c.height; y++) { const i = (y * c.width + x) * 4; if (d[i + 3] > 0) { if (!cur) { cur = { from: y, to: y, current: false }; bands.push(cur); } cur.to = y; if (d[i] > 240 && d[i + 1] > 220 && d[i + 1] < 250 && d[i + 2] < 100) cur.current = true; } else cur = null; }
      return { w: c.clientWidth, h: c.clientHeight, bands: bands.map((b) => ({ from: +(b.from / c.height).toFixed(3), to: +(b.to / c.height).toFixed(3), current: b.current })) }; })()`);
    let v = await resultsState();
    check('with no search there is no Results panel, and the Pages panel has only its own three tabs', !v.panelOpen && v.panelWidth === 0 && v.listHidden && v.tabs === 'Pages=true,Outline=false,Comments=false', JSON.stringify(v));
    await press(win, 'F', ['control']);
    await typeInto(win, 'delivery');
    await countIs(win, '1 of 4');
    await sleep(900);
    await until('rows', async () => { const r = await resultsState(); return r.snips.length === 4 && r.snips.every(Boolean); });
    v = await resultsState();
    check('searching opens the right-hand panel on its Search tab by itself, with a row for every hit and the list button pressed', v.panelOpen && !v.listHidden && Math.abs(v.panelWidth - 300) <= 1 && v.rows === 4 && v.pressed === 'true' && v.side === 'Search=true,Links=false' && v.total === '4 results', JSON.stringify(v));
    const colours = await js(win, `(() => { const all = [...document.querySelectorAll('.textLayer .highlight')]; const now = all.find((h) => h.classList.contains('selected')); const other = all.find((h) => !h.classList.contains('selected'));
      return { now: getComputedStyle(now).backgroundColor, other: getComputedStyle(other).backgroundColor, ring: getComputedStyle(now).boxShadow }; })()`);
    check('the hit being viewed is a plain yellow highlight, with no ring, and the other hits stay the pink', colours.now === 'rgba(255, 235, 59, 0.6)' && colours.other === 'rgba(232, 77, 111, 0.26)' && colours.ring === 'none', JSON.stringify(colours));
    let t = { bands: [] };
    await until('the marks', async () => { t = await ticks(); return t.bands.length >= 4; });
    check('a mark for each hit stands beside the scroll bar, the first page near the top and the last near the bottom, and the hit in view is yellow', t.w === 8 && t.bands.length === 4 && t.bands[0].from < 0.2 && t.bands[3].to > 0.7 && t.bands[0].current && !t.bands[3].current, JSON.stringify(t));
    await shot(win, 'workspace-search-marks.png');
    await press(win, 'Return');
    await press(win, 'Return');
    await countIs(win, '3 of 4');
    await sleep(300);
    t = await ticks();
    check('stepping on moves the yellow mark with it', t.bands.findIndex((b) => b.current) === 2 && t.bands.filter((b) => b.current).length === 1, JSON.stringify(t));
    v = await resultsState();
    check('the panel stands on the right, 300 px wide, as the Search and Links tabs', v.panelOpen && Math.abs(v.panelWidth - 300) <= 1 && Math.abs(v.panelRight - v.win) <= 1 && v.side === 'Search=true,Links=false' && v.total === '4 results', JSON.stringify(v));
    check('the Pages panel is not opened or built by it: it stays shut with its button off and no thumbnail drawn, and the document area gives up the room on the right only', !v.railOpen && v.railWidth === 0 && v.pagesPressed === 'false' && v.thumbs === 0 && v.wellLeft < 20 && Math.abs(v.wellRight - (v.win - 300)) <= 12, JSON.stringify(v));
    check('the panel is laid out evenly: the count stands where the rows\' words do, and the close button ends where the list ends', v.headHeight === 32 && Math.abs(v.titleLeft - v.rowLeft) <= 1 && Math.abs(v.closeRight - v.listRight) <= 1 && v.closeLabel === 'Hide panel', JSON.stringify(v));
    check('the hits stand under a heading for each page with its count', v.heads === 'Page 1=1,Page 2=1,Page 3=2', JSON.stringify(v));
    check('each row names its page to a screen reader and marks the hit in a few words of the text round it', v.pages === 'Page 1,Page 2,Page 3,Page 3' && v.marks === 'Delivery,delivery,Delivery,delivery' && /^Delivery of the goods/.test(v.snips[0]) && /ask for delivery here/.test(v.snips[1]) && v.snips[1].startsWith('…') && v.snips[2] === 'Delivery redelivery', JSON.stringify(v.snips));
    check('the row of the hit in view is the one marked on', v.on === '2', JSON.stringify(v));
    await shot(win, 'workspace-search-results.png');
    await js(win, `document.querySelectorAll('#results .hitrow')[3].click()`);
    await countIs(win, '4 of 4');
    await sleep(800);
    v = await resultsState();
    check('a click on a row goes to that hit: its page, its text marked in yellow and the count', v.selectedPage === '3' && v.selectedText === 'delivery' && v.on === '3' && (await barState(win)).page === 3, JSON.stringify(v));
    nativeTheme.themeSource = 'dark';
    await sleep(400);
    const darkRow = await js(win, `(() => { const on = getComputedStyle(document.querySelector('#results .hitrow.on')); const off = getComputedStyle([...document.querySelectorAll('#results .hitrow')].find((r) => !r.classList.contains('on'))); return { on: on.backgroundColor, off: off.backgroundColor }; })()`);
    await shot(win, 'workspace-search-current-dark.png');
    nativeTheme.themeSource = 'light';
    await sleep(400);
    check('in the dark the row of the hit in view has a lighter surface than the others', darkRow.on === 'rgba(255, 255, 255, 0.2)' && darkRow.on !== darkRow.off, JSON.stringify(darkRow));
    await js(win, `document.querySelectorAll('#results .hitrow')[0].click()`);
    await countIs(win, '1 of 4');
    await sleep(800);
    v = await resultsState();
    check('and back on the first, on page 1', v.selectedPage === '1' && v.selectedText === 'Delivery' && v.on === '0', JSON.stringify(v));
    await js(win, `document.querySelector('.findbar input').focus()`);
    await press(win, 'Return');
    check('Enter carries on from the row that was clicked', (await countIs(win, '2 of 4')) && (await resultsState()).on === '1');
    await js(win, `document.querySelector('.findbar button[title="Show all results"]').click()`);
    await sleep(900);
    v = await resultsState();
    check('the list button shuts the panel again', !v.panelOpen && v.panelWidth === 0 && v.pressed === 'false', JSON.stringify(v));
    await js(win, `document.querySelector('.findbar button[title="Show all results"]').click()`);
    await sleep(900);
    await js(win, `document.getElementById('hitclose').click()`);
    await sleep(900);
    v = await resultsState();
    check('the panel\'s own close button shuts it and the list button follows', !v.panelOpen && v.pressed === 'false', JSON.stringify(v));
    await js(win, `document.querySelector('.findbar button[title="Show all results"]').click()`);
    await sleep(900);
    await js(win, `document.querySelector('.findbar input').focus()`);
    await press(win, 'Escape');
    await sleep(900);
    v = await resultsState();
    t = await ticks();
    check('closing the bar shuts the Search tab and takes the rows and the marks away', !v.panelOpen && v.panelWidth === 0 && v.listHidden && v.rows === 0 && v.pressed === 'false' && t.bands.length === 0, JSON.stringify({ v, t }));
    await press(win, 'F', ['control']);
    await typeInto(win, 'deliv');
    await until('rows for deliv', async () => (await resultsState()).marks === 'Deliv,deliv,Deliv,deliv');
    v = await resultsState();
    check('the rows show what was searched for, not the hits of the letters before', v.marks === 'Deliv,deliv,Deliv,deliv' && v.rows === 4, JSON.stringify(v));
    await typeInto(win, 'ery');
    await until('rows for delivery', async () => (await resultsState()).marks === 'Delivery,delivery,Delivery,delivery');
    v = await resultsState();
    check('and when the word is finished every row is drawn again for it', v.marks === 'Delivery,delivery,Delivery,delivery' && v.rows === 4 && v.pages === 'Page 1,Page 2,Page 3,Page 3', JSON.stringify(v));
    await closeAndWait(win);
  }

  console.log('finding a word that is found hundreds of times');
  {
    const win = await openAndWait(fresh(), await makeManyPdf('Search many.pdf'));
    await sleep(500);
    await press(win, 'F', ['control']);
    await typeInto(win, 'alpha');
    await countIs(win, '1 of 480');
    await sleep(900);
    const rowsNow = () => js(win, `(() => { const l = document.getElementById('results'); const rows = [...l.querySelectorAll('.hitrow')]; return { rows: rows.length, space: parseFloat(document.querySelector('.rowspace').style.height), top: l.scrollTop, height: l.clientHeight,
      first: rows.length ? rows[0].querySelector('.pg').textContent : '', last: rows.length ? rows[rows.length - 1].querySelector('.pg').textContent : '', empty: rows.filter((r) => !r.querySelector('mark')).length }; })()`);
    let v = await rowsNow();
    check('480 hits on 2 pages are one list as tall as 2 page headings and 480 rows, with only the rows in view built', v.space === 2 * 30 + 480 * 52 && v.rows > 5 && v.rows < 30, JSON.stringify(v));
    await js(win, `document.getElementById('results').scrollTop = 30 + 100 * 52`);
    await sleep(600);
    await js(win, `[...document.querySelectorAll('#results .hitrow')].find((r) => r.style.top === '5230px').click()`);
    await countIs(win, '101 of 480');
    await sleep(1000);
    const clear = await js(win, `(() => { const bar = document.querySelector('.findbar').getBoundingClientRect(); const hit = document.querySelector('.textLayer .highlight.selected').getBoundingClientRect(); const s = document.getElementById('scroller').getBoundingClientRect();
      return { barBottom: bar.bottom, hitTop: hit.top, hitBottom: hit.bottom, scrollerBottom: s.bottom }; })()`);
    check('a hit that is stepped to comes to rest well below the find bar and inside the view', clear.hitTop >= clear.barBottom + 40 && clear.hitBottom <= clear.scrollerBottom, JSON.stringify(clear));
    await js(win, `document.getElementById('results').scrollTop = document.getElementById('results').scrollHeight`);
    await sleep(900);
    v = await rowsNow();
    check('at the end of the list the rows are the last ones, from page 2, and still few', v.last === 'Page 2' && v.rows < 30 && v.empty === 0, JSON.stringify(v));
    await js(win, `[...document.querySelectorAll('#results .hitrow')].pop().click()`);
    check('a click on the last row goes to the last hit', await countIs(win, '480 of 480'));
    await sleep(800);
    check('and the page it is on is in view', (await barState(win)).page === 2, JSON.stringify(await barState(win)));
    await closeAndWait(win);
  }

  console.log('finding in focus reading');
  {
    const win = await openAndWait(fresh(), await makeSearchPdf('Search focus.pdf'));
    await sleep(500);
    await press(win, 'F11');
    await until('full screen', () => win.isFullScreen());
    await sleep(500);
    await press(win, 'F', ['control']);
    await sleep(300);
    const v = await js(win, `(() => { const r = document.querySelector('.findbar').getBoundingClientRect(); return { open: !document.querySelector('.findbar').hidden, top: r.top, focused: document.activeElement.tagName }; })()`);
    check('Ctrl+F opens the bar in focus reading, below the place the title row comes to', v.open && v.top >= 50 && v.focused === 'INPUT', JSON.stringify(v));
    const wellBefore = await js(win, `document.querySelector('.well').getBoundingClientRect().width`);
    await js(win, `document.querySelector('.findbar button[title="Show all results"]').click()`);
    await sleep(800);
    const side = await js(win, `(() => { const p = document.getElementById('hitpanel'); const r = p.getBoundingClientRect(); return { position: getComputedStyle(p).position, right: r.right, width: r.width, win: innerWidth, well: document.querySelector('.well').getBoundingClientRect().width }; })()`);
    check('in focus reading the right-hand panel floats over the right edge and the pages do not move', side.position === 'absolute' && Math.abs(side.right - side.win) <= 1 && Math.abs(side.width - 300) <= 1 && side.well === wellBefore, JSON.stringify(side));
    await press(win, 'Escape');
    check('the first Esc closes the bar and stays in focus reading', win.isFullScreen() && await js(win, `document.querySelector('.findbar').hidden`));
    await press(win, 'Escape');
    check('the next Esc leaves focus reading', await until('windowed', () => !win.isFullScreen()));
    await closeAndWait(win);
  }

  console.log('links in a document');
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme;
    opened.length = 0;
    const win = await openAndWait(fresh(), await makeLinksPdf('Links.pdf'));
    await until('the links', () => js(win, `document.querySelectorAll('.page[data-page-number="1"] .linkAnnotation a').length >= 5`));
    const here = await js(win, `location.href`);
    const page = () => js(win, `workspaceViewer.viewer.currentPageNumber`);
    const onPage = (n) => until(`page ${n}`, async () => (await page()) === n, 5000);
    const stayed = async () => (await js(win, `location.href`)) === here && BrowserWindow.getAllWindows().length === 1;
    const list = await js(win, `[...document.querySelectorAll('.page[data-page-number="1"] .linkAnnotation a')].map((a) => ({ href: a.getAttribute('href'), title: a.title, target: a.target }))`);
    const external = list.filter((a) => /^[a-z]+:/i.test(a.title));
    check(`${theme}: every link to an address holds no address, so a middle click or a drag takes the page nowhere`, external.length === 3 && external.every((a) => a.href === '' && a.target === ''), JSON.stringify(list));
    check(`${theme}: pdf.js draws no link for a file, a script, another document or a program`, list.length === 5 && list.map((a) => a.title).join('|') === 'https://example.com/Docs?a=1#top|mailto:team@example.com|ftp://example.com/x|Go to page 3|Next page', JSON.stringify(list));
    const look = () => js(win, `(() => { const s = getComputedStyle(document.querySelector('.page[data-page-number="1"] .linkAnnotation a')); return { bg: s.backgroundColor, blend: getComputedStyle(document.querySelector('.page[data-page-number="1"] .annotationLayer')).mixBlendMode, opacity: s.opacity }; })()`);
    const blue = await look();
    check(`${theme}: a link is the usual blue, drawn so that the dark text under it turns blue and the paper stays white`, blue.bg === 'rgb(11, 87, 208)' && blue.blend === 'lighten' && blue.opacity === '1', JSON.stringify(blue));
    const firstAt = await js(win, `(() => { const r = document.querySelector('.page[data-page-number="1"] .linkAnnotation a').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(firstAt.x), y: Math.round(firstAt.y) });
    await sleep(300);
    const hover = await look();
    check(`${theme}: with the pointer over a link it is the same blue, not pdf.js's yellow`, hover.bg === 'rgb(11, 87, 208)' && hover.opacity === '1', JSON.stringify(hover));
    const tint = async (rect) => {
      const image = await win.webContents.capturePage({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
      const bytes = image.toBitmap();
      let blueish = 0;
      let dark = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        const [b, g, r] = [bytes[i], bytes[i + 1], bytes[i + 2]];
        if (b > r + 90 && b > g + 50) blueish++;
        else if (r < 90 && g < 90 && b < 90) dark++;
      }
      return { blueish, dark };
    };
    const lines = await js(win, `(() => { const r = document.querySelector('.page[data-page-number="1"]').getBoundingClientRect(); const at = (row) => ({ x: r.left + (80 / 595) * r.width, y: r.top + ((842 - (760 - row * 40 + 16)) / 842) * r.height, width: (110 / 595) * r.width, height: (20 / 842) * r.height });
      return { linked: at(0), plain: at(2), inside: at(5) }; })()`);
    const [linked, plain, inside] = [await tint(lines.linked), await tint(lines.plain), await tint(lines.inside)];
    check(`${theme}: the text of a link is drawn blue on white paper, and the text of a line with no link stays black`, linked.blueish > 120 && linked.dark === 0 && plain.dark > 10 && plain.blueish < 60, JSON.stringify([linked, plain]));
    const jumps = await js(win, `[3, 4].map((i) => getComputedStyle([...document.querySelectorAll('.page[data-page-number="1"] .linkAnnotation a')][i]).backgroundColor).join('|')`);
    check(`${theme}: a link to a page of the document is not blue: its text stays black and its anchor takes no colour`, inside.dark > 100 && inside.blueish < inside.dark && jumps === 'rgba(0, 0, 0, 0)|rgba(0, 0, 0, 0)', JSON.stringify([inside, jumps]));
    await shot(win, `workspace-links-${theme}.png`);
    const press1 = async (at) => {
      for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(at.x), y: Math.round(at.y), button: 'left', clickCount: 1 });
      await sleep(500);
    };
    const click = async (n) => press1(await js(win, `(() => { const r = [...document.querySelectorAll('.page[data-page-number="1"] .linkAnnotation a')][${n}].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
    const clickLine = async (row) => press1(await js(win, `(() => { const r = document.querySelector('.page[data-page-number="1"]').getBoundingClientRect(); return { x: r.left + (100 / 595) * r.width, y: r.top + ((842 - (760 - ${row} * 40 + 7)) / 842) * r.height }; })()`));
    const cardState = () => js(win, `(() => { const c = document.querySelector('.card'); return c ? { title: c.querySelector('h3').textContent, address: c.querySelector('.addr').textContent, buttons: [...c.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent).join(),
      focused: document.activeElement.getAttribute('aria-label') || document.activeElement.textContent, role: c.getAttribute('role'), modal: c.getAttribute('aria-modal'), labelled: !!document.getElementById(c.getAttribute('aria-labelledby')) } : null; })()`);
    const choose = async (name) => { await js(win, `[...document.querySelectorAll('.card button')].find((b) => b.textContent === ${JSON.stringify(name)}).click()`); await sleep(300); };
    const mark = calls.length;
    const sent = (channel) => calls.slice(mark).filter((c) => c.channel === channel).map((c) => c.args[0]);

    await click(0);
    let card = await cardState();
    check(`${theme}: a click on a web link asks first, showing the whole address as the parser reads it`, card && card.title === 'Open this link?' && card.address === 'https://example.com/Docs?a=1#top' && card.buttons === 'Copy link,Cancel,Open'
      && card.role === 'dialog' && card.modal === 'true' && card.labelled, JSON.stringify(card));
    check(`${theme}: nothing is opened while the card is up, and Open has the focus`, opened.length === 0 && card.focused === 'Open', JSON.stringify([opened, card]));
    await shot(win, `workspace-link-${theme}.png`);
    await press(win, 'Tab');
    check(`${theme}: Tab goes round the card's three buttons and stays inside it`, (await cardState()).focused === 'Copy link');
    await press(win, 'Tab');
    check(`${theme}: and on`, (await cardState()).focused === 'Cancel');
    await press(win, 'Tab', ['shift']);
    await press(win, 'Tab', ['shift']);
    check(`${theme}: Shift+Tab goes back through them to Open`, (await cardState()).focused === 'Open');
    const behind = await js(win, `({ scroller: document.getElementById('scroller').inert, title: document.querySelector('.titlerow').inert, dock: document.querySelector('.dockwrap').inert,
      scroll: document.getElementById('scroller').scrollTop, scale: workspaceViewer.viewer.currentScaleValue, page: workspaceViewer.viewer.currentPageNumber })`);
    check(`${theme}: while the card is up the pages, the title row and the dock cannot be reached`, behind.scroller && behind.title && behind.dock, JSON.stringify(behind));
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: 600, y: 300, deltaX: 0, deltaY: -300 });
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: 600, y: 300, deltaX: 0, deltaY: -100, modifiers: ['control'] });
    await press(win, 'PageDown');
    await press(win, '0', ['control']);
    await press(win, 'Left', ['alt']);
    const still = await js(win, `({ scroll: document.getElementById('scroller').scrollTop, scale: workspaceViewer.viewer.currentScaleValue, page: workspaceViewer.viewer.currentPageNumber })`);
    check(`${theme}: and neither the wheel, Ctrl and the wheel, Page Down, Ctrl+0 nor Alt+Left moves or zooms the pages behind it`, still.scroll === behind.scroll && still.scale === behind.scale && still.page === behind.page, JSON.stringify([behind, still]));
    const veilAt = await js(win, `(() => { const r = document.querySelector('.veil').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 20 }; })()`);
    await press1(veilAt);
    check(`${theme}: a click on the veil leaves the focus in the card`, await js(win, `document.querySelector('.card').contains(document.activeElement)`));
    const inField = await js(win, `(() => { const f = document.querySelector('.card .addr').getBoundingClientRect(); const c = document.querySelector('.card .copy').getBoundingClientRect(); return { inside: c.left >= f.left && c.right <= f.right - 10 && c.top >= f.top && c.bottom <= f.bottom, top: c.top - f.top, gap: f.right - c.right }; })()`);
    check(`${theme}: the copy button sits inside the address box at its top right, clear of the scroll bar`, inField.inside && inField.top < 10 && inField.gap >= 12, JSON.stringify(inField));
    await js(win, `document.querySelector('.card .copy').click()`);
    await sleep(300);
    const copied = await js(win, `(() => { const t = document.querySelector('.card .tip'); return { text: t.textContent, opacity: getComputedStyle(t).opacity }; })()`);
    check(`${theme}: the copy button puts the address on the clipboard and says Copied`, (await clipboard.readText()) === 'https://example.com/Docs?a=1#top' && copied.text === 'Copied' && copied.opacity === '1', JSON.stringify([await clipboard.readText(), copied]));
    await shot(win, `workspace-link-copied-${theme}.png`);
    await sleep(1500);
    check(`${theme}: the tip goes again by itself`, (await js(win, `getComputedStyle(document.querySelector('.card .tip')).opacity`)) === '0');
    clipboard.writeText('');
    await press(win, 'Escape');
    const closed = await js(win, `({ card: !!document.querySelector('.card'), inScroller: document.getElementById('scroller').contains(document.activeElement), inert: document.querySelectorAll('[inert]').length })`);
    check(`${theme}: Esc closes the card, opens nothing, returns the keys to the document and gives back everything behind it`, !closed.card && closed.inScroller && opened.length === 0 && closed.inert === 0, JSON.stringify([closed, opened]));
    await click(0);
    await choose('Cancel');
    check(`${theme}: Cancel closes it and opens nothing`, !(await cardState()) && opened.length === 0);
    await click(0);
    await choose('Open');
    check(`${theme}: Open opens the address the card showed, once, and closes the card`, !(await cardState()) && JSON.stringify(opened) === '["https://example.com/Docs?a=1#top"]', JSON.stringify(opened));
    check(`${theme}: the main process was asked to check the address on each of the three clicks, and to open it once`, sent('pdfws:check-link').length === 3 && sent('pdfws:check-link').every((u) => u === 'https://example.com/Docs?a=1#top')
      && JSON.stringify(sent('pdfws:open-link')) === '["https://example.com/Docs?a=1#top"]', JSON.stringify(calls.slice(mark).map((c) => [c.channel, c.args[0]])));

    await click(1);
    card = await cardState();
    await choose('Open');
    check(`${theme}: a mail link asks and opens the mail address`, card && card.address === 'mailto:team@example.com' && opened.length === 2 && opened[1] === 'mailto:team@example.com', JSON.stringify([card, opened]));

    await click(2);
    check(`${theme}: a link to an ftp address shows no card and opens nothing`, !(await cardState()) && opened.length === 2 && sent('pdfws:check-link').length === 5 && await stayed(), JSON.stringify([opened.length, sent('pdfws:check-link')]));
    for (const [row, what] of [[2, 'a file'], [3, 'a script'], [7, 'another document'], [8, 'a program']]) {
      await clickLine(row);
      check(`${theme}: a click where the file has a link to ${what} shows no card and opens nothing`, !(await cardState()) && opened.length === 2 && await stayed(), JSON.stringify(opened));
    }
    const hostile = ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'data:text/html,x', 'ms-msdt:/id PCWDiagnostic', '\\\\server\\share\\a.exe', 'ftp://example.com/x', 'tel:+60123456789'];
    await js(win, `window.hostile = ${JSON.stringify(hostile)}.map((url) => { const a = document.createElement('a'); workspaceViewer.viewer.linkService.addLinkAttributes(a, url); document.querySelector('.well').append(a); return a; })`);
    await js(win, `window.hostile.forEach((a) => a.click())`);
    await sleep(500);
    check(`${theme}: the same links made by the page for any other address show no card and open nothing`, !(await cardState()) && opened.length === 2 && await stayed(), JSON.stringify(opened));
    await js(win, `window.hostile.forEach((a) => a.remove())`);
    const longUrl = `https://invoice.example.com/i/acct_${'1HQFCaCM3YxTUEmt'.repeat(24)}?s=pd`;
    await js(win, `(() => { const a = document.createElement('a'); workspaceViewer.viewer.linkService.addLinkAttributes(a, ${JSON.stringify(longUrl)}); document.querySelector('.well').append(a); a.click(); a.remove(); })()`);
    await sleep(500);
    const long = await js(win, `(() => { const a = document.querySelector('.card .addr'); return { shown: a.textContent, scrolls: a.scrollHeight > a.clientHeight, height: a.getBoundingClientRect().height, bar: a.offsetWidth - a.clientWidth - 2, cardHeight: document.querySelector('.card').getBoundingClientRect().height }; })()`);
    check(`${theme}: a very long address is shown whole in a box that holds to 96 px and scrolls, with a thin scroll bar of its own`, long.shown === longUrl && long.scrolls && long.height <= 98 && long.bar === 10 && long.cardHeight < 260, JSON.stringify(long));
    await shot(win, `workspace-link-long-${theme}.png`);
    await press(win, 'Escape');

    await click(3);
    check(`${theme}: a link to a page goes to it`, await onPage(3));
    await press(win, 'Left', ['alt']);
    check(`${theme}: Alt+Left goes back to where the link was followed from`, await onPage(1));
    await press(win, 'Right', ['alt']);
    check(`${theme}: Alt+Right goes forward again`, await onPage(3));
    await press(win, 'Right', ['alt']);
    check(`${theme}: with nothing further forward Alt+Right does nothing`, (await page()) === 3);
    await press(win, 'Left', ['alt']);
    await press(win, 'Left', ['alt']);
    await sleep(500);
    check(`${theme}: with nothing further back Alt+Left does nothing, and the window stays where it is`, (await page()) === 1 && await stayed());

    await click(3);
    await onPage(3);
    await js(win, `document.getElementById('findbtn').click()`);
    await sleep(500);
    await press(win, 'Left', ['alt']);
    check(`${theme}: while the find field has the keys Alt+Left does not go back`, (await page()) === 3);
    await js(win, `document.getElementById('findbtn').click()`);
    await sleep(300);
    await press(win, 'Left', ['alt']);
    check(`${theme}: with the find bar shut it does`, await onPage(1));

    await click(4);
    check(`${theme}: a link that runs the next-page action goes to page 2`, await onPage(2));
    await closeAndWait(win);
  }
  nativeTheme.themeSource = 'light';

  console.log('links on a page with a form field');
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([595, 842]);
    page.drawText('Web page', { x: 80, y: 760, size: 16, font });
    const field = doc.getForm().createTextField('name');
    field.setText('Sam Ng');
    field.addToPage(page, { x: 80, y: 600, width: 200, height: 26 });
    page.node.set(PDFName.of('Annots'), doc.context.obj([...page.node.Annots().asArray(), doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [70, 754, 260, 780], Border: [0, 0, 0], F: 4, A: { S: 'URI', URI: PDFString.of('https://example.com/') } }))]));
    const file = path.join(root, 'Form links.pdf');
    fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
    const win = await openAndWait(fresh(), file);
    await until('the link', () => js(win, `!!document.querySelector('.linkAnnotation a')`));
    await sleep(500);
    const form = await js(win, `({ blend: getComputedStyle(document.querySelector('.annotationLayer')).mixBlendMode, bg: getComputedStyle(document.querySelector('.linkAnnotation a')).backgroundColor, field: document.querySelector('.textWidgetAnnotation input')?.value })`);
    check('on a page with a form field the links are not tinted and the field keeps its text', form.blend === 'normal' && form.bg === 'rgba(0, 0, 0, 0)' && form.field === 'Sam Ng', JSON.stringify(form));
    await closeAndWait(win);
  }

  console.log('page colours and the view that is remembered');
  {
    const plain = path.join(root, 'Plain.pdf');
    const plainDoc = await PDFDocument.create();
    plainDoc.addPage([595, 842]).drawText('Pomelo', { x: 60, y: 700, size: 90, font: await plainDoc.embedFont(StandardFonts.HelveticaBold) });
    fs.writeFileSync(plain, await plainDoc.save({ useObjectStreams: false }));
    const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
    const look = (win) => js(win, `(() => { const c = document.querySelector('.page[data-page-number="1"] canvas'); const ctx = c.getContext('2d');
      const paper = [...ctx.getImageData(Math.round(c.width * 0.03), Math.round(c.height * 0.03), 1, 1).data].slice(0, 3);
      const box = ctx.getImageData(Math.round(c.width * 0.1), Math.round(c.height * 0.09), Math.round(c.width * 0.45), Math.round(c.height * 0.075));
      let ink = paper; let far = 0;
      for (let i = 0; i < box.data.length; i += 4) { const d = Math.abs(box.data[i] - paper[0]) + Math.abs(box.data[i + 1] - paper[1]) + Math.abs(box.data[i + 2] - paper[2]); if (d > far) { far = d; ink = [box.data[i], box.data[i + 1], box.data[i + 2]]; } }
      return { paper, ink, dim: document.getElementById('viewer').classList.contains('dim') }; })()`);
    const showing = async (win, paper, ink) => { await until('the colours', async () => { const l = await look(win); return near(l.paper, rgbOf(paper), 4) && near(l.ink, rgbOf(ink), 26); }, 10000); return look(win); };
    const menuOn = async (win) => { await js(win, `document.querySelector('.dock .zoom').click()`); const on = await js(win, `[...document.querySelectorAll('.menu .mi.on')].map((n) => n.firstChild.textContent).join()`); await press(win, 'Escape'); return on; };
    const choose = async (win, text) => { await js(win, `document.querySelector('.dock .zoom').click()`); await js(win, `[...document.querySelectorAll('.menu .mi')].find((n) => n.textContent.startsWith(${JSON.stringify(text)})).click()`); };
    const card = (win) => js(win, `(() => { const c = document.querySelector('.card'); return c ? { title: c.querySelector('h3').textContent, note: c.querySelector('.note')?.textContent ?? '', labels: [...c.querySelectorAll('.kv > span')].map((n) => n.textContent).join(), groups: [...c.querySelectorAll('.swrow')].map((g) => g.children.length).join(),
      checked: [...c.querySelectorAll('.sw[aria-checked="true"]')].map((b) => b.dataset.colour).join(), buttons: [...c.querySelectorAll('.row button')].map((b) => b.textContent).join(), focused: document.activeElement.textContent, role: c.getAttribute('role'), modal: c.getAttribute('aria-modal'), labelled: !!document.getElementById(c.getAttribute('aria-labelledby')),
      behind: document.querySelector('.dockwrap').inert } : null; })()`);
    const swatch = (win, colour) => js(win, `document.querySelector('.card .sw[data-colour="${colour}"]').click()`);
    const cardButton = (win, name) => js(win, `[...document.querySelectorAll('.card .row button')].find((b) => b.textContent === ${JSON.stringify(name)}).click()`);

    state.settings = { pdfView: { window: null } };
    let win = await openAndWait(fresh(), plain);
    await sleep(600);
    let l = await look(win);
    check('the pages keep the colours of the file until the user chooses others', near(l.paper, [255, 255, 255], 2) && near(l.ink, [0, 0, 0], 30) && !l.dim && (await menuOn(win)) === 'Continuous,Original', JSON.stringify(l));
    await choose(win, 'Sepia');
    l = await showing(win, '#f4ecd8', '#4b3b25');
    check('Sepia draws the paper cream and the text brown, and the menu marks it', near(l.paper, rgbOf('#f4ecd8'), 4) && near(l.ink, rgbOf('#4b3b25'), 26) && !l.dim && (await menuOn(win)) === 'Continuous,Sepia', JSON.stringify(l));
    await shot(win, 'workspace-sepia.png');
    await choose(win, 'Dark');
    l = await showing(win, '#1e1e20', '#d8d8dc');
    check('Dark draws the paper dark and the text light', near(l.paper, rgbOf('#1e1e20'), 4) && near(l.ink, rgbOf('#d8d8dc'), 26) && l.dim && (await menuOn(win)) === 'Continuous,Dark', JSON.stringify(l));
    await shot(win, 'workspace-dark-pages.png');
    await sleep(600);
    check('the choice is stored once the user has stopped choosing', state.settings.pdfView.pageColours === 'dark', JSON.stringify(state.settings.pdfView));

    await choose(win, 'Custom colours');
    await sleep(500);
    let c = await card(win);
    check('Custom colours… opens a card with a page and a text colour, five of each, and Apply focused', c && c.title === 'Page colours' && !c.note && c.labels === 'Page,Text' && c.groups === '5,5' && c.checked === '#fdf6e3,#3b3b3b'
      && c.buttons === 'Cancel,Apply' && c.focused === 'Apply' && c.role === 'dialog' && c.modal === 'true' && c.labelled && c.behind === true, JSON.stringify(c));
    await shot(win, 'workspace-colours-card.png');
    await js(win, `document.querySelector('.card .sw[aria-checked="true"]').focus()`);
    await press(win, 'Right');
    check('the arrow keys move through the swatches of a row', (await card(win)).checked === '#eef3ea,#3b3b3b' && (await js(win, `document.activeElement.dataset.colour`)) === '#eef3ea');
    await swatch(win, '#1b3a8a');
    await cardButton(win, 'Apply');
    await sleep(300);
    l = await showing(win, '#eef3ea', '#1b3a8a');
    check('Apply draws the pages in the pair, closes the card and gives the keys back to the document', near(l.paper, rgbOf('#eef3ea'), 4) && near(l.ink, rgbOf('#1b3a8a'), 26) && !l.dim && !(await card(win)) && (await js(win, `document.activeElement.id`)) === 'scroller', JSON.stringify(l));
    await sleep(600);
    check('the pair is stored as #rrggbb, and the menu marks Custom colours…', JSON.stringify(state.settings.pdfView.pageColours) === '{"page":"#eef3ea","text":"#1b3a8a"}' && (await menuOn(win)) === 'Continuous,Custom colours…', JSON.stringify(state.settings.pdfView));
    await choose(win, 'Custom colours');
    await sleep(400);
    c = await card(win);
    check('the card opens on the pair in use', c.checked === '#eef3ea,#1b3a8a', JSON.stringify(c));
    await swatch(win, '#1e1e20');
    await press(win, 'Escape');
    check('Esc closes the card and changes nothing', !(await card(win)) && JSON.stringify(state.settings.pdfView.pageColours) === '{"page":"#eef3ea","text":"#1b3a8a"}' && near((await look(win)).paper, rgbOf('#eef3ea'), 4));
    await choose(win, 'Custom colours');
    await sleep(400);
    await swatch(win, '#1e1e20');
    await cardButton(win, 'Cancel');
    await sleep(900);
    check('Cancel changes nothing either', !(await card(win)) && JSON.stringify(state.settings.pdfView.pageColours) === '{"page":"#eef3ea","text":"#1b3a8a"}' && near((await look(win)).paper, rgbOf('#eef3ea'), 4));
    await choose(win, 'Original');
    l = await showing(win, '#ffffff', '#000000');
    await sleep(600);
    check('Original gives the file its own colours back', near(l.paper, [255, 255, 255], 2) && near(l.ink, [0, 0, 0], 30) && state.settings.pdfView.pageColours === 'original', JSON.stringify([l, state.settings.pdfView]));

    const before = JSON.stringify(state.settings.pdfView);
    await js(win, `workspaceApi.setView({ pageColours: { page: 'red', text: '#000000' }, zoom: 'huge', layout: 'sideways', sidebar: { open: 'yes' }, window: { x: 1 }, dock: 'left', other: 1 })`);
    check('the main process keeps nothing that is invalid and nothing that is not a view setting', JSON.stringify(state.settings.pdfView) === before, JSON.stringify(state.settings.pdfView));
    state.writes = 0;
    await js(win, `workspaceApi.setView({ pageColours: 'original' })`);
    const same = state.writes;
    await js(win, `workspaceApi.setView({ layout: 'spread' })`);
    await js(win, `workspaceApi.setView({ layout: 'spread' })`);
    check('a value that is already stored is not written again', same === 0 && state.writes === 1 && state.settings.pdfView.layout === 'spread', `${same} ${state.writes}`);
    await closeAndWait(win);

    for (const [name, pageColours, link, blend, linkText] of [['dark', 'dark', 'rgb(138, 180, 248)', 'darken', 'light blue'], ['sepia', 'sepia', 'rgb(11, 87, 208)', 'lighten', 'blue']]) {
      state.settings = { pdfView: { window: null, pageColours } };
      win = await openAndWait(fresh({ keepView: true }), await makeLinksPdf('Links.pdf'));
      await until('the links', () => js(win, `document.querySelectorAll('.page[data-page-number="1"] .linkAnnotation a').length >= 5`));
      await sleep(900);
      const style = await js(win, `({ bg: getComputedStyle(document.querySelector('.page[data-page-number="1"] .linkAnnotation a')).backgroundColor, blend: getComputedStyle(document.querySelector('.page[data-page-number="1"] .annotationLayer')).mixBlendMode })`);
      const rects = await js(win, `(() => { const r = document.querySelector('.page[data-page-number="1"]').getBoundingClientRect(); const at = (row) => ({ x: r.left + (80 / 595) * r.width, y: r.top + ((842 - (760 - row * 40 + 16)) / 842) * r.height, width: (110 / 595) * r.width, height: (20 / 842) * r.height }); return { linked: at(0), plain: at(2) }; })()`);
      const count = async (rect) => {
        const bytes = (await win.webContents.capturePage({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) })).toBitmap();
        const found = { blueish: 0, solid: 0, grey: 0 };
        for (let i = 0; i < bytes.length; i += 4) {
          const [b, g, r] = [bytes[i], bytes[i + 1], bytes[i + 2]];
          if (b > r + 50 && b > g + 15 && b > 150) found.blueish++;
          if (b > 150 && r < 60 && g < 100) found.solid++;
          if (name === 'dark' ? r > 150 && Math.abs(r - b) < 30 : Math.max(r, g, b) < 120) found.grey++;
        }
        return found;
      };
      const [linked, rest] = [await count(rects.linked), await count(rects.plain)];
      check(`${name} pages: a web link is ${linkText} and its box is not filled in`, style.bg === link && style.blend === blend && linked.blueish > 100 && linked.solid === 0, JSON.stringify([style, linked]));
      check(`${name} pages: a line with no link keeps the colour of the text`, rest.grey > 10 && rest.blueish < 40, JSON.stringify(rest));
      await shot(win, `workspace-links-${name}.png`);
      await closeAndWait(win);
    }

    state.settings = { pdfView: { window: null } };
    win = await openAndWait(fresh(), twelve);
    await sleep(900);
    await press(win, '1', ['control']);
    await press(win, '=', ['control']);
    await choose(win, 'Two pages');
    await choose(win, 'Dark');
    await js(win, `document.getElementById('pagesbtn').click()`);
    await sleep(700);
    await js(win, `document.getElementById('taboutline').click()`);
    await js(win, `document.getElementById('railgrip').focus()`);
    await press(win, 'Right');
    await press(win, 'Right');
    await sleep(900);
    const view = { ...state.settings.pdfView };
    delete view.window;
    check('zoom, layout, the panel and the colours are stored beside the dock and the window', view.zoom === 1.1 && view.layout === 'spread' && view.pageColours === 'dark' && JSON.stringify(view.sidebar) === '{"open":true,"tab":"outline","width":246}', JSON.stringify(state.settings.pdfView));
    await closeAndWait(win);
    const viewOf = () => JSON.stringify({ ...state.settings.pdfView, window: null });
    const stored = viewOf();
    win = await openAndWait(fresh({ keepView: true }), twelve);
    await sleep(1500);
    const d = await dockState(win);
    const p = await panelState(win);
    const o = await outlineState(win);
    l = await look(win);
    check('the next start opens as it was left: zoom, layout, the Outline tab at its width, the dark pages', d.zoom === '110%' && d.layout === 1 && Math.round(p.width) === 246 && p.pressed === 'true' && !p.hidden && o.checked === 'Pages=false,Outline=true,Comments=false' && near(l.paper, rgbOf('#1e1e20'), 4) && l.dim, JSON.stringify([d, p, o, l]));
    check('the panel starts open, not sliding, and opening the file writes nothing', !(await js(win, `document.getElementById('rail').classList.contains('still')`)) && viewOf() === stored, JSON.stringify(state.settings.pdfView));
    await shot(win, 'workspace-restored.png');
    await closeAndWait(win);

    state.settings = { pdfView: { window: null, zoom: 'page-width', sidebar: { open: false, tab: 'outline', width: 300 } } };
    win = await openAndWait(fresh({ keepView: true }), twelve);
    await sleep(900);
    check('a fit is restored as a fit, and a shut panel stays shut', (await dockState(win)).zoom === 'Fit width' && (await panelState(win)).pressed === 'false' && Math.round((await panelState(win)).width) === 0);
    await js(win, `document.getElementById('pagesbtn').click()`);
    await sleep(900);
    check('and opens on the tab and the width it was left at', (await outlineState(win)).checked === 'Pages=false,Outline=true,Comments=false' && Math.round((await panelState(win)).width) === 300);
    await closeAndWait(win);

    state.settings = { pdfView: { window: null, zoom: 'huge', layout: 'sideways', sidebar: { open: 'yes', tab: 'pages', width: 260 }, pageColours: { page: 'red', text: 'blue' } } };
    win = await openAndWait(fresh({ keepView: true }), twelve);
    await sleep(900);
    const bad = await dockState(win);
    l = await look(win);
    check('values the settings file should not hold are ignored on the way in', bad.zoom === 'Fit page' && bad.layout === 0 && (await panelState(win)).pressed === 'false' && near(l.paper, [255, 255, 255], 2) && !l.dim, JSON.stringify([bad, l]));
    await closeAndWait(win);
    state.settings = { pdfView: { window: null } };
  }

  console.log('the Links panel');
  {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const [first, second, third] = [doc.addPage([595, 842]), doc.addPage([595, 842]), doc.addPage([595, 842])];
    const link = (page, y, A) => { page.drawText('Link text', { x: 80, y, size: 14, font }); return doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [70, y - 6, 200, y + 16], Border: [0, 0, 0], F: 4, A })); };
    const uri = (u) => ({ S: 'URI', URI: PDFString.of(u) });
    first.node.set(PDFName.of('Annots'), doc.context.obj([link(first, 760, uri('https://example.com/docs?a=1')), link(first, 720, uri('mailto:team@example.com')), link(first, 640, uri('file:///C:/Windows/System32/calc.exe')), link(first, 600, { S: 'GoTo', D: [third.ref, 'Fit'] })]));
    first.drawText('Read https://plain.example.org/guide/start. for more', { x: 80, y: 680, size: 14, font });
    second.node.set(PDFName.of('Annots'), doc.context.obj([link(second, 700, uri('https://example.com/docs?a=1'))]));
    third.node.set(PDFName.of('Annots'), doc.context.obj([link(third, 120, uri('https://far.example.net/low'))]));
    const withLinks = path.join(root, 'Link list.pdf');
    fs.writeFileSync(withLinks, await doc.save({ useObjectStreams: false }));
    const ROWS = 'example.com/docs?a=1|Page 1 · 2 places ; team@example.com|Page 1 ; plain.example.org/guide/start|Page 1 ; far.example.net/low|Page 3';
    const ADDRESSES = ['https://example.com/docs?a=1', 'mailto:team@example.com', 'https://plain.example.org/guide/start', 'https://far.example.net/low'];

    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      opened.length = 0;
      const win = await openAndWait(fresh(), withLinks);
      const state = () => js(win, `(() => { const rows = [...document.querySelectorAll('.linkrow')]; const g = (id) => document.getElementById(id); const b = g('linksbtn');
        return { rows: rows.map((r) => r.querySelector('.linkurl').textContent + '|' + r.querySelector('.linkpage').textContent).join(' ; '), scan: g('linkscan').textContent,
          copy: g('linkcopy').textContent, copyOff: g('linkcopy').disabled, choose: g('linkchoose').hidden ? '' : g('linkchoose').title, all: g('linkchoose').getAttribute('aria-checked'), width: g('hitpanel').getBoundingClientRect().width, tabs: [...document.querySelectorAll('#hitpanel .seg3 button')].map((t) => t.textContent + '=' + t.getAttribute('aria-checked')).join(), pressed: b.getAttribute('aria-pressed'), disabled: b.disabled, title: b.title,
          picked: rows.filter((r) => r.classList.contains('on')).length, checked: rows.filter((r) => r.querySelector('.pick').getAttribute('aria-checked') === 'true').length, empty: g('linklist').querySelector('.sideempty').hidden ? '' : g('linklist').querySelector('.sideempty').textContent,
          current: workspaceViewer.viewer.currentPageNumber, bar: [...document.querySelector('.titleleft').children].map((c) => c.id).join(), focus: document.activeElement.id || document.activeElement.className, mark: document.querySelectorAll('.linkhit').length,
          kinds: rows.map((r) => (r.querySelector('.pick svg rect') ? 'mail' : 'web')).join(), now: rows.findIndex((r) => r.classList.contains('now') && r.getAttribute('aria-current') === 'true'), scanning: !g('linkprogress').hidden }; })()`);
      const clip = async () => clipboard.readText();
      const until2 = (what, fn) => until(what, async () => fn(await state()), 8000);

      let s = await state();
      check(`${theme}: the title row has a Links button after Find, with its tooltip, and the panel is shut`, s.bar === 'pagesbtn,findbtn,linksbtn' && s.title === 'Links in this document' && !s.disabled && s.pressed === 'false' && s.width === 0 && s.rows === '', JSON.stringify(s));
      await js(win, `document.getElementById('linksbtn').click()`);
      await until2('the links', (x) => x.scan === '4 links' && x.rows !== '');
      await sleep(500);
      s = await state();
      check(`${theme}: the button opens the panel on its Links tab at 300 px, with the addresses listed top to bottom, once each, with the page and an icon for the kind`, s.width === 300 && s.pressed === 'true' && s.tabs === 'Search=false,Links=true' && s.rows === ROWS && s.kinds === 'web,mail,web,web' && s.scan === '4 links' && !s.scanning && s.choose === 'Select All' && s.all === 'false' && s.empty === '' && s.now === -1, JSON.stringify(s));
      check(`${theme}: Copy is there but off, since nothing is selected`, s.copy === 'Copy' && s.copyOff, JSON.stringify(s));
      await shot(win, `workspace-linklist-${theme}.png`);

      await js(win, `document.getElementById('linkchoose').click()`);
      s = await state();
      check(`${theme}: the circle in the heading selects every row, is filled, offers Clear and Copy becomes Copy All`, s.all === 'true' && s.picked === 4 && s.checked === 4 && s.choose === 'Clear' && s.copy === 'Copy All' && !s.copyOff, JSON.stringify(s));
      await js(win, `document.getElementById('linkcopy').click()`);
      await sleep(400);
      check(`${theme}: Copy All puts every address on the clipboard, one to a line, and says Copied`, (await clip()) === ADDRESSES.join('\n') && (await state()).copy === 'Copied', await clip());
      await until2('the label back', (x) => x.copy === 'Copy All');
      check(`${theme}: and the label goes back to Copy All`, (await state()).copy === 'Copy All');
      await js(win, `document.getElementById('linkchoose').click()`);
      s = await state();
      check(`${theme}: Clear empties the selection and Copy is off again`, s.picked === 0 && s.copy === 'Copy' && s.copyOff && s.choose === 'Select All', JSON.stringify(s));

      const pick = (n) => js(win, `document.querySelectorAll('.linkrow')[${n}].querySelector('.pick').click()`);
      await pick(1);
      await pick(3);
      s = await state();
      check(`${theme}: the circle of a row selects it, the button counts the selection and the heading's circle shows a part selection`, s.all === 'mixed' && s.picked === 2 && s.checked === 2 && s.copy === 'Copy 2' && !s.copyOff && s.choose === 'Clear', JSON.stringify(s));
      await js(win, `document.getElementById('linkcopy').click()`);
      await sleep(300);
      check(`${theme}: Copy then copies only the selected ones, in the order of the list`, (await clip()) === [ADDRESSES[1], ADDRESSES[3]].join('\n'), await clip());
      await until2('the label back', (x) => x.copy === 'Copy 2');
      await pick(0);
      await pick(2);
      s = await state();
      check(`${theme}: with every row selected by hand the button reads Copy All`, s.picked === 4 && s.copy === 'Copy All', JSON.stringify(s));
      await js(win, `document.getElementById('linkchoose').click()`);

      await js(win, `document.querySelectorAll('.linkrow')[3].querySelector('.linkgo').click()`);
      await until2('page 3', (x) => x.current === 3);
      await until2('the mark', (x) => x.mark === 1);
      const where = await js(win, `(() => { const m = document.querySelector('.linkhit'); const c = document.getElementById('scroller').getBoundingClientRect(); const r = m ? m.getBoundingClientRect() : null; return { shown: !!m, inside: !!r && r.top >= c.top && r.bottom <= c.bottom, onPage: !!m && !!m.closest('.page[data-page-number="3"]'), colour: m ? getComputedStyle(m).backgroundColor : '' }; })()`);
      s = await state();
      check(`${theme}: a click on a row goes to the page of the link, lights the link in the yellow of a search hit, marks the row as the current one and gives the keys back to the document`, s.now === 3 && where.shown && where.inside && where.onPage && where.colour === 'rgba(255, 235, 59, 0.6)' && s.focus === 'scroller' && s.picked === 0, JSON.stringify([where, s]));
      await js(win, `document.querySelectorAll('.linkrow').forEach((r, i) => { if (i < 3) r.classList.add('on'); })`);
      const look = await js(win, `(() => { const rows = [...document.querySelectorAll('.linkrow')]; const css = (r) => getComputedStyle(r); const now = css(rows[3]); const other = css(rows[1]); return { now: now.backgroundColor, other: other.backgroundColor, otherOn: rows[1].classList.contains('on') }; })()`);
      check(`${theme}: the current row stands out from the selected ones, by its surface, which in the dark is a lighter grey`, look.otherOn && look.now !== look.other && (theme === 'light' || look.now === 'rgba(255, 255, 255, 0.2)'), JSON.stringify(look));
      await shot(win, `workspace-linklist-current-${theme}.png`);
      await js(win, `document.querySelectorAll('.linkrow').forEach((r, i) => { if (i < 3) r.classList.remove('on'); })`);
      await sleep(2500);
      check(`${theme}: the link stays lit`, (await state()).mark === 1);
      await js(win, `document.querySelectorAll('.linkrow')[0].querySelector('.linkgo').click()`);
      await until2('page 1', (x) => x.current === 1);
      await until2('the other mark', (x) => x.mark === 1);
      check(`${theme}: choosing another row lights that link and no other`, await js(win, `!!document.querySelector('.page[data-page-number="1"] .linkhit') && document.querySelectorAll('.linkhit').length === 1`));

      await js(win, `document.querySelectorAll('.linkrow')[0].querySelector('.linkopen').click()`);
      await sleep(400);
      const card = await js(win, `document.querySelector('.card') ? { title: document.querySelector('.card h3').textContent, address: document.querySelector('.card .addr').textContent } : null`);
      check(`${theme}: the arrow of a row asks first, with the address, like a link in the page`, card && card.title === 'Open this link?' && card.address === ADDRESSES[0] && opened.length === 0, JSON.stringify(card));
      await js(win, `[...document.querySelectorAll('.card button')].find((b) => b.textContent === 'Open').click()`);
      await sleep(400);
      check(`${theme}: Open then opens that address and no other`, JSON.stringify(opened) === JSON.stringify([ADDRESSES[0]]), JSON.stringify(opened));

      await js(win, `document.querySelectorAll('.linkrow')[0].querySelector('.linkgo').focus()`);
      await press(win, 'Down');
      check(`${theme}: Down moves to the next row`, (await js(win, `document.activeElement === document.querySelectorAll('.linkrow')[1].querySelector('.linkgo')`)));
      await press(win, 'Space');
      s = await state();
      check(`${theme}: Space selects the row in focus and goes nowhere`, s.picked === 1 && s.current === 1 && (await js(win, `document.querySelectorAll('.linkrow')[1].classList.contains('on')`)), JSON.stringify(s));
      await press(win, 'Enter', ['control']);
      await sleep(400);
      check(`${theme}: Ctrl+Enter asks to open the link in focus`, (await js(win, `document.querySelector('.card .addr')?.textContent`)) === ADDRESSES[1]);
      await press(win, 'Escape');
      await sleep(200);
      await js(win, `document.querySelectorAll('.linkrow')[0].querySelector('.linkgo').focus()`);
      await press(win, 'Escape');
      await sleep(500);
      s = await state();
      check(`${theme}: Esc in the panel shuts it, takes the light off the link and returns the keys to the document`, s.width === 0 && s.pressed === 'false' && s.focus === 'scroller' && s.mark === 0 && s.now === -1, JSON.stringify(s));
      await closeAndWait(win);
    }
    nativeTheme.themeSource = 'light';

    const win = await openAndWait(fresh(), withLinks);
    const panel = () => js(win, `({ width: document.getElementById('hitpanel').getBoundingClientRect().width, tabs: [...document.querySelectorAll('#hitpanel .seg3 button')].map((t) => t.textContent + '=' + t.getAttribute('aria-checked')).join(), links: document.getElementById('linksbtn').getAttribute('aria-pressed'),
      bar: !document.querySelector('.findbar').hidden, barFocus: document.activeElement === document.querySelector('.findbar input'), rows: document.querySelectorAll('#results .hitrow').length, field: document.querySelector('.findbar input').value, selected: document.querySelector('.findbar input').selectionStart + '-' + document.querySelector('.findbar input').selectionEnd, linksShown: !document.getElementById('linksview').hidden, searchShown: !document.getElementById('searchview').hidden, hint: document.querySelector('#results .sideempty')?.textContent ?? '' })`);
    await js(win, `document.getElementById('linksbtn').click()`);
    await sleep(900);
    let t = await panel();
    check('the Links button opens the panel on the Links tab and leaves the find bar shut', t.width === 300 && t.tabs === 'Search=false,Links=true' && t.linksShown && !t.searchShown && !t.bar && t.links === 'true', JSON.stringify(t));
    await js(win, `document.getElementById('tabsearch').click()`);
    await sleep(900);
    t = await panel();
    check('choosing the Search tab turns the find bar on, with the focus in its field, and says where the hits will be', t.tabs === 'Search=true,Links=false' && t.searchShown && !t.linksShown && t.bar && t.barFocus && t.links === 'false' && /Type in the search bar/.test(t.hint), JSON.stringify(t));
    await typeInto(win, 'Link');
    await sleep(900);
    t = await panel();
    check('and what is searched for is listed in the panel as it is typed', t.width === 300 && t.rows > 1 && t.tabs === 'Search=true,Links=false', JSON.stringify(t));
    await js(win, `document.getElementById('tablinks').click()`);
    await sleep(900);
    t = await panel();
    check('the Links tab shows the links and closes the find bar, which keeps what was typed', t.tabs === 'Search=false,Links=true' && t.linksShown && !t.bar && t.links === 'true' && t.field === 'Link', JSON.stringify(t));
    await js(win, `document.getElementById('tabsearch').click()`);
    await sleep(900);
    t = await panel();
    check('the Search tab brings the bar back with the last search in it, all selected, and its hits listed', t.tabs === 'Search=true,Links=false' && t.bar && t.barFocus && t.field === 'Link' && t.selected === '0-4' && t.rows > 1 && t.links === 'false', JSON.stringify(t));
    await typeInto(win, 'Read');
    await sleep(900);
    t = await panel();
    check('typing straight away replaces the text and the list follows', t.field === 'Read' && t.rows === 1, JSON.stringify(t));
    await js(win, `document.getElementById('tablinks').click()`);
    await sleep(900);
    await press(win, 'F', ['control']);
    await sleep(900);
    t = await panel();
    check('Ctrl+F while the Links tab is up opens the bar and brings the Search tab with it', t.tabs === 'Search=true,Links=false' && t.bar && t.field === 'Read' && t.rows === 1, JSON.stringify(t));
    await js(win, `document.getElementById('linksbtn').click()`);
    await sleep(500);
    t = await panel();
    check('the Links button on another tab switches to Links and closes the bar', t.tabs === 'Search=false,Links=true' && t.width === 300 && !t.bar, JSON.stringify(t));
    await js(win, `document.getElementById('linksbtn').click()`);
    await sleep(900);
    check('and pressed again it shuts the panel', (await panel()).width === 0);
    await js(win, `document.querySelector('.findbar input').focus()`);
    await press(win, 'Escape');
    await sleep(500);
    await js(win, `document.getElementById('tablinks').click()`);
    await sleep(900);
    await js(win, `document.getElementById('hitclose').click()`);
    await sleep(900);
    check('the close button shuts the panel and Esc in the bar closes the bar', (await panel()).width === 0 && !(await panel()).bar);
    await js(win, `document.getElementById('linksbtn').click()`);
    await sleep(900);
    await js(win, `document.getElementById('tabsearch').click()`);
    await sleep(600);
    t = await panel();
    check('choosing the Search tab turns the bar on again after it was closed', t.bar && t.barFocus && t.tabs === 'Search=true,Links=false', JSON.stringify(t));
    const kept = await js(win, `(async () => [await workspaceApi.copyLinks(['file:///x', 'https://a.test', 'javascript:1', 'https://a.test/', 5, null]), await workspaceApi.copyLinks('https://b.test'), await workspaceApi.copyLinks({ length: 1 })])()`);
    check('the main process copies only addresses that may be opened, each once, and nothing for anything that is not a list', JSON.stringify(kept) === '[1,0,0]' && (await clipboard.readText()) === 'https://a.test/', JSON.stringify(kept));
    await closeAndWait(win);

    const none = await openAndWait(fresh(), small);
    await js(none, `document.getElementById('linksbtn').click()`);
    await until('the end of the scan', () => js(none, `document.getElementById('linkscan').textContent === '' && !!document.querySelector('#linklist .sideempty') && document.querySelector('#linklist .sideempty').textContent === 'No links in this document'`));
    await sleep(500);
    const nothing = await js(none, `({ empty: document.querySelector('#linklist .sideempty').textContent, copyHidden: document.getElementById('linkcopy').hidden || getComputedStyle(document.getElementById('linkcopy')).display === 'none', choose: document.getElementById('linkchoose').hidden, rows: document.querySelectorAll('.linkrow').length, status: document.getElementById('linkscan').textContent })`);
    check('a document with no links says so, and shows nothing to select or copy', nothing.empty === 'No links in this document' && nothing.copyHidden && nothing.choose && nothing.rows === 0 && nothing.status === '', JSON.stringify(nothing));
    await closeAndWait(none);
  }

  console.log('pictures keep their own colours on coloured pages');
  {
    const bitmap = (opaqueHalf) => {
      const buffer = Buffer.alloc(60 * 60 * 4);
      for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) buffer.set(!opaqueHalf || x < 30 ? [0, 160, 0, 255] : [0, 0, 0, 0], (y * 60 + x) * 4);
      return nativeImage.createFromBitmap(buffer, { width: 60, height: 60 }).toPNG();
    };
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.addPage([595, 842]);
    page.drawText('Pomelo', { x: 60, y: 760, size: 40, font });
    page.drawImage(await doc.embedPng(bitmap(true)), { x: 100, y: 500, width: 120, height: 120 });
    page.drawText('Hi', { x: 110, y: 540, size: 30, font });
    page.pushOperators(pushGraphicsState(), rectangle(300, 500, 40, 120), clip(), endPath());
    page.drawImage(await doc.embedPng(bitmap(false)), { x: 300, y: 500, width: 120, height: 120 });
    page.pushOperators(popGraphicsState());
    const file = path.join(root, 'Pictures.pdf');
    fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
    const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
    const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const GREEN = [0, 160, 0];
    const pdfPoint = (x, y) => `(() => { const r = document.querySelector('.page[data-page-number="1"]').getBoundingClientRect(); return { x: Math.round(r.left + (${x} / 595) * r.width), y: Math.round(r.top + ((842 - ${y}) / 842) * r.height) }; })()`;
    const win = await openAndWait(fresh({ keepView: true }), file);
    const sample = async (x, y) => {
      const at = await js(win, pdfPoint(x, y));
      const bytes = (await win.webContents.capturePage({ x: at.x, y: at.y, width: 1, height: 1 })).toBitmap();
      return [bytes[2], bytes[1], bytes[0]];
    };
    const layerCount = () => js(win, `document.querySelectorAll('.page[data-page-number="1"] .canvasWrapper canvas').length`);
    const dark = async (x0, y0, x1, y1) => {
      const a = await js(win, pdfPoint(x0, y1));
      const b = await js(win, pdfPoint(x1, y0));
      const bytes = (await win.webContents.capturePage({ x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y })).toBitmap();
      let n = 0;
      for (let i = 0; i < bytes.length; i += 4) if (bytes[i] < 50 && bytes[i + 1] < 50 && bytes[i + 2] < 50) n++;
      return n;
    };
    const choose = async (text) => { await js(win, `document.querySelector('.dock .zoom').click()`); await js(win, `[...document.querySelectorAll('.menu .mi')].find((n) => n.textContent.startsWith(${JSON.stringify(text)})).click()`); };
    await sleep(700);
    check('with the file\'s own colours there is one layer, the page as drawn', (await layerCount()) === 1 && near(await sample(200, 580), [255, 255, 255], 3) && near(await sample(130, 600), GREEN, 16));
    for (const [name, paperHex] of [['Sepia', '#f4ecd8'], ['Dark', '#1e1e20']]) {
      await choose(name);
      await until(`${name} layer`, async () => (await layerCount()) === 2 && near(await sample(500, 300), rgbOf(paperHex), 8), 15000);
      await sleep(500);
      const s = { picture: await sample(130, 600), seeThrough: await sample(200, 580), cropped: await sample(320, 560), outside: await sample(380, 560), paper: await sample(500, 300), textOnPicture: await dark(105, 535, 150, 575) };
      check(`${name}: a picture stays in its own colours, over a page that is recoloured`, near(s.picture, GREEN, 18) && near(s.cropped, GREEN, 18) && near(s.paper, rgbOf(paperHex), 8) && (await layerCount()) === 2, JSON.stringify(s));
      check(`${name}: the see-through part of a picture shows the paper of the page, not white, and a picture cut by a clip is cut`, near(s.seeThrough, rgbOf(paperHex), 8) && near(s.outside, rgbOf(paperHex), 8), JSON.stringify(s));
      check(`${name}: text that stands over a picture is kept as the file has it`, s.textOnPicture > 15, JSON.stringify(s));
      await shot(win, `workspace-pictures-${name.toLowerCase()}.png`);
    }
    await choose('Original');
    await until('the layer gone', async () => (await layerCount()) === 1, 15000);
    await sleep(500);
    check('Original takes the layer away and the picture is as it was', (await layerCount()) === 1 && near(await sample(130, 600), GREEN, 16) && near(await sample(200, 580), [255, 255, 255], 3));
    await closeAndWait(win);
    state.settings = { pdfView: { window: null } };
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
