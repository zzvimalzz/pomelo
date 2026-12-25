// SPDX-License-Identifier: AGPL-3.0-or-later
// Select, Highlight, Draw, Text and Sign in the real workspace window, drawn with the mouse and keyboard and saved: where each mark lands on pages that are
// upright, turned, offset or cropped, what another reader (PyMuPDF) finds in the saved file, and that the engine's way of writing never calls
// pdf.js's own save. Without the engine pdf.js writes the file for files up to the save limit; a larger file asks for the engine and writes
// nothing. Needs the PDF engine for most of it (that part is skipped without it).
//   npx electron test/ui/annotation-compat.js
const { app, ipcMain } = require('electron');
const childProcess = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts, beginMarkedContent, endMarkedContent, degrees } = require('pdf-lib');
const { createWorkspace } = require('../../src/features/pdf-workspace');
const { NO_ENGINE_SAVE_LIMIT } = require('../../src/features/pdf-workspace/documents');
const { uniquePath, runPdfTool, detectEngines, probeLocked, checkPassword, countPages, asPdf, pdfSourceExts, convertFile, targetsFor, explainNoTargets } = require('../../src/features/conversion');
const { expect: check, failed } = require('../support/expect');
const finish = require('../support/finish');
const { dir: tmpDir } = require('../support/tmp');
const { until, press } = require('../support/workspace-page');

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const asset = (n) => path.join(__dirname, '..', '..', 'assets', n);
const root = tmpDir('annotation-compat');
const python = detectEngines().pdf;
const notices = [];
const handle = ipcMain.handle.bind(ipcMain);
const calls = [];
ipcMain.handle = (channel, fn) => handle(channel, (event, ...args) => { calls.push(channel); return fn(event, ...args); });
const CHANNELS = ['pdfws:state', 'pdfws:read', 'pdfws:unlock', 'pdfws:close', 'pdfws:drop', 'pdfws:focus', 'pdfws:dock', 'pdfws:view', 'pdfws:check-link', 'pdfws:open-link', 'pdfws:copy-link', 'pdfws:copy-links', 'pdfws:put-revision', 'pdfws:apply', 'pdfws:undo', 'pdfws:redo', 'pdfws:save', 'pdfws:save-as', 'pdfws:choose-sources', 'pdfws:drop-sources', 'pdfws:unlock-source', 'pdfws:extract', 'pdfws:split-plan', 'pdfws:split', 'pdfws:reload', 'pdfws:close-window', 'pdfws:properties', 'pdfws:details', 'pdfws:rename', 'pdfws:show', 'pdfws:engine', 'pdfws:install-engine', 'pdfws:convert-targets', 'pdfws:convert', 'pdfws:signatures', 'pdfws:save-signature', 'pdfws:forget-signature', 'pdfws:order-signatures', 'pdfws:default-signature', 'pdfws:unsaved', 'pdfws:timings', 'pdfws:tab-moved'];
const js = (win, code) => win.webContents.executeJavaScript(code);

function fresh(engine) {
  for (const channel of CHANNELS) ipcMain.removeHandler(channel);
  const workspace = createWorkspace({
    hasPdfEngine: () => engine, asset, getSettings: () => ({ pdfView: { window: null } }), setSettings: () => {}, notify: (m) => notices.push(m), log: () => {},
    openExternal: () => Promise.resolve(), copyText: () => {}, uniquePath, runPdfTool, probeLocked, checkPassword, countPages, asPdf, pdfSourceExts,
    makePdf: (src, outDir, signal) => convertFile(src, 'pdf', { outDir, signal }), showInFolder: () => {}, targetsFor: (file) => targetsFor([file]), explainNoTargets, convert: () => {},
    signaturesFile: path.join(root, 'signatures.json'),
  });
  workspace.registerIpc();
  return workspace;
}

// A page with two lines of text and, when asked, the page conditions that move where things sit: a turn, a media box that does not start
// at 0, 0, a smaller crop box, a user unit, an annotation made by another program.
async function makeDoc(name, { turn = 0, media = [0, 0, 595, 842], crop = null, unit = 0, link = false, bytes = 0, tagged = false } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.setMediaBox(...media);
  if (crop) page.setCropBox(...crop);
  const [x, y, , h] = crop ?? media;
  if (tagged) page.pushOperators(beginMarkedContent('P'));
  page.drawText('Alpha beta gamma delta', { x: x + 60, y: y + h - 120, size: 20, font });
  page.drawText('Second line of the page', { x: x + 60, y: y + h - 260, size: 20, font });
  if (tagged) page.pushOperators(endMarkedContent());
  if (turn) page.setRotation(degrees(turn));
  if (unit) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(unit));
  if (link) page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x + 60, y + h - 125, x + 200, y + h - 100], Border: [0, 0, 0], A: { S: 'URI', URI: 'https://example.com/' } }))]));
  if (bytes) doc.context.register(PDFRawStream.of(doc.context.obj({}), crypto.randomBytes(bytes)));
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

