// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Excel through the Python helper: one sheet per page. A printed number becomes a number cell only when its value is certain,
// with a format that shows it as printed; anything else stays text.
const fs = require('fs');
const { uniquePath } = require('../../engine-kit/outputs');
const { runHelper } = require('../../engine-kit/python');
const { withTempFile } = require('#shared/node/fs');
const log = require('#shared/node/log');

// Opening bracket, minus, currency sign, space, digits with their marks, a minus after the number (as banks print it) or %, closing bracket.
const NUMBER = /^(\()?(-)?(?:(RM|[$€£¥])( )?)?([\d.,]+)([-%])?(\))?$/;
// Whole digits, or whole digits in thousands, then decimals; by the decimal mark they are written with.
const SHAPES = {
  '.': /^(?:(0|[1-9]\d*)|([1-9]\d{0,2}(?:,\d{3})+))(?:\.(\d+))?$/,
  ',': /^(?:(0|[1-9]\d*)|([1-9]\d{0,2}(?:\.\d{3})+))(?:,(\d+))?$/,
};

const parse = (text) => NUMBER.exec(text.replace(/\u2212/g, '-'));
const possibleMarks = (digits) => Object.keys(SHAPES).filter((mark) => SHAPES[mark].test(digits));

// 1,234 is a thousand in one country and a decimal in another, so the numbers that can be read only one way decide for the whole
// document. The first column has no say: section numbers such as 2.1 stand there.
function decimalMark(pages) {
  const seen = new Set();
  for (const cell of pages.flatMap((p) => p.rows.flatMap((r) => r.slice(1)))) {
    const marks = possibleMarks(parse(cell)?.[5] || '');
    if (marks.length === 1) seen.add(marks[0]);
  }
  return seen.size === 1 ? [...seen][0] : null;
}

function toCell(text, documentMark) {
  const m = parse(text);
  if (!m) return text;
  const [, open, minus, currency, space, digits, tail, close] = m;
  const negative = [open, minus, tail === '-'].filter(Boolean).length;
  if (!open !== !close || negative > 1) return text;
  // Excel keeps 15 digits, and a long run without marks is an account or reference number
  if (digits.replace(/\D/g, '').length > 15 || /^\d{12,}$/.test(digits)) return text;
  const marks = possibleMarks(digits);
  const ambiguous = marks.length === 2 && /\D/.test(digits);
  const mark = ambiguous ? documentMark : marks[0];
  if (!mark) return text;
  const [, plain, grouped, decimals = ''] = SHAPES[mark].exec(digits);
  // money is not printed with three decimals (¥ 128,000 beside € 1.234,50), and 18- without decimals is the start of 18-layer
  if (ambiguous && currency && decimals || tail === '-' && !decimals) return text;
  const whole = plain || grouped.replace(/\D/g, '');
  const v = Number(`${negative ? '-' : ''}${whole}.${decimals}0e${tail === '%' ? -2 : 0}`);
  const sign = currency ? `"${currency}"${space ? '\\ ' : ''}` : '';
  const z = `${sign}${grouped ? '#,##0' : '0'}${decimals && `.${'0'.repeat(decimals.length)}`}${tail === '%' ? '%' : ''}`;
  // the brackets are quoted because SheetJS writes the plain form as a built-in format, which Excel shows as -1,234.56 in some regions
  if (open) return { t: 'n', v, z: `${z};"("${z}")"` };
  if (tail === '-') return { t: 'n', v, z: `${z};${z}"-"` };
  return z === '0' ? { t: 'n', v } : { t: 'n', v, z };
}

const MAX_TEXT = 32767;       // UTF-16 units in an Excel cell
const cut = (text) => (text.length > MAX_TEXT ? text.slice(0, MAX_TEXT).replace(/[\uD800-\uDBFF]$/, '') : text);

// `pages` are { page, rows, merges } from pdf_to_tables.py; a merge is [first row, first column, last row, last column].
function workbook(pages) {
  const XLSX = require('xlsx');
  const mark = decimalMark(pages);
  const wb = XLSX.utils.book_new();
  for (const { page, rows, merges } of pages) {
    const sheet = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((c) => (c ? toCell(cut(c), mark) : null))));
    // a line on its own runs on over the empty cells beside it, so it does not widen the first column of a table
    const shared = rows.filter((r) => r.length > 1);
    const widths = [];
    for (const r of shared.length ? shared : rows) r.forEach((c, i) => { widths[i] = Math.max(widths[i] || 8, Math.min(60, c.length)); });
    sheet['!cols'] = widths.map((w) => ({ wch: w + 2 }));
    sheet['!merges'] = merges.map(([r0, c0, r1, c1]) => ({ s: { r: r0, c: c0 }, e: { r: r1, c: c1 } }));
    XLSX.utils.book_append_sheet(wb, sheet, `Page ${page}`);
  }
  // ignoreEC hides Excel's "number stored as text" mark, the only sign that SUM will skip a cell that stayed text
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer', ignoreEC: false });
}

async function pdfToXlsx({ src, dir, base, engines, onProgress }) {
  return withTempFile('json', async (tmp) => {
    const reading = Date.now();
    await runHelper(engines.pdf, 'pdf_to_tables.py', [src, tmp], { src, onProgress });
    log('pdf to xlsx: read the pages in', log.took(reading));
    const building = Date.now();
    const pages = JSON.parse(fs.readFileSync(tmp, 'utf8'));
    const out = uniquePath(dir, base, 'xlsx');
    fs.writeFileSync(out, workbook(pages));
    log('pdf to xlsx: built', pages.length, 'sheets in', log.took(building));
    return [out];
  });
}

module.exports = { pdfToXlsx, workbook, decimalMark, toCell };
