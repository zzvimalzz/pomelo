// SPDX-License-Identifier: AGPL-3.0-or-later
// Signed PDFs for the tests. Each signature is appended to the file as one revision written here byte by byte, and pdf-cms.cs, built
// into a temp folder, signs and checks it. It reads only a file with a classic cross-reference table and its form inline in the catalog.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const tmp = require('./tmp');

const ROOM = 12000;
const BLANK = '/ByteRange [0 0000000000 0000000000 0000000000]';
let built = null;

function tool() {
  if (built) return built;
  const csc = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const exe = path.join(tmp.dir('pdf-cms'), 'pdf-cms.exe');
  const made = spawnSync(csc, ['/nologo', '/target:exe', `/out:${exe}`, '/r:System.Security.dll', path.join(__dirname, 'pdf-cms.cs')], { encoding: 'utf8', windowsHide: true });
  if (made.status !== 0) throw new Error(`the signing tool did not build: ${made.error?.message ?? made.stdout}`);
  built = exe;
  return built;
}

// Runs the tool over the two spans of a byte range, with the signature in a file of its own.
function cms(mode, file, spans, signature, ...rest) {
  const dir = tmp.dir('pdf-sig');
  const data = path.join(dir, 'data.bin');
  const der = path.join(dir, 'signature.der');
  fs.writeFileSync(data, Buffer.concat(spans.map(([from, length]) => file.subarray(from, from + length))));
  if (signature) fs.writeFileSync(der, signature);
  const said = spawnSync(tool(), [mode, data, der, ...rest], { encoding: 'utf8', windowsHide: true });
  return { status: said.status, text: said.stdout + said.stderr, der: fs.existsSync(der) ? fs.readFileSync(der) : null };
}

function objectText(text, number) {
  const found = [...text.matchAll(new RegExp(`[\\r\\n]${number} 0 obj\\b`, 'g'))].at(-1);
  if (!found) throw new Error(`object ${number} not found`);
  return text.slice(found.index + 1, text.indexOf('endobj', found.index)).replace(/^\d+ 0 obj\s*/, '').trim();
}

function trailerOf(text) {
  const from = text.lastIndexOf('trailer');
  if (from < 0) throw new Error('only a classic cross-reference table can be signed');
  const trailer = text.slice(from);
  const keep = (pattern) => pattern.exec(trailer)?.[0] ?? '';
  return {
    prev: Number(/startxref\s+(\d+)/.exec(trailer)[1]), size: Number(/\/Size\s+(\d+)/.exec(trailer)[1]), root: Number(/\/Root\s+(\d+)\s+0\s+R/.exec(trailer)[1]),
    rest: `${keep(/\/Info\s+\d+\s+0\s+R/)} ${keep(/\/ID\s*\[[^\]]*\]/)}`,
  };
}

