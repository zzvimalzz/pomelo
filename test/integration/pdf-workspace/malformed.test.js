// SPDX-License-Identifier: AGPL-3.0-or-later
// Damaged PDFs through the PDF window's main process, through pdf.js as the window's page opens them, and through the editing helpers:
// a PDF drawn here is broken in ten ways, and each is shown or refused with a readable sentence, never hangs and never brings the
// process down. Needs the PDF engine (skipped without it).   node test/integration/pdf-workspace/malformed.test.js
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const conversion = require('../../../src/features/conversion');
const { createDocuments } = require('../../../src/features/pdf-workspace/documents');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const py = conversion.detectEngines().pdf;
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const dir = tmp.dir('malformed');
const LIMIT = 30000;

const good = path.join(dir, 'good.pdf');
const drawn = childProcess.spawnSync(py, ['-W', 'ignore', '-c', String.raw`import sys, pymupdf
d = pymupdf.open()
for n in range(3):
    d.new_page().insert_text((72, 100), "Page %d of the damaged file" % (n + 1), fontsize=20)
d.save(sys.argv[1], deflate=True, garbage=0, use_objstms=0)`, good], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
if (drawn.status !== 0) throw new Error(drawn.stderr);
const original = fs.readFileSync(good, 'latin1');

// Replaces the first match with text no longer than it, padded with spaces, so every offset in the file's table stays right.
function swap(text, pattern, put) {
  const m = text.match(pattern);
  if (!m || put.length > m[0].length) throw new Error(`cannot put ${put} in place of ${pattern}`);
  return text.slice(0, m.index) + put.padEnd(m[0].length, ' ') + text.slice(m.index + m[0].length);
}

const pagesObject = original.match(/(\d+) 0 obj\s*<<[^>]*\/Type\s*\/Pages/)[1];
const secondPage = original.match(/\/Kids\s*\[\s*\d+ 0 R\s*(\d+) 0 R/)[1];
const tableAt = original.match(/startxref\s+(\d+)/)[1];
const DAMAGE = {
  'an empty file': () => '',
  'the second half cut off': (s) => s.slice(0, s.length >> 1),
  'no PDF header': (s) => swap(s, /%PDF-/, '%XYZ-'),
  'startxref pointing nowhere': (s) => swap(s, /startxref\s+\d+/, 'startxref\n9'),
  'no catalogue in the trailer': (s) => swap(s, /\/Root/, '/Xoot'),
  'a page tree that holds itself': (s) => swap(s, /\/Kids\s*\[[^\]]*\]/, `/Kids[${pagesObject} 0 R ${pagesObject} 0 R]`),
  'a table that names itself as the one before': (s) => swap(s, /\/ID\s*\[[^\]]*\]/, `/Prev ${tableAt}`),
  'a compressed page with garbage in it': (s) => { const at = s.indexOf('stream', s.indexOf('/FlateDecode')) + 12; return s.slice(0, at) + 'x'.repeat(16) + s.slice(at + 16); },
  'a page object that is gone': (s) => swap(s, new RegExp(`\\n${secondPage} 0 obj`), `\n${secondPage} 0 xxx`),
  'an encryption entry that leads nowhere': (s) => swap(s, /\/ID\s*\[[^\]]*\]/, '/Encrypt 999 0 R'),
};

// A sentence for the corner notice: one line, short, and no error code, stack, or path of the session folder.
const readable = (message) => typeof message === 'string' && message.length > 0 && message.length <= 200 && !/[\r\n\\/]|code=\d|Traceback|Error\b/.test(message);

const unheard = [];
process.on('unhandledRejection', (e) => unheard.push(String(e?.message ?? e)));
const sessions = () => fs.readdirSync(os.tmpdir()).filter((name) => name.endsWith('.pdfws.d'));
const timed = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('hung'), LIMIT).unref())]);

