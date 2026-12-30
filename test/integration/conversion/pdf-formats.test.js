// SPDX-License-Identifier: AGPL-3.0-or-later
// A PDF into every other format: Markdown, HTML, text, EPUB, Excel, PowerPoint, RTF, and the progress they report.
// Needs the PDF engine (skipped without it).   node test/integration/conversion/pdf-formats.test.js
// Scores on real-world pages: test/fidelity/formats.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const convert = require('../../../src/features/conversion');

const { expect, failed } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

// A two-page PDF: a title, a paragraph with a link, bullets, a ruled table, a coloured banner with white text, a picture.
const MAKE_PDF = `
import sys, pymupdf
doc = pymupdf.open()
p = doc.new_page(width=595, height=842)
p.draw_rect(pymupdf.Rect(40, 30, 555, 100), color=None, fill=(0.1, 0.2, 0.45))
p.insert_text((60, 78), "Quarterly Report", fontname="hebo", fontsize=26, color=(1, 1, 1))
p.insert_text((60, 140), "Revenue", fontname="hebo", fontsize=16)
p.insert_text((60, 165), "Revenue grew 18% while costs stayed flat. Write to", fontname="helv", fontsize=11)
p.insert_text((60, 181), "team@example.com", fontname="heit", fontsize=11, color=(0, 0, 0.8))
p.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(60, 170, 160, 185), "uri": "mailto:team@example.com"})
for i, t in enumerate(["Opened the Jakarta office", "Renewed every enterprise contract", "Shipped the new console"]):
    p.insert_text((60, 215 + i * 18), "\\u2022", fontname="helv", fontsize=11)
    p.insert_text((78, 215 + i * 18), t, fontname="helv", fontsize=11)
x0, y0, cw, rh = 60, 300, 120, 24
rows = [["Region", "2025", "2026"], ["Asia", "41", "52"], ["Europe", "29", "33"], ["Americas", "12", "19"]]
for r in range(5):
    p.draw_line((x0, y0 + r * rh), (x0 + 3 * cw, y0 + r * rh), color=(0, 0, 0), width=1)
for c in range(4):
    p.draw_line((x0 + c * cw, y0), (x0 + c * cw, y0 + 4 * rh), color=(0, 0, 0), width=1)
for r, row in enumerate(rows):
    for c, v in enumerate(row):
        p.insert_text((x0 + c * cw + 8, y0 + r * rh + 16), v, fontname="helv", fontsize=11)
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 160, 90), False); pix.set_rect(pix.irect, (230, 120, 60))
p.insert_image(pymupdf.Rect(60, 450, 220, 540), pixmap=pix)
p2 = doc.new_page(width=595, height=842)
p2.insert_text((60, 100), "Second page", fontname="hebo", fontsize=16)
p2.insert_text((60, 130), "More words live on the second page of this report.", fontname="helv", fontsize=11)
doc.save(sys.argv[1])
`;

const MAKE_PLAIN = `
import sys, pymupdf
doc = pymupdf.open(); p = doc.new_page()
p.insert_text((60, 100), "Just a short note with no table at all.", fontname="helv", fontsize=11)
doc.save(sys.argv[1])
`;

