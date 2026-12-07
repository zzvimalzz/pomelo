// SPDX-License-Identifier: AGPL-3.0-or-later
// Large PDFs through the main-process half of the workspace and the editing helper: files of about 100 MB, 500 MB and 1 GB with big
// pictures or with many pages, and a locked and a signed copy of a 500 MB one. For each it prints how long and how much memory each
// step took and fails when one is over its budget. Takes a good while and needs 8 GB free in the temp folder (skipped without it).
// Needs the PDF engine (skipped without it).   node test/integration/pdf-workspace/large.test.js [L100-img L500-txt L500-img-locked ...]
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const conversion = require('../../../src/features/conversion');
const { createDocuments } = require('../../../src/features/pdf-workspace/documents');
const { dirBytes } = require('../../../src/shared/node/fs');
const { runCapture } = require('../../../src/shared/node/process');
const large = require('../../support/large-pdf');
const { expect, within } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const { MB } = large;
const py = conversion.detectEngines().pdf;
const lacking = !py ? 'PDF engine not installed' : large.lackOfRoom();
if (lacking) { console.log(`  ${lacking}: skipped`); finish(0); return; }

// Seconds and megabytes for a file of about 100 MB, 500 MB and 1 GB: a change from the page, the same with 100 pages deleted, and the
// memory the main process may grow by. The helper's peak is 1.5 times the file or 360 MB, whichever is more; the session folder holds
// four times the file and 50 MB after three changes made in place.
const BUDGETS = {
  100: { flush: 3, turn: 2, remove: 3, save: 3, grew: 50, flushGrew: 20 },
  500: { flush: 8, turn: 5, remove: 6, save: 8, grew: 50, flushGrew: 20 },
  1000: { flush: 15, turn: 10, remove: 12, save: 15, grew: 50, flushGrew: 20 },
};
const SIZE_CLASS = { 'L100-img': 100, 'L100-txt': 100, 'L500-img': 500, 'L500-txt': 500, 'L1G-img': 1000, 'L1G-txt': 1000 };
// A locked file is decrypted and encrypted again when it is rewritten: 6 s for 100 pages of the 500 MB file, against 1 s unlocked.
const LOCKED_REMOVE = 8;
const VARIANTS = { 'L500-img-locked': 'L500-img', 'L500-img-signed': 'L500-img' };
const TOOL = path.join(__dirname, '..', '..', '..', 'tools', 'pdf-helper-memory.py');

const dir = tmp.dir('large');
const rss = () => process.memoryUsage.rss() / MB;
const sessions = () => new Set(fs.readdirSync(os.tmpdir()).filter((name) => name.endsWith('.pdfws.d')));
const strokes = (page) => ({ op: 'annot.add', type: 'ink', page, color: [255, 0, 0], thickness: 2, paths: [[100, 100, 300, 200]] });
const seconds = async (fn) => { const began = performance.now(); const result = await fn(); return [(performance.now() - began) / 1000, result]; };

// The helper deleting 100 pages in a process of its own, so that its peak memory is its own.
async function helperPeak(file, size, secrets) {
  const out = path.join(dir, 'peak-out.pdf');
  const list = path.join(dir, 'peak-ops.json');
  fs.writeFileSync(list, JSON.stringify({ version: 1, ops: [{ op: 'pages.delete', pages: Array.from({ length: 100 }, (_, i) => i + 1) }], accept: ['rewrite'] }));
  try {
    const said = await runCapture(py, ['-W', 'ignore', TOOL, file, out, list], { input: JSON.stringify(secrets) + '\n', timeout: 30 * 60 * 1000 });
    return JSON.parse(said.trim().split('\n').at(-1));
  } finally {
    fs.rmSync(out, { force: true });
    fs.rmSync(list, { force: true });
  }
}

