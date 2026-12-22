// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Excel: which printed numbers become number cells, how they look, and how a document's decimal mark is found.
const XLSX = require('xlsx');
const { decimalMark, toCell } = require('../../../src/features/conversion/engines/pdf-python/to-xlsx');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const number = (text, mark, value, shown = text) => {
  const c = toCell(text, mark);
  const looks = c.t === 'n' ? XLSX.SSF.format(c.z || 'General', c.v) : 'text';
  expect(`${text} is ${value}, shown as ${shown}`, c.v === value && looks === shown, `${c.v} ${looks}`);
};
const text = (t, mark) => expect(`${t} stays text`, toCell(t, mark) === t, JSON.stringify(toCell(t, mark)));
const markOf = (...cells) => decimalMark([{ rows: cells.map((c) => ['', c]) }]);

console.log('numbers that can be read one way only');
number('42', null, 42);
number('-3.5', null, -3.5);
number('0.323', null, 0.323);
number('5.10', null, 5.1);
number('12,345,678', null, 12345678);
number('1,234.56', null, 1234.56);
number('12.345.678', null, 12345678, '12,345,678');
number('1.234,56', null, 1234.56, '1,234.56');
number('7,25', null, 7.25, '7.25');
number('\u22125', null, -5, '-5');

console.log('signs, brackets, percentages and currencies');
number('(1,234.56)', null, -1234.56);
number('323.35-', null, -323.35);
number('12.5%', null, 0.125);
number('-3%', null, -0.03);
number('$1,234.56', null, 1234.56);
number('-$5', null, -5);
number('($5.00)', null, -5);
number('RM 500.00', null, 500);
number('€ 99', null, 99);
number('£5', null, 5);
number('¥300', null, 300);
expect('brackets use no built-in format, which Excel shows by region', !Object.values(XLSX.SSF.get_table()).includes(toCell('(1,234.56)', null).z));

console.log('1,234 and 1.234 follow the document');
number('1,234', '.', 1234);
number('1,234', ',', 1.234, '1.234');
number('1.234', ',', 1234, '1,234');
number('1.234', '.', 1.234);
number('$69,958', '.', 69958);
text('1,234', null);
text('1.234', null);
text('(1,200)', null);
text('¥ 128,000', ',');

console.log('everything else stays as it is printed');
for (const t of ['', '00123', '1234567890123456', '123456789012', '0.1234567890123456', '+60 12-345 6789', '2026-12-21', '21/12/2026', '3/4', '1e5', 'N/A', '24.91\u00b2', '1,23,456', '12,34.5', '(5', '5)', '(-5)', '-5-', '5 000', '18-', '.', '-', '$', '%', 'RM']) text(t, '.');

console.log('the decimal mark of a document');
expect('two marks with the point last', markOf('1,234.56', '1,234') === '.');
expect('two marks with the comma last', markOf('1.234,56', '1.234') === ',');
expect('one or two decimals', markOf('12.5%') === '.' && markOf('12,5') === ',');
expect('three decimals after a lone 0 or a long number', markOf('0.323') === '.' && markOf('0,323') === ',' && markOf('1234.567') === '.');
expect('repeated thousands', markOf('12,345,678') === '.' && markOf('12.345.678') === ',');
expect('no evidence, or both kinds, gives none', markOf('1,234', '1.234', '42') === null && markOf('12.5', '7,25') === null);
expect('a number inside a sentence is no evidence', markOf('see (10,11) above', '31.12 of them') === null);
expect('a section number in the first column is no evidence', decimalMark([{ rows: [['2.1', '1.234']] }]) === null);

finish();