// Three pages without a rule on them: a statement (one amount in "Paid in", a raised note mark after a number, a heading printed twice for
// weight), the same table on a page that is stored on its side and shown turned, and two sentences. Then a ruled table
// whose heading is ruled in part, with a last row that is one cell.
const MAKE_STATEMENT = `
import sys, pymupdf
doc = pymupdf.open()
def right(p, x, y, t):
    p.insert_text((x - pymupdf.get_text_length(t, "helv", 10), y), t, fontname="helv", fontsize=10)
rows = [["01/03/2026", "Opening balance", "", "", "$12,500.00"], ["04/03/2026", "Office rent", "$1,234", "", "$11,266.00"],
        ["09/03/2026", "Client payment", "", "$8,010.50", "$19,276.50"], ["15/03/2026", "Paper and ink", "$86.40", "", "$19,190.10"],
        ["28/03/2026", "Card fees", "$24.91", "", "$19,165.19"]]
def table(p, note=""):
    p.insert_text((60, 100), "Date", fontname="helv", fontsize=10)
    p.insert_text((150, 100), "Details", fontname="helv", fontsize=10)
    for x, t in [(340, "Paid out"), (430, "Paid in"), (530, "Balance")]:
        right(p, x, 100, t)
    for r, (date, what, *amounts) in enumerate(rows):
        y = 118 + 18 * r
        p.insert_text((60, y), date, fontname="helv", fontsize=10)
        p.insert_text((150, y), what, fontname="helv", fontsize=10)
        for x, t in zip((340, 430, 530), amounts):
            right(p, x, y, t)
            if t == "$24.91":
                p.insert_text((x, y - 3), note, fontname="helv", fontsize=6)
p = doc.new_page(width=595, height=842)
for shift in (0, 0.4):
    p.insert_text((60, 60 + shift), "Statement of account", fontname="helv", fontsize=16)
table(p, "2")
p.insert_text((60, 260), "Interest is worked out every day and added at the end of the month, and this line is much wider than half the page.", fontname="helv", fontsize=9)
upright = pymupdf.open()
table(upright.new_page(width=842, height=595))
p = doc.new_page(width=595, height=842)
p.show_pdf_page(p.rect, upright, 0, rotate=90)
p.set_rotation(90)
p = doc.new_page(width=595, height=842)
p.insert_text((60, 100), "Thank you for banking with us.", fontname="helv", fontsize=11)
p.insert_text((60, 118), "Call 555 0100 with any question.", fontname="helv", fontsize=11)
p = doc.new_page(width=595, height=842)
for x0, y0, x1, y1, t in [(60, 100, 230, 134, "Measure"), (230, 100, 460, 117, "Full year"), (230, 117, 345, 134, "2026"), (345, 117, 460, 134, "2025"), (460, 100, 555, 134, "Change"),
                          (60, 134, 230, 151, "Revenue"), (230, 134, 345, 151, "1,198.5"), (345, 134, 460, 151, "1,079.1"), (460, 134, 555, 151, "11%"), (60, 151, 555, 168, "In millions")]:
    p.draw_rect(pymupdf.Rect(x0, y0, x1, y1), color=(0, 0, 0), width=0.5)
    p.insert_text((x0 + 6, (y0 + y1) / 2 + 3), t, fontname="helv", fontsize=9)
doc.save(sys.argv[1])
`;

const MAKE_PICTURES = `
import sys, pymupdf
def photo(sign=None):
    p = pymupdf.open().new_page(width=300, height=200)
    for i in range(6):
        p.draw_rect(pymupdf.Rect(i * 50, 0, i * 50 + 50, 200), color=None, fill=(0.2 + i * 0.1, 0.5, 0.8 - i * 0.1))
    if sign:
        p.draw_rect(pymupdf.Rect(50, 70, 250, 130), color=None, fill=(1, 1, 1))
        p.insert_text((62, 110), sign, fontname="hebo", fontsize=28)
    return p.get_pixmap(dpi=200)
def scan():
    p = pymupdf.open().new_page(width=475, height=670)
    for i, t in enumerate(["This letter confirms the order placed on 3 March.", "The goods leave the warehouse on Monday morning."]):
        p.insert_text((40, 80 + i * 22), t, fontname="helv", fontsize=12)
    return p.get_pixmap(dpi=200)
doc = pymupdf.open()
def page(size, place, picture, words=None, at=(40, 50), fontsize=24):
    p = doc.new_page(width=size[0], height=size[1])
    p.insert_image(pymupdf.Rect(place), pixmap=picture, keep_proportion=False)
    if words:
        p.insert_text(at, words, fontname="helv", fontsize=fontsize)
    return p
page((720, 405), (360, 0, 720, 405), photo(), "Thank you")
page((720, 405), (0, 0, 720, 405), photo())
page((720, 405), (120, 70, 720, 405), photo("OPEN DAILY"), "Our shop")
upright = pymupdf.open(); upright.insert_pdf(doc, from_page=2, to_page=2)
turned = doc.new_page(width=405, height=720)
turned.show_pdf_page(turned.rect, upright, 0, rotate=90)
turned.set_rotation(90)
page((595, 842), (0, 0, 595, 842), scan())
page((595, 842), (60, 60, 535, 730), scan(), "Page 6", (280, 815), 9)
page((720, 405), (0, 0, 720, 405), photo(), "Spring 2027")
doc.save(sys.argv[1])
`;

