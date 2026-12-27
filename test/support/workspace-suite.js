// SPDX-License-Identifier: AGPL-3.0-or-later
// What the suites of the PDF window share: a workspace with its calls recorded, PDFs to open, and readings of the page.
const { app, clipboard, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PDFDocument, PDFName, PDFRawStream, PDFString, PDFHexString, StandardFonts, rgb } = require('pdf-lib');
const { createWorkspace } = require('../../src/features/pdf-workspace');
const { uniquePath, runPdfTool, probeLocked, checkPassword, countPages, asPdf, pdfSourceExts, convertFile, targetsFor, explainNoTargets } = require('../../src/features/conversion');
const { dir: tmpDir } = require('./tmp');
const { js, until } = require('./workspace-page');
const { sleep } = require('../../src/shared/node/fs');

const state = { settings: { pdfView: { window: null } }, writes: 0 };

app.on('window-all-closed', () => {});
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const asset = (n) => path.join(__dirname, '..', '..', 'assets', n);
const out = path.join(__dirname, '..', 'shots');
const root = tmpDir('workspace');

const notices = [];
const errors = [];
const calls = [];
const opened = [];
const shown = [];
const converted = [];
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => handle(channel, (event, ...args) => { calls.push({ channel, args }); return fn(event, ...args); });
const setSettings = (patch) => { state.writes++; state.settings = { ...state.settings, ...patch }; };

// One workspace per scenario: the IPC handlers belong to one at a time. A scenario starts with no remembered view unless it asks to keep it.
const VIEW_KEYS = ['zoom', 'layout', 'sidebar', 'pageColours'];
const fresh = ({ keepView = false, ...options } = {}) => {
  if (!keepView && state.settings.pdfView && typeof state.settings.pdfView === 'object') state.settings = { ...state.settings, pdfView: Object.fromEntries(Object.entries(state.settings.pdfView).filter(([key]) => !VIEW_KEYS.includes(key))) };
  for (const channel of ['pdfws:state', 'pdfws:read', 'pdfws:unlock', 'pdfws:close', 'pdfws:drop', 'pdfws:focus', 'pdfws:dock', 'pdfws:view', 'pdfws:recent-colours', 'pdfws:check-link', 'pdfws:open-link', 'pdfws:copy-link', 'pdfws:copy-links', 'pdfws:put-revision', 'pdfws:apply', 'pdfws:undo', 'pdfws:redo', 'pdfws:save', 'pdfws:save-as', 'pdfws:choose-sources', 'pdfws:drop-sources', 'pdfws:unlock-source', 'pdfws:extract', 'pdfws:split-plan', 'pdfws:split', 'pdfws:reload', 'pdfws:close-window', 'pdfws:properties', 'pdfws:details', 'pdfws:rename', 'pdfws:show', 'pdfws:engine', 'pdfws:install-engine', 'pdfws:convert-targets', 'pdfws:convert', 'pdfws:signatures', 'pdfws:save-signature', 'pdfws:forget-signature', 'pdfws:order-signatures', 'pdfws:default-signature', 'pdfws:unsaved', 'pdfws:timings', 'pdfws:tab-moved']) ipcMain.removeHandler(channel);
  const workspace = createWorkspace({ hasPdfEngine: () => true, asset, getSettings: () => state.settings, setSettings, notify: (m) => notices.push(m), log: () => {}, openExternal: (url) => { opened.push(url); return Promise.resolve(); }, copyText: (text) => clipboard.writeText(text), uniquePath, runPdfTool, probeLocked, checkPassword, countPages, asPdf, pdfSourceExts, makePdf: (src, outDir, signal) => convertFile(src, 'pdf', { outDir, signal }), showInFolder: (file) => shown.push(file), targetsFor: (file) => targetsFor([file]), explainNoTargets, convert: (file, to) => converted.push([file, to]), signaturesFile: path.join(root, 'signatures.json'), ...options });
  workspace.registerIpc();
  return workspace;
};
const forgetSize = () => { state.settings = { ...state.settings, pdfView: { ...state.settings.pdfView, window: null } }; };
const shot = async (win, name) => fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG());

// The ink in an element that differs most from the paper at its top left corner, against that paper, from a capture of the window, so
// see-through colours are measured as they are shown.
async function inkContrast(win, selector) {
  const room = await js(win, `(() => { const c = document.querySelector(${JSON.stringify(selector)}); const r = c.getBoundingClientRect(); return { text: c.scrollWidth, box: c.clientWidth, rect: [r.left, r.top, r.right, r.bottom], width: innerWidth }; })()`);
  const capture = await win.webContents.capturePage();
  const bitmap = capture.toBitmap();
  const k = capture.getSize().width / room.width;
  const at = (x, y) => { const p = (Math.round(y * k) * capture.getSize().width + Math.round(x * k)) * 4; return [bitmap[p + 2], bitmap[p + 1], bitmap[p]]; };
  const shade = (rgb) => rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, n) => sum + v * [0.2126, 0.7152, 0.0722][n], 0);
  const paper = shade(at(room.rect[0] + 2, room.rect[1] + 2));
  let ink = paper;
  for (let y = room.rect[1]; y < room.rect[3]; y += 0.5) for (let x = room.rect[0]; x < room.rect[2]; x += 0.5) { const s = shade(at(x, y)); if (Math.abs(s - paper) > Math.abs(ink - paper)) ink = s; }
  return { ...room, ratio: (Math.max(paper, ink) + 0.05) / (Math.min(paper, ink) + 0.05) };
}

