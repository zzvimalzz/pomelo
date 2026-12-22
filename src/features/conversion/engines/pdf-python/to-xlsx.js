// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Excel through the Python helper: the tables it finds, or the text as rows, one sheet each. A printed number becomes a number
// cell only when its value is certain, with a format that shows it as printed; anything else stays text.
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
function decimalMark(tables) {
  const seen = new Set();
  for (const cell of tables.flatMap((t) => t.rows.flatMap((r) => r.slice(1)))) {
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

async function pdfToXlsx({ src, dir, base, engines, onProgress }) {
  const XLSX = require('xlsx');
  return withTempFile('json', async (tmp) => {
    const reading = Date.now();
    await runHelper(engines.pdf, 'pdf_to_tables.py', [src, tmp], { src, onProgress });
    log('pdf to xlsx: read the pages in', log.took(reading));
    const building = Date.now();
    const tables = JSON.parse(fs.readFileSync(tmp, 'utf8'));
    if (!tables.length) throw new Error('This PDF has no text to put in a spreadsheet');
    const mark = decimalMark(tables);
    const wb = XLSX.utils.book_new();
    for (const t of tables) {
      const sheet = XLSX.utils.aoa_to_sheet(t.rows.map((r) => r.map((c) => toCell(c, mark))));
      sheet['!cols'] = Array.from({ length: Math.max(...t.rows.map((r) => r.length)) }, (_, i) => ({ wch: Math.min(60, Math.max(8, ...t.rows.map((r) => (r[i] ?? '').length)) + 2) }));
      XLSX.utils.book_append_sheet(wb, sheet, t.kind === 'text' ? `P${t.page} text` : `P${t.page} T${t.index}`);
    }
    const out = uniquePath(dir, base, 'xlsx');
    // ignoreEC hides Excel's "number stored as text" mark, the only sign that SUM will skip a cell that stayed text
    fs.writeFileSync(out, XLSX.write(wb, { bookType: 'xlsx', type: 'buffer', ignoreEC: false }));
    log('pdf to xlsx: built', tables.length, 'sheets in', log.took(building));
    return [out];
  });
}

module.exports = { pdfToXlsx, decimalMark, toCell };
