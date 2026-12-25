// SPDX-License-Identifier: AGPL-3.0-or-later
// Spreadsheets: a CSV keeps every value as it was typed, dates in JSON stay on their day, and a sheet with far-apart cells is refused quickly.
process.env.TZ = 'Asia/Kuala_Lumpur';                 // east of UTC, where a date written in UTC lands on the day before
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const spreadsheets = require('../../../src/features/conversion/engines/builtin/spreadsheets');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const dir = tmp.dir('spreadsheets');
const same = (what, got, wanted) => expect(what, JSON.stringify(got) === JSON.stringify(wanted), JSON.stringify(got));
const convert = async (src, to) => (await spreadsheets.run({ src, from: path.extname(src).slice(1), to, dir, base: `out-${path.basename(src, path.extname(src))}` }))[0];
const put = (name, data) => { const file = path.join(dir, name); fs.writeFileSync(file, data); return file; };
const json = async (src) => JSON.parse(fs.readFileSync(await convert(src, 'json'), 'utf8'));
const sheetOf = (file) => { const book = XLSX.readFile(file); return book.Sheets[book.SheetNames[0]]; };
const reason = (promise) => promise.then(() => '', (e) => e.message);

const KEPT = ['007', '0123456789', '03/04/2026', '2026-04-03', '12345678901234567890', '4111111111111111', '1e5', '5%', '-0', ' 7 ', '=1+1', '=HYPERLINK("http://example.com")', '+5', 'true'];
const NUMBERS = ['12', '-5', '0', '0.1', '1234567.25'];

(async () => {
  const quoted = (v) => `"${v.replace(/"/g, '""')}"`;
  const csv = put('values.csv', `value\n${[...KEPT, ...NUMBERS, 'TRUE', '1.50', '123456789012'].map(quoted).join('\n')}\n`);

  console.log('CSV to Excel');
  for (const to of ['xlsx', 'xls', 'ods']) {
    const sheet = sheetOf(await convert(csv, to));
    const cells = XLSX.utils.sheet_to_json(sheet, { header: 1 }).slice(1).flat();
    same(`${to}: a value that would change as a number stays text`, cells.slice(0, KEPT.length), KEPT);
    expect(`${to}: no cell is a formula`, Object.keys(sheet).every((at) => !sheet[at].f));
    same(`${to}: a plain number is a number, and TRUE is a truth value`, cells.slice(KEPT.length, KEPT.length + 6), [...NUMBERS.map(Number), true]);
  }
  const shown = XLSX.utils.sheet_to_json(sheetOf(await convert(csv, 'xlsx')), { header: 1 }).slice(-2).flat();
  same('xlsx: 1.50 and a long number are numbers', shown, [1.5, 123456789012]);
  const back = fs.readFileSync(await convert(await convert(csv, 'xlsx'), 'csv'), 'utf8').replace(/^\uFEFF/, '');
  same('CSV to Excel and back gives the same values', XLSX.utils.sheet_to_json(XLSX.read(back, { type: 'string', raw: true }).Sheets.Sheet1, { header: 1 }).slice(1).flat(), [...KEPT, ...NUMBERS, 'TRUE', '1.50', '123456789012']);

  console.log('CSV to JSON');
  same('only what reads the same is a number', (await json(csv)).map((row) => row.value), [...KEPT, ...NUMBERS.map(Number), true, '1.50', 123456789012]);

  console.log('dates');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['day', 'n'], [new Date(2026, 3, 3), 4]], { cellDates: true, dateNF: 'yyyy-mm-dd' }), 'Days');
  for (const [ext, bookType] of [['xlsx', 'xlsx'], ['xls', 'biff8'], ['ods', 'ods']]) {
    const file = put(`days-${ext}.${ext}`, XLSX.write(book, { bookType, type: 'buffer', cellDates: true }));
    const [, line] = fs.readFileSync(await convert(file, 'csv'), 'utf8').split('\n');
    const [row] = await json(file);
    expect(`${ext}: a date in JSON is the one the sheet shows, as in CSV`, `${row.day},${row.n}` === line && /0?3/.test(row.day) && row.n === 4, `${JSON.stringify(row)} ${line}`);
  }

  console.log('a sheet whose range is far larger than its cells');
  const small = XLSX.write({ SheetNames: ['Far'], Sheets: { Far: XLSX.utils.aoa_to_sheet([['Name', 'Qty'], ['Widget', 42]]) } }, { bookType: 'xlsx', type: 'buffer' });
  const withPart = async (change) => {
    const zip = await JSZip.loadAsync(small);
    const part = 'xl/worksheets/sheet1.xml';
    zip.file(part, change(await zip.file(part).async('string')).replace(/<dimension ref="[^"]*"/, '<dimension ref="A1:XFD1048576"'));
    return zip.generateAsync({ type: 'nodebuffer' });
  };
  const wrong = put('wrong-size.xlsx', await withPart((xml) => xml));
  same('a file that only says it is that large converts', await json(wrong), [{ Name: 'Widget', Qty: 42 }]);
  const apart = put('apart.xlsx', await withPart((xml) => xml.replace('</sheetData>', '<row r="1048576"><c r="XFD1048576"><v>1</v></c></row></sheetData>')));
  for (const to of ['csv', 'json', 'html', 'xls']) {
    const began = Date.now();
    const why = await reason(convert(apart, to));
    expect(`${to}: one with cells at both ends is refused with a reason, at once`, why.includes('too large to convert') && Date.now() - began < 3000, `${Date.now() - began} ms ${why}`);
  }
  finish();
})().catch((e) => { console.error(e); finish(2); });
