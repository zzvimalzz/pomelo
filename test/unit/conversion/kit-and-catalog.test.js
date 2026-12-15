// SPDX-License-Identifier: AGPL-3.0-or-later
// The small shared pieces of the conversion feature that the slow engine suites only reach indirectly: progress scaling, the time
// limit for the Python helpers and their progress lines, the "no output" check, the context that carries the cancel signal, and
// the reasons shown when the wheel has nothing to offer.
const fs = require('fs');
const path = require('path');
const { scaled } = require('../../../src/features/conversion/engine-kit/progress');
const { timeoutFor, progressReader } = require('../../../src/features/conversion/engine-kit/python');
const { assertProduced, uniquePath, removeOutputs, releaseOutputs } = require('../../../src/features/conversion/engine-kit/outputs');
const { withContext, currentContext, killOnCancel } = require('../../../src/features/conversion/engine-kit/context');
const { explainNoTargets, explainNoTools } = require('../../../src/features/conversion/catalog/explain');
const { levelOf, pick } = require('../../../src/features/conversion/catalog/compress-levels');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

console.log('progress');
{
  const seen = [];
  scaled((f) => seen.push(f), 0.5, 0.25)(0.4);
  expect('scaled maps a step onto its share of the whole job', Math.abs(seen[0] - 0.6) < 1e-9, String(seen));
  expect('and gives nothing when nobody is listening', scaled(undefined, 0, 1) === undefined);
  const lines = [];
  const read = progressReader((f) => lines.push(f));
  ['POMELO_PROGRESS 0.4', 'chatter', 'POMELO_PROGRESS 1.5'].forEach(read);
  expect('the helper scripts\' POMELO_PROGRESS lines are read and capped below 1', lines.join() === '0.4,0.99', lines.join());
  expect('no listener, no reader', progressReader(undefined) === undefined);
}

console.log('time limit for a helper');
{
  const dir = tmp.dir('kit');
  const file = (name, bytes) => { const f = path.join(dir, name); fs.writeFileSync(f, Buffer.alloc(bytes)); return f; };
  expect('a small PDF gets ten minutes plus two for its first ten pages', timeoutFor(file('small.pdf', 1000)) === 600000 + 120000);
  expect('two more minutes for every further ten pages (about 60 kB each)', timeoutFor(file('big.pdf', 60000 * 25)) === 600000 + 3 * 120000);
  expect('a file that is not there still gets a limit', timeoutFor(path.join(dir, 'nope.pdf')) === 600000 + 120000);
  expect('and it never exceeds four hours', timeoutFor(file('huge.pdf', 60000 * 2000)) === 4 * 3600 * 1000);
}

console.log('outputs and the conversion context');
{
  const dir = tmp.dir('kit');
  let e;
  try { assertProduced(path.join(dir, 'missing.docx'), 'PDF engine'); } catch (x) { e = x; }
  expect('assertProduced names the engine that wrote nothing', e?.message === 'PDF engine produced no output', e?.message);
  fs.writeFileSync(path.join(dir, 'there.docx'), 'x');
  expect('and is quiet when the file exists', (assertProduced(path.join(dir, 'there.docx'), 'PDF engine'), true));

  fs.writeFileSync(path.join(dir, 'a.pdf'), 'x');
  const ctx = { signal: undefined, outputs: [] };
  const chosen = withContext(ctx, () => [uniquePath(dir, 'a', 'pdf'), uniquePath(dir, 'b', 'pdf'), currentContext() === ctx]);
  expect('uniquePath never overwrites and notes each path in the conversion\'s context', chosen[0] === path.join(dir, 'a (1).pdf') && chosen[1] === path.join(dir, 'b.pdf') && chosen[2] && ctx.outputs.length === 2, ctx.outputs.join(' | '));
  expect('outside a conversion there is no context', currentContext() === undefined);

  const first = { outputs: [] };
  const second = { outputs: [] };
  const a = withContext(first, () => uniquePath(dir, 'sample', 'mp3'));
  const b = withContext(second, () => uniquePath(dir, 'Sample', 'mp3'));
  expect('two conversions running together never get the same name, whatever the case', a === path.join(dir, 'sample.mp3') && b === path.join(dir, 'Sample (1).mp3'), `${a} | ${b}`);
  fs.writeFileSync(b, 'second');
  removeOutputs(first.outputs);
  expect('cleaning up one conversion leaves the other one\'s file alone', fs.existsSync(b) && !fs.existsSync(a));
  expect('a name a failed conversion gave back can be chosen again', withContext({ outputs: [] }, () => uniquePath(dir, 'sample', 'mp3')) === a);
  releaseOutputs([a]);
  releaseOutputs(second.outputs);
  expect('once let go, a name is free again, and the other conversion\'s file still counts', uniquePath(dir, 'sample', 'mp3') === a && withContext({ outputs: [] }, () => [uniquePath(dir, 'sample', 'mp3'), uniquePath(dir, 'sample', 'mp3')])[1] === path.join(dir, 'sample (2).mp3'));
  expect('killOnCancel outside a conversion listens to nothing', typeof killOnCancel({ pid: 0 }) === 'function');
}

