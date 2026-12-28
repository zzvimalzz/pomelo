// SPDX-License-Identifier: AGPL-3.0-or-later
// Pages of all sorts in Word: papers, forms, charts, web pages and scans, each drawn here with what makes it hard to rebuild.
// Needs the PDF engine (skipped without it).   node test/integration/conversion/pdf-pages.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const JSZip = require('jszip');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

// argv: a folder; writes one PDF for each kind of page
const MAKE_PDF = `
import os, sys, pymupdf
R, P = pymupdf.Rect, pymupdf.Point
BLACK, GREY, BLUE = (0, 0, 0), (0.6, 0.6, 0.6), (0.2, 0.4, 0.8)
text = ("When a sensor sits in the open it hears much of what goes on round it and the mast that carries it sways a little in high wind so the readings of the first winter "
        "show this well while later ones were taken indoors at an even temperature by two people who did not know which unit had been changed before the trial began").split()
def width(t, size, font="helv"):
    return pymupdf.get_text_length(t, fontname=font, fontsize=size)
def put(p, x, y, t, size=10, right=False, **look):
    p.insert_text((x - width(t, size, look.get("fontname", "helv")) if right else x, y), t, fontsize=size, **look)
def justified(p, x0, x1, y, n, pitch=13, size=10, skip=0, full=True):
    words = text[skip:] + text * 20
    for i in range(n):
        row = [words.pop(0)]
        while width(" ".join(row + words[:1]), size) <= x1 - x0:
            row.append(words.pop(0))
        gap = (x1 - x0 - sum(width(w, size) for w in row)) / (len(row) - 1) if full or i < n - 1 else 3
        x = x0
        for w in row:
            put(p, x, y + i * pitch, w, size)
            x += width(w, size) + gap
def picture(color, w=60, h=40):
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, w, h), False)
    pix.set_rect(pix.irect, color)
    pix.set_rect(pymupdf.IRect(0, 0, w // 2, h // 2), (20, 60, 90))
    return pix
def page(name):
    doc = pymupdf.open()
    made.append((name, doc))
    return doc.new_page(width=595, height=842)
made = []

p = page("columns")
justified(p, 50, 285, 80, 40)
justified(p, 310, 545, 80, 39, skip=9)

p = page("letters")
justified(p, 60, 535, 80, 4)
put(p, 60, 200, "Printed bold by its own outline", 12, render_mode=2, border_width=0.03, color=BLACK, fill=BLACK)
put(p, 60, 240, "Caf"); put(p, 60 + width("Caf", 10) + 1, 240, "\\u00b4"); put(p, 60 + width("Caf", 10), 240, "e")
put(p, 60, 270, "MM     DD     YYYY")
for t in ("MM  ", "MM     DD  "):
    put(p, 60 + width(t, 10), 270, "/")
put(p, 60, 300, "Covered by the photo")
p.insert_image(R(50, 280, 200, 380), pixmap=picture((200, 90, 40)), keep_proportion=False)
data = picture((200, 60, 40), 80, 80).tobytes("jpeg")
at = 2 + 2 + int.from_bytes(data[4:6], "big")
p.insert_image(R(300, 280, 400, 380), stream=data[:at] + bytes.fromhex("ffee000e") + b"Adobe" + bytes([0, 100, 0, 0, 0, 0, 0]) + data[at:])

p = page("lists")
for i, t in enumerate(("(i)", "(ii)", "(iii)")):
    put(p, 60, 80 + 16 * i, t, fontname="hebo"); put(p, 92, 80 + 16 * i, "Roman item number %d" % (i + 1))
for i in range(2):
    put(p, 60, 160 + 40 * i, "\\u2022"); put(p, 74, 160 + 40 * i, "A point whose words run on to the next line of the page, item %d," % (i + 1)); put(p, 60, 173 + 40 * i, "which starts under the bullet and not under the words")
justified(p, 60, 535, 300, 6)

p = page("ledger")
justified(p, 60, 535, 400, 12)
rows = [("Reserve balances", "2,812,378", "+ 27,917"), ("Loans", "8,941", "- 70"), ("Bank premises", "720", "+ 9"), ("Other assets", "37,033", "- 1,584")]
for x in (60, 220, 330, 440):
    p.draw_line((x, 90), (x, 162), color=BLACK, width=0.6)
for y in (90, 162):
    p.draw_line((60, y), (440, y), color=BLACK, width=0.6)
for i, (a, b, c) in enumerate(rows):
    y = 104 + 17 * i
    put(p, 64, y, a); put(p, 328.5, y, b, right=True); put(p, 438.5, y, c, right=True)
for i, cells in enumerate((("training data", "07+12", "07++12"), ("test data", "VOC 07 test", "VOC 12 test"), ("VGG-16", "73.2", "70.4"), ("ResNet-101", "76.4", "73.8"))):
    for k, t in enumerate(cells):                       # as LaTeX sets a table: no rule at the left, and a piece of each vertical rule for every row
        put(p, 90 + 61 * k - width(t, 8) / 2, 250.4 + 11.8 * i, t, 8)
    for x in (121.2, 182, 242.6):
        p.draw_line((x, 242.2 + 11.8 * i), (x, 253.8 + 11.8 * i), color=BLACK, width=0.4)
for y in (242, 253.9, 265.8, 289.2):
    p.draw_line((60, y), (242.6, y), color=BLACK, width=0.4)
for y in (340, 358, 376):                               # one figure in each cell
    p.draw_line((60, y), (300, y), color=BLACK, width=0.6)
for x in (60, 251, 300):
    p.draw_line((x, 340), (x, 376), color=BLACK, width=0.6)
for i, (a, b) in enumerate((("Balance sheet", "7,204,118"), ("Off the balance sheet", "1,061,350"))):
    put(p, 64, 353 + 18 * i, a); put(p, 299, 353 + 18 * i, b, right=True)

p = page("shaded")
put(p, 60, 60, "Tax rates by income", 12)
p.draw_line((60, -30), (300, -30), color=BLACK, width=1)
for r in range(40):
    y = 80 + 9 * r
    for c in range(6):
        if c % 2 == 0:
            p.draw_rect(R(60 + 80 * c, y, 140 + 80 * c, y + 9), color=None, fill=(0.85, 0.9, 0.95) if r % 2 else (0.95, 0.97, 1))
        put(p, 136 + 80 * c, y + 6.5, "%d,%03d" % (r + 1, 111 * c + r), 8, right=True)
for c in range(7):
    p.draw_line((60 + 80 * c, 80), (60 + 80 * c, 440), color=BLACK, width=0.5)
for y in (80, 440):
    p.draw_line((60, y), (540, y), color=BLACK, width=0.5)

p = page("references")
for x, first in ((50, 1), (302, 25)):
    for i in range(24):
        put(p, x, 80 + 24 * i, "%d." % (first + i), 9)
        for k in range(2):
            t = "Title of the work named here, with the place it was read"[k * 3:]
            while width(t, 9) < 225:
                t += "i" if width(t + "e", 9) > 228 else "e"
            put(p, x + 20, 80 + 24 * i + 11 * k, t, 9)

p = page("slide")
for i, (x, size, t) in enumerate(((60, 20, "First point"), (90, 17, "Smaller one"), (90, 17, "Smaller two"), (60, 20, "Second point"))):
    put(p, x, 90 + 26 * i, "\\u2022", size, fontname="ar", fontfile="C:/Windows/Fonts/arial.ttf"); put(p, x + 16, 90 + 26 * i, t, size)
justified(p, 60, 535, 230, 8, full=False)
put(p, 60, 380, "5 / 11")
for x in (60, 230):
    p.draw_rect(R(x, 420, x + 140, 480), color=None, fill=(0, 0.1, 0.4), radius=0.15)
    put(p, x + 40, 455, "Team %d" % x, color=(1, 1, 1))
p.insert_image(R(380, 545, 520, 645), pixmap=picture((230, 230, 230)), keep_proportion=False)
p.draw_rect(R(383, 549, 517, 641), color=(0.2, 0.4, 0.8), width=1)
put(p, 400, 600, "Framed words")
p.insert_image(R(60, 540, 160, 640), pixmap=picture((200, 90, 40), 100, 100))
at = p.read_contents().rindex(b"Do")
import math
ring = " ".join("%.2f %.2f %s" % (0.5 + 0.5 * math.cos(math.pi * k / 24), 0.5 + 0.5 * math.sin(math.pi * k / 24), "l" if k else "m") for k in range(48))
source = p.read_contents()
name = source.rindex(b"/", 0, at)
doc = p.parent
xref = p.get_contents()[-1]
stream = doc.xref_stream(xref)
doc.update_stream(xref, stream.replace(source[name:at + 2], (ring + " h W n ").encode() + source[name:at + 2]))

p = page("tiles")
justified(p, 60, 535, 80, 5)
for r, (a, b, c) in enumerate((("Revenue", "2,114", "1,987"), ("Cost of sales", "(1,300)", "(1,240)"), ("Gross profit", "814", "747"), ("Tax", "(90)", "(84)"))):
    for x0, x1 in ((60, 300), (300, 306), (306, 312), (312, 380), (380, 386), (386, 392), (392, 460)):
        p.draw_rect(R(x0, 200 + 18 * r, x1, 218 + 18 * r), color=None, fill=(0.8, 0.93, 1) if r % 2 == 0 else (1, 1, 1))
    put(p, 62, 213 + 18 * r, a); put(p, 376, 213 + 18 * r, b, right=True); put(p, 456, 213 + 18 * r, c, right=True)
    if r in (0, 2):
        put(p, 306, 213 + 18 * r, "$"); put(p, 386, 213 + 18 * r, "$")
for x in (306, 386):
    for y in (271.8, 273.3):
        p.draw_line((x, y), (x + 74, y), color=BLACK, width=0.75)

p = page("notes")
justified(p, 60, 415, 80, 20)
p.draw_rect(R(440, 100, 540, 180), color=None, fill=(1, 0.95, 0.75))
put(p, 446, 114, "Move this", 8)
p.add_ink_annot([[(450, 140), (480, 165), (520, 130)]])
p.add_polygon_annot([(450, 200), (530, 190), (520, 260), (460, 250)])
p.add_squiggly_annot(R(60, 162, 200, 175))

p = page("paper")
justified(p, 60, 535, 80, 6)
for i, t in enumerate(("Institute of Technology, Pasadena, California, United States", "University of Applied Physics, Hanover, Germany and Partners", "Department of Physics, Trento, Italy")):
    w = width(t, 10) + 6
    put(p, 297 - w / 2, 226 + 12 * i, str(i + 1), 6); put(p, 297 - w / 2 + 6, 230 + 12 * i, t)
for x, n in ((60, 40), (350, 30)):
    put(p, x, 400, "." * n)
put(p, 60, 440, "Signature"); put(p, 350, 440, "Date")

p = page("chart")
justified(p, 60, 535, 80, 5)
for i in range(5):
    p.draw_line((100, 300 + 30 * i), (400, 300 + 30 * i), color=GREY, width=0.5)
for i, h in enumerate((40, 90, 65, 110, 30)):
    p.draw_rect(R(120 + i * 55, 420 - h, 150 + i * 55, 420), color=None, fill=BLUE)
for i in range(120):
    p.draw_rect(R(60 + 3 * i, 520, 61 + 3 * i, 521), color=None, fill=BLACK)
put(p, 60, 540, "A dotted rule stands above this line")

p = page("diagram")
justified(p, 60, 535, 80, 5)
for i, t in enumerate(("Collect", "Clean", "Train", "Deploy")):
    y = 200 + (i % 2) * 90
    p.draw_rect(R(80 + 110 * i, y, 160 + 110 * i, y + 36), color=BLACK, fill=(0.95, 0.95, 0.8), width=1)
    put(p, 92 + 110 * i, y + 22, t)
    if i < 3:
        a, b = P(160 + 110 * i, y + 18), P(190 + 110 * i, 200 + (1 - i % 2) * 90 + 18)
        p.draw_line(a, b, color=BLACK, width=1)
        p.draw_polyline([b, b + (-7, -3), b + (-7, 4)], color=BLACK, fill=BLACK, closePath=True)
put(p, 60, 360, "Text under the diagram")

p = page("sheet")
p.insert_image(R(60, 40, 180, 90), pixmap=picture((10, 160, 90)), keep_proportion=False)
p.insert_image(R(60, 40, 200, 100), pixmap=picture((30, 30, 30)), keep_proportion=False)
justified(p, 60, 535, 200, 20)
t, at = "Sample invoice", P(90, 760)
p.insert_text(at, t, fontname="helv", fontsize=110, color=GREY, fill_opacity=0.3, morph=(at, pymupdf.Matrix(50)))

p = page("beside")
justified(p, 60, 535, 60, 3)
p.insert_image(R(425, 92, 535, 240), pixmap=picture((90, 160, 60)), keep_proportion=False)
justified(p, 60, 415, 99, 7)
for r in range(6):
    for c in range(3):
        p.draw_rect(R(60 + 110 * c, 200 + 20 * r, 170 + 110 * c, 220 + 20 * r), color=GREY, width=0.6)
        put(p, 66 + 110 * c, 214 + 20 * r, "Cell %d%d" % (r, c))
justified(p, 60, 535, 350, 10)

p = page("web")
justified(p, 60, 535, 40, 2)
p.insert_image(R(430, 80, 540, 190), pixmap=picture((90, 160, 60)), keep_proportion=False)
justified(p, 60, 415, 90, 5)
put(p, 60, 158, "Members of the council")
for r in range(8):
    for c in range(3):
        p.draw_rect(R(60 + 110 * c, 170 + 20 * r, 170 + 110 * c, 190 + 20 * r), color=GREY, width=0.6)
        put(p, 66 + 110 * c, 184 + 20 * r, "Cell %d%d" % (r, c))
p.insert_image(R(430, 400, 540, 480), pixmap=picture((160, 200, 230)), keep_proportion=False)
put(p, 440, 440, "Map credit", 8)
justified(p, 60, 415, 400, 12)
for i in range(3):
    p.draw_rect(R(66, 603 + 14 * i, 68.4, 605.4 + 14 * i), color=None, fill=BLACK)
    put(p, 76, 608 + 14 * i, "Point drawn as a small square %d" % i)

p = page("foot")
justified(p, 60, 535, 90, 55, pitch=13)
put(p, 60, 826, "Printed from a web page", 8)

p = page("turned")
justified(p, 60, 535, 400, 12)
for r in range(3):
    for c in range(4):
        p.draw_rect(R(60 + 90 * c, 100 + 60 * r, 150 + 90 * c, 160 + 60 * r), color=BLACK, width=0.6)
        if c:
            put(p, 70 + 90 * c, 132 + 60 * r, "Value %d%d" % (r, c))
    p.insert_text((108, 154 + 60 * r), "Group %d" % (r + 1), fontname="helv", fontsize=10, rotate=90)

# a scan: the print is Times with some words in bold, its text layer is in another font and lacks a blank
source = pymupdf.open(); q = source.new_page(width=595, height=842)
page_words = []
y = 90
for n in range(22):
    x = 70
    for k in range(11):
        w = text[(n * 11 + k) % len(text)]
        font = "tibo" if n == 4 and k in (2, 3, 4) else "tiro"
        q.insert_text((x, y), w, fontname=font, fontsize=11)
        page_words.append((n, k, x, y, w, width(w, 11, font)))
        x += width(w, 11, font) + 2.75
    y += 16
p = page("scan")
p.insert_image(p.rect, pixmap=q.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY))
for n, k, x, y, w, wide in page_words:
    p.insert_text((x, y), w, fontname="helv", fontsize=11 * wide / width(w, 11), render_mode=3)

for name, doc in made:
    doc.save(os.path.join(sys.argv[1], name + ".pdf"))
`;

