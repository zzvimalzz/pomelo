// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for PDFs, with the real PDF engine: big JPEG pictures get smaller at the same size in pixels, every other picture and
// everything a viewer shows stays as it was, a protected, signed or PDF/A file is refused with a reason and leaves nothing, and a result
// under the minimum saving is deleted. The PDFs are made by test/support/compress-pdf.py.
// Needs the PDF engine (skipped without it).   node test/integration/conversion/compress-pdf.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const convert = require('../../../src/features/conversion');
const { encryptedPdf } = require('../../support/encrypted-pdf');
const { makeForm, sign } = require('../../support/signed-pdf');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const HELPER = path.join(__dirname, '..', '..', 'support', 'compress-pdf.py');
const SCRIPT = path.join(__dirname, '..', '..', '..', 'python', 'compress_pdf.py');
const bytes = (file) => fs.readFileSync(file);
const size = (file) => fs.statSync(file).size;
const kilobytes = (file) => `${(size(file) / 1024).toFixed(0)} KB`;
const reasonOf = (promise) => promise.then(() => null, (e) => e.message);

(async () => {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('  PDF engine not installed: skipped'); finish(); return; }
  const dir = tmp.dir('compress-pdf');
  const f = (name) => path.join(dir, name);
  const python = (script, ...args) => execFileSync(engines.pdf, ['-W', 'ignore', script, ...args], { encoding: 'utf8', windowsHide: true, timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  const make = (name) => { python(HELPER, 'make', name, f(`${name}.pdf`)); return f(`${name}.pdf`); };
  const facts = (file) => JSON.parse(python(HELPER, 'facts', file));
  const drift = (a, b) => Number(python(HELPER, 'drift', a, b));
  // The script itself, which keeps a result that saves nothing, so a PDF that gains only a little can still be looked at.
  const direct = (file) => { const out = f(path.basename(file, '.pdf') + '-out.pdf'); python(SCRIPT, file, out); return out; };
  const squeeze = (file, options) => convert.convertFile(file, 'compress', options);
  const shrunk = async (file, options) => {
    const [out] = await squeeze(file, options);
    if (!out) throw new Error(`${path.basename(file)} came back already small`);
    return out;
  };
  const refused = async (file, reason, options) => {
    const before = fs.readdirSync(dir).length;
    const said = await reasonOf(squeeze(file, options));
    expect(`${path.basename(file)} is refused: "${reason}"`, said === reason, said);
    expect(`${path.basename(file)}: no file is left behind`, fs.readdirSync(dir).length === before);
  };

  console.log('JPEG pictures get smaller and keep their size in pixels');
  const photos = make('photos');
  const first = facts(photos);
  const progress = [];
  const out = await shrunk(photos, { onProgress: (p) => progress.push(p) });
  const then = facts(out);
  expect(`the PDF is smaller (${kilobytes(photos)} to ${kilobytes(out)}) and named "photos (compressed).pdf"`, size(out) < size(photos) && path.basename(out) === 'photos (compressed).pdf', path.basename(out));
  expect('it has the same pictures at the same size in pixels, all still JPEG', then.pictures.length === first.pictures.length && first.pictures.every((p) => then.pictures.some((q) => q.width === p.width && q.height === p.height && q.filter === '/DCTDecode')));
  const kept = then.pictures.filter((p) => first.pictures.some((q) => q.sha === p.sha)).length;
  expect('a colour and a grey picture were saved again, and the tiny one and the one already at a low quality were left as they were', kept === 2 && then.pictures.length - kept === 2, `${kept} unchanged`);
  const worst = drift(photos, out);
  expect(`the page looks the same: it differs by ${worst.toFixed(2)} of 255 on average`, worst < 2);
  expect('progress is reported', progress.length > 0 && progress.every((p) => p >= 0 && p < 1));

  console.log('other pictures are left alone');
  const flate = make('flate');
  const flateOut = direct(flate);
  expect('a Flate picture and a stencil mask have the same stored bytes afterwards', facts(flate).pictures.every((p) => facts(flateOut).pictures.some((q) => q.sha === p.sha && q.filter === p.filter)));
  const odd = make('odd');
  const oddOut = direct(odd);
  const oddThen = facts(oddOut).pictures;
  expect('a CMYK, a Lab, an indexed and a stencil picture, on the page and inside a form, have the same stored bytes afterwards', facts(odd).pictures.length === 8 && facts(odd).pictures.every((p) => oddThen.some((q) => q.sha === p.sha && q.filter === p.filter)));
  expect('and a PDF like that, which only gets tidier, comes back as already small', (await squeeze(odd)).length === 0 && !fs.existsSync(f('odd (compressed).pdf')));

  console.log('fonts, forms and everything else a viewer shows');
  const text = make('text');
  const textOut = await shrunk(text);
  const [fontBefore, fontAfter] = [facts(text).fonts[0], facts(textOut).fonts[0]];
  expect(`a font is cut down to the letters used (${(fontBefore.bytes / 1024).toFixed(0)} KB to ${(fontAfter.bytes / 1024).toFixed(0)} KB)`, fontAfter.bytes < fontBefore.bytes / 10 && /^[A-Z]{6}\+/.test(fontAfter.name), fontAfter.name);
  const form = make('form');
  const formOut = direct(form);
  const [formBefore, formAfter] = [facts(form), facts(formOut)];
  expect('in a PDF with form fields the font is kept whole, so that new text can be typed in', formAfter.fonts[0].bytes === formBefore.fonts[0].bytes && formAfter.fields.name === 'Ada', JSON.stringify(formAfter.fonts));
  const keep = make('keep');
  const keepOut = await shrunk(keep);
  const [keepBefore, keepAfter] = [facts(keep), facts(keepOut)];
  expect('the form field, the attachment, the link, the outline and the XMP metadata are still there', JSON.stringify([keepAfter.fields, keepAfter.attachments, keepAfter.links, keepAfter.outline, keepAfter.xmp]) === JSON.stringify([keepBefore.fields, keepBefore.attachments, keepBefore.links, keepBefore.outline, keepBefore.xmp]) && keepAfter.xmp);
  expect('a picture with a soft mask keeps it', keepAfter.pictures.filter((p) => p.mask).length === 1 && keepAfter.pictures.length === keepBefore.pictures.length);
  expect('and the pages look the same', drift(keep, keepOut) < 2);

  console.log('what cannot be compressed safely is refused, and no file is left');
  const locked = encryptedPdf('Sw0rdfish');
  fs.writeFileSync(f('locked.pdf'), locked);
  const PROTECTED = 'This PDF is protected. Pomelo does not compress protected PDFs';
  await refused(f('locked.pdf'), PROTECTED);
  await refused(f('locked.pdf'), PROTECTED, { password: Buffer.from('Sw0rdfish') });
  await refused(make('owner'), PROTECTED);
  fs.writeFileSync(f('signed.pdf'), sign(makeForm(engines.pdf, f('form-base.pdf'))));
  await refused(f('signed.pdf'), 'This PDF is signed, and compressing it would break the signature');
  await refused(make('pdfa'), 'This PDF is an archive copy (PDF/A), which compressing would change');
  fs.writeFileSync(f('picture.pdf'), execFileSync(engines.pdf, ['-W', 'ignore', '-c', 'import pymupdf, sys; sys.stdout.buffer.write(pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), False).tobytes("png"))'], { windowsHide: true }));
  await refused(f('picture.pdf'), 'This file is not really a PDF');
  fs.writeFileSync(f('broken.pdf'), 'this is not a pdf at all');
  await refused(f('broken.pdf'), 'This file is damaged or is not a PDF');

  console.log('the minimum saving, names, the original, and cancel');
  const again = await squeeze(out);
  expect('a PDF already compressed this way comes back as [] and nothing is written', again.length === 0 && !fs.existsSync(f('photos (compressed) (compressed).pdf')));
  expect('a taken name becomes "name (compressed) (1).pdf"', path.basename(await shrunk(photos)) === 'photos (compressed) (1).pdf');
  const original = bytes(photos);
  expect('the original is byte for byte unchanged after success and after a refusal', bytes(photos).equals(original) && bytes(f('locked.pdf')).equals(locked));
  const heavy = make('heavy');
  const heavyBytes = bytes(heavy);
  const controller = new AbortController();
  const running = squeeze(heavy, { signal: controller.signal });
  setTimeout(() => controller.abort(), 900);
  const said = await reasonOf(running);
  expect('cancelling a large PDF stops it', said === 'Cancelled', said);
  await new Promise((resolve) => setTimeout(resolve, 5000));
  expect('and the helper stops, leaves no output, and the original is unchanged', !fs.readdirSync(dir).some((n) => n.startsWith('heavy (compressed)')) && bytes(heavy).equals(heavyBytes));

  console.log('which engines offer it');
  expect('pdf needs the PDF engine', convert.plansFor('pdf', 'compress', { pdf: 'x' }).length === 1 && convert.plansFor('pdf', 'compress', { pdf: null }).length === 0);

  finish();
})().catch((e) => { console.error(e); finish(2); });
