// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: form fields, boxes to tick, ruled lines and small shapes, and letters.
const fs = require('fs');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, squash, missingFrom, textOf } = require('../../support/word-xml');

const DRAWINGS = `
if kind == "tintedform":                            # a ruled form: a heading cell shaded the way Word shades, a fill with a second one inset behind the text, and a box to tick (extra argument: another colour, inset and box size)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 70), "Application form", fontname="helv", fontsize=16)
    tint = (0.8, 0.88, 0.96) if other else (0.85, 0.85, 0.85)
    inset, side = (6, 12) if other else (5, 9)
    page.draw_rect(pymupdf.Rect(60.5, 100.5, 499.5, 119.5), color=None, fill=tint)
    page.draw_rect(pymupdf.Rect(60.5 + inset, 103, 499.5 - inset, 117), color=None, fill=tint)
    for y in (100, 120, 140, 160):
        page.draw_line((60, y), (500, y), width=0.75)
    for x, y in ((60, 100), (500, 100), (280, 120)):
        page.draw_line((x, y), (x, 160), width=0.75)
    page.insert_text((68, 114), "Section A: personal particulars of the person who applies for the post", fontname="hebo", fontsize=10)
    for at, t in (((96, 133), "Single"), ((286, 133), "Date of birth"), ((66, 153), "Nationality"), ((286, 153), "Place of birth")):
        page.insert_text(at, t, fontname="helv", fontsize=10)
    a, b, c, d = 72, 124, 72 + side, 124 + side
    for p, q in (((a, b), (c, b)), ((a, d), (c, d)), ((a, b), (a, d)), ((c, b), (c, d))):
        page.draw_line(p, q, width=0.75)
    doc.save(sys.argv[1]); sys.exit()
if kind == "sigline":                               # a short line to the right of its label, a stroke or (with an extra argument) a thin bar
    page = doc.new_page(width=595, height=842)
    bar = len(sys.argv) > 3
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of text above the signature block, number %d." % i, fontname="helv", fontsize=11)
    page.insert_text((60, 300), "Signature", fontname="helv", fontsize=11)
    if bar:
        page.draw_rect(pymupdf.Rect(130, 300, 290, 301.2), color=None, fill=(0.2, 0.4, 0.6))
    else:
        page.draw_line((130, 301), (270, 301), color=(0.4, 0.2, 0.0), width=1.0)
    doc.save(sys.argv[1]); sys.exit()
if kind == "callout":                               # a filled box with a bar along its left edge (with an extra argument: along its top edge, other colours; or a bar beside the box, not over it)
    page = doc.new_page(width=595, height=842)
    top = len(sys.argv) > 3 and sys.argv[3] == "top"
    beside = len(sys.argv) > 3 and sys.argv[3] == "beside"
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of text above the callout, number %d." % i, fontname="helv", fontsize=11)
    page.draw_rect(pymupdf.Rect(64 if beside else 60, 300, 420, 360), color=None, fill=(0.9, 0.95, 0.98) if top else (0.95, 0.95, 0.8))
    page.draw_rect(pymupdf.Rect(60, 300, 420, 303) if top else pymupdf.Rect(60, 300, 64, 360), color=None, fill=(0.2, 0.2, 0.6) if top else (0.8, 0.4, 0.0))
    page.insert_text((75, 325), "Note: the callout text sits inside the box.", fontname="helv", fontsize=11)
    page.insert_text((75, 342), "A second line of the callout.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "rounded":                               # a rounded filled box and a square one, each with text (with an extra argument: a rounded outline only)
    page = doc.new_page(width=595, height=842)
    outline = len(sys.argv) > 3
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of text above the boxes, number %d." % i, fontname="helv", fontsize=11)
    if outline:
        page.draw_rect(pymupdf.Rect(60, 300, 400, 350), color=(0.2, 0.2, 0.6), fill=None, width=2, radius=0.3)
    else:
        page.draw_rect(pymupdf.Rect(60, 300, 400, 360), color=None, fill=(0.8, 0.8, 1.0), radius=0.25)
    page.insert_text((75, 330), "Text inside the rounded box.", fontname="helv", fontsize=11)
    page.draw_rect(pymupdf.Rect(60, 420, 400, 480), color=None, fill=(1.0, 0.8, 0.8))
    page.insert_text((75, 450), "Text inside the square box.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "letterhead":                            # a letter with a logo at the top, a two-line address and paragraphs (with an extra argument: other sizes)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 12 if other else 11
    logo = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 60), False)
    logo.clear_with(90)
    page.insert_image(pymupdf.Rect(50, 40, 110, 100), stream=logo.tobytes("png"))
    page.insert_text((130, 60), "Harbour and Sons Ltd", fontname="hebo", fontsize=14)
    page.insert_text((130, 76), "12 Quay Street, Portside", fontname="helv", fontsize=9)
    page.insert_text((130, 88), "Telephone 020 5550 0142", fontname="helv", fontsize=9)
    for i in range(12):
        page.insert_text((50, 150 + i * size * 1.4), "Dear customer, this paragraph of the letter runs across the page and on to line %d of it." % (i + 1), fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "daygrid":                               # a month as a grid of ruled cells, each with a large bold day number (with an extra argument: other size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 16 if other else 20
    for r in range(5):
        for c in range(7):
            x, y = 40 + c * 73, 100 + r * 90
            page.draw_rect(pymupdf.Rect(x, y, x + 73, y + 90), color=(0.6, 0.6, 0.6), width=0.8)
            page.insert_text((x + 6, y + size + 4), str(r * 7 + c + 1), fontname="hebo", fontsize=size)
            page.insert_text((x + 6, y + 70), "note", fontname="helv", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "doublespace":                           # one paragraph of five full lines set at double spacing (with an extra argument: two and a half lines)
    page = doc.new_page(width=595, height=842)
    pitch = 30 if len(sys.argv) > 3 else 24
    text = "The quick brown fox jumps over the lazy dog while the afternoon light fades slowly across the valley."
    for i in range(5):
        page.insert_text((60, 150 + i * pitch), "%s Line %d." % (text, i + 1), fontname="helv", fontsize=9.5)
    doc.save(sys.argv[1]); sys.exit()
if kind == "fields":                                # two rows of check boxes with labels, a text area and a list box with borders, all form widgets (with an extra argument: Letter paper, larger boxes, labels at the left, nothing ticked, empty bordered fields)
    other = len(sys.argv) > 3
    page = doc.new_page(width=612 if other else 595, height=792 if other else 842)
    size = 14 if other else 10
    def widget(ftype, rect, name, value=None, **kw):
        w = pymupdf.Widget()
        w.field_type, w.field_name, w.rect = ftype, name, pymupdf.Rect(rect)
        w.border_color, w.border_width, w.fill_color = (0, 0, 0), 0.8, (0.8, 0.84, 1)
        for k, v in kw.items():
            setattr(w, k, v)
        page.add_widget(w)
        if value:
            for added in page.widgets():
                if added.field_name == name:
                    added.field_value = value if isinstance(value, str) else added.on_state()
                    added.update()
    page.insert_text((72, 90), "Tick every box that applies to the applicant.", fontname="helv", fontsize=11)
    for i, label in enumerate(("Employed", "Retired", "Student")):
        x = 72 + i * 130
        if other:
            page.insert_text((x, 124), label, fontname="helv", fontsize=11)
            widget(pymupdf.PDF_WIDGET_TYPE_CHECKBOX, (x + 70, 112, x + 70 + size, 112 + size), "box%d" % i, False)
        else:
            widget(pymupdf.PDF_WIDGET_TYPE_CHECKBOX, (x, 112, x + size, 112 + size), "box%d" % i, i == 1)
            page.insert_text((x + size + 6, 121), label, fontname="helv", fontsize=11)
    for i, label in enumerate(("Single", "Married")):
        x = 72 + i * 130
        widget(pymupdf.PDF_WIDGET_TYPE_CHECKBOX, (x, 152, x + size, 152 + size), "status%d" % i, bool(i == 1 and not other))
        page.insert_text((x + size + 6, 161), label, fontname="helv", fontsize=11)
    if other:
        for i, label in enumerate(("Surname", "Forename")):
            page.insert_text((72, 218 + i * 30), label, fontname="helv", fontsize=11)
            widget(pymupdf.PDF_WIDGET_TYPE_TEXT, (150, 205 + i * 30, 380, 223 + i * 30), "name%d" % i, "", fill_color=None)
    else:
        page.insert_text((72, 218), "Comments", fontname="helv", fontsize=11)
        widget(pymupdf.PDF_WIDGET_TYPE_TEXT, (72, 226, 400, 286), "notes", "Free text of the applicant.", field_flags=pymupdf.PDF_TX_FIELD_IS_MULTILINE)
        page.insert_text((72, 316), "Days", fontname="helv", fontsize=11)
        widget(pymupdf.PDF_WIDGET_TYPE_LISTBOX, (150, 304, 280, 364), "days", "Monday", choice_values=["Monday", "Tuesday", "Wednesday"])
    doc.save(sys.argv[1]); sys.exit()
if kind == "taxform":                               # a dense form: tinted fields with values in a drawn grid beside a bar code, boxes for digits, boxes to tick in cells and before words, amounts in a column of touching boxes; extra: larger, two columns of the grid, no bar code, boxes for digits that are cells
    other = len(sys.argv) > 3
    page = doc.new_page(width=612, height=792)
    k = 1.2 if other else 1.0
    def field(ftype, rect, value=None, border=None, maxlen=0, flags=0):
        w = pymupdf.Widget()
        w.field_type, w.field_name, w.rect = ftype, "f%d" % len(list(page.widgets())), pymupdf.Rect(rect)
        w.fill_color, w.border_color, w.border_width, w.text_fontsize = (0.92, 0.95, 1), border, 0.5 if border else 0, 9 * k
        w.text_maxlen, w.field_flags = maxlen, flags
        page.add_widget(w)
        if value:
            for added in page.widgets():
                if added.field_name == w.field_name:
                    added.field_value = value if isinstance(value, str) else added.on_state()
                    added.update()
    TEXT, TICK = pymupdf.PDF_WIDGET_TYPE_TEXT, pymupdf.PDF_WIDGET_TYPE_CHECKBOX
    say = lambda x, y, t, size=6.5: page.insert_text((x, y), t, fontname="helv", fontsize=size * k)
    if not other:
        for i in range(60):
            page.draw_rect(pymupdf.Rect(430 + i * 2.3, 60, 430 + i * 2.3 + (0.8, 1.4, 0.8)[i % 3], 78), color=None, fill=(0, 0, 0))
    say(36, 90, "Resident", 8)
    field(TICK, (100, 90 - 8 * k, 100 + 9 * k, 90 + k), True); say(114, 90, "Married", 8)
    field(TICK, (200, 90 - 8 * k, 200 + 9 * k, 90 + k)); say(214, 90, "Single", 8)
    xs = [36, 306, 576] if other else [36, 236, 426, 576]
    rows = [[("First name", "ALEX J."), ("Last name", "SAMPLE"), ("Number", "")], [("Address", "221 Quarry Lane"), ("Region", "North"), ("Reference", "")]]
    top, tall = 100, 26 * k
    for r, row in enumerate(rows):
        for c, (x0, x1) in enumerate(zip(xs, xs[1:])):
            y = top + r * tall
            page.draw_rect(pymupdf.Rect(x0, y, x1, y + tall), color=(0, 0, 0), width=0.5)
            say(x0 + 2, y + 7 * k, row[c][0])
            if c < 2:
                field(TEXT, (x0 + 1.5, y + 11 * k, x1 - 1.5, y + tall - 2), row[c][1])
            else:
                for i in range(9):
                    page.draw_rect(pymupdf.Rect(432 + i * 15.3, y + 11, 432 + i * 15.3 + 15.3, y + 24), color=(0.5, 0.5, 0.6), width=0.5)
                field(TEXT, (432, y + 11, 570, y + 24), "900700123" if r == 0 else None)
    top += 2 * tall + 20
    heads = ["Child", "Relation", "Tax credit"]
    xs, tall = [36, 236, 512, 576], 18 * k
    for r in range(3):
        for c, (x0, x1) in enumerate(zip(xs, xs[1:])):
            y = top + r * tall
            page.draw_rect(pymupdf.Rect(x0, y, x1, y + tall), color=(0, 0, 0), width=0.5)
            if r == 0:
                say(x0 + 2, y + 8 * k, heads[c])
            elif c < 2:
                field(TEXT, (x0 + 1.5, y + 3, x1 - 1.5, y + tall - 2), ("MAYA", "Daughter")[c] if r == 1 else None)
            else:
                field(TICK, (x0 + 25, y + 4, x0 + 25 + 9 * k, y + 4 + 9 * k), r == 1)
    top += 3 * tall + 20
    amounts = ["64,250.00", "", "120.00", "1,488.12", "", "(2,310.00)", "63,548.12"]
    for i, amount in enumerate(amounts):
        y = top + i * 12 * k
        say(57, y + 8.5 * k, "%da" % (i + 1), 7.5); say(75, y + 8.5 * k, "Income of kind %d" % (i + 1), 7.5); say(446, y + 8.5 * k, "%da" % (i + 1), 7.5)
        page.draw_rect(pymupdf.Rect(470, y, 576, y + 12 * k), color=(0, 0, 0), width=0.5)
        field(TEXT, (471, y + 1, 575, y + 12 * k - 1), amount)
    top += len(amounts) * 12 * k + 30
    say(36, top, "Code of the office", 8)
    field(TEXT, (150, top - 10, 150 + 6 * 16, top + 5), "48213", (0, 0, 0), 6, pymupdf.PDF_TX_FIELD_IS_COMB)
    if other:
        for i, x in enumerate([36, 306, 351, 396, 441, 486, 531]):
            page.draw_rect(pymupdf.Rect(x, top + 40, x + (270 if i == 0 else 45), top + 70), color=(0, 0, 0), width=0.5)
        say(40, top + 60, "Number of the employer", 8)
        field(TEXT, (306, top + 40, 576, top + 70))
    doc.save(sys.argv[1]); sys.exit()
if kind == "drawnboxes":                            # three answers, each after a small square drawn as a stroke (with an extra argument: larger squares, thicker strokes and text)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    side, size = (12, 12) if other else (9, 10)
    for i, label in enumerate(("Employment", "Study", "Family reunion")):
        y = 120 + i * 30
        page.draw_rect(pymupdf.Rect(72, y - side + 2, 72 + side, y + 2), color=(0, 0, 0), width=1.2 if other else 0.7)
        page.insert_text((72 + side + 8, y), label, fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "worksheet":                             # questions with a row of answer choices under each and the marks at the right edge on a line of their own (with an extra argument: Letter paper, three choices, the marks further out and smaller)
    other = len(sys.argv) > 3
    page = doc.new_page(width=612 if other else 595, height=792 if other else 842)
    for n in range(5):
        y = 70 + n * 78
        page.insert_text((57, y), "%d   Which of the choices below is the right answer to question %d?" % (n + 1, n + 1), fontname="helv", fontsize=10.5)
        choices = (91, 185, 278) if other else ((108, 278) if n % 2 == 0 else (91, 185, 278, 372))
        for k, x in enumerate(choices):
            page.insert_text((x, y + 25), "%s  %d" % ("ABCD"[k], n * 7 + k), fontname="helv", fontsize=13)
        page.insert_text((480 if other else 452, y + 48), "[%d mark%s]" % (n + 1, "" if n == 0 else "s"), fontname="helv", fontsize=8 if other else 9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "outlined":                              # two outlined boxes a few points apart, each a numbered paragraph set flush
    page = doc.new_page(width=595, height=842)
    for k, (y0, y1) in enumerate(((120, 180), (187, 230))):
        page.draw_rect(pymupdf.Rect(108, y0, 540, y1), color=(0.27, 0.27, 0.27), width=0.75)
        page.insert_text((120, y0 + 16), "(%d) First line of the party text, a company" % (k + 1), fontname="helv", fontsize=11)
        page.insert_text((120, y0 + 31), "second line of the same paragraph.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "noterules":                             # six ruled lines one under another for notes; extra: stroke or rect, extra2: pitch
    page = doc.new_page(width=595, height=842)
    pitch = float(sys.argv[4])
    page.insert_text((60, 100), "Notes", fontname="helv", fontsize=12)
    for i in range(6):
        y = 130 + i * pitch
        if sys.argv[3] == "stroke":
            page.draw_line((60, y), (535, y), color=(0, 0, 0), width=0.96)
        else:
            page.draw_rect(pymupdf.Rect(60, y - 0.5, 535, y + 0.5), color=None, fill=(0, 0, 0))
    page.insert_text((60, 130 + 6 * pitch + 20), "Text under the lines", fontname="helv", fontsize=12)
    doc.save(sys.argv[1]); sys.exit()
if kind == "orgrow":                                # a box over three boxes in a row, the connectors between the two rows touching the lower boxes by a point; extra: box width, extra2: gap
    w, gap = float(sys.argv[3]), float(sys.argv[4])
    page = doc.new_page(width=842, height=595)
    page.insert_text((60, 70), "Who does what", fontname="helv", fontsize=24)
    mid = 60 + (3 * w + 2 * gap) / 2
    page.draw_rect(pymupdf.Rect(mid - w / 2, 110, mid + w / 2, 180), color=None, fill=(0.05, 0.12, 0.35))
    page.insert_text((mid - 40, 150), "General Manager", fontname="helv", fontsize=11, color=(1, 1, 1))
    for k, name in enumerate(("Operations", "Engineering", "Commercial")):
        x = 60 + k * (w + gap)
        page.draw_rect(pymupdf.Rect(x, 260, x + w, 330), color=None, fill=(0.05, 0.12, 0.35))
        page.insert_text((x + 20, 300), name, fontname="helv", fontsize=11, color=(1, 1, 1))
    page.draw_polyline([(mid, 180), (mid, 220), (60 + w / 2, 220), (60 + w / 2, 261)], color=(0.4, 0.4, 0.4), width=1)
    page.draw_polyline([(60 + 1.5 * w + gap, 220), (60 + 1.5 * w + gap, 261)], color=(0.4, 0.4, 0.4), width=1)
    page.draw_polyline([(mid, 220), (60 + 2.5 * w + 2 * gap, 220), (60 + 2.5 * w + 2 * gap, 261)], color=(0.4, 0.4, 0.4), width=1)
    doc.save(sys.argv[1]); sys.exit()
`;

