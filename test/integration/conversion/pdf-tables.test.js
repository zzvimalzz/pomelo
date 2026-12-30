// SPDX-License-Identifier: AGPL-3.0-or-later
// The tables of a PDF in Excel: shaded rows, names beside the figures, signs, tables among text, stamps and turned pages.
// Needs the PDF engine (skipped without it).   node test/integration/conversion/pdf-tables.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const XLSX = require('xlsx');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const MAKE_PDF = `
import math, sys, pymupdf
doc = pymupdf.open()
def put(p, x, y, t, size=9, right=False, **look):
    p.insert_text((x - pymupdf.get_text_length(t, fontsize=size) if right else x, y), t, fontname=look.pop("fontname", "helv"), fontsize=size, **look)

# an invoice with every other row shaded, its row numbers half outside the shading, and a stamp across it
p = doc.new_page()
rows = [["#", "Item", "Qty", "Price"]] + [[str(n), t, q, a] for n, (t, q, a) in enumerate([("Paper", "2", "415.00"), ("Ink", "12", "38.50"), ("Desks", "6", "92.00"), ("Chairs", "9", "74.00"), ("Lamps", "1", "560.00")], 1)]
for r, row in enumerate(rows):
    y = 100 + 20 * r
    if r % 2 == 0:
        for a, b in zip([60, 74, 300, 380], [74, 300, 380, 500]):
            p.draw_rect(pymupdf.Rect(a, y, b, y + 20), color=None, fill=(0.9, 0.93, 1))
    put(p, 57, y + 13, row[0]); put(p, 80, y + 13, row[1]); put(p, 370, y + 13, row[2], right=True); put(p, 490, y + 13, row[3], right=True)
p.insert_text((280, 172), "PAID", fontsize=30, color=(1, 0, 0), morph=(pymupdf.Point(280, 172), pymupdf.Matrix(15)))

# only the figures are ruled, their names stand beside them, and their signs in columns of their own
p = doc.new_page()
names = ["Securities held", "Loans", "Bank premises", "Other assets of the bank"]
figures = [("2,812,378", "+", "27,917", "-", "262,078"), ("8,941", "+", "70", "+", "1,003"), ("720", "-", "9", "+", "79"), ("37,033", "+", "2,916", "-", "1,584")]
for a, b in ((250, 340), (340, 420), (420, 500)):
    p.draw_rect(pymupdf.Rect(a, 100, b, 172), color=(0, 0, 0), width=0.5)
for r, (name, row) in enumerate(zip(names, figures)):
    y = 113 + 17 * r
    put(p, 60, y, name)
    for x, t, right in zip((330, 350, 412, 430, 492), row, (True, False, True, False, True)):
        put(p, x, y, t, right=right)

# a table without rules between two columns of text
p = doc.new_page()
text = ("When a sensor sits in the open it hears much of what goes on round it, and the mast that carries it sways a little in high wind; readings of the first "
        "winter show this well. Later ones were taken indoors, at an even temperature, by two people who did not know which unit had been changed.").split()
for r in range(26):
    y = 80 + 13 * r + (6 if r > 11 else 0) + (6 if r > 15 else 0)
    if 12 <= r <= 15:
        for x, t in zip((70, 150, 210, 290, 400, 500), [("Method", "Error", "Mean", "Seconds", "Memory", "Share"), ("Baseline A", "0.412", "0.331", "12.4", "210", "82%"), ("Baseline B", "0.388", "0.302", "18.9", "340", "88%"), ("Proposed", "0.176", "0.141", "9.8", "190", "97%")][r - 12]):
            put(p, x, y, t)
    else:
        for x0 in (54, 315):
            words = (text[(r * 7 + x0) % 40:] + text)[:8]
            gap = (244 - sum(pymupdf.get_text_length(w, fontsize=9) for w in words)) / 7
            for w in words:
                put(p, x0, y, w)
                x0 += pymupdf.get_text_length(w, fontsize=9) + gap

# a menu, each price far from its dish and each dish far from the next
p = doc.new_page()
for r, (dish, price) in enumerate([("Harbour eggs", "RM 24"), ("Coconut oats", "RM 18"), ("Long black", "RM 14")]):
    put(p, 60, 120 + 90 * r, dish, 12); put(p, 500, 120 + 90 * r, price, 12, right=True); put(p, 60, 145 + 90 * r, "Made to order", 9)

