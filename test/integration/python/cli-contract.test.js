// SPDX-License-Identifier: AGPL-3.0-or-later
// The command-line contract of the Python helpers, which the Node side depends on (src/features/conversion/engine-kit/python.js):
// arguments, "OK" on stdout, one reason line on stderr, and the exit codes 1 (failed), 2 (a component is not installed) and 3 (the
// PDF has no text). Each helper runs on a missing file, a damaged PDF, a PDF with no text and a PDF with text.
// Needs the Python PDF engine (skipped without it).   node test/integration/python/cli-contract.test.js
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { findPython, runHelper } = require('../../../src/features/conversion/engine-kit/python');
const { scriptPath } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const py = findPython('pymupdf, docx');
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const run = (python, script, args) => {
  const r = spawnSync(python, ['-W', 'ignore', scriptPath(script), ...args], { encoding: 'utf8', timeout: 120000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  return { code: r.status, out: r.stdout || '', err: (r.stderr || '').trim() };
};
const lastLine = (r) => r.err.split(/\r?\n/).filter(Boolean).pop() || '';

const dir = tmp.dir('pycli');
const make = (name, code) => {
  const file = path.join(dir, name);
  const r = spawnSync(py, ['-W', 'ignore', '-c', `import pymupdf, sys\nd = pymupdf.open()\n${code}\nd.save(sys.argv[1])`, file], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`could not make ${name}: ${r.stderr}`);
  return file;
};
const blank = make('blank.pdf', 'd.new_page()');
const withText = make('text.pdf', 'p = d.new_page()\np.insert_text((72, 100), "Hello Pomelo, this page has real text on it.", fontsize=14)');
const commented = make('commented.pdf', 'p = d.new_page()\np.add_text_annot((72, 100), "A note")');
const broken = path.join(dir, 'broken.pdf');
fs.writeFileSync(broken, 'this is not a pdf at all');
const unreadable = {
  'a web page named .pdf': '<html><body>a web page</body></html>',
  'a PDF whose pages cannot be found': '%PDF-1.4\n1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj\n2 0 obj <</Type/Pages/Kids[]/Count 0>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF\n',
};
const missing = path.join(dir, 'missing.pdf');
const out = (name) => path.join(dir, name);

const DAMAGED = 'This file is damaged or is not a PDF';
const cases = [
  // helper, output arguments, what a PDF with no text should do
  { script: 'pdf_to_docx.py', args: (src, n) => [src, out(`${n}.docx`)], made: (n) => out(`${n}.docx`), empty: { code: 3, message: 'This PDF has no text or pictures to convert' } },
  { script: 'pdf_to_text.py', args: (src, n) => [src, out(`${n}.txt`), 'txt'], made: (n) => out(`${n}.txt`), empty: { code: 3, message: 'This PDF has no text to convert' } },
  { script: 'pdf_to_tables.py', args: (src, n) => [src, out(`${n}.json`)], made: (n) => out(`${n}.json`), empty: { code: 3, message: 'This PDF has no text to put in a spreadsheet' } },
  { script: 'pdf_to_layout.py', args: (src, n) => [src, (fs.mkdirSync(out(n), { recursive: true }), out(n))], made: (n) => out(`${n}/layout.json`), empty: null },
];

for (const c of cases) {
  console.log(c.script);
  let r = run(py, c.script, c.args(missing, `${c.script}-missing`));
  expect('a missing file fails with exit 1 and a reason', r.code === 1 && lastLine(r) === DAMAGED, `${r.code} ${lastLine(r)}`);
  r = run(py, c.script, c.args(broken, `${c.script}-broken`));
  expect('a damaged PDF fails with exit 1 and says so', r.code === 1 && lastLine(r) === DAMAGED && !r.out.includes('OK'), `${r.code} ${lastLine(r)}`);
  for (const [what, text] of Object.entries(unreadable)) {
    fs.writeFileSync(out('unreadable.pdf'), text);
    r = run(py, c.script, c.args(out('unreadable.pdf'), `${c.script}-unreadable`));
    expect(`${what} says so too`, r.code === 1 && lastLine(r) === DAMAGED && !r.out.includes('OK'), `${r.code} ${lastLine(r)}`);
  }
  r = run(py, c.script, c.args(withText, `${c.script}-text`));
  expect('a PDF with text succeeds: exit 0, OK, the output exists, progress lines', r.code === 0 && /^OK$/m.test(r.out) && fs.existsSync(c.made(`${c.script}-text`)) && /POMELO_PROGRESS [01]\.\d{3}/.test(r.out), `${r.code} ${lastLine(r)}`);
  if (c.empty) {
    r = run(py, c.script, c.args(blank, `${c.script}-blank`));
    expect(`a PDF with no text exits ${c.empty.code} with "${c.empty.message}"`, r.code === c.empty.code && lastLine(r) === c.empty.message && !r.out.includes('OK'), `${r.code} ${lastLine(r)}`);
  }
}

console.log('an error the helpers do not know');
{
  const r = spawnSync(py, ['-W', 'ignore', '-c', ['import sys', `sys.path.insert(0, r"${path.dirname(scriptPath('helper.py'))}")`, 'import helper',
    'def work(path, progress): raise KeyError("secret words from " + path)', 'helper.run_pdf_job(sys.argv[1], work)'].join('\n'), withText], { encoding: 'utf8', windowsHide: true });
  expect('its type goes to the debug log, its own words nowhere, and a person gets a plain sentence', r.status === 1 && r.stderr.trim().split(/\r?\n/).join('|') === 'POMELO_LOG failed (KeyError)|The PDF could not be converted', JSON.stringify(r.stderr));
}

console.log('which text becomes editable text on a PowerPoint slide');
{
  // curly quotes and dashes are ordinary text; Hebrew and Arabic stay in the picture, where they are drawn right
  const check = spawnSync(py, ['-W', 'ignore', '-c', [
    'import sys', `sys.path.insert(0, r"${path.dirname(scriptPath('pdf_spans.py'))}")`, 'from pdf_spans import RTL',
    'print(bool(RTL.search("\u201c")), bool(RTL.search("\u2014")), bool(RTL.search("\u4e2d")), bool(RTL.search("\u05d0")), bool(RTL.search("\u0627")), bool(RTL.search("\ufe8d")))',
  ].join('\n')], { encoding: 'utf8', windowsHide: true });
  expect('a curly quote, a dash and CJK are not right-to-left; Hebrew, Arabic and Arabic presentation forms are', check.stdout.trim() === 'False False False True True True', check.stdout.trim() + check.stderr.trim());
  // Arial, as the OCR code draws with: the built-in Helvetica has no curly quotes
  const arial = path.join(process.env.WINDIR || 'C:/Windows', 'Fonts', 'arial.ttf').replace(/\\/g, '/');
  const quoted = make('quoted.pdf', `p = d.new_page()\np.insert_font(fontname="Arial", fontfile="${arial}")\np.insert_text((72, 100), "\\u201cQuoted text\\u201d \\u2014 and more", fontsize=14, fontname="Arial")`);
  const outDir = out('quoted-layout');
  fs.mkdirSync(outDir, { recursive: true });
  const r = run(py, 'pdf_to_layout.py', [quoted, outDir]);
  const layout = r.code === 0 ? JSON.parse(fs.readFileSync(path.join(outDir, 'layout.json'), 'utf8')) : null;
  const texts = layout ? layout.pages.flatMap((p) => p.texts.flatMap((t) => t.runs.map((x) => x.text))).join('').replace(/\u00a0/g, ' ') : ''; // an embedded Arial maps its space to U+00A0
  expect('text with curly quotes and a dash is written as editable text, not left in the picture', texts.includes('\u201cQuoted text\u201d') && texts.includes('\u2014'), texts || `${r.code} ${lastLine(r)}`);

  const ruled = make('ruled.pdf', 'p = d.new_page()\np.insert_text((72, 100), "Only words on this page", fontsize=14)\np = d.new_page()\np.insert_text((72, 100), "Words over a faint rule", fontsize=14)\np.draw_line((72, 300), (300, 300), color=(0.99, 0.99, 0.99), width=0.5)');
  const ruledDir = out('ruled-layout');
  fs.mkdirSync(ruledDir, { recursive: true });
  const read = run(py, 'pdf_to_layout.py', [ruled, ruledDir]);
  const backgrounds = read.code === 0 ? JSON.parse(fs.readFileSync(path.join(ruledDir, 'layout.json'), 'utf8')).pages.map((p) => p.background) : [];
  expect('a page of words alone gets no background picture; the faintest line on it does', backgrounds.length === 2 && backgrounds[0] === null && /^page2\.(png|jpg)$/.test(backgrounds[1]), JSON.stringify(backgrounds) + lastLine(read));
}

console.log('the PDF editing helpers');
{
  const ops = out('ops.json');
  fs.writeFileSync(ops, '{"version":1,"ops":[{"op":"pages.rotate","pages":[1],"by":90}]}');
  const editing = [
    { script: 'pdf_edit.py', args: (src, n) => [src, out(`${n}.pdf`), ops], made: (n) => out(`${n}.pdf`), progress: true },
    { script: 'pdf_info.py', args: (src, n) => [src, out(`${n}.json`), 'properties'], made: (n) => out(`${n}.json`), progress: false },
    { script: 'pdf_margin.py', args: (src, n) => [src, out(`${n}.pdf`)], made: (n) => out(`${n}.pdf`), progress: true, good: commented },
  ];
  for (const c of editing) {
    console.log(c.script);
    let r = run(py, c.script, c.args(missing, `${c.script}-missing`));
    expect('a missing file fails with exit 1 and a reason, and nothing is written', r.code === 1 && lastLine(r) === DAMAGED && !fs.existsSync(c.made(`${c.script}-missing`)), `${r.code} ${lastLine(r)}`);
    r = run(py, c.script, c.args(broken, `${c.script}-broken`));
    expect('a damaged PDF fails with exit 1 and says so', r.code === 1 && lastLine(r) === DAMAGED && !r.out.includes('OK'), `${r.code} ${lastLine(r)}`);
    r = run(py, c.script, c.args(c.good || withText, `${c.script}-text`));
    expect('a PDF succeeds: exit 0, OK, the output exists', r.code === 0 && /^OK$/m.test(r.out) && fs.existsSync(c.made(`${c.script}-text`)) && /POMELO_PROGRESS [01]\.\d{3}/.test(r.out) === c.progress, `${r.code} ${lastLine(r)}`);
  }
}

console.log('reading a scan');
{
  const scan = (code, ...args) => {
    const r = spawnSync(py, ['-W', 'ignore', '-c', `import glob, os, sys, tempfile, types\nsys.dont_write_bytecode = True\nsys.path.insert(0, sys.argv[1])\nimport pymupdf, pdf_ocr\n${code}`, path.dirname(scriptPath('pdf_ocr.py')), ...args], { encoding: 'utf8', windowsHide: true });
    return r.status === 0 ? r.stdout.trim() : r.stderr;
  };
  fs.mkdirSync(out('copies'));
  const left = scan(`tempfile.tempdir = sys.argv[2]
def save(path, **how):
    open(path, "wb").write(b"half a file")
    raise RuntimeError("no room on the disk")
try:
    pdf_ocr.save_copy(types.SimpleNamespace(save=save))
except RuntimeError as e:
    print(e, os.listdir(sys.argv[2]))`, out('copies'));
  expect('a copy that could not be written is deleted, and the reason is passed on', left === 'no room on the disk []', left);
  const large = scan(`seen = []
def read(png):
    seen.append(pymupdf.Pixmap(png))
    k = seen[0].width / 9000
    return types.SimpleNamespace(txts=["Plan of the site"], boxes=[[(x * k, y * k) for x, y in ((900, 900), (3600, 900), (3600, 1200), (900, 1200))]], scores=[0.99])
pdf_ocr._engine = read
page = pymupdf.open().new_page(width=9000, height=6000)
page.draw_rect(pymupdf.Rect(900, 900, 3600, 1050), fill=(0, 0, 0))
found = pdf_ocr.read_page(page, True)
print(seen[0].width * seen[0].height <= 40e6, [round(v, -1) for v in found[0][1:5]])`);
  expect('a very large page is read in fewer pixels, and its words lie where they are shown', large === 'True [900.0, 900.0, 3600.0, 1200.0]', large);
}

console.log('HEIC');
const heicPython = findPython('pillow_heif, PIL');
if (!heicPython) console.log('  pillow-heif not installed: skipped');
else {
  const png = path.join(dir, 'pic.png');
  spawnSync(heicPython, ['-c', `from PIL import Image\nImage.new("RGB", (32, 24), (255, 140, 30)).save(r"${png}")`], { windowsHide: true });
  let r = run(heicPython, 'image_to_heic.py', [png, out('pic.heic')]);
  expect('an image becomes a HEIC file: exit 0 and OK', r.code === 0 && /^OK$/m.test(r.out) && fs.existsSync(out('pic.heic')), `${r.code} ${lastLine(r)}`);
  const deep = ['deep.png', 'deep.tiff', 'motorola.tiff'].map((name) => path.join(dir, name));
  const draw = `import sys\nfrom PIL import Image\nim = Image.new("I;16", (64, 48), 7864)\nim.save(sys.argv[1])\nim.save(sys.argv[2])\nImage.frombytes("I;16B", (64, 48), (7864).to_bytes(2, "big") * 64 * 48).save(sys.argv[3])`;
  spawnSync(heicPython, ['-c', draw, ...deep], { windowsHide: true });
  for (const picture of deep) {
    r = run(heicPython, 'image_to_heic.py', [picture, out('deep.heic')]);
    const seen = spawnSync(heicPython, ['-c', 'import sys, pillow_heif\nfrom PIL import Image\npillow_heif.register_heif_opener()\nprint(*Image.open(sys.argv[1]).getpixel((30, 20)))', out('deep.heic')], { windowsHide: true, encoding: 'utf8' }).stdout.trim();
    expect(`${path.basename(picture)}: a grey of 16 bits stays as dark as it is`, r.code === 0 && seen.split(' ').length === 3 && seen.split(' ').every((v) => Math.abs(v - 30) <= 3), `${r.code} ${seen}`);
  }
  r = run(heicPython, 'compress_heic.py', [out('pic.heic'), path.join(dir, 'no such folder', 'small.heic'), '40']);
  expect('nor are they when a smaller photo cannot be written', r.code === 1 && /^HEIC compress failed/.test(lastLine(r)) && !lastLine(r).includes('no such folder'), `${r.code} ${lastLine(r)}`);
  spawnSync(heicPython, ['-c', 'import sys\nfrom PIL import Image\nim = Image.new("P", (64, 48), 0)\nim.putpalette([255, 0, 0, 0, 0, 255])\nim.paste(1, (32, 0, 64, 48))\nim.save(sys.argv[1], transparency=0)', out('clear.png')], { windowsHide: true });
  r = run(heicPython, 'image_to_heic.py', [out('clear.png'), out('clear.heic')]);
  const clear = spawnSync(heicPython, ['-c', 'import sys, pillow_heif\nfrom PIL import Image\npillow_heif.register_heif_opener()\nim = Image.open(sys.argv[1])\nprint(im.mode, im.getpixel((8, 20))[-1], im.getpixel((56, 20))[-1])', out('clear.heic')], { windowsHide: true, encoding: 'utf8' }).stdout.trim();
  expect('a picture with a palette keeps what is see-through', clear === 'RGBA 0 255', `${r.code} ${clear}`);
  r = run(heicPython, 'image_to_heic.py', [path.join(dir, 'nope.png'), out('nope.heic')]);
  expect('a missing image fails with exit 1 and "HEIC encode failed"', r.code === 1 && /^HEIC encode failed/.test(lastLine(r)), `${r.code} ${lastLine(r)}`);
  expect('its folder and name are not in the message', !lastLine(r).includes('nope'), lastLine(r));
}

console.log('a Python without the packages');
{
  const bare = ['python', 'py'].find((p) => spawnSync(p, ['-c', 'import pymupdf'], { windowsHide: true }).status !== 0 && spawnSync(p, ['-c', 'pass'], { windowsHide: true }).status === 0);
  if (!bare) console.log('  every Python on this PC has PyMuPDF: skipped');
  else {
    const r = run(bare, 'pdf_to_text.py', [withText, out('bare.txt'), 'txt']);
    expect('exit 2 and "PyMuPDF is not available"', r.code === 2 && /^PyMuPDF is not available/.test(lastLine(r)), `${r.code} ${lastLine(r)}`);
    const e = run(bare, 'pdf_edit.py', [withText, out('bare-edit.pdf'), out('ops.json')]);
    expect('the editing helper says "The PDF engine is not available" and writes nothing', e.code === 2 && /^The PDF engine is not available/.test(lastLine(e)) && !fs.existsSync(out('bare-edit.pdf')), `${e.code} ${lastLine(e)}`);
    const d = run(bare, 'pdf_to_docx.py', [withText, out('bare.docx')]);
    expect('the Word helper says "The PDF engine is not available"', d.code === 2 && /^The PDF engine is not available/.test(lastLine(d)), `${d.code} ${lastLine(d)}`);
  }
}

(async () => {
  // runHelper clears PYTHONSAFEPATH, which would keep a script's own folder off sys.path (Python 3.11 and later)
  console.log('the scripts find their neighbours however Python is configured');
  const target = out('safe-path.txt');
  const text = (options) => runHelper(py, 'pdf_to_text.py', [withText, target, 'txt'], { src: withText, ...options }).then(() => '', (e) => e.message);
  process.env.PYTHONSAFEPATH = '1';
  const said = await text();
  delete process.env.PYTHONSAFEPATH;
  expect('with PYTHONSAFEPATH set, the helper still runs', !said && fs.existsSync(target), said);

  console.log('a helper that ends without a reason');
  const slow = await text({ timeout: 1 });
  expect('one stopped at its time limit says so, without its command line', slow === 'This file took too long and was stopped', slow);
  fs.mkdirSync(out('crash'));
  // Python runs this before the script; the exit code is the one Windows gives for a corrupted heap
  fs.writeFileSync(path.join(out('crash'), 'sitecustomize.py'), 'import os\nprint("MuPDF error: syntax error: invalid key in dict", flush=True)\nos._exit(0xC0000374 - 2 ** 32)\n');
  process.env.PYTHONPATH = out('crash');
  const crashed = await text();
  delete process.env.PYTHONPATH;
  expect('one that crashed gives a plain sentence, not the last thing it printed', crashed === 'This file could not be processed', crashed);
  finish();
})();