console.log('why the wheel has nothing to offer');
{
  expect('mixed kinds', explainNoTargets(['a.docx', 'b.png']).title === 'These items are different kinds');
  expect('a shortcut', explainNoTargets(['a.lnk']).title === 'Shortcuts can\'t be converted');
  expect('a format Pomelo does not know', explainNoTargets(['a.xyz']).title === 'Can\'t convert .xyz files');
  expect('a file with no extension', explainNoTargets(['README']).title === 'Can\'t convert these files');
  expect('a format it knows but has no engine for', explainNoTargets(['a.docx']).title === 'No converter available for .docx files');
}

console.log('why Shift has no tools');
{
  const engine = () => true;
  const said = (files, canConvert = engine) => { const { title, detail } = explainNoTools(files, canConvert); return `${title} | ${detail}`; };
  expect('different kinds', said(['a.docx', 'b.png']) === "Can't compress these files | Pomelo can't compress this file type yet.");
  expect('PDFs and no PDF engine', said(['a.pdf'], () => false) === 'Compressing PDFs needs the PDF engine | Open Pomelo settings to add it.');
  expect('HEIC and no HEIC engine', said(['a.heic'], () => false) === 'Compressing .heic files needs the HEIC engine | Open Pomelo settings to add it.');
  expect('BMP', said(['a.bmp']) === "Can't compress .bmp files | Convert it to PNG to make it smaller.");
  expect('WAV and AIFF, each by its own name', said(['a.wav']) === "Can't compress .wav files | Convert it to FLAC to make it smaller." && said(['a.aiff']) === "Can't compress .aiff files | Convert it to FLAC to make it smaller.");
  expect('anything else', said(['a.xyz']) === "Can't compress .xyz files | Pomelo can't compress this file type yet." && said(['a.docx']) === "Can't compress .docx files | Pomelo can't compress this file type yet.");
  expect('a PNG with no oxipng and a file with no extension take the last row', said(['a.png'], () => false) === "Can't compress .png files | Pomelo can't compress this file type yet." && said(['README']).startsWith("Can't compress these files"));
}

{
  console.log('Compress levels');
  const methods = ['jpg', 'webp', 'avif', 'pdfQuality', 'pdfDpi', 'gifColours'];
  const row = (method) => [1, 2, 3, 4, 5].map((level) => pick(method, level));
  expect('every method has a value for each of the five levels, and a higher level never keeps less', methods.every((m) => row(m).length === 5 && row(m).every((v, i) => i === 0 || v >= row(m)[i - 1] || (m === 'pdfDpi' && v === 0))), methods.map((m) => row(m).join()).join(' | '));
  expect('the level a job asks for is clamped to the balanced one when it is not 1 to 5', [undefined, 0, 6, 2.5, '3', null, NaN].every((bad) => levelOf(bad) === 3) && [1, 2, 3, 4, 5].every((n) => levelOf(n) === n));
}

finish();