# text drawn on its side, and a check mark of a font that is not in the file
p = doc.new_page()
for r, (a, b) in enumerate([("Name", "Rahman"), ("Born", "1990"), ("Stay", "2 years")]):
    p.insert_text((200 + 20 * r, 700), a, fontsize=10, rotate=90); p.insert_text((200 + 20 * r, 500), b, fontsize=10, rotate=90)
p = doc.new_page()
p.insert_text((60, 100), chr(0x34), fontname="zadb", fontsize=11); put(p, 80, 100, "Signed", 11)

# the letters of a text round a seal, each turned
p = doc.new_page()
put(p, 60, 100, "This certificate is awarded to the best of the class", 12)
for n, c in enumerate("CITYSCHOOL"):
    turn = -50 + 10 * n
    at = pymupdf.Point(300 + 60 * math.sin(math.radians(turn)), 300 - 60 * math.cos(math.radians(turn)))
    p.insert_text(at, c, fontsize=11, morph=(at, pymupdf.Matrix(-turn)))
doc.save(sys.argv[1])
`;

(async () => {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('PDF engine not installed: skipped'); return finish(); }
  const dir = tmp.dir('pdf-tables');
  const pdf = path.join(dir, 'tables.pdf');
  execFileSync(engines.pdf, ['-c', MAKE_PDF, pdf], { windowsHide: true });
  const [out] = await convert.convertFile(pdf, 'xlsx');
  const wb = XLSX.readFile(out);
  const sheet = (n) => XLSX.utils.sheet_to_json(wb.Sheets[`Page ${n}`], { header: 1 }).map((row) => Array.from(row, (c) => c ?? ''));
  const same = (what, got, wanted) => expect(what, JSON.stringify(got) === JSON.stringify(wanted), JSON.stringify(got));

  const invoice = sheet(1);
  same('a table whose rows are shaded by turns is one table, with its row numbers', invoice.filter((row) => row.length > 1),
    [['#', 'Item', 'Qty', 'Price'], [1, 'Paper', 2, 415], [2, 'Ink', 12, 38.5], [3, 'Desks', 6, 92], [4, 'Chairs', 9, 74], [5, 'Lamps', 1, 560]]);
  same('a stamp across it stands on its own', invoice.filter((row) => row.length === 1), [['PAID']]);
  same('names beside ruled figures are in their rows, and each figure has its sign', sheet(2),
    [['Securities held', 2812378, 27917, -262078], ['Loans', 8941, 70, 1003], ['Bank premises', 720, -9, 79], ['Other assets of the bank', 37033, 2916, -1584]]);
  expect('a plus stays in sight', wb.Sheets['Page 2'].C1.w === '+27,917', wb.Sheets['Page 2'].C1.w);
  same('a table between two columns of text keeps its columns', sheet(3).slice(sheet(3).findIndex((row) => row[0] === 'Method')).slice(0, 4),
    [['Method', 'Error', 'Mean', 'Seconds', 'Memory', 'Share'], ['Baseline A', 0.412, 0.331, 12.4, 210, 0.82], ['Baseline B', 0.388, 0.302, 18.9, 340, 0.88], ['Proposed', 0.176, 0.141, 9.8, 190, 0.97]]);
  same('a price far from its dish has a cell of its own', sheet(4).filter((row) => row.length > 1), [['Harbour eggs', 24], ['Coconut oats', 18], ['Long black', 14]]);
  same('a page of text on its side is read upright', sheet(5), [['Name', 'Rahman'], ['Born', 1990], ['Stay', '2 years']]);
  same('a check mark is no letter', sheet(6), [['\u2714 Signed']]);
  same('the letters round a seal are one text', sheet(7), [['This certificate is awarded to the best of the class'], ['CITYSCHOOL']]);

  const lying = path.join(dir, 'lying.pdf');
  fs.writeFileSync(lying, fs.readFileSync(pdf, 'latin1').replace(/\/Count 7\b/, '/Count 9999'), 'latin1');
  const [book] = await convert.convertFile(lying, 'xlsx');
  expect('a PDF that states more pages than it has is read all the same', XLSX.readFile(book).SheetNames.length === 7);
  finish();
})().catch((e) => { console.error(e); finish(1); });
