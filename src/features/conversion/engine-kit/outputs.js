// SPDX-License-Identifier: AGPL-3.0-or-later
// Choosing and cleaning up the files a conversion writes.
const fs = require('fs');
const path = require('path');
const { keyOf } = require('#shared/node/fs');
const { currentContext } = require('./context');

// Names chosen by conversions that are still running. Two conversions that start together find neither file on disk yet, so
// without this they pick the same name and the second overwrites the first. Lower case, because Windows paths ignore case.
const reserved = new Set();

// dir/base.ext, or dir/base (1).ext if that exists or another conversion has chosen it. Never overwrites. Inside a conversion
// the path is noted in its context and held until the conversion lets it go (releaseOutputs).
function uniquePath(dir, base, ext) {
  const dot = ext ? '.' + ext : '';
  const taken = (p) => fs.existsSync(p) || reserved.has(keyOf(p));
  let candidate = path.join(dir, base + dot);
  for (let n = 1; taken(candidate); n++) candidate = path.join(dir, `${base} (${n})${dot}`);
  const ctx = currentContext();
  if (ctx) { ctx.outputs.push(candidate); reserved.add(keyOf(candidate)); }
  return candidate;
}

function pagePaths(dir, base, ext, count) {
  if (count === 1) return [uniquePath(dir, base, ext)];
  const folder = uniquePath(dir, `${base} (${ext.toUpperCase()})`, '');
  fs.mkdirSync(folder);
  return Array.from({ length: count }, (_, i) => path.join(folder, `${base}-${i + 1}.${ext}`));
}

function releaseOutputs(paths) {
  for (const p of paths) reserved.delete(keyOf(p));
}

// Engines that run another program check afterwards that it really wrote the file.
function assertProduced(out, who) {
  if (!fs.existsSync(out)) throw new Error(`${who} produced no output`);
}

// Delete paths a conversion chose but did not finish (files or folders).
function removeOutputs(paths) {
  for (const p of paths) { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* best effort */ } }
  releaseOutputs(paths);
}

module.exports = { uniquePath, pagePaths, assertProduced, removeOutputs, releaseOutputs };
