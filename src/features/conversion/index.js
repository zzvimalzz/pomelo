// SPDX-License-Identifier: AGPL-3.0-or-later
// File conversion: which formats Pomelo knows, which engines are installed, how a (from, to) pair is routed, and running it.
// The rest of the app uses only this file. Converting and anything else that decodes a file runs in the conversion process
// (worker.js); the app calls the same names through src/app/converter.js.
const fs = require('fs');
const { targetsForFiles, fileTypes, allTargets, extOf, groupOf, labelOf, extsInGroup, OFFICE, VIDEO_SOURCES, TARGET_ORDER, ALIASES } = require('./catalog/formats');
const { explainNoTargets } = require('./catalog/explain');
const { shownQualities } = require('./catalog/compress-levels');
const { detectEngines, getEngines } = require('./engines/registry');
const { plansFor, canConvert } = require('./routing/plans');
const { convertFile } = require('./routing/run-plan');
const lock = require('./engine-kit/lock');
const { uniquePath } = require('./engine-kit/outputs');
const { withContext } = require('./engine-kit/context');
const { runHelper } = require('./engine-kit/python');
const { htmlToPdf } = require('./lib/print-pdf');
const images = require('./engines/builtin/images');
const { withTempFile } = require('#shared/node/fs');

const { readImage, QUALITY } = images;

// Every extension Pomelo can read (spellings like .jpeg included), for the right-click menu. Folders are registered on their own.
const sourceExts = [...Object.keys(TARGET_ORDER).filter((e) => e !== 'folder'), ...Object.keys(ALIASES)];

const notInstalled = (what) => Object.assign(new Error(`${what} is not installed`), { code: 'NO_ENGINE' });

const targetsFor = (files) => targetsForFiles(files, canConvert);

// For the PDF window, which takes files as pages: a format's group, and whether a file of it can be made into a PDF now ('ready'), only
// once LibreOffice is installed ('soffice'), or not at all (null). `ext` may be a spelling such as jpeg.
function asPdf(ext) {
  const format = ALIASES[ext] ?? ext;
  const route = canConvert(format, 'pdf') ? 'ready' : plansFor(format, 'pdf', { ...getEngines(), soffice: 'soffice' }).length ? 'soffice' : null;
  return { group: groupOf(format), route };
}
const pdfSourceExts = () => sourceExts.filter((ext) => asPdf(ext).route);

// Protected files: why a file cannot be read as it is ('needed' | 'unsupported' | 'engine', or null), and whether a password opens it.
const probeLocked = (file) => lock.probe(file, extOf(file), getEngines());
const checkPassword = (file, password) => lock.verify(file, extOf(file), password, getEngines());

// Runs python/<script> (pdf_edit.py, pdf_info.py, pdf_margin.py) with the PDF engine for the PDF window, outside a conversion, and resolves with what it printed.
// `secrets` (a password) is written to its standard input as one line of JSON, never put in an argument or the environment. `signal` kills it
// and rejects with CancelledError.
function runPdfTool(script, args, { src, onProgress, signal, secrets } = {}) {
  const python = getEngines().pdf;
  if (!python) return Promise.reject(notInstalled('The PDF engine'));
  return withContext({ signal, outputs: [] }, () => runHelper(python, script, args, { src, onProgress, input: JSON.stringify(secrets || {}) + '\n' }));
}

// images.writeImage for every format sharp writes, and the HEIC helper for HEIC, which takes a PNG file. Throws code NO_ENGINE when the
// helper is not installed.
async function writeImage(rgba, out, to, options) {
  if (to !== 'heic') return images.writeImage(rgba, out, to, options);
  const python = getEngines().heic;
  if (!python) throw notInstalled('The HEIC engine');
  await withTempFile('png', async (png) => {
    await images.writeImage(rgba, png, 'png', { ...options, metadataFrom: undefined });
    await runHelper(python, 'image_to_heic.py', [png, out], { timeout: 300000 });
  });
}

const printedJson = (printed) => JSON.parse(printed.slice(printed.indexOf('{'), printed.lastIndexOf('}') + 1));

// The text and the codes in a JPG, for the image editor: { lines, codes }, as python/read_picture.py describes them. Throws code NO_ENGINE
// when the OCR engine is not installed.
async function readPicture(jpg) {
  const python = getEngines().ocr;
  if (!python) throw notInstalled('The OCR engine');
  const printed = await runHelper(python, 'read_picture.py', [], { timeout: 300000, input: jpg });
  return printedJson(printed);
}

function hiddenCodes(rgba, { width, height, low, timeout, signal }) {
  const python = getEngines().ocr;
  if (!python) return Promise.reject(Object.assign(new Error('The OCR engine is not installed'), { code: 'NO_ENGINE' }));
  return withContext({ signal, outputs: [] }, async () => printedJson(await runHelper(python, 'hidden_codes.py', [width, height, low].map(String), { timeout, input: rgba })).codes);
}

// Which part of a JPG is its subject, for the image editor: { width, height, data }, where data is the mask python/cut_out.py writes, or null when
// there is no clear subject. `signal` stops it and rejects with CancelledError. Throws code NO_ENGINE when background removal is not
// installed.
function findSubject(jpg, { signal } = {}) {
  const { cutout, ocr } = getEngines();
  if (!cutout) return Promise.reject(notInstalled('Background removal'));
  return withContext({ signal, outputs: [] }, () => withTempFile('bin', async (out) => {
    const found = printedJson(await runHelper(ocr, 'cut_out.py', [cutout, out], { timeout: 300000, input: jpg }));
    return found.width ? { ...found, data: await fs.promises.readFile(out) } : null;
  }));
}

// How many pages a PDF has, which pdf-lib can tell without the PDF engine. For the PDF window's list of files to insert.
async function countPages(file) {
  const { PDFDocument } = require('pdf-lib');
  return (await PDFDocument.load(await fs.promises.readFile(file), { ignoreEncryption: true, updateMetadata: false })).getPageCount();
}

const COVER_LIMIT = 100 * 1024 * 1024;

async function coverOf(file, longest) {
  if ((await fs.promises.stat(file)).size > COVER_LIMIT) throw new Error('too large for a cover');
  return require('./lib/pdfjs').drawCover(file, longest);
}

const workerFile = require.resolve('./worker');

// What the jobs feature needs to time and queue a conversion (it does not import this feature): the format of a file, and the groups of
// extensions that start slowly (LibreOffice), are pictures or are videos.
const timingFormats = { extOf, kinds: { office: new Set(Object.values(OFFICE).flat()), picture: new Set(extsInGroup('image')), video: new Set(VIDEO_SOURCES) } };

module.exports = { workerFile, htmlToPdf, countPages, coverOf, uniquePath, runPdfTool, readPicture, hiddenCodes, findSubject, readImage, writeImage, QUALITY, detectEngines, getEngines, targetsFor, fileTypes, allTargets, canConvert, asPdf, pdfSourceExts, convertFile, probeLocked, checkPassword, plansFor, explainNoTargets, extOf, groupOf, labelOf, timingFormats, sourceExts, shownQualities };