// What a file holds, as PyMuPDF reads it: the annotations (kind, rectangle, colour, opacity, text, vertices) and the first line's words, all in
// the page as it is shown, from its top left corner, with the page's size and whether the file was repaired.
const SEE = String.raw`import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
p = d[0]
turn = p.rotation_matrix
def shown(r): r = pymupdf.Rect(r) * turn; r.normalize(); return [r.x0, r.y0, r.x1, r.y1]
notes = []
for a in p.annots():
    pts = []
    for s in (a.vertices or []):
        if isinstance(s, tuple): pts.append(tuple(pymupdf.Point(s) * turn))
        else: pts.extend(tuple(pymupdf.Point(q) * turn) for q in s)
    notes.append({"type": a.type[1], "rect": shown(a.rect), "colors": a.colors, "opacity": a.opacity, "content": a.info.get("content", ""), "created": a.info.get("creationDate", ""), "border": a.border, "points": pts, "ap": bool(d.xref_get_key(a.xref, "AP")[0] != "null"), "da": d.xref_get_key(a.xref, "DA")[1]})
words = [{"text": w[4], "rect": shown(w[:4])} for w in p.get_text("words")]
print(json.dumps({"annots": notes, "links": len(p.get_links()), "words": words, "size": [p.rect.width, p.rect.height], "repaired": d.is_repaired, "rotation": p.rotation}))`;
const read = (file) => {
  const r = childProcess.spawnSync(python, ['-W', 'ignore', '-c', SEE, file], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
};
// What Pomelo itself opens: a file saved with comments in a margin ends with the margin and the length of the PDF without it.
const see = (file) => {
  const bytes = fs.readFileSync(file);
  const plain = Number(/\n%PomeloMargin (\d+)\n$/.exec(bytes.subarray(-40).toString('latin1'))?.[1]);
  if (!plain) return read(file);
  const cut = `${file}.opened.pdf`;
  fs.writeFileSync(cut, bytes.subarray(0, plain));
  try { return read(cut); } finally { fs.rmSync(cut); }
};

const mouse = (win, type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'] });
const drag = async (win, from, to) => {
  win.webContents.focus();
  mouse(win, 'mouseMove', ...from);
  mouse(win, 'mouseDown', ...from);
  for (let i = 1; i <= 10; i++) { mouse(win, 'mouseMove', from[0] + ((to[0] - from[0]) * i) / 10, from[1] + ((to[1] - from[1]) * i) / 10); await sleep(25); }
  mouse(win, 'mouseUp', ...to);
  await sleep(500);
};
const type = async (win, text) => { for (const ch of text) for (const t of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type: t, keyCode: ch }); await sleep(300); };
const tool = (win, title) => js(win, `[...document.querySelectorAll('.dock .tool')].find((b) => b.getAttribute('aria-label') === ${JSON.stringify(title)}).click()`).then(() => sleep(500));
const barOf = (win) => js(win, `(() => { const bar = document.querySelector('.optbar:not([hidden])'); return bar ? [...bar.querySelectorAll('button, .size')].map((b) => b.title || b.textContent).join('|') : ''; })()`);
const state = (win) => js(win, `({ save: !document.getElementById('savebtn').hidden, dot: !document.getElementById('docdot').hidden, tools: [...document.querySelectorAll('.dock .tool')].map((b) => b.title).join('|'), on: [...document.querySelectorAll('.dock .tool.on')].map((b) => b.getAttribute('aria-label')).join() })`);
const closeAndWait = async (win) => { win.close(); await sleep(500); };
const click = async (win, a, b) => {
  if (typeof a === 'number') { mouse(win, 'mouseMove', a, b); mouse(win, 'mouseDown', a, b); mouse(win, 'mouseUp', a, b); } else await js(win, `[...document.querySelectorAll('.optbar:not([hidden]) button')].find((x) => x.title === ${JSON.stringify(a)} || x.textContent === ${JSON.stringify(a)}).click()`);
  await sleep(400);
};
const watchChrome = (win) => js(win, `(() => {
  window.__blinks = [];
  const hadBar = !document.querySelector('.optbar').hidden;
  const bad = () => {
    const q = (sel) => document.querySelector(sel);
    const found = [];
    if (q('.dockwrap').hidden) found.push('dock');
    if (document.getElementById('pagesbtn').disabled) found.push('pages button');
    if (q('.editpill').hidden) found.push('undo and redo');
    if (hadBar && q('.optbar').hidden) found.push('option bar');
    if (!document.body.classList.contains('tooling') || !q('.dock .tool.on')) found.push('tool');
    return found;
  };
  const note = () => { for (const part of bad()) if (!window.__blinks.includes(part)) window.__blinks.push(part); };
  new MutationObserver(note).observe(document.body, { subtree: true, attributes: true, childList: true });
  const pane = document.getElementById('scroller');
  const height = pane.scrollHeight;
  const top = pane.scrollTop;
  const frame = () => {
    if (pane.scrollHeight < height * 0.9 || Math.abs(pane.scrollTop - top) > 2) window.__blinks.push('scroll pane');
    if (pane.classList.contains('scrolling')) window.__blinks.push('scroll bar');
    const held = document.querySelector('.held');
    if (held) {
      const a = held.getBoundingClientRect();
      const b = pane.getBoundingClientRect();
      if (Math.abs(a.top - b.top) > 1 || Math.abs(a.left - b.left) > 1 || Math.abs(a.height - pane.clientHeight) > 1) window.__blinks.push('page edges');
      if ([...document.querySelectorAll('.page')].some((p) => getComputedStyle(p, '::after').display === 'block')) window.__blinks.push('loading icon');
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})()`);
const blinks = (win) => js(win, 'window.__blinks.join()');
const push = (win, title) => js(win, `[...document.querySelectorAll('.editpill button')].find((b) => b.title.startsWith(${JSON.stringify(title)})).click()`).then(() => sleep(500));

async function open(workspace, file) {
  await workspace.open([file]);
  const win = workspace.getWindow();
  await until('the first page', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas') && !!document.querySelector('.textLayer span')`));
  await sleep(500);
  return win;
}

// Where things are on screen: the first page's box and the first line's text, in client pixels, and the pixels of one point of the page.
const where = (win, needle = 'Alpha', centre = false) => js(win, `(() => { const n = [...document.querySelectorAll('.textLayer span')].find((s) => s.textContent.includes(${JSON.stringify(needle)}));
  if (${centre}) { n.scrollIntoView({ block: 'start' }); n.closest('.page').parentElement.parentElement.scrollBy(0, -120); } else document.querySelector('.page').scrollIntoView({ block: 'start' });
  const p = document.querySelector('.page').getBoundingClientRect(); const s = n.getBoundingClientRect();
  return { page: [p.left, p.top, p.width, p.height], line: [s.left, s.top, s.right, s.bottom] }; })()`);

async function typeBox(win, click) {
  await tool(win, 'Text');
  mouse(win, 'mouseMove', ...click);
  mouse(win, 'mouseDown', ...click);
  mouse(win, 'mouseUp', ...click);
  await sleep(400);
  await type(win, 'Hello cafe');
}

// Saving over a file swaps it in with ReplaceFileW, and for a moment there can be nothing at its path.
const rewritten = (file, mtimeMs) => () => { const now = fs.statSync(file, { throwIfNoEntry: false }); return !!now && now.mtimeMs !== mtimeMs; };

// The floating option bar covers the lower part of a page that fits the window, where the first line of a page turned 180 lies; it is
// let through for the drag over the text.
// Highlights the first line, draws a stroke and types a text box, then saves over the file. Returns what was meant: the stroke and the click
// in points of the page as shown, and what the file now holds.
async function mark(win, file, { turn = 0, text = true }) {
  await tool(win, 'Highlight');
  const first = await where(win, 'Alpha', true);
  await js(win, `document.querySelectorAll('.optbar').forEach((b) => { b.style.pointerEvents = 'none'; })`);
  await drag(win, ...along(first.line, turn));
  await js(win, `document.querySelectorAll('.optbar').forEach((b) => { b.style.pointerEvents = ''; })`);
  const at = await where(win);
  await tool(win, 'Draw');
  const [px, py, pw, ph] = at.page;
  const stroke = [[px + pw * 0.2, py + ph * 0.5], [px + pw * 0.6, py + ph * 0.6]];
  await drag(win, stroke[0], stroke[1]);
  const click = [px + pw * 0.2, py + ph * 0.75];
  if (text) await typeBox(win, click);
  const before = fs.statSync(file).mtimeMs;
  await js(win, `document.getElementById('savebtn').click()`);
  await until('the question about the original', () => js(win, `!!document.querySelector('.card .btn.primary')`), 15000);
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace').click()`);
  await until('the saved file', rewritten(file, before), 15000);
  await sleep(500);
  return { stroke, click, at };
}

const near = (a, b, by) => a.every((v, i) => Math.abs(v - b[i]) <= by);

// The two ends of a drag along a line of text, in the direction the page's turn makes it read.
const along = ([x0, y0, x1, y1], turn) => {
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const [gx, gy] = [(x1 - x0) * 0.1, (y1 - y0) * 0.1];
  return { 0: [[x0 + gx, my], [x1 - gx, my]], 90: [[mx, y0 + gy], [mx, y1 - gy]], 180: [[x1 - gx, my], [x0 + gx, my]], 270: [[mx, y1 - gy], [mx, y0 + gy]] }[turn];
};
const union = (words) => [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...words.map((w) => w.rect[i])));

async function conditions() {
  const turned = (turn) => ({ turn });
  const cases = {
    upright: {}, 'turned 90': turned(90), 'turned 180': turned(180), 'turned 270': turned(270),
    'a media box that does not start at 0, 0': { media: [100, 60, 595, 842] }, 'a crop box inside the media box': { crop: [40, 50, 500, 700] },
    'a user unit of 2': { unit: 2, text: false }, 'an annotation made by another program': { link: true },
  };
  for (const [name, options] of Object.entries(cases)) {
    console.log(`with the PDF engine: ${name}`);
    const file = await makeDoc(`${name.replace(/\W+/g, '-')}.pdf`, options);
    const original = fs.readFileSync(file);
    const workspace = fresh(true);
    const win = await open(workspace, file);
    await js(win, `window.counted = 0; const pdf = workspaceViewer.viewer.pdfDocument; for (const call of ['saveDocument', 'getData']) { const was = pdf[call].bind(pdf); pdf[call] = (...a) => { window.counted++; return was(...a); }; } null`);
    const meant = await mark(win, file, options);
    check('pdf.js was never asked to write or copy the file', (await js(win, 'window.counted')) === 0);
    const saved = see(file);
    const kinds = saved.annots.map((a) => a.type);
    const mine = saved.annots.filter((a) => ['Highlight', 'Ink', 'FreeText'].includes(a.type));
    const expected = options.text === false ? ['Highlight', 'Ink'] : ['Highlight', 'Ink', 'FreeText'];
    check('the file holds what was drawn, and what was there before', kinds.join() === expected.join() && saved.links === (options.link ? 1 : 0), JSON.stringify([kinds, saved.links]));
    check('it was added to the end of the file and reads without repair', fs.readFileSync(file).subarray(0, original.length).equals(original) && !saved.repaired);
    const line = union(saved.words.filter((w) => ['Alpha', 'beta', 'gamma', 'delta'].includes(w.text)));
    const highlight = mine.find((a) => a.type === 'Highlight');
    const margin = options.unit ? 16 : 9;
    const long = line[2] - line[0] > line[3] - line[1] ? 0 : 1;
    check('the highlight lies on the line it was dragged over and covers most of it', highlight && highlight.rect.every((v, i) => (i < 2 ? v >= line[i] - margin : v <= line[i] + margin))
      && highlight.rect[long + 2] - highlight.rect[long] >= 0.7 * (line[long + 2] - line[long]), JSON.stringify([highlight?.rect, line]));
    check('it is yellow, has an appearance and no unwanted transparency', highlight && near(highlight.colors.stroke.map((c) => Math.round(c * 255)), [255, 238, 0], 2) && highlight.ap, JSON.stringify(highlight?.colors));
    const ink = mine.find((a) => a.type === 'Ink');
    const scale = meant.at.page[2] / saved.size[0];
    const wanted = meant.stroke.map(([x, y]) => [(x - meant.at.page[0]) / scale, (y - meant.at.page[1]) / scale]);
    const xs = ink?.points.map((p) => p[0]) ?? [];
    const ys = ink?.points.map((p) => p[1]) ?? [];
    // The pointer lands on whole screen pixels, and on a small screen one pixel of a page with a user unit of 2 is more than 4 units.
    const drawn = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    check('the stroke lies along the line that was drawn', ink && near(drawn, [wanted[0][0], wanted[0][1], wanted[1][0], wanted[1][1]], Math.max(4, 3 / scale)), JSON.stringify([drawn, wanted, scale]));
    if (options.text !== false) {
      const text = mine.find((a) => a.type === 'FreeText');
      const sat = [(meant.click[0] - meant.at.page[0]) / scale, (meant.click[1] - meant.at.page[1]) / scale];
      check('the text box holds what was typed and starts where the page was clicked', text && text.content === 'Hello cafe' && near(text.rect.slice(0, 2), sat, 16), JSON.stringify([text?.content, text?.rect, sat]));
    }
    await closeAndWait(win);
  }
}

async function otherTab() {
  console.log('markup and another tab');
  const first = await makeDoc('Tab one.pdf');
  const second = await makeDoc('Tab two.pdf');
  const workspace = fresh(true);
  const win = await open(workspace, first);
  await tool(win, 'Highlight');
  await drag(win, ...along((await where(win)).line, 0));
  await workspace.open([second]);
  await until('the second tab', () => js(win, `document.querySelectorAll('#tabs .tab').length === 2 && document.querySelector('#tabs .tab.on')?.textContent.includes('Tab two')`));
  await sleep(800);
  const other = await state(win);
  check('the other tab shows no change and no tool', !other.save && other.on === '', JSON.stringify(other));
  await js(win, `document.querySelectorAll('#tabs .tab')[0].click()`);
  await until('the first tab', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas')`));
  await sleep(800);
  const back = await state(win);
  const drawn = await js(win, `document.querySelectorAll('.annotationLayer section').length`);
  check('leaving a tab wrote its markup: coming back, the page draws the highlight and the tab has a change to save', back.save && drawn === 1, JSON.stringify([back, drawn]));
  await closeAndWait(win);
}

async function scaledPageText() {
  console.log('a text box on a page with a user unit of 2');
  const file = await makeDoc('Unit-text.pdf', { unit: 2 });
  const bytes = fs.readFileSync(file);
  const win = await open(fresh(true), file);
  const at = await where(win);
  await typeBox(win, [at.page[0] + at.page[2] * 0.2, at.page[1] + at.page[3] * 0.3]);
  await js(win, `document.getElementById('savebtn').click()`);
  const card = await until('the card', () => js(win, `[...document.querySelectorAll('.card h3')].some((h) => h.textContent === "Can't save this markup")`), 15000);
  check('it is not saved, a card says so, and the file is untouched', card && fs.readFileSync(file).equals(bytes));
  await closeAndWait(win);
}

async function withoutEngine() {
  console.log('without the PDF engine');
  const small = await makeDoc('Small.pdf');
  const bytes = fs.readFileSync(small);
  const win = await open(fresh(false), small);
  await tool(win, 'Highlight');
  const at = await where(win);
  await drag(win, [at.line[0] + 2, (at.line[1] + at.line[3]) / 2], [at.line[2] - 2, (at.line[1] + at.line[3]) / 2]);
  check('a highlight made without the engine marks the document as changed', (await state(win)).save);
  await js(win, `document.getElementById('savebtn').click()`);
  await until('the question about the original', () => js(win, `!!document.querySelector('.card .btn.primary')`), 15000);
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace').click()`);
  await until('the saved file', () => !fs.readFileSync(small).equals(bytes), 15000);
  const kept = fs.readFileSync(small).subarray(0, bytes.length).equals(bytes);
  if (python) {
    const saved = see(small);
    check('pdf.js wrote it: the file holds the highlight after the original bytes, and reads without repair', saved.annots.map((a) => a.type).join() === 'Highlight' && kept && !saved.repaired);
  } else {
    check('pdf.js wrote it after the original bytes', kept);
  }
  await closeAndWait(win);

  const large = await makeDoc('Large.pdf', { bytes: NO_ENGINE_SAVE_LIMIT + 1024 * 1024 });
  const before = fs.statSync(large).size;
  calls.length = 0;
  const big = await open(fresh(false), large);
  await tool(big, 'Highlight');
  const there = await where(big);
  await drag(big, [there.line[0] + 2, (there.line[1] + there.line[3]) / 2], [there.line[2] - 2, (there.line[1] + there.line[3]) / 2]);
  await js(big, `document.getElementById('savebtn').click()`);
  const card = await until('the engine card', () => js(big, `[...document.querySelectorAll('.card h3')].some((h) => h.textContent === 'Saving changes to a file this large needs the PDF engine.')`), 20000);
  check('a file over the limit asks for the engine, and nothing is written', card && fs.statSync(large).size === before && !calls.includes('pdfws:put-revision'), JSON.stringify([card, calls]));
  await closeAndWait(big);
}

async function bars() {
  console.log('the tools and their option bars');
  const file = await makeDoc('Bars.pdf');
  const win = await open(fresh(true), file);
  const idle = await state(win);
  check('the dock has Select, Highlight, Draw, Text, Comment and Eraser, and nothing is on', ['Select (V)', 'Highlight (H)', 'Draw (D)', 'Text (T)', 'Comment (C)', 'Eraser (E)'].every((t) => idle.tools.includes(t)) && idle.on === '' && !idle.save, JSON.stringify(idle));
  check('the title row has only Save and the document buttons', (await js(win, `!document.getElementById('undobtn') && !document.getElementById('redobtn') && !document.getElementById('clearbtn')`)));
  await tool(win, 'Select');
  check('Select and Eraser have no option bar', (await barOf(win)) === '' && (await tool(win, 'Eraser'), (await barOf(win)) === '') && (await tool(win, 'Eraser'), true), await barOf(win));
  await tool(win, 'Highlight');
  check('Highlight shows Highlight, Underline and Strike through, three colours and More colours', (await barOf(win)) === 'Highlight|Underline|Strike through|Yellow|Green|Red|More colours', await barOf(win));
  await tool(win, 'Comment');
  check('Comment shows three colours, More colours and All comments', (await barOf(win)) === 'Yellow|Green|Red|More colours|All comments', await barOf(win));
  await tool(win, 'Draw');
  check('Draw shows Pen and Marker, three colours with More colours, and three thicknesses', (await barOf(win)) === 'Pen|Marker|Black|Red|Blue|More colours|1 pt|2 pt|4 pt', await barOf(win));
  await tool(win, 'Text');
  check('Text shows its size with Smaller and Larger, three colours with More colours, and three fonts', (await barOf(win)) === 'Smaller|12 pt|Larger|Black|Red|Blue|More colours|Helvetica|Times|Courier', await barOf(win));
  await tool(win, 'Text');
  check('choosing the tool in use again puts it down', (await state(win)).on === '' && (await barOf(win)) === '');
  await press(win, 'h');
  check('the H key picks Highlight, and Esc puts it down', (await state(win)).on === 'Highlight' && (await press(win, 'Escape'), (await state(win)).on === ''));
  await press(win, 'v');
  check('the V key picks Select', (await state(win)).on === 'Select');
  await press(win, 'Escape');

  const at = await where(win);
  await tool(win, 'Highlight');
  await drag(win, ...along(at.line, 0));
  await drag(win, ...along((await where(win, 'Second')).line, 0));
  check('a highlight puts the dot and the Save button up', (await state(win)).save && (await state(win)).dot);
  const entries = () => js(win, `workspaceViewer.viewer.pdfDocument.annotationStorage.serializable.map?.size ?? 0`);
  const two = await entries();
  await push(win, 'Undo');
  check('Undo takes the last mark away and the document is still changed', two === 2 && (await entries()) === 1 && (await state(win)).save, JSON.stringify([two, await entries(), await state(win)]));
  await push(win, 'Undo');
  await sleep(300);
  check('Undo again and there is nothing to save', (await entries()) === 0 && !(await state(win)).save);
  await closeAndWait(win);
}

async function behaviour() {
  console.log('choices, the floating buttons, the colour panels and the Select tool');
  const file = await makeDoc('Behaviour.pdf');
  const win = await open(fresh(true), file);
  const entries = () => js(win, `[...(workspaceViewer.viewer.pdfDocument.annotationStorage.serializable.map?.values() ?? [])].map((e) => ({ opacity: e.opacity, quads: !!e.quadPoints, strokes: e.paths?.points?.length ?? 0, kind: e.annotationType }))`);
  const head = () => js(win, `['Undo', 'Redo', 'Clear all'].map((t) => [...document.querySelectorAll('.editpill button')].find((b) => b.title.startsWith(t)).disabled).join()`);
  check('Undo, Redo and Clear all float over the page, all off while there is nothing to change', !(await js(win, `document.querySelector('.editpill').hidden`)) && (await head()) === 'true,true,true', await head());
  check('they stand clear of the title row and of the dock', await js(win, `(() => { const p = document.querySelector('.editpill').getBoundingClientRect(); const d = document.querySelector('.dock').getBoundingClientRect(); return p.bottom < d.top || p.top > d.bottom || p.right < d.left || p.left > d.right; })()`));

  const at = await where(win);
  const [px, py, pw, ph] = at.page;
  const line = at.line;
  await tool(win, 'Highlight');
  mouse(win, 'mouseMove', px + pw * 0.5, py + ph * 0.22);
  await sleep(200);
  const dot = await js(win, `(() => { const d = document.querySelector('.hdot'); return { shown: !d.hidden, colour: getComputedStyle(d).backgroundColor, layer: getComputedStyle(document.querySelector('.textLayer')).cursor }; })()`);
  check('over the empty page the highlighter is a dot of its colour and the pointer is hidden', dot.shown && dot.colour === 'rgb(255, 238, 0)' && dot.layer === 'none', JSON.stringify(dot));
  mouse(win, 'mouseMove', line[0] + 40, (line[1] + line[3]) / 2);
  await sleep(200);
  const over = await js(win, `({ shown: !document.querySelector('.hdot').hidden, cursor: getComputedStyle([...document.querySelectorAll('.textLayer span')].find((s) => s.textContent.includes('Alpha'))).cursor })`);
  check('over a word the dot is gone and the text cursor shows', !over.shown && over.cursor !== 'none', JSON.stringify(over));

  await drag(win, ...along(line, 0));
  mouse(win, 'mouseMove', line[0] + 40, (line[1] + line[3]) / 2);
  mouse(win, 'mouseDown', line[0] + 40, (line[1] + line[3]) / 2);
  mouse(win, 'mouseUp', line[0] + 40, (line[1] + line[3]) / 2);
  await sleep(500);
  check('in Highlight nothing is selected, not the new highlight and not one that was pressed', (await js(win, `document.querySelectorAll('.selectedEditor').length`)) === 0);
  await drag(win, [px + pw * 0.15, py + 8], [px + pw * 0.8, py + 24]);
  check('nor is a free-form highlight', (await js(win, `document.querySelectorAll('.selectedEditor').length`)) === 0);
  const second = (await where(win, 'Second')).line;
  const sy = (second[1] + second[3]) / 2;
  mouse(win, 'mouseMove', second[0] + 3, sy);
  await sleep(300);
  check('just before the first letter the highlighter is still the words cursor, not the dot', await js(win, `document.querySelector('.hdot').hidden`));
  const textMarks = async () => (await entries()).filter((e) => e.quads).length;
  const had = await textMarks();
  await drag(win, [second[0] + 3, sy], [second[0] + 100, sy]);
  check('a drag from there takes the first letter in', (await textMarks()) === had + 1);
  mouse(win, 'mouseMove', second[0] + 20, sy);
  mouse(win, 'mouseDown', second[0] + 20, sy);
  mouse(win, 'mouseMove', px + pw * 0.5, py + ph * 0.3);
  await sleep(300);
  const away = await js(win, `({ dot: document.querySelector('.hdot').hidden, text: getComputedStyle(document.querySelector('.textLayer')).cursor })`);
  mouse(win, 'mouseUp', px + pw * 0.5, py + ph * 0.3);
  await sleep(500);
  check('a drag that began on a word keeps the words cursor when it leaves the text', away.dot && away.text.includes('cursor-editorTextHighlight'), JSON.stringify(away));
  const [lx, ly] = [line[0] + 40, (line[1] + line[3]) / 2];
  mouse(win, 'mouseMove', lx, ly);
  await sleep(300);
  const under = await js(win, `(() => { const e = document.elementFromPoint(${lx}, ${ly}); return [!e.closest('.highlightEditor'), document.querySelectorAll('.hovered').length, getComputedStyle(e).cursor !== 'pointer']; })()`);
  check('a highlight under the highlighter takes no pointer and shows no outline', under.join() === 'true,0,true', under.join());
  await click(win, 'Red');
  await drag(win, ...along(line, 0));
  const pixels = await win.webContents.capturePage({ x: Math.round(line[0]), y: Math.round(line[1]), width: Math.round(line[2] - line[0]), height: Math.round(line[3] - line[1]) });
  const bmp = pixels.toBitmap();
  const { width, height } = pixels.getSize();
  const colours = new Set();
  for (let x = 0; x < width; x += 3) { const i = (Math.floor(height * 0.15) * width + x) * 4; colours.add(`${bmp[i + 2]},${bmp[i + 1]},${bmp[i]}`); }
  check('a second colour laid over the first mixes with it', [...colours].some((c) => { const [r, g, b] = c.split(',').map(Number); return r > 240 && g < 60 && b < 30; }), [...colours].join(' '));
  await click(win, 'Yellow');
  check('a drag over empty page makes a free-form highlight', (await entries()).some((e) => !e.quads), JSON.stringify(await entries()));
  await tool(win, 'Highlight');

  console.log('  colour panels');
  for (const [name, count] of [['Highlight', 20], ['Draw', 20], ['Text', 20]]) {
    await tool(win, name);
    await click(win, 'More colours');
    const panel = await js(win, `[...document.querySelectorAll('.palette button')].map((b) => b.title)`);
    check(`${name} has a panel of at least ${count} colours`, panel.length >= count && new Set(panel).size === panel.length, String(panel.length));
    await press(win, 'Escape');
    check(`Esc shuts the ${name} panel and leaves the tool on`, !(await js(win, `!!document.querySelector('.palette')`)) && (await state(win)).on === name);
  }
  await tool(win, 'Draw');
  await click(win, 'More colours');
  const basic = await js(win, `[...document.querySelector('.palette .shades').children].map((b) => b.title + ' ' + getComputedStyle(b).backgroundColor).join('; ')`);
  check('Draw offers the plain colours as they are, red as red', basic.startsWith('Black rgb(0, 0, 0); White rgb(255, 255, 255); Grey rgb(142, 142, 147); Red rgb(229, 32, 43); Orange rgb(251, 122, 0); Yellow rgb(255, 214, 10); Green rgb(31, 171, 63)'), basic);
  await js(win, `document.querySelector('.palette button[title="White"]').click()`);
  await sleep(300);
  const more = await js(win, `(() => { const b = document.querySelector('.sw.more'); return [getComputedStyle(b).backgroundColor, b.getAttribute('aria-checked'), !!document.querySelector('.palette')]; })()`);
  check('picking a colour shuts the panel and the button shows the colour', more[0] === 'rgb(255, 255, 255)' && more[1] === 'true' && !more[2], JSON.stringify(more));
  await click(win, 'Black');

  console.log('  drawing on');
  const before = (await entries()).length;
  const start = [px + pw * 0.2, py + ph * 0.62];
  await drag(win, start, [px + pw * 0.5, py + ph * 0.62]);
  await drag(win, [px + pw * 0.35, py + ph * 0.62], [px + pw * 0.35, py + ph * 0.68]);
  await tool(win, 'Select');
  const added = (await entries()).slice(before);
  check('lifting the pen and drawing from a point on the stroke adds a second stroke and moves nothing', added.reduce((sum, e) => sum + e.strokes, 0) === 2, JSON.stringify(added));

  await tool(win, 'Draw');
  await click(win, 'Pen');
  await drag(win, [px + pw * 0.2, py + ph * 0.4], [px + pw * 0.5, py + ph * 0.45]);
  await click(win, 'Marker');
  await drag(win, [px + pw * 0.2, py + ph * 0.5], [px + pw * 0.5, py + ph * 0.55]);
  await click(win, 'Pen');
  const kinds = (await entries()).slice(before + added.length).map((e) => e.opacity).join();
  check('choosing Marker after a Pen stroke, and Pen after that, leaves each stroke as it was drawn', kinds === '1,0.4', kinds);

  await js(win, `[...document.querySelectorAll('.dock .tool')].find((b) => b.getAttribute('aria-label') === 'More').click()`);
  await sleep(500);
  check('the option bar steps aside while a dock menu is open', (await js(win, `getComputedStyle(document.querySelector('.optbar:not([hidden])')).opacity`)) === '0');
  await press(win, 'Escape');
  await tool(win, 'Draw');

  console.log('  the Select tool');
  await tool(win, 'Select');
  const stroke = () => js(win, `(() => { const near = (e) => { const r = e.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - ${py + ph * 0.425}); }; const r = [...document.querySelectorAll('.inkEditor')].sort((a, b) => near(a) - near(b))[0].getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
  const first = await stroke();
  const centre = [first[0] + first[2] / 2, first[1] + first[3] / 2];
  await click(win, ...centre);
  check('a click on a stroke selects it', (await js(win, `document.querySelectorAll('.inkEditor.selectedEditor').length`)) === 1);
  await drag(win, centre, [centre[0] + 40, centre[1]]);
  const moved = await js(win, `document.querySelector('.inkEditor.selectedEditor').getBoundingClientRect().left`);
  check('a drag in Select moves it', Math.abs(moved - first[0] - 40) < 6, JSON.stringify([first, moved]));
  const marks = (await entries()).length;
  await tool(win, 'Eraser');
  check('the Eraser tool is on, and nothing is selected', (await state(win)).on === 'Eraser' && (await js(win, `document.body.dataset.tool === 'eraser' && document.querySelectorAll('.selectedEditor').length === 0`)));
  const hit = await js(win, `(() => { const r = document.querySelector('.inkEditor').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  mouse(win, 'mouseMove', ...hit);
  await sleep(500);
  check('the pointer is an eraser, drawn by the page', await js(win, `!document.querySelector('.ecur').hidden && !!document.querySelector('.ecur svg') && getComputedStyle(document.querySelector('.inkEditor')).cursor === 'none'`));
  await click(win, ...hit);
  check('a click on a mark with the Eraser takes it away', (await entries()).length === marks - 1, JSON.stringify([marks, (await entries()).length]));
  await push(win, 'Undo');
  check('Undo brings it back', (await entries()).length === marks);
  await push(win, 'Redo');
  await drag(win, [px + pw * 0.4, py + ph * 0.3], [px + pw * 0.4, py + ph * 0.75]);
  check('dragging the Eraser across marks takes each away', (await entries()).length < marks - 1, String((await entries()).length));
  await press(win, 'Escape');

  console.log('  Undo, Redo and Clear all');
  check('Undo and Clear all are on and Redo is off', (await head()) === 'false,true,false', await head());
  await tool(win, 'Draw');
  const all = (await entries()).length;
  await push(win, 'Clear all');
  check('Clear all takes every mark away and leaves nothing to save', (await entries()).length === 0 && !(await state(win)).save, JSON.stringify([await entries(), await state(win)]));
  await push(win, 'Undo');
  check('Undo brings them back', (await entries()).length === all, String((await entries()).length));

  await tool(win, 'Text');
  await click(win, 'Times');
  mouse(win, 'mouseMove', px + pw * 0.2, py + ph * 0.75);
  mouse(win, 'mouseDown', px + pw * 0.2, py + ph * 0.75);
  mouse(win, 'mouseUp', px + pw * 0.2, py + ph * 0.75);
  await sleep(400);
  await type(win, 'Hello cafe');
  check('a text box takes the font chosen', (await js(win, `document.querySelector('.freeTextEditor')?.dataset.font`)) === 'Times');
  await tool(win, 'Select');
  const written = (await entries()).length;
  const textHighlights = (await entries()).filter((e) => e.quads).length;
  const before2 = fs.statSync(file).mtimeMs;
  await js(win, `document.getElementById('savebtn').click()`);
  await until('the question about the original', () => js(win, `!!document.querySelector('.card .btn.primary')`), 15000);
  await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace').click()`);
  await until('the saved file', rewritten(file, before2), 15000);
  const saved = see(file);
  const note = saved.annots.find((a) => a.type === 'FreeText');
  check('the saved text box is in that font', !!note && note.da.includes('/TiRo '), note?.da);
  check('every mark in the window is in the file, the free-form highlight as an ink stroke', saved.annots.length === written && saved.annots.filter((a) => a.type === 'Ink').length === written - textHighlights - 1, JSON.stringify([written, saved.annots.map((a) => a.type)]));
  await closeAndWait(win);
}

const saveOver = async (win, file) => {
  const before = fs.statSync(file).mtimeMs;
  await js(win, `document.getElementById('savebtn').click()`);
  await until('the saved file or the question about the original', async () => {
    await js(win, `[...document.querySelectorAll('.card .btn')].find((b) => b.textContent === 'Replace')?.click()`);
    // The saved file is missing for an instant while it is swapped into place.
    try { return fs.statSync(file).mtimeMs !== before; } catch { return false; }
  }, 15000);
  await sleep(500);
};

// Waits until the page has read a new version of the document: the markers and the pages are drawn again.
const reread = async (win, applied) => {
  await until('the change to be written', () => calls.filter((c) => c === 'pdfws:apply').length > applied, 20000);
  await sleep(1200);
  await until('the pages', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas') && !!document.querySelector('.textLayer span')`));
  await sleep(500);
};
const applied = () => calls.filter((c) => c === 'pdfws:apply').length;

const addMarks = (file, code) => {
  const r = childProcess.spawnSync(python, ['-W', 'ignore', '-c', `import sys, pymupdf\nd = pymupdf.open(sys.argv[1])\np = d[0]\n${code}\nd.saveIncr()`, file], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status !== 0) throw new Error(r.stderr);
};
const pointOf = (at, x, y) => [at.page[0] + (at.page[2] * x) / 595, at.page[1] + (at.page[3] * y) / 842];
const dragThrough = async (win, line) => {
  await js(win, `document.querySelectorAll('.optbar').forEach((b) => { b.style.pointerEvents = 'none'; })`);
  await drag(win, ...along(line, 0));
  await js(win, `document.querySelectorAll('.optbar').forEach((b) => { b.style.pointerEvents = ''; })`);
};
const within = (rect, line, by) => rect.every((v, i) => (i < 2 ? v >= line[i] - by : v <= line[i] + by));

async function overText() {
  console.log('underline and strike through');
  const file = await makeDoc('Over text.pdf');
  const original = fs.readFileSync(file);
  const win = await open(fresh(true), file);
  calls.length = 0;
  await tool(win, 'Highlight');
  await click(win, 'Underline');
  await dragThrough(win, (await where(win, 'Alpha', true)).line);
  await reread(win, 0);
  check('an underline is written at once and the tool stays in hand', (await state(win)).on === 'Highlight' && (await state(win)).save && !calls.includes('pdfws:put-revision'), JSON.stringify(await state(win)));
  check('the bar still shows Underline chosen', (await js(win, `document.querySelector('.optbar .opt[aria-pressed="true"]')?.textContent`)) === 'Underline');
  await click(win, 'Strike through');
  const struckLine = (await where(win, 'Second', true)).line;
  await sleep(1200);
  await watchChrome(win);
  await dragThrough(win, struckLine);
  await reread(win, 1);
  check('while a strike through is written the dock, the buttons, the undo tray, the option bar, the scroll pane and the page edges stay as they were and no loading icon shows', (await blinks(win)) === '', await blinks(win));
  await saveOver(win, file);
  const saved = see(file);
  const lines = [union(saved.words.filter((w) => ['Alpha', 'beta', 'gamma', 'delta'].includes(w.text))), union(saved.words.filter((w) => ['Second', 'line', 'of', 'the', 'page'].includes(w.text)))];
  const [under, strike] = [saved.annots.find((a) => a.type === 'Underline'), saved.annots.find((a) => a.type === 'StrikeOut')];
  check('the file holds an underline over the first line and a strike through over the second', under && strike && saved.annots.length === 2 && within(under.rect, lines[0], 9) && within(strike.rect, lines[1], 9)
    && under.rect[2] - under.rect[0] >= 0.7 * (lines[0][2] - lines[0][0]), JSON.stringify([saved.annots.map((a) => [a.type, a.rect]), lines]));
  check('both are yellow, have an appearance, and were added to the end of the file without repair', [under, strike].every((a) => a.ap && near(a.colors.stroke.map((c) => Math.round(c * 255)), [255, 238, 0], 2)) && fs.readFileSync(file).subarray(0, original.length).equals(original) && !saved.repaired);

  await closeAndWait(win);
}

async function tagged() {
  console.log('a strike through over two lines of a tagged page');
  const file = await makeDoc('Tagged.pdf', { tagged: true });
  const win = await open(fresh(true), file);
  calls.length = 0;
  await tool(win, 'Highlight');
  await click(win, 'Strike through');
  const at = await where(win);
  await js(win, `document.querySelectorAll('.optbar').forEach((b) => { b.style.pointerEvents = 'none'; })`);
  await drag(win, pointOf(at, 62, 112), pointOf(at, 200, 573));
  await js(win, `document.querySelectorAll('.optbar').forEach((b) => { b.style.pointerEvents = ''; })`);
  await reread(win, 0);
  await saveOver(win, file);
  const strike = see(file).annots.find((a) => a.type === 'StrikeOut');
  const quads = Array.from({ length: (strike?.points.length ?? 0) / 4 }, (_, i) => strike.points.slice(i * 4, i * 4 + 4).map((p) => p[1]));
  check('over two lines of a tagged page it is one box for each line, not one tall box across both', quads.length === 2 && quads.every((ys) => Math.max(...ys) - Math.min(...ys) < 40), JSON.stringify(quads));
  await closeAndWait(win);
}

async function comments() {
  console.log('comments');
  const file = await makeDoc('Comments.pdf');
  const win = await open(fresh(true), file);
  calls.length = 0;
  await tool(win, 'Comment');
  const line = (await where(win, 'Alpha', true)).line;
  await dragThrough(win, line);
  check('selecting text with Comment opens a card with a field to type in, and writes nothing yet', (await js(win, `document.querySelectorAll('.ccard textarea').length === 1 && document.activeElement === document.querySelector('.ccard textarea')`)) && applied() === 0);
  await type(win, 'Check this figure');
  const at = await where(win);
  const bare = pointOf(at, 300, 600);
  await click(win, ...bare);
  await reread(win, 0);
  check('a click elsewhere writes the comment, and the page shows one marker for it', (await js(win, `document.querySelectorAll('.page .cmark').length`)) === 1 && (await state(win)).on === 'Comment' && (await js(win, `document.querySelectorAll('.ccard').length`)) === 0);

  const calm = applied();
  const spotAt = pointOf(at, 450, 400);
  await click(win, ...spotAt);
  check('a click on bare paper opens a card for a note there', (await js(win, `document.querySelectorAll('.ccard textarea').length`)) === 1);
  await press(win, 'Escape');
  await sleep(500);
  check('a note closed empty writes nothing and leaves no marker', applied() === calm && (await js(win, `document.querySelectorAll('.ccard').length + document.querySelectorAll('.page .cmark').length`)) === 1);

  await click(win, ...spotAt);
  await type(win, 'A note on the page');
  await press(win, 'Escape');
  await reread(win, calm);
  check('Esc writes a note that has words, and the page then holds two markers', (await js(win, `document.querySelectorAll('.page .cmark').length`)) === 2);

  await js(win, `document.querySelector('.page .cmark').click()`);
  await sleep(400);
  const opened = await js(win, `({ text: document.querySelector('.ccard p')?.textContent, fields: document.querySelectorAll('.ccard textarea').length, buttons: [...document.querySelectorAll('.ccard button')].map((x) => x.getAttribute('aria-label')).join(), lit: [...document.querySelectorAll('.clight')].filter((n) => getComputedStyle(n).opacity === '1').length })`);
  check('a marker opens its comment to read, with Delete and Edit, and lights what it is about', opened.text === 'Check this figure' && opened.fields === 0 && opened.buttons === 'Delete,Edit' && opened.lit === 1, JSON.stringify(opened));
  await js(win, `[...document.querySelectorAll('.ccard button')].find((x) => x.getAttribute('aria-label') === 'Edit').click()`);
  await sleep(300);
  const editing = await js(win, `({ value: document.querySelector('.ccard textarea')?.value, buttons: [...document.querySelectorAll('.ccard button')].map((x) => x.getAttribute('aria-label')).join(), focus: document.activeElement === document.querySelector('.ccard textarea') })`);
  check('Edit turns it into a field holding the words, with Delete and Done', editing.value === 'Check this figure' && editing.buttons === 'Delete,Done' && editing.focus, JSON.stringify(editing));
  await js(win, `document.querySelector('.ccard textarea').select()`);
  await type(win, 'Changed words');
  await js(win, `[...document.querySelectorAll('.ccard button')].find((x) => x.getAttribute('aria-label') === 'Done').click()`);
  await reread(win, calm + 1);
  check('Done writes the words and closes the card', (await js(win, `document.querySelectorAll('.ccard').length`)) === 0);
  await tool(win, 'Select');
  await sleep(400);
  check('with Select a comment on text draws no solid highlight over the words', (await js(win, `document.querySelectorAll('.highlightEditor').length`)) === 0);
  await saveOver(win, file);
  const saved = see(file);
  const said = saved.annots.find((a) => a.type === 'Highlight');
  const note = saved.annots.find((a) => a.type === 'Text');
  const words = saved.words.filter((w) => ['Alpha', 'beta', 'gamma', 'delta'].includes(w.text));
  check('in the file the comment on text is a highlight with a see-through colour that holds the words and the day it was made', said && Math.abs(said.opacity - 0.4) < 0.01 && /^D:\d{14}\+00'00'$/.test(said.created) && said.content === 'Changed words' && within(said.rect, union(words), 9), JSON.stringify(said));
  check('the note is a note annotation holding its words', note && note.content === 'A note on the page' && note.ap, JSON.stringify(note));
  const others = read(file);
  check('for other readers both are written in a margin beside the page, with no comment left to pop up', others.size[0] > saved.size[0] + 100 && others.words.filter((w) => w.text === 'Comment').length === 2 && !others.annots.some((a) => a.content), JSON.stringify([others.size, others.annots.map((a) => a.type)]));

  await js(win, `document.querySelector('.page .cmark').click()`);
  await sleep(300);
  await js(win, `document.querySelector('.ccard .cdel').click()`);
  await reread(win, calm + 2);
  await saveOver(win, file);
  const after = see(file);
  check('Delete on a comment takes the comment, and the mark that carried it, out of the file', !after.annots.some((a) => a.type === 'Highlight') && after.annots.some((a) => a.type === 'Text'), JSON.stringify(after.annots.map((a) => a.type)));

  const listed = () => js(win, `[...document.querySelectorAll('#comments .crow')].map((r) => r.querySelector('b').textContent + ' | ' + r.querySelector('.cbody').textContent)`);
  await tool(win, 'Comment');
  await click(win, 'All comments');
  await until('the list', async () => (await listed()).length === 1);
  check('All comments lists what the file holds', JSON.stringify(await listed()) === JSON.stringify(['Comment | A note on the page']), JSON.stringify(await listed()));
  const before = applied();
  await tool(win, 'Highlight');
  await dragThrough(win, (await where(win, 'Second', true)).line);
  await until('the new highlight in the list', async () => (await listed()).length === 2);
  const grown = await listed();
  check('with the list on show a new highlight is written and listed at once, with the words it is on', applied() === before + 1 && grown.some((card) => card.startsWith('Highlight | ') && card.includes('line of the')), JSON.stringify([applied() - before, grown]));
  await saveOver(win, file);
  await closeAndWait(win);
}

async function others() {
  console.log('annotations made by other programs');
  const file = await makeDoc('Others.pdf');
  addMarks(file, `r = p.search_for("Alpha beta gamma delta")[0]
u = p.add_underline_annot(quads=[r.quad]); u.set_colors(stroke=(1, 0, 0)); u.update()
s = p.add_rect_annot(pymupdf.Rect(300, 400, 400, 450)); s.set_colors(stroke=(0, 0, 1)); s.update()
t = p.add_text_annot((450, 200), "Their note"); t.update()`);
  const win = await open(fresh(true), file);
  calls.length = 0;
  check('a note made by another program shows as a marker', (await js(win, `document.querySelectorAll('.page .cmark').length`)) === 1);
  const at = await where(win, 'Alpha', true);
  await tool(win, 'Select');
  const line = at.line;
  await click(win, (line[0] + line[2]) / 2, (line[1] + line[3]) / 2);
  check('clicking an underline with Select picks it, with a Delete button beside it', (await js(win, `document.querySelectorAll('.cpick').length === 1 && document.querySelectorAll('.clight.on').length === 1`)));
  await js(win, `document.querySelector('.cpick').click()`);
  await reread(win, 0);
  const square = pointOf(await where(win), 350, 425);
  await click(win, ...square);
  check('a click on a box picks it and Delete takes it away', (await js(win, `document.querySelectorAll('.cpick').length`)) === 1);
  await press(win, 'Delete');
  await reread(win, 1);
  await saveOver(win, file);
  const saved = see(file);
  check('what was picked is gone from the file, and the note is still there', saved.annots.map((a) => a.type).join() === 'Text', JSON.stringify(saved.annots.map((a) => a.type)));
  await closeAndWait(win);

  const again = await makeDoc('Others two.pdf');
  addMarks(again, `s = p.add_rect_annot(pymupdf.Rect(300, 400, 400, 450)); s.set_colors(stroke=(0, 0, 1)); s.update()`);
  const second = await open(fresh(true), again);
  calls.length = 0;
  await tool(second, 'Comment');
  await click(second, ...pointOf(await where(second), 350, 425));
  check('Comment on an annotation opens a card for it', (await js(second, `document.querySelectorAll('.ccard textarea').length`)) === 1);
  await type(second, 'Why a box');
  await press(second, 'Escape');
  await reread(second, 0);
  await saveOver(second, again);
  const box = see(again).annots.find((a) => a.type === 'Square');
  check('the words become the annotation\'s own contents', box && box.content === 'Why a box', JSON.stringify(box));
  await closeAndWait(second);

  const lines = await makeDoc('Others three.pdf');
  addMarks(lines, `r = p.search_for("Alpha beta gamma delta")[0]
u = p.add_underline_annot(quads=[r.quad]); u.set_colors(stroke=(1, 0, 0)); u.update()
h = p.add_highlight_annot(quads=[r.quad]); h.set_opacity(0); h.set_info(content="Keep me"); h.update()
r2 = p.search_for("Second line")[0]
k = p.add_strikeout_annot(quads=[r2.quad]); k.set_colors(stroke=(0, 0, 1)); k.update()`);
  const third = await open(fresh(true), lines);
  calls.length = 0;
  await tool(third, 'Eraser');
  const rubbed = await where(third, 'Alpha', true);
  await sleep(1200);
  await watchChrome(third);
  await click(third, rubbed.line[0] + 25, (rubbed.line[1] + rubbed.line[3]) / 2);
  await reread(third, 0);
  check('the same while the Eraser takes a mark away', (await blinks(third)) === '', await blinks(third));
  const struck = await where(third, 'Second', true);
  await click(third, struck.line[0] + 25, (struck.line[1] + struck.line[3]) / 2);
  await reread(third, 1);
  await saveOver(third, lines);
  const left = see(lines).annots;
  check('the Eraser takes an underline and a strike through, made by another program, out of the file, and leaves the comment on the same words', left.length === 1 && left[0].type === 'Highlight' && left[0].content === 'Keep me', JSON.stringify(left.map((x) => [x.type, x.content])));
  await closeAndWait(third);
}

// What 6.5.438 can edit when it comes from a file: a highlight, an ink stroke, a text box and a stamp.
async function existing() {
  console.log('marks that are already in the file, which the editor can change');
  const make = async (name) => {
    const file = await makeDoc(name);
    addMarks(file, `r = p.search_for("Alpha beta gamma delta")[0]
h = p.add_highlight_annot(quads=[r.quad]); h.set_colors(stroke=(1, 0.85, 0.3)); h.update()
i = p.add_ink_annot([[(100, 500), (200, 540), (300, 500)]]); i.set_colors(stroke=(0, 0, 0)); i.set_border(width=2); i.update()
f = p.add_freetext_annot(pymupdf.Rect(100, 600, 300, 640), "Their text", fontsize=14); f.update()
s = p.add_stamp_annot(pymupdf.Rect(350, 600, 500, 680), stamp=0); s.update()`);
    return file;
  };
  const file = await make('Existing.pdf');
  const win = await open(fresh(true), file);
  calls.length = 0;
  await tool(win, 'Select');
  await js(win, `document.querySelector('.well').focus(); document.getElementById('scroller').focus()`);
  const ink = await js(win, `(() => { const r = document.querySelector('.inkEditor')?.getBoundingClientRect(); return r && [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  check('the editor offers the ink stroke, the text box, the stamp and the highlight for editing', (await js(win, `['.inkEditor', '.freeTextEditor', '.stampEditor', '.highlightEditor'].every((s) => !!document.querySelector(s))`)));
  const before = see(file).annots.find((a) => a.type === 'Ink');
  await click(win, ...ink);
  await drag(win, ink, [ink[0] + 40, ink[1]]);
  await sleep(400);
  check('moving it marks the document as changed', (await state(win)).save);
  await saveOver(win, file);
  const moved = see(file).annots.find((a) => a.type === 'Ink');
  check('an ink stroke moved with Select is moved in the file, not copied', moved && see(file).annots.filter((a) => a.type === 'Ink').length === 1 && moved.rect[0] > before.rect[0] + 8 && Math.abs(moved.rect[3] - moved.rect[1] - (before.rect[3] - before.rect[1])) < 1 && moved.ap, JSON.stringify([before?.rect, moved?.rect]));
  await tool(win, 'Select');
  await press(win, 'a', ['control']);
  await press(win, 'Delete');
  await saveOver(win, file);
  const left = see(file).annots.map((a) => a.type).join();
  check('selecting everything and deleting takes all four out of the file', left === '', left);
  await closeAndWait(win);
}

// A kept signature with a red block at its top left, placed with the Sign tool, must come out upright on the page as it is shown.
const SIGNATURE = String.raw`import base64, pymupdf
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 720, 288), True)
pix.clear_with(255)
pix.set_rect(pymupdf.IRect(0, 0, 240, 144), (255, 0, 0, 255))
print(base64.b64encode(pix.tobytes("png")).decode())`;
const STAMPED = String.raw`import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
p = d[0]
pix = p.get_pixmap(alpha=False)
found = [a for a in p.annots() if a.type[1] == "Stamp"]
r = pymupdf.Rect(found[0].rect) * p.rotation_matrix
r.normalize()
print(json.dumps({"count": len(found), "rect": [r.x0, r.y0, r.x1, r.y1], "first": list(pix.pixel(int(r.x0 + 15), int(r.y0 + 12))), "last": list(pix.pixel(int(r.x1 - 15), int(r.y1 - 12)))}))`;
const run = (code, ...args) => childProcess.execFileSync(python, ['-W', 'ignore', '-c', code, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 }).trim();

async function signing() {
  fs.writeFileSync(path.join(root, 'signatures.json'), JSON.stringify({ signatures: [{ id: '0123456789abcdef', name: 'Ink', png: run(SIGNATURE) }], default: '0123456789abcdef' }));
  const cases = { upright: {}, 'turned 90': { turn: 90 }, 'turned 180': { turn: 180 }, 'turned 270': { turn: 270 }, 'a crop box inside the media box': { crop: [40, 50, 500, 700] } };
  for (const [name, options] of Object.entries(cases)) {
    console.log(`signing: ${name}`);
    const file = await makeDoc(`Sign-${name.replace(/\W+/g, '-')}.pdf`, options);
    const win = await open(fresh(true), file);
    await tool(win, 'Sign');
    await until('the default signature ready', () => js(win, `document.querySelector('.optbar .hint')?.textContent === 'Click the page to place it'`));
    await sleep(400);
    const [px, py, pw, ph] = (await where(win)).page;
    await click(win, px + pw / 2, py + ph / 2);
    await saveOver(win, file);
    const saved = see(file);
    const sealed = JSON.parse(run(STAMPED, file));
    const [width, height] = saved.size;
    check('one stamp is in the file and it reads without repair', sealed.count === 1 && !saved.repaired, JSON.stringify(sealed));
    check('it is 180 points wide, centred where the page was clicked', near([sealed.rect[2] - sealed.rect[0], (sealed.rect[0] + sealed.rect[2]) / 2, (sealed.rect[1] + sealed.rect[3]) / 2], [180, width / 2, height / 2], 4), JSON.stringify([sealed.rect, saved.size]));
    check('its red corner is at the top left of the page as it is shown, and the rest is clear', sealed.first[0] > 200 && sealed.first[1] < 80 && sealed.first[2] < 80 && sealed.last.every((c) => c > 240), JSON.stringify(sealed));
    await closeAndWait(win);
  }
}

app.whenReady().then(async () => {
  if (!python) console.log('  PDF engine not installed: the engine scenarios are skipped');
  if (python) { await bars(); await behaviour(); await conditions(); await signing(); await scaledPageText(); await otherTab(); await overText(); await tagged(); await comments(); await others(); await existing(); }
  await withoutEngine();
  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
}).catch((e) => { console.error(e); finish(2); });
