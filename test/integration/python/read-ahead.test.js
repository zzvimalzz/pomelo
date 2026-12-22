// SPDX-License-Identifier: AGPL-3.0-or-later
// Long PDFs to Word (python/pdf_flow/ahead.py): the pages are read by several processes. The Word file must be the one a single process writes, a page
// that cannot be read ahead must not be lost or swapped, and no process may outlive the one that writes. Also: a letter is measured once, not on every page.
// Needs the Python PDF engine (skipped without it).   node test/integration/python/read-ahead.test.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { findPython } = require('../../../src/features/conversion/engine-kit/python');
const { scriptPath } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const py = findPython('pymupdf, docx');
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const dir = tmp.dir('ahead');
// The readers import the script they were started from, so it is a file with a main guard, as pdf_to_docx.py is.
const python = (name, code, args = [], cwd = dir) => {
  const file = path.join(dir, `${name}.py`);
  fs.writeFileSync(file, `import sys, os\nsys.path.insert(0, r"${path.dirname(scriptPath('pdf_to_docx.py'))}")\n${code}`);
  const r = spawnSync(py, ['-W', 'ignore', file, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000, cwd });
  if (r.status !== 0) console.log(r.stderr);
  return r.stdout.trim().split(/\r?\n/).pop(); // PyMuPDF prints a hint of its own before the answer
};

console.log('the same Word file with and without readers');
{
  const same = python('same', `
import zipfile, pymupdf, pdf_flow
convert = sys.modules["pdf_flow.convert"]

def draw(path):
    doc = pymupdf.open()
    for n in range(14):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 40), "A report that repeats its title", fontname="helv", fontsize=9)
        page.insert_text((290, 820), str(n + 1), fontname="helv", fontsize=9)
        page.insert_text((72, 90), "Heading of page %d" % (n + 1), fontname="hebo", fontsize=18)
        for i in range(4):
            page.insert_text((72, 130 + 14 * i), "Line %d of a paragraph on page %d that runs on over the width of the sheet and a little more." % (i + 1, n + 1), fontname=("helv", "tiro")[n % 2], fontsize=10)
        for i in range(3):
            page.insert_text((72, 220 + 16 * i), "%d." % (3 * n + i + 1), fontname="helv", fontsize=10)
            page.insert_text((92, 220 + 16 * i), "an item of a list that goes on from page to page", fontname="helv", fontsize=10)
        page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(72, 118, 300, 134), "uri": "https://example.com/%d" % n})
        if n % 3 == 0:
            for r in range(4):
                page.draw_line((72, 300 + 20 * r), (372, 300 + 20 * r))
                page.draw_line((72 + 100 * r, 300), (72 + 100 * r, 360))
            for r in range(9):
                page.insert_text((78 + r % 3 * 100, 314 + r // 3 * 20), "cell %d" % r, fontname="helv", fontsize=10)
        if n in (4, 9):
            for r in range(6):
                page.draw_circle((150 + 20 * r, 450), 15, color=(0.8, 0.1, 0.1), fill=(0.1, 0.4 + r / 10, 0.8))
        if n == 6:
            page.set_rotation(90)
    doc.save(path)

if __name__ == "__main__":
    draw(sys.argv[1])
    counts, found = [], []
    for count in (0, 2):
        convert.readers = lambda src, pages: count
        ahead, write = [], convert.convert_page
        convert.convert_page = lambda *a, **k: (ahead.append(k.get("ahead") is not None), write(*a, **k))[1]
        pdf_flow.convert(sys.argv[1], sys.argv[2])
        convert.convert_page = write
        counts.append(sum(ahead))
        with zipfile.ZipFile(sys.argv[2]) as z:
            found.append([(n, z.read(n)) for n in z.namelist() if n != "docProps/core.xml"])
    print(counts, found[0] == found[1])
`, [path.join(dir, 'report.pdf'), path.join(dir, 'report.docx')]);
  expect('text, lists, links, tables, drawings and a turned page: every part of the file is the same', /True$/.test(same), same);
  expect('the plain pages were read ahead, the ones with a drawing or a turn by the writer', /^\[0, 11\]/.test(same), same);
}

console.log('measuring text');
{
  const calls = Number(python('measured', `
import pymupdf, pdf_flow
calls, real = [], pymupdf.Font.text_length
pymupdf.Font.text_length = lambda *a, **k: (calls.append(1), real(*a, **k))[1]
pdf_flow.convert(sys.argv[1], sys.argv[2])
print(len(calls))
`, [path.join(dir, 'report.pdf'), path.join(dir, 'measured.docx')]));
  expect('each letter of a font is measured once in the whole document', calls > 0 && calls < 300, `${calls} measured`);
}

console.log('a reader that breaks down');
{
  const pages = python('breaks', `
from pdf_flow.ahead import read_ahead

def read(pno):
    if pno == 20:
        os._exit(9)
    if pno == 3:
        raise ValueError("a page that cannot be read")
    return pno

if __name__ == "__main__":
    print(*read_ahead(2, 30, print, (), read))
`).split(' ');
  expect('its pages are left to the writer, and every other page is in its place', pages.length === 30 && pages.every((p, n) => p === String(n) || p === 'None') && pages[2] === '2' && pages[3] === 'None' && pages[20] === 'None', pages.join(' '));
}

console.log('a Python file in the folder Pomelo was started from');
{
  const folder = path.join(dir, 'downloads');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'multiprocessing.py'), 'open("ran", "w").close()');
  const pages = python('planted', `
from pdf_flow.ahead import read_ahead

def read(pno):
    return pno

if __name__ == "__main__":
    print(*read_ahead(2, 3, print, (), read))
`, [], folder);
  expect('is not run by the readers', pages === '0 1 2' && !fs.existsSync(path.join(folder, 'ran')), pages);
}

console.log('a writer that is stopped');
{
  const readers = python('stopped', `
import time
from pdf_flow.ahead import read_ahead

def read(pno):
    time.sleep(0.1)
    return os.getpid()

if __name__ == "__main__":
    pages, found = read_ahead(2, 100, print, (), read), set()
    while len(found) < 2:
        found.add(next(pages))
    print(*found, flush=True)
    time.sleep(3)
    os._exit(0)
`).split(' ').map(Number);
  const alive = () => readers.some((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });
  const end = Date.now() + 10000;
  while (alive() && Date.now() < end) spawnSync(py, ['-c', 'import time; time.sleep(0.2)'], { windowsHide: true });
  expect('leaves no reader running, also when they have nothing to do', readers.length === 2 && !alive(), readers.join(' '));
}

finish();