async function scenario(label, file, secrets) {
  const size = fs.statSync(file).size;
  const budget = { ...BUDGETS[SIZE_CLASS[VARIANTS[label] ?? label]], ...(secrets.password && { remove: LOCKED_REMOVE }) };
  console.log(`${label}: ${(size / MB).toFixed(0)} MB`);

  const peak = await helperPeak(file, size, secrets);
  expect(`${label}: helper peak while deleting 100 pages: ${peak.peak_private_mb} MB (${peak.seconds} s), budget ${Math.max(1.5 * size / MB, 360).toFixed(0)}`, peak.peak_private_mb <= Math.max(1.5 * size / MB, 360));

  const documents = createDocuments({ runPdfTool: conversion.runPdfTool, checkPassword: async () => true, makePdf: async () => { throw new Error('nothing is made into a PDF here'); } });
  const known = sessions();
  const start = rss();
  let grew = 0;
  const opened = await documents.open(file);
  if (secrets.password) documents.unlock(opened.token, secrets.password);
  const change = async (ops) => {
    let result = await documents.apply(opened.token, ops);
    if (result.stop === 'signed') result = await documents.apply(opened.token, ops, result.rule);
    if (result.stop) throw new Error(`stopped: ${result.stop}`);
    grew = Math.max(grew, rss() - start);
  };

  const before = rss();
  const [flush] = await seconds(() => change(Array.from({ length: 10 }, (_, i) => strokes(i + 1))));
  within(`${label}: 10 marks written (the file is copied first)`, flush, budget.flush, 's');
  within(`${label}: main process growth by 10 marks`, rss() - before, budget.flushGrew, 'MB');
  const turns = [];
  for (const page of [1, 2]) turns.push((await seconds(() => change([{ op: 'pages.rotate', pages: [page], by: 90 }])))[0]);
  within(`${label}: turning a page`, Math.max(...turns), budget.turn, 's');

  const session = [...sessions()].find((name) => !known.has(name));
  const used = dirBytes(path.join(os.tmpdir(), session)) / MB;
  within(`${label}: session folder after three changes`, used, 4 * size / MB + 50, 'MB');

  const [remove] = await seconds(() => change([{ op: 'pages.delete', pages: Array.from({ length: 100 }, (_, i) => i + 1) }]));
  within(`${label}: delete 100 pages`, remove, budget.remove, 's');
  const [save, saved] = await seconds(() => documents.save(opened.token));
  expect(`${label}: saved`, !saved.stop, saved.stop);
  within(`${label}: save over the original`, save, budget.save, 's');
  within(`${label}: main process growth over the whole run`, grew, budget.grew, 'MB');

  await documents.close(opened.token);
  expect(`${label}: the session folder is gone after close`, !fs.existsSync(path.join(os.tmpdir(), session)));
}

(async () => {
  const wanted = process.argv.slice(2);
  const names = Object.keys(SIZE_CLASS).flatMap((name) => [name, ...Object.keys(VARIANTS).filter((v) => VARIANTS[v] === name)]).filter((name) => !wanted.length || wanted.includes(name));
  for (const [i, name] of names.entries()) {
    const base = VARIANTS[name] ?? name;
    const source = path.join(dir, `${base}.pdf`);
    if (!fs.existsSync(source)) {
      const [made] = await seconds(() => large.make(py, base, source));
      console.log(`${base} made in ${made.toFixed(0)} s`);
    }
    if (VARIANTS[name]) {
      const copy = path.join(dir, `${name}.pdf`);
      const password = crypto.randomBytes(8).toString('hex');
      if (name.endsWith('locked')) large.lock(py, source, copy, password);
      else large.sign(py, source, copy);
      await scenario(name, copy, name.endsWith('locked') ? { password } : {});
      fs.rmSync(copy, { force: true });
    } else {
      await scenario(name, source, {});
    }
    if (VARIANTS[names[i + 1]] !== base) fs.rmSync(source, { force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
  finish();
})().catch((e) => { expect('the run finished', false, e.stack); finish(1); });
