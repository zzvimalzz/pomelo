// SPDX-License-Identifier: AGPL-3.0-or-later
// The Python half of tools/pdf-render-compare.js: a picture of a page that is the page scores 1, a different picture scores lower, and a
// picture of another size scores 0. Needs the PDF engine (skipped without it).   node test/integration/pdf-workspace/render-compare.test.js
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const conversion = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const py = conversion.detectEngines().pdf;
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const dir = tmp.dir('render-compare');
const run = (args, code) => {
  const r = childProcess.spawnSync(py, ['-W', 'ignore', ...(code ? ['-c', code] : []), ...args], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

const pdf = path.join(dir, 'pages.pdf');
const pictures = path.join(dir, 'pictures');
fs.mkdirSync(pictures);
run([pdf, pictures], String.raw`import os, sys, pymupdf
d = pymupdf.open()
for i in range(3):
    page = d.new_page()
    page.draw_rect(pymupdf.Rect(60, 60, 500, 700), fill=(0, 0, 0))
d.save(sys.argv[1])
d[0].get_pixmap(dpi=100).save(os.path.join(sys.argv[2], "1.png"))
pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 827, 1170), False).save(os.path.join(sys.argv[2], "2.png"))
pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 400, 300), False).save(os.path.join(sys.argv[2], "3.png"))`);

const rows = run([path.join(__dirname, '..', '..', '..', 'tools', 'pdf-render-compare.py'), pdf, pictures]).split('\n').map((line) => JSON.parse(line));
expect('each picture is scored, in page order', rows.map((r) => r.page).join() === '1,2,3', JSON.stringify(rows));
expect('the page against itself scores 1', rows[0].similarity === 1, JSON.stringify(rows[0]));
expect('a different picture of the same size scores below the limit of 0.97', rows[1].similarity < 0.97, JSON.stringify(rows[1]));
expect('a picture of another size scores 0', rows[2].similarity === 0, JSON.stringify(rows[2]));
expect('PyMuPDF\'s time is reported', rows.every((r) => r.ms > 0), JSON.stringify(rows));
finish();
