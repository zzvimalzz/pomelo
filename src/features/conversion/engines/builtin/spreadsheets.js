// SPDX-License-Identifier: AGPL-3.0-or-later
// Built-in converters for spreadsheets: XLSX, XLS, ODS, CSV and TSV (SheetJS) to each other, to JSON, HTML and PDF.
const fs = require('fs');
const { uniquePath } = require('../../engine-kit/outputs');
const { extsInGroup } = require('../../catalog/formats');
const { wrapHtml } = require('../../lib/html');
const { htmlToPdf } = require('../../lib/print-pdf');
const { escapeHtml: esc } = require('#shared/core/text');
const { readText } = require('#shared/node/fs');

const SHEET_EXT = extsInGroup('sheet');
// SheetJS visits every cell of a sheet's range, empty ones too, at about a second for a million, and nothing else converts meanwhile.
const MAX_EMPTY = 10e6;
const PLAIN_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;
// Excel keeps 15 digits of a number, and shows 11 characters of one that has no format.
const EXCEL_DIGITS = 15;
const EXCEL_SHOWN = 11;

// Turns the text of a CSV into a number or TRUE and FALSE only where it still reads the same afterwards. `formats` says that the file
// written can hold a number format, which is what keeps the last zero of 1.50.
function typeCells(sheet, formats) {
  for (const at in sheet) {
    if (at[0] === '!') continue;
    const cell = sheet[at];
    const text = cell.v;
    if (text === 'TRUE' || text === 'FALSE') { cell.t = 'b'; cell.v = text === 'TRUE'; }
    if (!PLAIN_NUMBER.test(text) || (text.length > EXCEL_DIGITS && text.replace(/\D/g, '').length > EXCEL_DIGITS)) continue;
    const value = Number(text);
    const same = String(value) === text;
    if ((!same && !formats) || Object.is(value, -0)) continue;
    cell.t = 'n';
    cell.v = value;
    if (!same || text.length > EXCEL_SHOWN) cell.z = text.replace(/^-/, '').replace(/^\d+/, '0').replace(/\d/g, '0');
  }
}

// Brings a sheet's range down to the cells that are there, when it is far larger, and refuses one that is still mostly empty.
function trimRange(XLSX, sheet) {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  const size = () => (range.e.r - range.s.r + 1) * (range.e.c - range.s.c + 1);
  if (size() <= MAX_EMPTY) return;
  const cells = Object.keys(sheet).filter((at) => at[0] !== '!').map(XLSX.utils.decode_cell);
  range.e = cells.reduce((end, { r, c }) => ({ r: Math.max(end.r, r), c: Math.max(end.c, c) }), range.s);
  if (size() - cells.length > MAX_EMPTY) throw new Error('This sheet is too large to convert: a cell far from the others leaves millions of empty ones between them');
  sheet['!ref'] = XLSX.utils.encode_range(range);
}

function readWorkbook(src, from) {
  const XLSX = require('xlsx');
  if (from === 'xlsx' || from === 'ods') {         // both are ZIP packages; anything else is a renamed file, not a workbook
    const head = Buffer.alloc(2);
    const fd = fs.openSync(src, 'r');
    try { fs.readSync(fd, head, 0, 2, 0); } finally { fs.closeSync(fd); }
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw new Error(`This is not a valid .${from} file`);
  }
  if (from === 'csv' || from === 'tsv') {
    let t = readText(src);
    const head = t.split('\n', 1)[0];
    const FS = [',', ';', '\t', '|'].map((c) => [c, head.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
    return XLSX.read(t, { type: 'string', FS: from === 'tsv' ? '\t' : FS, raw: true });
  }
  return XLSX.readFile(src, { cellDates: true });
}

const safe = (s) => String(s).replace(/[\\/:*?"<>|]/g, '_').trim() || 'Sheet';

function sheetsToHtml(wb, title) {
  const XLSX = require('xlsx');
  const many = wb.SheetNames.length > 1;
  const css = 'td{font-size:9pt}th,td{white-space:nowrap}h2{break-before:page}h2:first-child{break-before:auto}';
  const body = wb.SheetNames.map((n) => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' });
    const table = `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    return (many ? `<h2>${esc(n)}</h2>` : '') + table;
  }).join('');
  return wrapHtml(body, title, css);
}

async function run({ src, from, to, dir, base }) {
  const XLSX = require('xlsx');
  const wb = readWorkbook(src, from);
  const sheets = Object.values(wb.Sheets);
  for (const sheet of sheets) trimRange(XLSX, sheet);
  const typed = from === 'csv' || from === 'tsv';
  if (typed && ['xlsx', 'xls', 'ods', 'json'].includes(to)) typeCells(sheets[0], to === 'xlsx' || to === 'xls');
  if (to === 'xlsx' || to === 'xls' || to === 'ods') {
    const out = uniquePath(dir, base, to);
    fs.writeFileSync(out, XLSX.write(wb, { bookType: to === 'xls' ? 'biff8' : to, type: 'buffer', cellDates: true }));
    return [out];
  }
  if (to === 'csv' || to === 'tsv') {
    const FS = to === 'tsv' ? '\t' : ',';
    return wb.SheetNames.map((n) => {
      const out = uniquePath(dir, wb.SheetNames.length > 1 ? `${base} - ${safe(n)}` : base, to);
      fs.writeFileSync(out, '\uFEFF' + XLSX.utils.sheet_to_csv(wb.Sheets[n], { FS }), 'utf8');   // BOM: Excel opens UTF-8 correctly
      return out;
    });
  }
  if (to === 'json') {
    // JSON.stringify would write a date in UTC, which can be the day before.
    if (!typed) for (const sheet of sheets) for (const at in sheet) if (sheet[at].t === 'd') sheet[at] = { t: 's', v: XLSX.utils.format_cell(sheet[at]) };
    const data = Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null })]));
    const out = uniquePath(dir, base, 'json');
    fs.writeFileSync(out, JSON.stringify(wb.SheetNames.length === 1 ? data[wb.SheetNames[0]] : data, null, 2), 'utf8');
    return [out];
  }
  const html = sheetsToHtml(wb, base);
  const out = uniquePath(dir, base, to);
  if (to === 'html') { fs.writeFileSync(out, html, 'utf8'); return [out]; }
  const widest = Math.max(...wb.SheetNames.map((n) => XLSX.utils.decode_range(wb.Sheets[n]['!ref'] || 'A1').e.c + 1));
  await htmlToPdf(html, out, { landscape: widest > 7 });
  return [out];
}

const SHEET_TO = ['xlsx', 'xls', 'ods', 'csv', 'tsv', 'html', 'json', 'pdf'];

module.exports = { reads: (from) => SHEET_EXT.includes(from), writes: () => SHEET_TO, run };