function firstPage(text, root) {
  let node = Number(/\/Pages\s+(\d+)\s+0\s+R/.exec(objectText(text, root))[1]);
  while (!/\/Type\s*\/Page\b(?!s)/.test(objectText(text, node))) node = Number(/\/Kids\s*\[\s*(\d+)\s+0\s+R/.exec(objectText(text, node))[1]);
  return node;
}

const withKeys = (dictionary, keys) => dictionary.replace(/>>\s*$/, `${keys} >>`);

const FORM = `import sys, pymupdf
d = pymupdf.open()
for i in range(2):
    d.new_page().insert_text((72, 100), "Signed fixture page %d" % (i + 1), fontsize=14)
for name, y in (("name", 150), ("city", 190)):
    w = pymupdf.Widget()
    w.field_type, w.field_name, w.rect, w.field_value = pymupdf.PDF_WIDGET_TYPE_TEXT, name, pymupdf.Rect(72, y, 300, y + 25), ""
    d[0].add_widget(w)
d.save(sys.argv[1])
`;

// A two-page form with the text fields `name` and `city`, fit to be signed, made at `file` with the PDF engine's Python.
function makeForm(python, file) {
  const made = spawnSync(python, ['-W', 'ignore', '-c', FORM, file], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (made.status !== 0) throw new Error(made.stderr);
  return fs.readFileSync(file);
}

// certify: 0 for an approval signature, 1 to 3 for a certification of that level. lock: the names of the fields the signature closes.
function sign(pdf, { field = 'Sig1', certify = 0, lock = null, signer = 'Pomelo Test Signer' } = {}) {
  const text = pdf.toString('latin1');
  const trailer = trailerOf(text);
  const pageNumber = firstPage(text, trailer.root);
  const [value, widget] = [trailer.size, trailer.size + 1];

  let catalog = objectText(text, trailer.root);
  const form = /\/AcroForm\s*<<[^>]*\/Fields\s*\[([^\]]*)\][^>]*>>/.exec(catalog);
  if (!form && catalog.includes('/AcroForm')) throw new Error('the form has to be inline in the catalog');
  if (form) catalog = catalog.replace(form[0], '');
  catalog = withKeys(catalog, `/AcroForm << /Fields [${form?.[1] ?? ''} ${widget} 0 R] /SigFlags 3 >>${certify ? ` /Perms << /DocMDP ${value} 0 R >>` : ''}`);
  const page = objectText(text, pageNumber);
  const annotated = /\/Annots\s*\[/.test(page) ? page.replace(/\/Annots\s*\[/, `/Annots [${widget} 0 R `) : withKeys(page, `/Annots [${widget} 0 R]`);

  const names = lock?.map((name) => `(${name})`).join(' ');
  const references = [
    certify && `<< /Type /SigRef /TransformMethod /DocMDP /TransformParams << /Type /TransformParams /P ${certify} /V /1.2 >> /DigestMethod /SHA256 >>`,
    lock && `<< /Type /SigRef /TransformMethod /FieldMDP /TransformParams << /Type /TransformParams /Action /Include /Fields [${names}] /V /1.2 >> /Data ${trailer.root} 0 R /DigestMethod /SHA256 >>`,
  ].filter(Boolean);
  const when = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const objects = new Map([
    [value, `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached ${BLANK} /Contents <${'0'.repeat(ROOM)}> /M (D:${when}Z) /Name (${signer})${references.length ? ` /Reference [${references.join(' ')}]` : ''} >>`],
    [widget, `<< /Type /Annot /Subtype /Widget /FT /Sig /T (${field}) /F 132 /Rect [350 50 500 100] /V ${value} 0 R /P ${pageNumber} 0 R${lock ? ` /Lock << /Type /SigFieldLock /Action /Include /Fields [${names}] >>` : ''} >>`],
    [trailer.root, catalog],
    [pageNumber, annotated],
  ]);

  const parts = [pdf, Buffer.from('\n')];
  let length = pdf.length + 1;
  const entries = [];
  for (const [number, body] of [...objects].sort(([a], [b]) => a - b)) {
    const bytes = Buffer.from(`${number} 0 obj\n${body}\nendobj\n`, 'latin1');
    entries.push(`${number} 1\n${String(length).padStart(10, '0')} 00000 n \n`);
    parts.push(bytes);
    length += bytes.length;
  }
  parts.push(Buffer.from(`xref\n${entries.join('')}trailer\n<< /Size ${trailer.size + 2} /Root ${trailer.root} 0 R ${trailer.rest} /Prev ${trailer.prev} >>\nstartxref\n${length}\n%%EOF\n`, 'latin1'));
  const file = Buffer.concat(parts);

  const rangeAt = file.lastIndexOf(BLANK);
  const hexAt = file.indexOf('<', file.indexOf('/Contents', rangeAt));
  const after = hexAt + ROOM + 2;
  const spans = [[0, hexAt], [after, file.length - after]];
  file.write(`/ByteRange [0 ${spans.flat().slice(1).map((n) => String(n).padStart(10, ' ')).join(' ')}]`, rangeAt, 'latin1');
  const signed = cms('sign', file, spans, null, `CN=${signer}`);
  if (signed.status !== 0 || signed.der.length * 2 > ROOM) throw new Error(`the file was not signed: ${signed.text}`);
  file.write(signed.der.toString('hex').padEnd(ROOM, '0'), hexAt + 1, 'latin1');
  return file;
}

// A DER value says its own length, which cuts off the zeroes that fill the rest of the room left for it.
function derLength(der) {
  if (!(der[1] & 0x80)) return der[1] + 2;
  const bytes = der[1] & 0x7f;
  return der.readUIntBE(2, bytes) + 2 + bytes;
}

// One row for each signature in the file: where its signed bytes end, and whether the signature still verifies over them.
function check(pdf) {
  const text = pdf.toString('latin1');
  return [...text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].map((found) => {
    const [from, first, then, second] = found.slice(1).map(Number);
    const end = then + second;
    if (end > pdf.length || text[first] !== '<') return { end, verifies: false };
    const der = Buffer.from(text.slice(first + 1, then - 1), 'hex');
    return { end, verifies: cms('verify', pdf, [[from, first], [then, second]], der.subarray(0, derLength(der))).status === 0 };
  });
}

module.exports = { makeForm, sign, check };