// Letters that a text map or MuPDF gets wrong, each in a line of its own: "ft" as one glyph that the map leaves out, a check mark of a font that is not in the file,
// mathematical letters without their first digit, a line set so tightly that its blanks are lost, and a character beyond U+FFFF, which was right. Then five links, and a table with a mathematical letter.
const MAKE_LETTERS = `
import re, sys, pymupdf
doc = pymupdf.open(); p = doc.new_page(width=595, height=842)
roman = pymupdf.Font("tiro")
lig = p.insert_font(fontname="lig", fontbuffer=roman.buffer.replace(b"sun", b"f_t"))
italic = open("C:/Windows/Fonts/timesi.ttf", "rb").read()
maths = p.insert_font(fontname="maths", fontbuffer=italic)
faces = p.insert_font(fontname="faces", fontbuffer=open("C:/Windows/Fonts/arial.ttf", "rb").read())
p.insert_text((60, 130), "Signed", fontname="helv", fontsize=11)
p.insert_text((97, 130), chr(0x34), fontname="zadb", fontsize=11)
p.insert_text((60, 160), "The success rate is", fontname="helv", fontsize=11)
p.insert_text((160, 160), "pq", fontname="maths", fontsize=11)
x = 60
for word in "we use it at all of the ten towns on the coast".split():
    p.insert_text((x, 190), word, fontname="cour", fontsize=10); x += 6 * len(word) + 1.44
p.insert_text((60, 220), "A face", fontname="faces", fontsize=11)
for i in range(4):
    p.draw_line((60, 560 + 20 * i), (300, 560 + 20 * i))
    p.draw_line((60 + 80 * i, 560), (60 + 80 * i, 620))
for i in range(9):
    p.insert_text((66 + 80 * (i % 3), 574 + 20 * (i // 3)), "p" if i == 4 else "Entry%d" % i, fontname="maths" if i == 4 else "helv", fontsize=10)
glyphs = "".join("%04x" % roman.has_glyph(0x263c if c == "#" else ord(c)) for c in "Give up on the target a#er this long")
for n, uri in enumerate(["https://example.com/a", "HTTP://example.com/b", "mailto:a@example.com", "javascript:alert(1)", "file:///C:/Windows/win.ini"]):
    p.insert_text((60, 300 + 40 * n), "Link number %d" % n, fontname="helv", fontsize=11)
    p.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(58, 286 + 40 * n, 140, 304 + 40 * n), "uri": uri})
content = p.get_contents()[-1]
doc.update_stream(content, doc.xref_stream(content) + ("\\nq BT /lig 11 Tf 60 742 Td <%s> Tj ET Q" % glyphs).encode())
def text_map(xref, file, letters):
    font = pymupdf.Font(fontbuffer=open(file, "rb").read()); cmap = doc.get_new_xref(); doc.update_object(cmap, "<<>>")
    doc.update_stream(cmap, ("/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange %d beginbfchar %s endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"
        % (len(letters), " ".join("<%04x> <%s>" % (font.has_glyph(ord(c)), u) for c, u in letters.items()))).encode())
    doc.xref_set_key(xref, "ToUnicode", "%d 0 R" % cmap)
text_map(maths, "C:/Windows/Fonts/timesi.ttf", {"p": "D45D", "q": "D45E"})
text_map(faces, "C:/Windows/Fonts/arial.ttf", {"A": "D83DDE00", **{c: "%04X" % ord(c) for c in " face"}})
doc.xref_set_key(lig, "BaseFont", "/ABCDEF+NimbusRoman-Regular")
for key in (maths, int(re.search(r"\\d+", doc.xref_get_key(maths, "DescendantFonts")[1]).group())):
    doc.xref_set_key(key, "BaseFont", "/LibertineMathMI")
doc.save(sys.argv[1])
`;