layoutSuite('layout-forms', DRAWINGS, async ({ draw }) => {
  let docx, d;

  console.log('rules, bars and shapes that are not text');
  const shapes = (x) => x.match(/<wps:wsp[ >][^]*?<wps:cNvSpPr\/><wps:spPr>.*?<\/wps:spPr>/gs) || [];
  for (const [name, extra, color, length] of [['sigline', '', '663300', 140], ['sigline-bar', 'bar', '336699', 160]]) {
    [docx] = await convert.convertFile(draw(name, 'sigline', extra), 'docx');
    d = await read(docx);
    const lines = shapes(d.xml).filter((s) => /prst="line"/.test(s));
    const cx = Number((/<a:ext cx="(\d+)"/.exec(lines[0] || '') || [])[1]) / 12700;
    expect(`${name}: a line right of its label is a line shape of its colour and length`, lines.length === 1 && lines[0].includes(`<a:srgbClr val="${color}"/>`) && Math.abs(cx - length) < 2, `${lines.length} lines, ${cx} pt`);
    fs.rmSync(docx);
  }
  for (const [name, extra, side, size, color] of [['callout', '', 'left', 32, 'CC6600'], ['callout-top', 'top', 'top', 24, '333399'], ['callout-beside', 'beside', 'left', 32, 'CC6600']]) {
    [docx] = await convert.convertFile(draw(name, 'callout', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the bar along the ${side} edge is that side of the box's border, and not a picture`,
      new RegExp(`<w:${side} w:val="single" w:sz="${size}" w:space="0" w:color="${color}"/>`).test(d.xml) && !/<w:drawing>/.test(d.xml) && !missingFrom(d.text, ['the callout text sits inside the box']).length, (d.xml.match(/<w:tcBorders>.*?<\/w:tcBorders>/s) || [''])[0]);
    fs.rmSync(docx);
  }
  for (const [name, extra, top] of [['caption', '', false], ['caption-top', 'top', true]]) {
    [docx] = await convert.convertFile(draw(name, 'caption', extra), 'docx');
    d = await read(docx);
    const media = await Promise.all(Object.keys(d.zip.files).filter((f) => /^word\/media\//.test(f)).map((f) => d.zip.file(f).async('nodebuffer')));
    const { data, info } = await require('sharp')(media.sort((p, q) => q.length - p.length)[0]).greyscale().raw().toBuffer({ resolveWithObject: true });
    const mean = (y0, y1) => { let sum = 0, n = 0; for (let y = Math.floor(info.height * y0); y < info.height * y1; y++) for (let x = 0; x < info.width; x++) { sum += data[y * info.width + x]; n++; } return sum / n; };
    const band = top ? mean(0.02, 0.1) : mean(0.9, 0.98), photo = top ? mean(0.5, 0.9) : mean(0.1, 0.5);
    expect(`${name}: the band drawn over the photo is in the picture, and the caption is text`, band < 90 && photo > 180 && !missingFrom(d.text, ['Caption on the band']).length, `band ${band.toFixed(0)}, photo ${photo.toFixed(0)}`);
    fs.rmSync(docx);
  }
  for (const [name, extra, fill, line] of [['rounded', '', 'CCCCFF', null], ['rounded-outline', 'outline', null, '<a:ln w="25400"><a:solidFill><a:srgbClr val="333399"/>']]) {
    [docx] = await convert.convertFile(draw(name, 'rounded', extra), 'docx');
    d = await read(docx);
    const round = shapes(d.xml).filter((s) => /prst="roundRect"/.test(s));
    expect(`${name}: the rounded box is a roundRect shape with its fill and border behind its text, the square one is not`,
      round.length === 1 && /<a:gd name="adj" fmla="val \d+"\/>/.test(round[0]) && (fill ? round[0].includes(`<a:solidFill><a:srgbClr val="${fill}"/>`) : round[0].includes('<a:noFill/>')) && (!line || round[0].includes(line))
        && (d.xml.match(/<w:shd /g) || []).length === 1 && !missingFrom(d.text, ['Text inside the rounded box', 'Text inside the square box']).length, round[0] ? round[0].slice(0, 300) : 'no shape');
    fs.rmSync(docx);
  }

  console.log('a letter, a calendar and double spacing');
  for (const [name, extra] of [['letterhead', ''], ['letterhead-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'letterhead', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a letter with a logo and a short address is ordinary text, not text boxes`, !/<wps:txbx>/.test(d.xml) && !missingFrom(d.text, ['Harbour and Sons Ltd', 'Telephone 020 5550 0142', 'line 12 of it']).length, `${(d.xml.match(/<wps:txbx>/g) || []).length} text boxes`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['daygrid', ''], ['daygrid-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'daygrid', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the day numbers of a calendar grid are not headings`, !/<w:pStyle w:val="Heading\d"\/>/.test(d.xml) && !missingFrom(d.text, ['35']).length, (d.xml.match(/<w:pStyle w:val="Heading\d"\/>/g) || []).length + ' headings');
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['doublespace', ''], ['doublespace-wide', 'wide']]) {
    [docx] = await convert.convertFile(draw(name, 'doublespace', extra), 'docx');
    d = await read(docx);
    const para = (d.xml.match(/<w:p>(?:(?!<\/w:p>).)*Line 1\.(?:(?!<\/w:p>).)*<\/w:p>/s) || [''])[0];
    expect(`${name}: five lines at double spacing are one paragraph, whatever the spacing`, para.includes('Line 5.') && /w:lineRule="(atLeast|auto|exact)"/.test(para), para.slice(0, 200));
    fs.rmSync(docx);
  }

  console.log('form fields');
  const outlined = (xml) => (xml.match(/prst="rect"><a:avLst\/><\/a:prstGeom><a:noFill\/><a:ln w=/g) || []).length;
  for (const [name, extra, ticked, words] of [['fields', '', 2, ['Employed', 'Retired', 'Student', 'Single', 'Married', 'Free text of the applicant.', 'Wednesday']], ['fields-other', 'other', 0, ['Employed', 'Retired', 'Student', 'Single', 'Married', 'Surname', 'Forename']]]) {
    [docx] = await convert.convertFile(draw(name, 'fields', extra), 'docx');
    d = await read(docx);
    const count = (c) => d.text.split(c).length - 1;
    expect(`${name}: the five check boxes are characters, ${ticked} of them ticked, and no tick is left as a text of its own`, count('☐') === 5 - ticked && count('☒') === ticked && !missingFrom(d.text, words).length && !/✓|✔|Wingdings|ZapfDingbats/.test(d.text), d.text.slice(-120));
    if (extra) {
      expect(`${name}: the two empty fields keep their outline as a shape`, outlined(d.xml) === 2, `${outlined(d.xml)} outlines`);
    } else {
      const boxes = (d.xml.match(/<w:tbl[ >](?:(?!<w:tbl[ >]).)*?<\/w:tbl>/gs) || []).filter((t) => /<w:tcBorders>/.test(t) && /<w:shd [^>]*w:fill="CCD6FF"/.test(t)).map((t) => t.replace(/<[^>]+>/g, ''));
      expect(`${name}: the text area and the list box are boxes that hold their text, so it stays inside when it moves`, boxes.join('|') === 'Free text of the applicant.|MondayTuesdayWednesday' && !outlined(d.xml), boxes.join('|'));
    }
    fs.rmSync(docx);
  }

  console.log('a dense form');
  for (const [name, extra, wide] of [['taxform', '', true], ['taxform-other', 'other', false]]) {
    [docx] = await convert.convertFile(draw(name, 'taxform', extra), 'docx');
    d = await read(docx);
    fs.rmSync(docx);
    const [grid, children, income] = (d.xml.match(/<w:tbl[ >].*?<\/w:tbl>/gs) || []).map((t) => (t.match(/<w:tr>.*?<\/w:tr>/gs) || []).map((r) => r.match(/<w:tc>.*?<\/w:tc>/gs).map((c) => c.replace(/<w:drawing>.*?<\/w:drawing>|<[^>]+>/gs, ' ').replace(/\s+/g, ' ').trim()).join(' | ')));
    const seen = [grid, children, income].map((t) => (t || []).join(' // ')).join(' ### ');
    const number = wide ? [' | Number 900700123', ' | Reference'] : ['', ''];
    expect(`${name}: the grid has the rows and columns of the form, each value once and with its label`, (grid || []).join(' // ') === `First name ALEX J. | Last name SAMPLE${number[0]} // Address 221 Quarry Lane | Region North${number[1]}`, seen);
    expect(`${name}: a box to tick is a character in its cell, or before its words`, (children || []).join(' // ') === 'Child | Relation | Tax credit // MAYA | Daughter | ☒ //  |  | ☐' && /Resident.*☒ Married.*☐ Single/.test(d.text), `${seen} | ${d.text.slice(0, 60)}`);
    expect(`${name}: the lines that end in a box for the amount are one table with a row for each`, (income || []).join(' // ') === ['64,250.00', '', '120.00', '1,488.12', '', '(2,310.00)', '63,548.12'].map((v, i) => `${i + 1}a | Income of kind ${i + 1} | ${i + 1}a | ${v}`).join(' // '), seen);
    const pictures = Object.keys(d.zip.files).filter((f) => f.startsWith('word/media/')).length;
    expect(`${name}: no part of a field is left in a picture`, pictures === (wide ? 1 : 0), `${pictures} pictures`);
    expect(`${name}: the boxes for digits are outlines in front of the shading, which move with the text of their cell`, outlined(d.xml) === (wide ? 18 : 0) && !/behindDoc="1"[^>]*>(?:(?!<\/wp:anchor>).)*relativeFrom="paragraph"(?:(?!<\/wp:anchor>).)*<a:noFill\/><a:ln w=/s.test(d.xml), `${outlined(d.xml)} outlines`);
    expect(`${name}: a field for six letters shows a box for each`, (d.xml.match(/prst="rect"><a:avLst\/><\/a:prstGeom><a:solidFill><a:srgbClr val="EBF2FF"\/><\/a:solidFill><a:ln w=/g) || []).length === 6, '');
    const widths = [...d.xml.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/gs)].map((m) => m[1].match(/\d+/g).map((w) => Math.round(w / 20)).join(' '));
    expect(`${name}: the columns are as wide as the form draws them`, widths[0] === (wide ? '200 190 150' : '270 270') && widths[1] === '200 276 64' && (wide || widths[3] === '270 45 45 45 45 45 45'), widths.join(' | '));
  }

  console.log('check boxes drawn as squares');
  for (const [name, extra] of [['drawnboxes', ''], ['drawnboxes-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'drawnboxes', extra), 'docx');
    d = await read(docx);
    const numbering = await d.zip.file('word/numbering.xml').async('string');
    const glyphs = [...numbering.matchAll(/w:lvlText w:val="([^"]*)"/g)].map((m) => m[1]);
    expect(`${name}: each answer starts with an empty-box character from Segoe UI Symbol, not a round bullet`, (d.xml.match(/<w:numPr>/g) || []).length === 3 && glyphs.includes('☐') && !glyphs.includes('o') && /Segoe UI Symbol/.test(numbering) && !missingFrom(d.text, ['Employment', 'Study', 'Family reunion']).length, glyphs.join(' '));
    fs.rmSync(docx);
  }

  console.log('answer choices and marks at the right edge');
  for (const [name, extra] of [['worksheet', ''], ['worksheet-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'worksheet', extra), 'docx');
    d = await read(docx);
    const where = ['1   Which', 'A  0', '[1 mark]', '2   Which', '[2 marks]', '3   Which', '[3 marks]', '4   Which', '[4 marks]', '5   Which', '[5 marks]'].map((t) => squash(d.text).indexOf(squash(t)));
    expect(`${name}: each mark comes after its question and its choices and before the next question, not all after the last one`, where.every((i, k) => i >= 0 && (!k || i > where[k - 1])), where.join(' '));
    fs.rmSync(docx);
  }

  console.log('two outlined boxes a few points apart');
  [docx] = await convert.convertFile(draw('outlined', 'outlined'), 'docx');
  d = await read(docx);
  expect('each box keeps its four sides', (d.xml.match(/<w:tbl>/g) || []).length === 2 && (d.xml.match(/<w:left w:val="single"/g) || []).length === 2 && (d.xml.match(/<w:right w:val="single"/g) || []).length === 2, (d.xml.match(/<w:tcBorders>.*?<\/w:tcBorders>/s) || [''])[0]);
  expect('"(1)" that opens a paragraph set flush is text, not a list item', !/<w:numPr>/.test(d.xml) && d.text.includes('(1) First line') && d.text.includes('(2) First line'), d.text);
  fs.rmSync(docx);

  console.log('a form with a shaded heading and a box to tick');
  for (const [name, extra] of [['grey, a 9 pt box', ''], ['blue, a 12 pt box', 'blue']]) {
    [docx] = await convert.convertFile(draw(`tintedform-${extra}`, 'tintedform', extra), 'docx');
    d = await read(docx);
    const cells = d.xml.match(/<w:tc>.*?<\/w:tc>/gs) || [];
    expect(`${name}: the inner fill makes no column, and the heading is one cell across both`, (d.xml.match(/<w:gridCol /g) || []).length === 2 && cells.some((c) => /<w:gridSpan w:val="2"\/>/.test(c) && /who applies for the post/.test(textOf(c))), d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/s)?.[0]);
    expect(`${name}: the box to tick is a shape in the cell of its word, so that it moves with the word`, cells.some((c) => /<wps:wsp>/.test(c) && /Single/.test(textOf(c))) && (d.xml.match(/<w:drawing>/g) || []).length === 1, (d.xml.match(/<w:drawing>/g) || []).length + ' drawings');
    fs.rmSync(docx);
  }

  console.log('boxes in a row under connectors');
  for (const [name, w, gap] of [['190 pt boxes 20 apart', '190', '20'], ['130 pt boxes 40 apart', '130', '40']]) {
    [docx] = await convert.convertFile(draw(`orgrow-${w}`, 'orgrow', w, gap), 'docx');
    d = await read(docx);
    expect(`${name}: the three boxes are the cells of one row, not one under another`, /<w:tblGrid>(?:<w:gridCol [^>]*\/>){3}<\/w:tblGrid><w:tr>.*?Operations.*?Engineering.*?Commercial/s.test(d.xml), (d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/gs) || []).join(' '));
    fs.rmSync(docx);
  }

  console.log('ruled lines one under another');
  for (const [name, mode, pitch] of [['strokes 20 pt apart', 'stroke', '20'], ['thin rectangles 26 pt apart', 'rect', '26']]) {
    [docx] = await convert.convertFile(draw(`noterules-${mode}`, 'noterules', mode, pitch), 'docx');
    d = await read(docx);
    const rules = d.xml.match(/<w:p><w:pPr><w:pBdr>.*?<\/w:p>/gs) || [];
    const inds = rules.map((p) => (p.match(/<w:ind [^>]*>/) || [''])[0]);
    expect(`${name}: no two ruled lines in a row are alike, because Word draws such paragraphs as one block with one rule`, rules.length >= 6 && inds.every((v, i) => !i || v !== inds[i - 1]), inds.join(' '));
    fs.rmSync(docx);
  }
});