async function makePdf(name, pages, { extraBytes = 0 } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= pages; n++) {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 50, y: 700, width: 495, height: 60, color: rgb(0.9, 0.3, 0.44) });
    page.drawText(`Pomelo test page ${n} of ${pages}`, { x: 60, y: 720, size: 22, font, color: rgb(0, 0, 0) });
  }
  if (extraBytes) doc.context.register(PDFRawStream.of(doc.context.obj({}), crypto.randomBytes(extraBytes)));
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

// Opens `file` in a new window and waits until the first page is drawn (or the failure is shown).
async function openAndWait(workspace, file) {
  await workspace.open([file]);
  const win = workspace.getWindow();
  win?.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  if (win) await until('the first page', () => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas') || !document.getElementById('failure').hidden`));
  return win;
}

// Two pages. On the first: a note, a highlight with no opacity and a highlight with a comment, all three with text, and a highlight
// with none. Heights are PDF points from the bottom of an 842 pt page.
async function makeCommentsPdf(name) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  for (const [y, text] of [[705, 'Quarterly figures'], [505, 'Check this figure'], [405, 'No comment here']]) first.drawText(text, { x: 100, y, size: 14, font });
  const annotation = (fields) => doc.context.register(doc.context.obj({ Type: 'Annot', F: 4, ...fields }));
  const highlight = (rect, extra) => annotation({ Subtype: 'Highlight', Rect: rect, QuadPoints: [rect[0], rect[3], rect[2], rect[3], rect[0], rect[1], rect[2], rect[1]], C: [1, 1, 0], ...extra });
  first.node.set(PDFName.of('Annots'), doc.context.obj([
    annotation({ Subtype: 'Text', Name: 'Comment', Rect: [60, 700, 82, 722], Contents: PDFHexString.fromText('A note from Sam'), T: PDFHexString.fromText('Sam'), M: PDFString.of('D:20260105103000Z'), CreationDate: PDFString.of('D:20250302091500') }),
    highlight([100, 704, 260, 722], { CA: 0, Contents: PDFHexString.fromText('Said before the meeting') }),
    highlight([100, 500, 260, 520], { CA: 0.4, Contents: PDFHexString.fromText('Check this figure\nwith the team'), CreationDate: PDFString.of('D:20260105103000') }),
    highlight([100, 400, 260, 420], { CA: 0.4 }),
  ]));
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

async function makeOutlinePdf(name) {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= 5; n++) doc.addPage([595, 842]).drawText(`Outline test page ${n}`, { x: 60, y: 700, size: 22 });
  const tree = [
    { title: 'Chapter 1', page: 1, items: [{ title: 'Section 1.1', page: 2 }, { title: 'Section 1.2', page: 3 }] },
    { title: 'Chapter 2', page: 4, closed: true, items: [{ title: 'Hidden child', page: 5 }] },
    { title: '<b>Bold?</b> & more', page: 2 },
    { title: 'Appendix' },
  ];
  const build = (list, parent) => {
    const refs = list.map(() => doc.context.nextRef());
    list.forEach((item, i) => {
      const dict = { Title: PDFHexString.fromText(item.title), Parent: parent };
      if (item.page) dict.Dest = [doc.getPage(item.page - 1).ref, 'Fit'];
      if (i > 0) dict.Prev = refs[i - 1];
      if (i < list.length - 1) dict.Next = refs[i + 1];
      if (item.items) {
        const kids = build(item.items, refs[i]);
        Object.assign(dict, { First: kids.first, Last: kids.last, Count: item.closed ? -kids.count : kids.count });
      }
      doc.context.assign(refs[i], doc.context.obj(dict));
    });
    return { first: refs[0], last: refs[list.length - 1], count: list.length };
  };
  const outlines = doc.context.nextRef();
  const top = build(tree, outlines);
  doc.context.assign(outlines, doc.context.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.count }));
  doc.catalog.set(PDFName.of('Outlines'), outlines);
  const file = path.join(root, name);
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  return file;
}

const closeAndWait = async (win) => { win.close(); await sleep(500); };
const dockState = (win) => js(win, `(() => { const d = document.querySelector('.dock'); const own = [...d.querySelectorAll('button:not(.mi)')];
  return { titles: own.map((b) => b.title), page: d.querySelector('.pageno').value, count: d.querySelector('.pagecount').textContent, zoom: d.querySelector('.zoom').textContent,
    folded: d.classList.contains('folded'), opacity: getComputedStyle(d).opacity, current: workspaceViewer.viewer.currentPageNumber, scale: workspaceViewer.viewer.currentScaleValue,
    menu: !d.querySelector('.zoomgroup .menu').hidden, layout: workspaceViewer.viewer.spreadMode, full: document.body.classList.contains('focus') }; })()`);

const clickPagesButton = async (win) => { await js(win, `document.getElementById('pagesbtn').click()`); await sleep(900); };
const typeInto = async (win, text) => {
  for (const ch of text) for (const type of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: ch });
  await sleep(600);
};

fs.mkdirSync(out, { recursive: true });

module.exports = { state, sleep, root, notices, errors, calls, opened, shown, converted, fresh, forgetSize, js, shot, inkContrast, makePdf, openAndWait, makeCommentsPdf, makeOutlinePdf, closeAndWait, dockState, clickPagesButton, typeInto };