// What the window's page makes of a document: pdf.js fed by pdfws:read with the window's options, page 1 loaded before anything is
// shown, and every page drawn. Ends { pages, drawn } when it is shown, or { refused } with the error the page turns into its failure.
let pdfjs;
async function page(documents, token, size) {
  pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs');
  const range = new pdfjs.PDFDataRangeTransport(size, null);
  range.requestDataRange = async (begin, end) => range.onDataRange(begin, new Uint8Array(await documents.read(token, begin, end)));
  const root = path.dirname(require.resolve('pdfjs-dist/package.json')).replace(/\\/g, '/');
  const task = pdfjs.getDocument({
    range, rangeChunkSize: 65536, disableAutoFetch: true, disableStream: true, disableRange: false, enableScripting: false, isEvalSupported: false,
    verbosity: 0, cMapUrl: `${root}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}/standard_fonts/`,
  });
  let asked = false;
  task.onPassword = () => { asked = true; task.destroy(); };
  try {
    const pdf = await task.promise;
    await pdf.getPage(1);
    let drawn = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n).catch(() => null);
      if (!p) continue;
      const viewport = p.getViewport({ scale: 1 });
      const { canvas, context } = pdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      if (await p.render({ canvasContext: context, viewport, canvas }).promise.then(() => true, () => false)) drawn++;
    }
    return { pages: pdf.numPages, drawn };
  } catch (e) {
    return { refused: asked ? 'password' : e.name };
  } finally {
    await task.destroy();
  }
}

const shown = (seen) => seen.pages > 0 && seen.drawn > 0;
const failsCleanly = (seen) => seen !== 'hung' && (shown(seen) || (seen.refused && seen.refused !== 'password' && seen.refused !== 'PasswordException'));

(async () => {
  const before = new Set(sessions());
  const documents = createDocuments({ runPdfTool: conversion.runPdfTool, checkPassword: async () => false, makePdf: async () => { throw new Error('nothing is made into a PDF here'); } });
  for (const [label, damage] of Object.entries(DAMAGE)) {
    const file = path.join(dir, `${label}.pdf`);
    fs.writeFileSync(file, damage(original), 'latin1');
    const opened = await timed(documents.open(file).catch((e) => ({ error: e.message })));
    expect(`${label}: the main process opens it and serves its bytes`, !!opened.token, JSON.stringify(opened));
    if (!opened.token) continue;

    const seen = await timed(page(documents, opened.token, opened.size));
    expect(`${label}: the page shows it, or says it is damaged without asking for a password`, failsCleanly(seen), JSON.stringify(seen));

    if (seen.refused) {
      const mended = await timed(documents.apply(opened.token, [{ op: 'repair' }]).then((r) => r.stop ?? 'ok', (e) => e.message));
      expect(`${label}: the page cannot show it, so the repair is made, or refused in a sentence`, mended === 'ok' || readable(mended), JSON.stringify(mended));
      if (mended === 'ok') {
        const again = await timed(page(documents, opened.token, documents.list().find((d) => d.token === opened.token).size));
        expect(`${label}: and the page shows the repaired file`, again !== 'hung' && shown(again), JSON.stringify(again));
      }
    }

    const facts = await timed(documents.facts(opened.token).then(() => 'ok', (e) => e.message));
    expect(`${label}: the details helper answers or says why in a sentence`, facts === 'ok' || readable(facts), JSON.stringify(facts));

    const changed = await timed(documents.apply(opened.token, [{ op: 'pages.rotate', pages: [1], by: 90 }]).then((r) => r.stop ?? 'ok', (e) => e.message));
    expect(`${label}: turning a page works or says why in a sentence`, changed === 'ok' || readable(changed), JSON.stringify(changed));
    if (changed === 'ok') {
      const after = await timed(page(documents, opened.token, documents.list().find((d) => d.token === opened.token).size));
      expect(`${label}: and the page shows the changed file`, after !== 'hung' && shown(after), JSON.stringify(after));
    }
    await timed(documents.close(opened.token));
  }
  expect('no promise was left rejected with nobody to hear it', !unheard.length, JSON.stringify(unheard));
  const left = sessions().filter((name) => !before.has(name));
  expect('no session folder is left once the documents are closed', !left.length, left.join());
  finish();
})();