// A landscape sheet with a heading, a table with a shaded row and a mark, stored turned by 90, 270 and 180 degrees, with an upright page of the same size before the last.
const MAKE_TURNED = `
import sys, pymupdf
doc = pymupdf.open()
for angle in (90, 270, 0, 180):
    p = doc.new_page(width=842, height=595)
    p.insert_text((60, 80), "Heading of sheet %d" % angle, fontname="hebo", fontsize=18)
    p.draw_rect(pymupdf.Rect(60, 120, 660, 144), color=None, fill=(0.85, 0.89, 0.94))
    for i in range(6):
        p.draw_line((60, 120 + 24 * i), (660, 120 + 24 * i))
    for j in range(4):
        p.draw_line((60 + 200 * j, 120), (60 + 200 * j, 240))
    for i in range(5):
        for j in range(3):
            p.insert_text((66 + 200 * j, 136 + 24 * i), "cell%d%d" % (i, j), fontname="helv", fontsize=10)
    p.draw_rect(pymupdf.Rect(700, 400, 760, 480), color=None, fill=(0.8, 0.1, 0.1))
    p.set_rotation(angle)
doc.save(sys.argv[1])
`;

// Of each page: its angle, its size as shown, where the middle of each word is, and the middle of what is red.
const WORDS_AND_RED = `
import json, sys, pymupdf
pages = []
for p in pymupdf.open(sys.argv[1]):
    m = p.rotation_matrix
    pix = p.get_pixmap(dpi=36, alpha=False)
    red = [(x * 2, y * 2) for x in range(pix.width) for y in range(pix.height) if pix.pixel(x, y)[0] > 150 and pix.pixel(x, y)[1] < 90]
    middle = lambda r: [round((r.x0 + r.x1) / 2), round((r.y0 + r.y1) / 2)]
    pages.append({"angle": p.rotation, "size": [round(p.rect.width), round(p.rect.height)], "words": {w[4]: middle(pymupdf.Rect(w[:4]) * m) for w in p.get_text("words")},
                  "red": [round(sum(c) / len(red)) for c in zip(*red)] if red else None})
print(json.dumps(pages))
`;

const fresh = (name, ext) => path.join(os.tmpdir(), `pomelo-fmt-${process.pid}-${name}.${ext}`);

