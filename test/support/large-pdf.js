// SPDX-License-Identifier: AGPL-3.0-or-later
// The six large PDFs of the benchmarks (about 100 MB, 500 MB and 1 GB, each with big pictures and with many pages) and two copies of
// the 500 MB one, made by large-pdf.py in the folder the caller gives. The caller deletes them.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const MB = 1048576;
const GB = 1024 * MB;
const SCRIPT = path.join(__dirname, 'large-pdf.py');
// The biggest file, its snapshot, three changed copies, a rewrite and the helper's output at once, with some to spare.
const ROOM = 8 * GB;

const FILES = {
  'L100-img': { kind: 'jpg', pages: 1000, mb: 100 },
  'L100-txt': { kind: 'txt', pages: 10000, mb: 100 },
  'L500-img': { kind: 'jpg', pages: 2500, mb: 500 },
  'L500-txt': { kind: 'txt', pages: 40000, mb: 500 },
  'L1G-img': { kind: 'jpg', pages: 3000, mb: 1000 },
  'L1G-txt': { kind: 'txt', pages: 80000, mb: 1000 },
  small: { kind: 'txt', pages: 3, mb: 0.03 },
  ten: { kind: 'txt', pages: 10, mb: 0.3 },
  pages3000: { kind: 'txt', pages: 3000, mb: 30 },
};

function run(python, args) {
  const done = spawnSync(python, ['-W', 'ignore', SCRIPT, ...args], { encoding: 'utf8', windowsHide: true, timeout: 40 * 60 * 1000 });
  if (done.status !== 0) throw new Error(done.stderr.trim() || `large-pdf.py stopped: ${done.error?.message}`);
  return done.stdout.trim();
}

const make = (python, name, out) => run(python, ['make', out, FILES[name].kind, FILES[name].pages, Math.round((FILES[name].mb * MB) / FILES[name].pages)]);
const lock = (python, src, out, password) => run(python, ['lock', src, out, password]);
const sign = (python, src, out) => run(python, ['sign', src, out]);
const annots = (python, out, kind, count) => run(python, ['annots', out, kind, count]);
const photo = (python, out, width, height, pages = 1) => run(python, ['photo', out, width, height, pages]);

// The reason to skip, or '' when the temp folder has room.
function lackOfRoom() {
  const { bavail, bsize } = fs.statfsSync(os.tmpdir());
  return bavail * bsize < ROOM ? `the temp folder needs ${ROOM / GB} GB free` : '';
}

module.exports = { make, lock, sign, annots, photo, lackOfRoom, MB, FILES };
