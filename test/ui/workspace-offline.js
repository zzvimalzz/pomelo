// SPDX-License-Identifier: AGPL-3.0-or-later
// Every function of the PDF window with no network: Pomelo's proxy and name lookups lead nowhere, every request of every session and of the
// page and its pdf.js worker is recorded, and every Python helper runs with test/support/no-network on its path, which refuses and records any
// socket or URL call. A document drawn here is opened, read, searched, marked up, filled in, signed, reorganised, cleaned, converted and repaired, and
// the suite fails on any web request, any Python network call, or a pdf.js asset that did not load from disk. Needs the PDF engine.
//   npx electron test/ui/workspace-offline.js
const { app, dialog, session } = require('electron');
const fs = require('fs');
const path = require('path');
const conversion = require('../../src/features/conversion');
const { runCapture } = require('../../src/shared/node/process');
const { sleep } = require('../../src/shared/node/fs');
const { makeWorkspace, js, until, press, firstPage } = require('../support/workspace-page');
const { expect } = require('../support/expect');
const finish = require('../support/finish');
const tmp = require('../support/tmp');

app.commandLine.appendSwitch('proxy-server', 'http://127.0.0.1:9');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.on('window-all-closed', () => {});

const dir = tmp.dir('offline');
const networkLog = path.join(dir, 'python-network.log');
process.env.PYTHONPATH = [path.join(__dirname, '..', 'support', 'no-network'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
process.env.POMELO_NETWORK_LOG = networkLog;

const WEB = /^(https?|wss?|ftp):/i;
const LINK = 'https://example.com/offline-check';
const requests = [];
const consoleLines = [];

// Electron's webRequest does not see what the page's workers fetch, so the page and its workers are also watched through the DevTools protocol.
function watchSession(ses, name) {
  const filter = { urls: ['<all_urls>'] };
  ses.webRequest.onCompleted(filter, ({ url }) => requests.push({ from: name, url }));
  ses.webRequest.onErrorOccurred(filter, ({ url, error }) => requests.push({ from: name, url, error }));
}
function watchPage(contents) {
  const devtools = contents.debugger;
  devtools.attach('1.3');
  devtools.on('message', (_e, method, params, sessionId) => {
    if (method === 'Network.requestWillBeSent') requests.push({ from: sessionId ? 'worker' : 'page', url: params.request.url });
    if (method === 'Target.attachedToTarget') {
      devtools.sendCommand('Network.enable', {}, params.sessionId).catch(() => {});
      devtools.sendCommand('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {});
    }
  });
  devtools.sendCommand('Network.enable');
  devtools.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  contents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') consoleLines.push(e.message); });
}
app.on('session-created', (ses) => watchSession(ses, 'window session'));
app.on('web-contents-created', (_e, contents) => watchPage(contents));

// Three pages of text. The first also holds what makes pdf.js load each of its assets (a Japanese font that is not embedded needs a cMap,
// a DeviceCMYK fill the ICC profile and its wasm, a JPEG 2000 picture the OpenJPEG wasm), a web link, a text field and a check box; the file
// has an outline, a title, an attached file and a script that runs when it opens, which would call out if it ran.
const FIXTURE = String.raw`import io, sys, pymupdf
from PIL import Image
doc = pymupdf.open()
for n in range(1, 4):
    doc.new_page(width=595, height=842).insert_text((72, 100), 'Offline page %d' % n, fontname='helv', fontsize=24)
page = doc[0]
page.insert_text((72, 160), '日本語の文', fontname='japan', fontsize=20)
page.draw_rect(pymupdf.Rect(72, 200, 272, 260), color=None, fill=(0, 0.6, 0.6, 0.1))
picture = io.BytesIO()
Image.new('RGB', (64, 64), (200, 40, 40)).save(picture, 'JPEG2000')
page.insert_image(pymupdf.Rect(300, 200, 364, 264), stream=picture.getvalue())
page.insert_link({'kind': pymupdf.LINK_URI, 'from': pymupdf.Rect(72, 300, 300, 330), 'uri': sys.argv[2]})
page.insert_text((76, 322), 'Read more on the web', fontname='helv', fontsize=14)
for kind, name, rect in [(pymupdf.PDF_WIDGET_TYPE_TEXT, 'name', (72, 360, 300, 384)), (pymupdf.PDF_WIDGET_TYPE_CHECKBOX, 'agree', (72, 400, 92, 420))]:
    field = pymupdf.Widget()
    field.field_type, field.field_name, field.rect = kind, name, pymupdf.Rect(rect)
    page.add_widget(field)
doc.set_toc([[1, 'Start', 1], [1, 'End', 3]])
doc.set_metadata({'title': 'Offline check'})
doc.embfile_add('note.txt', b'attached')
doc.xref_set_key(doc.pdf_catalog(), 'OpenAction', '<</S/JavaScript/JS(app.launchURL\\("https://example.com/script", true\\);)>>')
doc.save(sys.argv[1])
extra = pymupdf.open()
extra.new_page(width=595, height=842).insert_text((72, 100), 'Inserted page', fontname='helv', fontsize=24)
extra.save(sys.argv[3])
Image.new('RGB', (300, 200), (40, 120, 200)).save(sys.argv[4])
`;

// What a file holds, read by the PDF engine: pages with their turn and first line, annotation kinds, field values, attachments, the open
// action, the title and all its text. A saved file shows its comments in a margin that other readers see, so they are read as text.
const FACTS = String.raw`import json, sys, pymupdf
doc = pymupdf.open(sys.argv[1])
print(json.dumps({
    'pages': [[p.rotation, (p.get_text().strip().splitlines() or [''])[0]] for p in doc],
    'annots': sorted({a.type[1] for p in doc for a in p.annots()}),
    'fields': {w.field_name: w.field_value for p in doc for w in p.widgets()},
    'attachments': doc.embfile_count(),
    'script': 'JavaScript' in doc.xref_get_key(doc.pdf_catalog(), 'OpenAction')[1] or doc.xref_get_key(doc.pdf_catalog(), 'Names/JavaScript')[0] != 'null',
    'title': doc.metadata.get('title'),
    'text': ' '.join(p.get_text() for p in doc),
}))
`;

const facts = async (python, file) => JSON.parse(await runCapture(python, ['-c', FACTS, file]));
const pagesNow = (win) => js(win, `workspaceViewer.viewer.pagesCount`);
const drawn = (win) => js(win, `!!document.querySelector('.page[data-loaded="true"] canvas')`);
const apply = (win, token, ops) => js(win, `workspaceApi.apply(${JSON.stringify(token)}, ${JSON.stringify(ops)})`);
const cardButton = (win, text) => js(win, `[...document.querySelectorAll('.veil .row button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
const cardTitle = (win) => js(win, `document.querySelector('.veil h3')?.textContent ?? ''`);
const settled = async (win, pages) => until(`${pages} pages drawn`, async () => (await pagesNow(win)) === pages && (await drawn(win)), 60000);
const changed = (result) => !!result?.info;

async function main() {
  const python = conversion.detectEngines().pdf;
  if (!python) { console.log('  PDF engine not installed: skipped'); return; }
  watchSession(session.defaultSession, 'default session');

  console.log('the watch itself');
  const refused = await session.defaultSession.fetch('https://pomelo-offline-check.invalid/').then(() => 'answered', (e) => e.message);
  const heard = await until('the request recorded', () => requests.some((r) => r.url.startsWith('https://pomelo-offline-check.invalid')), 5000);
  expect('a request of the main process meets the dead proxy and is recorded', /ERR_PROXY_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED/.test(refused) && heard, refused);
  const lookup = await runCapture(python, ['-c', 'import socket; socket.getaddrinfo("example.com", 443)']).then(() => 'answered', (e) => e.message);
  expect('a Python helper that looks up a name is refused, and the attempt is recorded', /refused: this run has no network/.test(lookup) && /socket\.getaddrinfo/.test(fs.readFileSync(networkLog, 'utf8')), lookup);
  requests.length = 0;
  fs.rmSync(networkLog, { force: true });

  const file = path.join(dir, 'Offline.pdf');
  const extra = path.join(dir, 'Extra.pdf');
  const picture = path.join(dir, 'Picture.png');
  await runCapture(python, ['-c', FIXTURE, file, LINK, extra, picture]);
  const opened = [];
  const converted = [];
  const notices = [];
  const workspace = makeWorkspace(dir, {
    notify: (m) => notices.push(m), openExternal: async (url) => { opened.push(url); },
    targetsFor: (f) => conversion.targetsFor([f]), explainNoTargets: conversion.explainNoTargets,
    convert: (f, to) => converted.push(conversion.convertFile(f, to, { outDir: dir })),
  });

  console.log('open and read');
  await workspace.open([file]);
  const win = workspace.getWindow();
  expect('the first page is drawn', (await firstPage(win, performance.now(), 30000)) === 'page');
  await until('the text layer', () => js(win, `(document.querySelector('.textLayer')?.textContent ?? '').includes('日本語')`));
  const text = await js(win, `document.querySelector('.textLayer').textContent`);
  expect('its text is there to select, the Japanese line too', text.includes('Offline page 1') && text.includes('日本語の文'), text);
  const assets = requests.filter((r) => r.url.includes('/node_modules/pdfjs-dist/')).map((r) => r.url);
  for (const [what, part] of [['cMaps', '/cmaps/'], ['the ICC profile', '/iccs/'], ['the colour wasm', '/wasm/qcms'], ['the JPEG 2000 wasm', '/wasm/openjpeg']]) {
    const loaded = assets.some((u) => u.startsWith('file:///') && u.includes(part));
    expect(`pdf.js loaded ${what} from the files beside it`, loaded, loaded ? '' : assets.join(' '));
  }
  const token = (await js(win, `workspaceApi.state()`)).documents[0].token;

  console.log('find, the pages panel and the outline');
  await press(win, 'F', ['control']);
  for (const ch of 'offline') for (const type of ['keyDown', 'char', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: ch });
  expect('Find counts the word on every page', await until('1 of 3', async () => (await js(win, `document.querySelector('.findbar .count').textContent`)) === '1 of 3'));
  await press(win, 'Escape');
  await js(win, `document.getElementById('pagesbtn').click()`);
  expect('the Pages panel draws a picture of each page', await until('thumbnails', async () => (await js(win, `document.querySelectorAll('.thumb canvas').length`)) === 3));
  await js(win, `document.getElementById('taboutline').click()`);
  expect('the outline lists the bookmarks', await until('the outline', async () => (await js(win, `[...document.querySelectorAll('#outline .orow')].map((r) => r.textContent).join('|')`)) === 'Start|End'));
  await js(win, `document.getElementById('pagesbtn').click()`);

  console.log('links');
  await js(win, `document.getElementById('linksbtn').click()`);
  expect('the Links panel lists the web link', await until('the link list', async () => (await js(win, `document.getElementById('linklist').textContent`)).includes('example.com/offline-check')));
  await js(win, `document.getElementById('hitclose').click()`);
  await js(win, `document.querySelector('.linkAnnotation a[title]').click()`);
  expect('a click on the link asks first', await until('the card', async () => (await cardTitle(win)) === 'Open this link?'));
  await cardButton(win, 'Open');
  expect('Open hands the address to Windows, and only that', await until('the address', async () => opened.length === 1) && opened[0] === LINK, JSON.stringify(opened));

  console.log('page colours and the Document panel');
  await js(win, `workspaceColours.set('dark')`);
  expect('dark pages are drawn', await until('dark pages', () => drawn(win)) && (await js(win, `workspaceColours.current()`)) === 'dark');
  await js(win, `workspaceColours.set('original')`);
  await js(win, `document.getElementById('docbtn').click()`);
  expect('the Document panel shows what the PDF engine read', await until('the Fonts card', async () => /Fonts/.test(await js(win, `document.getElementById('docbody').textContent`)), 30000));
  await js(win, `document.getElementById('docclose').click()`);

  console.log('marking up, filling in and the title');
  const line = [72, 78, 260, 104];
  const quad = [line[0], line[1], line[2], line[1], line[0], line[3], line[2], line[3]];
  const marked = await apply(win, token, [
    { op: 'annot.add', type: 'highlight', page: 1, color: [255, 216, 77], quads: [quad] },
    { op: 'annot.add', type: 'underline', page: 2, color: [255, 0, 0], quads: [quad] },
    { op: 'annot.add', type: 'ink', page: 2, color: [0, 0, 0], thickness: 2, paths: [[100, 500, 200, 520, 300, 500]] },
    { op: 'annot.add', type: 'freetext', page: 2, color: [200, 0, 0], rect: [100, 600, 400, 640], text: 'A text box', size: 14, font: 'Helvetica' },
    { op: 'annot.add', type: 'note', page: 3, color: [255, 216, 77], at: [400, 200], contents: 'A note' },
  ]);
  expect('highlight, underline, a drawing, a text box and a note are written', changed(marked) && (await settled(win, 3)), JSON.stringify(marked));
  const fields = await js(win, `workspaceViewer.viewer.pdfDocument.getPage(1).then((p) => p.getAnnotations()).then((list) => Object.fromEntries(list.filter((a) => a.fieldName).map((a) => [a.fieldName, Number(a.id.replace('R', ''))])))`);
  const filled = await apply(win, token, [{ op: 'form.fill', page: 1, xref: fields.name, value: 'Ada' }, { op: 'form.fill', page: 1, xref: fields.agree, value: true }, { op: 'meta.set', title: 'Checked offline', author: '', subject: '', keywords: '' }]);
  expect('the form is filled in and the title set', changed(filled), JSON.stringify(filled));
  await settled(win, 3);

  console.log('signing');
  await press(win, 's');
  await until('the Signatures panel', () => js(win, `document.getElementById('sigpanel').classList.contains('open')`));
  await js(win, `document.querySelector('.sigadd').click()`);
  await until('the card', async () => (await cardTitle(win)) === 'New signature');
  await js(win, `(() => { const f = document.querySelector('.sigcard input.fld'); f.value = 'Ada Lovelace'; f.dispatchEvent(new Event('input')); })()`);
  await cardButton(win, 'Use');
  await until('the signature ready', async () => (await js(win, `document.querySelectorAll('.sigrow').length`)) === 1);
  const box = await js(win, `(() => { const r = document.querySelector('.page').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 }; })()`);
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1 });
  expect('a typed signature is placed on the page', await until('the signature', async () => (await js(win, `document.querySelectorAll('.stampEditor canvas').length`)) === 1));

  console.log('saving');
  await js(win, `document.getElementById('savebtn').click()`);
  await until('the question', async () => (await cardTitle(win)) === 'Replace the original?');
  await cardButton(win, 'Replace');
  // Windows PowerShell does the replacing, and its first start on a hosted runner has taken over 20 s.
  expect('Save writes the file', await until('the save', async () => (await js(win, `document.getElementById('savebtn').hidden`)), 90000));
  let held = await facts(python, file);
  expect('the saved file holds every mark, the note, the signature, the filled form and the title', ['Highlight', 'Underline', 'Ink', 'FreeText', 'Stamp'].every((k) => held.annots.includes(k)) && held.text.includes('A note')
    && held.fields.name === 'Ada' && held.fields.agree !== 'Off' && held.title === 'Checked offline', JSON.stringify(held));
  await settled(win, 3);

  console.log('pages');
  const realOpen = dialog.showOpenDialog;
  const realSave = dialog.showSaveDialog;
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [extra, picture] });
  const sources = await js(win, `workspaceApi.chooseSources(() => {})`);
  expect('a PDF and a picture are offered for inserting', sources.map((s) => s.kind).join() === 'pdf,image', JSON.stringify(sources));
  const steps = [
    ['turning a page', [{ op: 'pages.rotate', pages: [2], by: 90 }], 3],
    ['moving a page', [{ op: 'pages.move', pages: [3], before: 1 }], 3],
    ['a blank page', [{ op: 'pages.blank', before: 1 }], 4],
    ['inserting a PDF and a picture', [{ op: 'pages.insert', before: 5, sources: sources.map((s) => s.id) }], 6],
    ['deleting a page', [{ op: 'pages.delete', pages: [1] }], 5],
  ];
  for (const [what, ops, pages] of steps) {
    const result = await apply(win, token, ops);
    expect(`${what} gives ${pages} pages`, changed(result) && (await settled(win, pages)), JSON.stringify(result));
  }
  const undone = await js(win, `workspaceApi.undo(${JSON.stringify(token)})`);
  expect('Undo brings the deleted page back', changed(undone) && (await settled(win, 6)));
  const redone = await js(win, `workspaceApi.redo(${JSON.stringify(token)})`);
  expect('Redo deletes it again', changed(redone) && (await settled(win, 5)));
  const extracted = path.join(dir, 'Extracted.pdf');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: extracted });
  const out = await js(win, `workspaceApi.extract(${JSON.stringify(token)}, [1])`);
  expect('Extract writes a page to a file of its own', out?.done && (await facts(python, extracted)).pages.length === 1, JSON.stringify(out));
  const split = await js(win, `workspaceApi.split(${JSON.stringify(token)}, { mode: 'every', n: 3 }, 5)`);
  expect('Split writes two files next to the document', split?.done && fs.readdirSync(dir).filter((n) => /^Offline \(\d/.test(n)).length === 2, JSON.stringify([split, fs.readdirSync(dir)]));

  console.log('flattening and removing hidden information');
  const flat = await apply(win, token, [{ op: 'annot.flatten' }]);
  expect('Flatten makes the marks part of the pages', changed(flat) && (await settled(win, 5)), JSON.stringify(flat));
  const clean = await apply(win, token, [{ op: 'sanitise', information: true, attachments: true, scripts: true, thumbnails: true, comments: false, hidden_text: false }]);
  expect('Remove hidden information runs', changed(clean) && (await settled(win, 5)), JSON.stringify(clean));
  const saved = await js(win, `workspaceApi.save(${JSON.stringify(token)})`);
  held = await facts(python, file);
  expect('after saving, the file has its five pages in order with the second turned, no marks, no attachment, no script and no title', changed(saved)
    && JSON.stringify(held.pages) === JSON.stringify([[0, 'Offline page 3'], [0, 'Offline page 1'], [90, 'Offline page 2'], [0, 'Inserted page'], [0, '']])
    && held.annots.every((k) => k === 'Widget' || k === 'Link') && !held.text.includes('A note') && held.attachments === 0 && !held.script && !held.title, JSON.stringify(held));
  const copy = path.join(dir, 'Offline copy.pdf');
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: copy });
  const copied = await js(win, `workspaceApi.saveAs(${JSON.stringify(token)}, false)`);
  expect('Save a copy writes another file', changed(copied) && (await facts(python, copy)).pages.length === 5, JSON.stringify(copied));
  dialog.showOpenDialog = realOpen;
  dialog.showSaveDialog = realSave;

  console.log('convert');
  const targets = await js(win, `workspaceApi.convertTargets(${JSON.stringify(token)})`);
  expect('the formats card is offered the wheel\'s targets, text among them', targets.some((t) => t.id === 'txt'), targets.map((t) => t.id).join());
  await js(win, `workspaceApi.convert(${JSON.stringify(token)}, 'txt')`);
  const [made] = await converted[0];
  expect('converting to text gives the document\'s text', /Inserted page/.test(fs.readFileSync(made, 'utf8')), made);

  console.log('repairing a damaged file');
  const cut = path.join(dir, 'Cut.pdf');
  fs.writeFileSync(cut, fs.readFileSync(copy).subarray(0, fs.statSync(copy).size - 200));
  await workspace.open([cut]);
  expect('a PDF with its end cut off is offered a repair', await until('the offer', () => js(win, `!!document.querySelector('#failure button')`), 30000));
  await js(win, `document.querySelector('#failure button').click()`);
  expect('Repair shows its five pages', await settled(win, 5) && (await js(win, `[...document.querySelectorAll('.docnote')].map((n) => n.textContent).join()`)) === 'Pomelo repaired this PDF. Save it to keep the repaired version.');
  await js(win, `document.getElementById('savebtn').click()`);
  await until('the question', async () => (await cardTitle(win)) === 'Replace the original?');
  await cardButton(win, 'Replace');
  expect('the repaired file is saved over the cut one', await until('the save', () => js(win, `document.getElementById('savebtn').hidden`), 90000) && (await facts(python, cut)).pages.length === 5);

  const closed = new Promise((resolve) => win.once('closed', resolve));
  win.close();
  await closed;
  await sleep(500);

  console.log('what left the PC');
  const web = requests.filter((r) => WEB.test(r.url));
  expect('no session, page or worker asked for anything on the web', web.length === 0, JSON.stringify(web.slice(0, 5)));
  const logged = fs.existsSync(networkLog) ? fs.readFileSync(networkLog, 'utf8').trim() : '';
  expect('no Python helper tried to reach the network', logged === '', logged);
  // pdf.js also warns when a font the file names is not installed on this PC ("Cannot load system font"): that is a lookup on the PC.
  const assetErrors = consoleLines.filter((m) => /unable to load|failed to (load|fetch)|fetch failed|bcmap|standard font data|\.wasm|\.icc|network/i.test(m));
  expect('the page logged no error about loading fonts, cMaps, wasm or colour profiles', assetErrors.length === 0, assetErrors.join(' | '));
  expect('nothing failed in the corner of the screen', !notices.some((n) => /can't/i.test(n?.title ?? '')), JSON.stringify(notices));
}

app.whenReady().then(main).then(() => finish(), (e) => { expect('the run finished', false, e.stack); finish(1); });