const textOf = (part) => [...part.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)].map((m) => m[1] ?? '\t').join('');

const read = async (docx) => {
  const zip = await JSZip.loadAsync(fs.readFileSync(docx));
  const xml = await zip.file('word/document.xml').async('string');
  const numbering = await zip.file('word/numbering.xml')?.async('string') || '';
  const styles = await zip.file('word/styles.xml').async('string');
  const paragraphs = [...xml.matchAll(/<w:p(?: [^>]*)?>(?:(?!<w:p[ >]).)*?<\/w:p>/gs)].map((m) => ({ xml: m[0], text: textOf(m[0]) }));
  const media = await Promise.all(zip.file(/^word\/media\//).map((f) => f.async('nodebuffer')));
  return { xml, numbering, styles, media, text: textOf(xml), para: (word) => paragraphs.find((p) => p.text.includes(word)) || { xml: '', text: '' }, paragraphs };
};

(async () => {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('PDF engine not installed: skipped'); return finish(); }
  const dir = tmp.dir('pdf-pages');
  execFileSync(engines.pdf, ['-W', 'ignore', '-c', MAKE_PDF, dir], { windowsHide: true });
  const word = async (name) => read((await convert.convertFile(path.join(dir, `${name}.pdf`), 'docx'))[0]);
  const count = (d, pattern) => (d.xml.match(pattern) || []).length;
  const cells = (d, n) => [...[...d.xml.matchAll(/<w:tbl[ >].*?<\/w:tbl>/gs)][n][0].matchAll(/<w:tr[ >].*?<\/w:tr>/gs)]
    .map((row) => [...row[0].matchAll(/<w:tc>.*?<\/w:tc>/gs)].map((c) => textOf(c[0].replace(/<w:br\/>/g, '<w:t>|</w:t>').replace(/<\/w:p><w:p>/g, '<w:t>|</w:t>'))));
  const same = (what, got, wanted) => expect(what, JSON.stringify(got) === JSON.stringify(wanted), JSON.stringify(got));

  let d = await word('columns');
  expect('two columns of nearly the same height are parted by a break, so Word does not balance them', count(d, /w:type="column"/g) === 1);

  d = await word('letters');
  expect('text with an outline in its own colour is bold', /<w:b\/>/.test(d.para('Printed bold').xml));
  expect('an accent drawn beside its letter becomes one letter', !!d.para('Caf\u00e9').text, d.text.slice(-60));
  expect('a mark printed on the blanks of a line stands between its words', /^MM\s*\/\s*DD\s*\/\s*YYYY$/.test(d.para('YYYY').text), d.para('YYYY').text);
  expect('text under a picture is kept as hidden text', /<w:vanish\/>/.test(d.para('Covered by').xml));
  expect('a JPEG stored as RGB carries no marker that Word ignores', d.media.every((m) => !m.includes('Adobe\0d\0\0\0\0\0')));

  d = await word('lists');
  expect('roman numbers in brackets are one list', new Set([1, 2, 3].map((n) => /<w:numId w:val="(\d+)"/.exec(d.para(`Roman item number ${n}`).xml)?.[1])).size === 1 && /<w:numFmt w:val="lowerRoman"\/>/.test(d.numbering));
  expect('its numbers are bold as in the PDF', /<w:lvlText w:val="\(%1\)"\/>(?:(?!<\/w:lvl>).)*<w:b\/>/.test(d.numbering));
  expect('a bullet whose next line starts under it is a list item', [1, 2].every((n) => /<w:numPr>/.test(d.para(`item ${n},`).xml)));

  d = await word('ledger');
  same('a sign before a figure is no bullet, and every figure stays in its cell', cells(d, 0),
    [['Reserve balances|Loans|Bank premises|Other assets', '2,812,378|8,941|720|37,033', '+ 27,917|- 70|+ 9|- 1,584']]);
  expect('figures that end at the edge of their cell are set right', /<w:jc w:val="right"\/>/.test(d.para('1,061,350').xml));
  same('a table without a rule at its left keeps its column of labels', cells(d, 1).map((row) => row.length), [3, 3, 3]);

  d = await word('shaded');
  same('a column shaded in every other place has a cell for each figure', cells(d, 0).map((row) => row.filter(Boolean).length), Array(40).fill(6));
  expect('its rows are no taller than in the PDF', [...d.xml.slice(d.xml.indexOf('<w:tbl>')).matchAll(/w:line="(\d+)" w:lineRule="auto"/g)].filter((m) => m[1] <= 240).length >= 240);
  expect('a rule outside the page is left out', !/<wp:anchor/.test(d.xml) && !/<w:pBdr>/.test(d.xml));

  d = await word('references');
  expect('two columns set close together stay apart', [1, 24, 25, 48].every((n) => !/\t.*\t/.test(d.para(`${n}.`)?.text ?? '')) && /<w:cols [^>]*w:num="2"/.test(d.xml));

  d = await word('slide');
  expect('large lines with a bullet are list items', ['First', 'Smaller one', 'Smaller two', 'Second'].every((w) => /<w:numPr>/.test(d.para(w).xml)));
  expect('the blanks round a stroke between figures are kept', d.para('11').text === '5 / 11', d.para('11').text);
  expect('rounded boxes side by side stay round', count(d, /prst="roundRect"/g) === 2);
  expect('a photo cut round by short lines is an ellipse', count(d, /prst="ellipse"/g) === 1);
  expect('a frame drawn on a picture is kept round its words', /<w:top w:val="single"[^>]*w:color="3366CC"/.test(d.xml));

  d = await word('tiles');
  same('the tiles of a company report are one table', (d.xml.includes('<w:tbl') ? cells(d, 0) : []).map((row) => row.join(';').replace(/[|\t ]/g, '')), ['Revenue;$;2,114;$;1,987', 'Costofsales;;(1,300);;(1,240)', 'Grossprofit;$;814;$;747', 'Tax;;(90);;(84)']);

  expect('two rules close together under a total are a double border', /<w:bottom w:val="double"/.test(d.xml));

  d = await word('notes');
  const pictures = count(d, /<pic:pic /g) + count(d, /<pic:pic>/g);
  const long = d.xml.replace(/<w:drawing>.*?<\/w:drawing>/gs, '').split('</w:p>').filter((q) => textOf(q).length > 60);
  expect('drawings that a reader put on the page stand over it and part no paragraph', pictures === 3 && count(d, /behindDoc="0" locked="1"/g) === 1 && long.length === 1, `${pictures} pictures, ${long.length} paragraphs`);

  d = await word('paper');
  expect('each address of a paper is a paragraph', ['Institute', 'University', 'Department'].every((w) => d.para(w).text.split(',').length <= 4 && !/United States.*Hanover|Partners.*Trento/s.test(d.para(w).text)));
  expect('two dotted lines side by side stay apart', /\.{40}\t\.{30}/.test(d.para('....').text), d.para('....').text);

  d = await word('chart');
  expect('a chart is one picture with its grid lines, and the dotted rule is a dotted border', d.media.length === 1 && /<w:bottom w:val="dotted"/.test(d.xml));

  d = await word('diagram');
  expect('boxes joined by arrows are one picture with their words on it as text', d.media.length === 1 && !/<w:tbl[ >]/.test(d.xml) && count(d, /<w:txbxContent>/g) === 4
    && ['Collect', 'Clean', 'Train', 'Deploy'].every((w) => d.para(w).text === w));

  d = await word('sheet');
  expect('a picture under a later one is written once', d.media.length === 2, `${d.media.length} pictures`);
  expect('a watermark across the page is one text box, wide enough for its words', count(d, /<w:txbxContent>/g) === 1 && d.para('Sample').text === 'Sample invoice' && /<wps:bodyPr wrap="square"/.test(d.xml));

  d = await word('beside');
  expect('a photo beside the start of a table is placed on the page and wraps nothing', !/<wp:wrapSquare/.test(d.xml));

  d = await word('web');
  expect('a label on a picture beside text is a text box and no frame', !/<w:framePr /.test(d.xml) && /<w:txbxContent>(?:(?!<\/w:txbxContent>).)*Map credit/s.test(d.xml));
  expect('a small square drawn as a bullet is a round bullet and no check box', /<w:lvlText w:val="\u2022"\/>/.test(d.numbering) && !d.text.includes('\u2612'));

  d = await word('foot');
  expect('the last line of the body stays in its paragraph, and only the footer is a frame', count(d, /<w:framePr /g) === 1);

  d = await word('turned');
  expect('text on its side is a text box with turned text', count(d, /<wps:bodyPr vert="vert270"/g) === 3 && cells(d, 0).length === 3);

  d = await word('scan');
  const runs = [...d.xml.matchAll(/<w:r>.*?<\/w:r>/gs)].map((m) => ({ xml: m[0], text: textOf(m[0]) })).filter((r) => r.text.trim());
  expect('the text of a scan has the font family and the size of the print', /w:ascii="Times New Roman"/.test(d.xml + d.styles) && !/w:ascii="Arial"/.test(d.xml));
  const bold = runs.filter((r) => /<w:b\/>/.test(r.xml)).map((r) => r.text.trim()).join(' ');
  expect('and is bold only where the print is', bold.includes('temperature by') && 'even temperature by'.includes(bold), bold);
  finish();
})().catch((e) => { console.error(e); finish(1); });