(async () => {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('PDF engine not installed: skipped'); return; }
  const dir = tmp.dir('formats');
  const py = (code, ...args) => { const f = path.join(dir, `m${Math.random().toString(36).slice(2)}.py`); fs.writeFileSync(f, code); return execFileSync(engines.pdf, ['-W', 'ignore', f, ...args], { encoding: 'utf8', windowsHide: true }); };
  const pdf = path.join(dir, 'report.pdf');
  const plain = path.join(dir, 'note.pdf');
  py(MAKE_PDF, pdf);
  py(MAKE_PLAIN, plain);
  const to = async (file, format, onProgress) => (await convert.convertFile(file, format, { onProgress }))[0];
  const text = (file) => fs.readFileSync(file, 'utf8');

  console.log('Markdown');
  const progress = [];
  let out = await to(pdf, 'md', (f) => progress.push(f));
  let md = text(out);
  expect('the title and the section are headings', /^#{1,3} Quarterly Report/m.test(md) && /^#{1,4} Revenue$/m.test(md));
  expect('all the text is there, both pages', ['Revenue grew 18%', 'Opened the Jakarta office', 'Shipped the new console', 'Second page', 'second page of this report'].every((t) => md.includes(t)));
  expect('the link keeps its address', /\[\*?team@example\.com\*?\]\(mailto:team@example\.com\)/.test(md));
  expect('bullets are list items, without the bullet character', /^- Opened the Jakarta office$/m.test(md) && !md.includes('•'));
  expect('the table is a table', /\| Region \| 2025 \| 2026 \|/.test(md) && /\| Asia \| 41 \| 52 \|/.test(md));
  expect('the picture is saved next to it and linked', /!\[[^\]]*\]\(report_images\/image-1\.\w+\)/.test(md) && fs.existsSync(path.join(dir, 'report_images')));
  expect('progress was reported, rising, below 100% until the end', progress.length >= 2 && progress.every((v, i) => i === 0 || v >= progress[i - 1]) && progress.at(-1) < 1, progress.map((v) => v.toFixed(2)).join(' '));

  console.log('HTML and EPUB');
  out = await to(pdf, 'html');
  const html = text(out);
  expect('headings, a link, list items and a table', /<h[1-3]>Quarterly Report<\/h[1-3]>/.test(html) && /<a href="mailto:team@example\.com">/.test(html) && (html.match(/<li>/g) || []).length === 3 && /<table>/.test(html));
  expect('the picture is inside the file', /<img src="data:image\/(png|jpeg);base64,/.test(html));
  out = await to(pdf, 'epub');
  const epub = await JSZip.loadAsync(fs.readFileSync(out));
  const chapters = await Promise.all(Object.keys(epub.files).filter((n) => /\.x?html$/.test(n)).map((n) => epub.file(n).async('string')));
  expect('the EPUB holds the text and the link', chapters.join('').includes('Opened the Jakarta office') && /mailto:team@example\.com/.test(chapters.join('')));

  console.log('plain text');
  const txt = text(await to(pdf, 'txt'));
  expect('every line of text, in reading order, and the bullets as bullets', txt.indexOf('Quarterly Report') < txt.indexOf('Revenue grew') && txt.indexOf('Revenue grew') < txt.indexOf('Second page') && /• Opened the Jakarta office/.test(txt));

  console.log('Excel');
  out = await to(pdf, 'xlsx');
  let wb = XLSX.readFile(out);
  const grid = (n) => XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[n]], { header: 1 }).map((row) => Array.from(row, (c) => c ?? ''));
  let cells = grid(0);
  const region = cells.findIndex((row) => row[0] === 'Region');
  expect('one sheet per page, named after it', wb.SheetNames.join() === 'Page 1,Page 2', wb.SheetNames.join());
  expect('the text above the ruled table is above it in the sheet', cells[0][0] === 'Quarterly Report' && cells.findIndex((row) => row.join(' ').includes('Shipped the new console')) < region);
  expect('the ruled table keeps its cells, with real numbers', JSON.stringify(cells.slice(region + 1)) === '[["Asia",41,52],["Europe",29,33],["Americas",12,19]]', JSON.stringify(cells.slice(region)));
  const sheet1 = await (await JSZip.loadAsync(fs.readFileSync(out))).file('xl/worksheets/sheet1.xml').async('string');
  expect('Excel may mark a number that stayed text', !sheet1.includes('ignoredErrors'));

  const statement = path.join(dir, 'statement.pdf');
  py(MAKE_STATEMENT, statement);
  wb = XLSX.readFile(await to(statement, 'xlsx'));
  cells = grid(0);
  const amounts = [
    ['01/03/2026', 'Opening balance', '', '', 12500],
    ['04/03/2026', 'Office rent', 1234, '', 11266],
    ['09/03/2026', 'Client payment', '', 8010.5, 19276.5],
    ['15/03/2026', 'Paper and ink', 86.4, '', 19190.1],
    ['28/03/2026', 'Card fees', 24.91, '', 19165.19],
  ];
  const marked = amounts.map((row) => row.map((c) => (c === 24.91 ? '$24.91\u00b2' : c)));
  expect('a table without rules keeps its columns, an almost empty one too', JSON.stringify(cells.slice(1, 7)) === JSON.stringify([['Date', 'Details', 'Paid out', 'Paid in', 'Balance'], ...marked]), JSON.stringify(cells));
  expect('an amount is shown as it is printed', wb.Sheets['Page 1'].C4.w === '$1,234' && wb.Sheets['Page 1'].D5.w === '$8,010.50');
  expect('a raised note mark does not become a digit of the number before it', cells[6][2] === '$24.91\u00b2', String(cells[6][2]));
  expect('a word drawn twice is there once', cells[0].join('|') === 'Statement of account', cells[0].join('|'));
  expect('a sentence is one cell below the table', cells.length === 8 && cells[7].length === 1 && cells[7][0].startsWith('Interest is worked out'));
  expect('a page that is turned gives the same table', JSON.stringify(grid(1).slice(1)) === JSON.stringify(amounts), JSON.stringify(grid(1)));
  expect('a page of text only has a sheet with a row for each line', JSON.stringify(grid(2)) === '[["Thank you for banking with us."],["Call 555 0100 with any question."]]', JSON.stringify(grid(2)));
  cells = grid(3);
  expect('no merged cell covers another cell with text', ['Measure', 'Full year', '2026', '2025', 'Change'].every((t) => JSON.stringify(cells).includes(t)) && JSON.stringify(wb.Sheets['Page 4']['!merges'].map((m) => XLSX.utils.encode_range(m))) === `["A${cells.length}:D${cells.length}"]`, JSON.stringify([cells, wb.Sheets['Page 4']['!merges']]));

  wb = XLSX.readFile(await to(plain, 'xlsx'));
  expect('a PDF without a table still gives its text, not an error', JSON.stringify(grid(0)) === '[["Just a short note with no table at all."]]');

  console.log('PowerPoint');
  out = await to(pdf, 'pptx');
  const deck = await JSZip.loadAsync(fs.readFileSync(out));
  const slide1 = await deck.file('ppt/slides/slide1.xml').async('string');
  const rels = await deck.file('ppt/slides/_rels/slide1.xml.rels').async('string');
  expect('one slide per page', !!deck.file('ppt/slides/slide2.xml') && !deck.file('ppt/slides/slide3.xml'));
  expect('the text is real text, with the white heading still white', /Quarterly Report/.test(slide1) && /FFFFFF/i.test(slide1.slice(slide1.indexOf('Quarterly') - 600, slide1.indexOf('Quarterly'))));
  expect('the banner and the picture are there as the slide background', /image/.test(rels) && /ppt\/media\//.test(Object.keys(deck.files).join(' ')));
  expect('the link points where it did', /Target="mailto:team@example\.com"/.test(rels));

  {
    const poster = path.join(dir, 'poster.pdf');
    py(`
import sys, pymupdf
doc = pymupdf.open(); p = doc.new_page(width=3456, height=4320)
p.draw_rect(pymupdf.Rect(200, 200, 3000, 2000), color=None, fill=(0.2, 0.5, 0.7)); p.insert_text((300, 3000), "Open day", fontsize=200); doc.save(sys.argv[1])`, poster);
    const slides = await JSZip.loadAsync(fs.readFileSync(await to(poster, 'pptx')));
    const { width, height } = await require('sharp')(await slides.file(/^ppt\/media\//)[0].async('nodebuffer')).metadata();
    expect('the picture behind the text of a poster has at most 40 million pixels', width * height > 3e7 && width * height <= 4e7, `${width} x ${height}`);
  }

  console.log('letters that the PDF gets wrong, and its links');
  {
    const letters = path.join(dir, 'letters.pdf');
    py(MAKE_LETTERS, letters);
    const wanted = ['Give up on the target after this long', 'Signed', '✔', 'The success rate is', '\u{1D45D}\u{1D45E}', 'we use it at all of the ten towns on the coast', '\u{1F600} face'];
    const slide = async (file) => (await JSZip.loadAsync(fs.readFileSync(file)));
    const outs = await Promise.all(['txt', 'md', 'html', 'pptx'].map((format) => to(letters, format)));
    const deck = await slide(outs[3]);
    const words = [...outs.slice(0, 3).map(text), [...(await deck.file('ppt/slides/slide1.xml').async('string')).matchAll(/<a:p>.*?<\/a:p>/gs)].map((para) => [...para[0].matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join('')).join('\n')];
    for (const [i, name] of ['text', 'Markdown', 'HTML', 'PowerPoint'].entries()) {
      const plainWords = words[i].replace(/<[^>]*>|\*/g, '');
      const lost = wanted.filter((line) => !plainWords.includes(line));
      expect(`${name} has the letters the page shows`, !lost.length, `${lost.join(' | ')} not in ${plainWords.slice(0, 300)}`);
    }
    expect('a mathematical letter in a table too', words[1].includes('| Entry3 | \u{1D45D} | Entry5 |') && words[2].includes('<td>\u{1D45D}</td>'), words[1].slice(-200));
    const [docx] = await convert.convertFile(letters, 'docx');
    const targets = { HTML: words[2], Markdown: words[1], PowerPoint: await deck.file('ppt/slides/_rels/slide1.xml.rels').async('string'), Word: await (await slide(docx)).file('word/_rels/document.xml.rels').async('string') };
    for (const [name, held] of Object.entries(targets)) {
      expect(`${name} links to web pages and mail addresses, and to nothing else`, ['https://example.com/a', 'example.com/b', 'mailto:a@example.com'].every((link) => held.includes(link)) && !/javascript:|file:/.test(held), held.slice(-900));
    }
  }

  console.log('RTF');
  if (!engines.soffice) console.log('  LibreOffice not installed: skipped');
  else {
    out = await to(pdf, 'rtf');
    const rtf = fs.readFileSync(out, 'latin1');
    expect('opens as rich text with its words', rtf.startsWith('{\\rtf') && rtf.includes('Opened the Jakarta office') && rtf.includes('Second page'));

    console.log('pages stored turned, to Word and back');
    const turned = path.join(dir, 'turned.pdf');
    py(MAKE_TURNED, turned);
    const [word] = await convert.convertFile(turned, 'docx');
    const [back] = await convert.convertFile(word, 'pdf');
    const [was, is] = [turned, back].map((file) => JSON.parse(py(WORDS_AND_RED, file)));
    const near = (a, b) => Boolean(a && b) && Math.hypot(a[0] - b[0], a[1] - b[1]) < 15;
    expect('the PDF has the same pages, turned the same way and the same size', JSON.stringify(is.map((p) => p.angle)) === '[90,270,0,180]' && is.every((p, i) => near(p.size, was[i].size)), JSON.stringify(is.map((p) => [p.angle, ...p.size])));
    was.forEach((page, i) => {
      const off = Object.keys(page.words).filter((w) => !near(page.words[w], is[i]?.words[w]));
      expect(`every word and the mark are where they were on the page turned by ${page.angle} degrees`, !off.length && near(page.red, is[i].red), `${off.join(' ')} red ${page.red} ${is[i]?.red}`);
    });
  }

  console.log('a blank scan says so');
  const scan = path.join(dir, 'scan.pdf');
  py(`
import sys, pymupdf
doc = pymupdf.open(); p = doc.new_page()
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 100, 100), False); pix.set_rect(pix.irect, (200, 200, 200))
p.insert_image(p.rect, pixmap=pix); doc.save(sys.argv[1])`, scan);
  let message = '';
  try { await to(scan, 'md'); } catch (e) { message = e.message; }
  expect('a clear message, not an empty file', /no text|OCR component/i.test(message), message);
  expect('and nothing was left behind', !fs.existsSync(path.join(dir, 'scan.md')) && !fs.existsSync(path.join(dir, 'scan_images')));

  console.log('pages with a picture and few words');
  if (!engines.ocr) console.log('  OCR component not installed: skipped');
  else {
    const pictures = path.join(dir, 'pictures.pdf');
    py(MAKE_PICTURES, pictures);
    const [slides, page, marked] = await Promise.all(['pptx', 'html', 'md'].map((format) => to(pictures, format)));
    const deck = await JSZip.loadAsync(fs.readFileSync(slides));
    const read = (name) => deck.file(name)?.async('string') ?? '';
    const shown = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(async (n) => ({ words: await read(`ppt/slides/slide${n}.xml`), picture: /\/image"/.test(await read(`ppt/slides/_rels/slide${n}.xml.rels`)) })));
    const wordsOf = ({ words }) => [...words.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join(' ');
    expect('PowerPoint keeps the picture of each, and a scan is text alone', shown.map((slide) => +slide.picture).join('') === '1111001', shown.map((slide) => +slide.picture).join(''));
    expect('typed words are there once, and those of the picture are there too', wordsOf(shown[0]) === 'Thank you' && wordsOf(shown[2]) === 'Our shop OPEN DAILY', `${wordsOf(shown[0])} | ${wordsOf(shown[2])}`);
    const clear = (slide) => (slide.words.match(/<a:alpha val="0"\/>/g) || []).length;
    expect('those of the picture are not printed over it a second time', shown.map(clear).join('') === '0010000', shown.map(clear).join(''));
    const letter = ['This letter confirms the order placed on 3 March.', 'The goods leave the warehouse on Monday morning.'];
    expect('both scans keep all their words, the page number of the second one too', shown.slice(4, 6).every((slide) => letter.every((line) => wordsOf(slide).includes(line))) && wordsOf(shown[5]).includes('Page 6'), `${wordsOf(shown[4])} | ${wordsOf(shown[5])}`);
    expect('HTML and Markdown keep the pictures too, and every word', (text(page).match(/<img /g) || []).length === 5 && fs.readdirSync(path.join(dir, 'pictures_images')).length === 5 && [page, marked].every((file) => ['Thank you', 'Our shop', 'OPEN DAILY', ...letter].every((words) => text(file).includes(words))), `${(text(page).match(/<img /g) || []).length} pictures`);
  }

  for (const f of [fresh('x', 'x')]) fs.rmSync(f, { force: true });
  console.log(failed() ? `\n${failed()} failed` : '\nall good');
  finish();
})().catch((e) => { console.error(e); finish(1); });
