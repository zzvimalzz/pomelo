// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: sheet sizes, sheets stored turned, the head and foot of a sheet, and text that is turned, faint or not shown.
const fs = require('fs');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, missingFrom, isFramed, textOf, hiddenRuns, shown, hiddenOf } = require('../../support/word-xml');

const DRAWINGS = `
if kind == "mixed":                                 # portrait, landscape, portrait
    for w, h in ((595, 842), (842, 595), (595, 842)):
        page = doc.new_page(width=w, height=h)
        page.insert_text((60, 100), "Sheet %dx%d" % (w, h), fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "turned":                                # the second sheet is stored sideways
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 100), "First sheet", fontname="helv", fontsize=11)
    page = doc.new_page(width=842, height=595)
    for i in range(3):
        page.insert_text((60, 100 + i * 20), "Second sheet line %d" % (i + 1), fontname="helv", fontsize=11)
    page.set_rotation(90)
    doc.save(sys.argv[1]); sys.exit()
if kind == "turnedform":                            # a landscape sheet stored turned: a rounded box, a picture that a paragraph runs round, a ruled table with boxes to tick, a rule at the foot; extra: the turn
    page = doc.new_page(width=842, height=595)
    page.draw_rect(pymupdf.Rect(60, 40, 360, 90), color=(0.2, 0.3, 0.5), fill=(0.9, 0.93, 1), width=1, radius=0.2)
    page.insert_text((76, 70), "Fill in every part of this form", fontname="helv", fontsize=11)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 60)); pix.set_rect(pix.irect, (200, 60, 40))
    page.insert_image(pymupdf.Rect(60, 120, 180, 200), pixmap=pix)
    words = ("The office reads every form twice before the panel meets and writes to the applicant within a week of that day whether or not a meeting is needed " * 6).split()
    y, line = 130, []
    for w in words:
        x = 192 if y < 205 else 60
        if pymupdf.get_text_length(" ".join(line + [w]), fontname="helv", fontsize=10) > 780 - x:
            page.insert_text((x, y), " ".join(line), fontname="helv", fontsize=10); y += 13; line = []
        line.append(w)
    page.insert_text((x, y), " ".join(line), fontname="helv", fontsize=10)
    for r in range(4):
        page.draw_line((60, 320 + r * 40), (780, 320 + r * 40), color=(0, 0, 0), width=0.8)
    for c in range(4):
        page.draw_line((60 + c * 240, 320), (60 + c * 240, 440), color=(0, 0, 0), width=0.8)
    for r in range(3):
        for c in range(3):
            page.draw_rect(pymupdf.Rect(70 + c * 240, 334 + r * 40, 80 + c * 240, 344 + r * 40), color=(0, 0, 0), width=0.8)
            page.insert_text((88 + c * 240, 343 + r * 40), "Choice %d%d" % (r, c), fontname="helv", fontsize=10)
    page.draw_line((60, 540), (360, 540), color=(0, 0, 0), width=1)
    page.set_rotation(int(sys.argv[3]))
    doc.save(sys.argv[1]); sys.exit()
if kind == "foot":                                  # a wide photo at the foot of the page, under a paragraph
    page = doc.new_page(width=595, height=842)
    for i in range(6):
        page.insert_text((60, 100 + i * 16), "Paragraph line %d of the page" % (i + 1), fontname="helv", fontsize=11)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 24), False)
    for yy in range(24):
        for xx in range(60):
            pix.set_pixel(xx, yy, (20 + xx * 3, 60 + yy * 4, 120))
    page.insert_image(pymupdf.Rect(60, 700, 535, 800), pixmap=pix, keep_proportion=False)
    page.insert_text((60, 815), "Caption of the photo", fontname="helv", fontsize=8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "logocell":                              # a ruled table whose shaded head has a logo with a word beside it; extra: the turn the sheet is stored with
    page = doc.new_page(width=842, height=595)
    page.draw_rect(pymupdf.Rect(60, 60, 500, 110), fill=(0.8, 0.88, 1), color=None)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 80, 40)); pix.set_rect(pix.irect, (200, 30, 30))
    page.insert_image(pymupdf.Rect(70, 65, 150, 105), pixmap=pix)
    page.insert_text((152, 88), "Ref", fontname="helv", fontsize=9)
    for c, t in enumerate(("Part", "Result")):
        page.insert_text((190 + c * 150, 90), t, fontname="helv", fontsize=11)
    for r in range(3):
        for c, t in enumerate(("%d" % (r + 1), ("Pump", "Valve", "Filter")[r], "passed")):
            page.insert_text(((66, 190, 340)[c], 127 + r * 25), t, fontname="helv", fontsize=11)
    for y in (60, 110, 135, 160, 185):
        page.draw_line((60, y), (500, y), color=(0, 0, 0), width=0.8)
    for x in (60, 180, 330, 500):
        page.draw_line((x, 60), (x, 185), color=(0, 0, 0), width=0.8)
    page.set_rotation(int(sys.argv[3]))
    doc.save(sys.argv[1]); sys.exit()
if kind == "stamp":                                 # a word turned 30 degrees up to the right, in green across a red frame, on a page of running text
    page = doc.new_page(width=595, height=842)
    for i in range(6):
        page.insert_text((60, 100 + i * 18), "Ordinary body text line number %d of the page." % (i + 1), fontname="helv", fontsize=11)
    page.draw_rect(pymupdf.Rect(150, 300, 450, 400), color=(0.8, 0.1, 0.1), width=2)
    page.insert_text((180, 370), "APPROVED", fontname="hebo", fontsize=30, color=(0, 0.6, 0), morph=(pymupdf.Point(180, 370), pymupdf.Matrix(30)))
    page.insert_text((60, 500), "Text after the stamp.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "watermark":                             # a large pale word turned across running text, the text black; with an extra argument: another angle, size and place
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    for i in range(6):
        page.insert_text((60, 150 + i * 16), "Running paragraph number %d goes straight across the whole width of the sheet." % (i + 1), fontname="helv", fontsize=12)
    at, angle, size = (pymupdf.Point(90, 330), 20, 90) if other else (pymupdf.Point(100, 330), 45, 120)
    page.insert_text(at, "DRAFT", fontname="hebo", fontsize=size, color=(0.95, 0.75, 0.75), morph=(at, pymupdf.Matrix(angle)))
    doc.save(sys.argv[1]); sys.exit()
if kind == "clipmode":                              # text in the invisible mode beside text in a clip mode (with an extra argument: all on one line, in another size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 24 if other else 40
    if other:
        for word, x, mode in (("Plain", 60, 0), ("Invisible", 130, 3), ("Clipped", 250, 7), ("Closing", 360, 0)):
            page.insert_text((x, 200), word, fontname="hebo", fontsize=size, render_mode=mode)
    else:
        page.insert_text((60, 100), "Plain visible line", fontname="helv", fontsize=14)
        page.insert_text((60, 160), "Invisible mode", fontname="helv", fontsize=size, render_mode=3)
        page.insert_text((60, 240), "Clipped mode", fontname="hebo", fontsize=size, render_mode=7)
    doc.save(sys.argv[1]); sys.exit()
if kind == "huge":                                  # a page larger than Word's 22 inches, portrait (with an extra argument: a long banner), with a link on a line of its text
    banner = len(sys.argv) > 3
    page = doc.new_page(width=3000 if banner else 1700, height=400 if banner else 2400)
    size = 60 if banner else 40
    page.insert_text((60, 150), "Visit the example site", fontname="helv", fontsize=size)
    page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(60, 150 - size, 60 + 12 * size, 150 + size / 4), "uri": "https://example.com/"})
    page.insert_text((60, 300), "A second line of the page that Word must still hold as text", fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "captions":                              # a photo with a one-line caption and a two-line caption on it (with an extra argument: other places and sizes)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of text above the photo, number %d." % i, fontname="helv", fontsize=11)
    photo = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 160, 100), False)
    photo.clear_with(60)
    page.insert_image(pymupdf.Rect(60, 200, 500, 420), stream=photo.tobytes("jpeg"))
    size = 13 if other else 11
    page.insert_text((100, 260), "One line caption", fontname="helv", fontsize=size, color=(1, 1, 1))
    page.insert_text((300 if other else 100, 340), "First of two", fontname="helv", fontsize=size, color=(1, 1, 1))
    page.insert_text((300 if other else 100, 340 + 1.3 * size), "Second of two", fontname="helv", fontsize=size, color=(1, 1, 1))
    doc.save(sys.argv[1]); sys.exit()
if kind == "footrow":                               # a title at the left and a page number at the right in the last 30 pt of the sheet, close under the text (with an extra argument: a letter-size sheet)
    letter = len(sys.argv) > 3
    height = 792 if letter else 842
    page = doc.new_page(width=595, height=height)
    for i in range(42 if letter else 45):
        page.insert_text((60, 100 + i * 16), "Running line of the report, number %d, which fills the page." % i, fontname="helv", fontsize=11)
    page.insert_text((60, height - 8), "Annual report", fontname="helv", fontsize=8)
    page.insert_text((480, height - 8), "Page 7", fontname="helv", fontsize=8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "fieldfoot":                             # a page of text that fills the sheet, check boxes in it, and a title and a number at the foot (with an extra argument: Letter paper and a text field as well)
    other = len(sys.argv) > 3
    height = 792 if other else 842
    page = doc.new_page(width=612 if other else 595, height=height)
    for i in range(41 if other else 46):
        page.insert_text((60, 60 + i * 16), "Running line of the form, number %d, which fills the page from top to bottom." % i, fontname="helv", fontsize=11)
    for i in range(2):
        w = pymupdf.Widget()
        w.field_type, w.field_name, w.rect = pymupdf.PDF_WIDGET_TYPE_CHECKBOX, "box%d" % i, pymupdf.Rect(480 + i * 40, 100, 492 + i * 40, 112)
        w.border_color, w.border_width = (0, 0, 0), 0.8
        page.add_widget(w)
    if other:
        w = pymupdf.Widget()
        w.field_type, w.field_name, w.rect, w.field_value = pymupdf.PDF_WIDGET_TYPE_TEXT, "name", pymupdf.Rect(420, 200, 560, 216), "Typed in"
        w.border_color, w.border_width = (0, 0, 0), 0.8
        page.add_widget(w)
    page.insert_text((60, height - 8), "Annual report", fontname="helv", fontsize=8)
    page.insert_text((480, height - 8), "Page 7", fontname="helv", fontsize=8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "fullbar":                               # text at the left and a coloured bar the full height of the sheet at the right, with a number at its foot (with an extra argument: a landscape slide)
    other = len(sys.argv) > 3
    w, h = (960, 540) if other else (595, 842)
    page = doc.new_page(width=w, height=h)
    page.draw_rect(pymupdf.Rect(w - 70, 0, w, h), color=None, fill=(0.0, 0.13, 0.38))
    page.insert_text((60, 70), "Agenda", fontname="helv", fontsize=28)
    for i in range(5):
        page.insert_text((60, 130 + i * 30), "Item number %d of the agenda" % (i + 1), fontname="helv", fontsize=16)
    page.insert_text((w - 40, h - 14), "2", fontname="helv", fontsize=8, color=(0.7, 0.7, 0.7))
    doc.save(sys.argv[1]); sys.exit()
if kind == "footnear":                              # body text down to the last tenth of the sheet and a small line 36 pt from the foot (with an extra argument: "a4", A4 and 40 pt, or "runon", body text that goes on to the foot and no small line)
    mode = sys.argv[3] if len(sys.argv) > 3 else ""
    other = mode == "a4"
    w, h = (595, 842) if other else (612, 792)
    page = doc.new_page(width=w, height=h)
    for i in range(50 if mode == "runon" else int((h - 120) / 14) + 1):
        page.insert_text((60, (67 if mode == "runon" else 60) + i * 14), "Running line of the form, number %d, which fills the page." % i, fontname="helv", fontsize=10)
    if mode != "runon":
        page.insert_text((60, h - (38 if other else 34)), "Cat. No. 10231X", fontname="helv", fontsize=7)
        page.insert_text((w - 160, h - (38 if other else 34)), "Form W-9 (Rev. 3-2024)", fontname="helv", fontsize=7)
    doc.save(sys.argv[1]); sys.exit()
if kind == "footrule":                              # text and a long rule below all of it (with an extra argument: the rule as a thin bar, nearer the text)
    page = doc.new_page(width=595, height=842)
    bar = len(sys.argv) > 3
    for i in range(8):
        page.insert_text((60, 100 + i * 16), "Running line of the report, number %d, above the rule." % i, fontname="helv", fontsize=11)
    y = 400 if bar else 800
    if bar:
        page.draw_rect(pymupdf.Rect(40, y, 555, y + 1.2), color=None, fill=(0.4, 0.4, 0.5))
    else:
        page.draw_line((40, y), (555, y), color=(0.8, 0.8, 0.85), width=0.75)
    doc.save(sys.argv[1]); sys.exit()
if kind == "sideways":                              # a landscape sheet stored turned (/Rotate), as a drawing with labels on a coloured ground, or (second argument) running text; 270 as a third argument
    page = doc.new_page(width=842, height=595)
    what, angle = (sys.argv[3] if len(sys.argv) > 3 else "drawing"), (int(sys.argv[4]) if len(sys.argv) > 4 else 90)
    if what == "drawing":
        page.draw_rect(pymupdf.Rect(0, 0, 842, 595), color=None, fill=(0.85, 0.92, 0.9))
        page.draw_rect(pymupdf.Rect(150, 150, 450, 400), color=(0.2, 0.5, 0.5), fill=(0.7, 0.85, 0.8), width=2)
        for i, label in enumerate(("North gate", "Stage", "Queue lane", "First aid", "Plant room")):
            page.insert_text((170 + (i % 2) * 150, 190 + i * 40), label, fontname="helv", fontsize=14, color=(0.1, 0.3, 0.3))
    else:
        for i in range(14):
            page.insert_text((60, 90 + i * 16), "Running paragraph line %d of text set on a sheet stored sideways, long enough to span the sheet." % (i + 1), fontname="helv", fontsize=11)
    page.set_rotation(angle)
    doc.save(sys.argv[1]); sys.exit()
if kind == "level":                                 # a sheet stored turned whose text is upright as it is shown; argument: the angle
    angle = int(sys.argv[3])
    page = doc.new_page(width=842, height=595) if angle == 180 else doc.new_page(width=595, height=842)
    stored = lambda x, y: {90: (y, 842 - x), 180: (842 - x, 595 - y), 270: (595 - y, x)}[angle]
    for i in range(6):
        page.insert_text(stored(60, 80 + i * 16), "Running paragraph line %d of text that is upright on the sheet as a reader shows it, long enough to span it." % (i + 1), fontname="helv", fontsize=11, rotate=angle)
    place = pymupdf.Rect(*stored(58, 162), *stored(400, 146)).normalize()
    page.insert_link({"kind": pymupdf.LINK_URI, "from": place, "uri": "https://example.com/sheet"})
    page.insert_text(stored(20, 20), "Cropped away", fontname="helv", fontsize=11, rotate=angle)
    page.set_cropbox(pymupdf.Rect(*stored(40, 50), *stored(800, 560)).normalize())
    page.set_rotation(angle)
    doc.save(sys.argv[1]); sys.exit()
if kind == "hiding":                                # text the sheet does not show beside text it does; with an extra argument: larger text, a tinted band as the ground and a navy cover
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 20 if other else 12
    cream = (0.99, 0.93, 0.75)
    page.insert_text((60, 100), "Visible black line", fontname="helv", fontsize=size)
    page.insert_text((60, 160), "Covered words", fontname="helv", fontsize=size)
    page.draw_rect(pymupdf.Rect(50, 160 - 1.3 * size, 400, 160 + 0.5 * size), color=None, fill=(0.1, 0.2, 0.4) if other else (0.8, 0.8, 0.8))
    if other:
        page.draw_rect(pymupdf.Rect(40, 200, 555, 250), color=None, fill=cream)
    page.insert_text((60, 235 if other else 220), "Same as the ground", fontname="helv", fontsize=size, color=cream if other else (1, 1, 1))
    page.insert_text((60, 290), "Invisible mode", fontname="helv", fontsize=size, render_mode=3)
    page.draw_rect(pymupdf.Rect(50, 330, 400, 330 + 2 * size), color=None, fill=(0.1, 0.2, 0.4))
    page.insert_text((60, 330 + 1.4 * size), "White on a dark box", fontname="helv", fontsize=size, color=(1, 1, 1))
    doc.save(sys.argv[1]); sys.exit()
if kind == "logo":                                  # the same small picture at the top of each of three pages, and a line of text
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 30, 12), False)
    pix.clear_with(60)
    for n in range(3):
        page = doc.new_page(width=595, height=842)
        page.insert_image(pymupdf.Rect(60, 30, 120, 54), pixmap=pix)
        page.insert_text((60, 200), "Body text of page %d" % (n + 1), fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "turnedclip":                            # a column head turned upright that a clip path hides whole, over an upright head; extra: the size
    size = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 100), "Region", fontname="helv", fontsize=size)
    page.insert_text((60, 130), "An ordinary line below the heads.", fontname="helv", fontsize=11)
    page.clean_contents()
    page.insert_text((70, 98), "Variance", fontname="helv", fontsize=size, rotate=90)
    xref = page.get_contents()[-1]
    doc.update_stream(xref, b"q 300 0 100 100 re W n\\n" + doc.xref_stream(xref) + b"\\nQ\\n")
    doc.save(sys.argv[1]); sys.exit()
if kind == "annots":                                # four lines of text and one annotation; extra: size, extra2: stamp, free (a note) or lit (a highlight over the text)
    page = doc.new_page(width=595, height=842)
    for i in range(4):
        page.insert_text((60, 100 + i * 16), "Body line %d of the page text" % (i + 1), fontname="helv", fontsize=11)
    if sys.argv[4] == "free":
        page.add_freetext_annot(pymupdf.Rect(300, 300, 500, 340), "Reviewer note here", fontsize=float(sys.argv[3]))
    elif sys.argv[4] == "stamp":
        page.add_stamp_annot(pymupdf.Rect(300, 400, 300 + 12 * float(sys.argv[3]), 450), stamp=pymupdf.STAMP_Draft)
    else:
        page.add_highlight_annot(pymupdf.Rect(60, 88, 200, 102))
    doc.save(sys.argv[1]); sys.exit()
`;

layoutSuite('layout-sheets', DRAWINGS, async ({ draw }) => {
  let docx, d;

  console.log('a page whose text starts left of the sheet');
  [docx] = await convert.convertFile(draw('edge', 'edge'), 'docx');
  d = await read(docx);
  expect('no page margin is negative (Word refuses to print the file)', !/w:(left|right|top|bottom)="-/.test(d.xml));
  expect('all the text is there', !missingFrom(d.text, ['left edge of the sheet', 'Text inside the sheet']).length);
  fs.rmSync(docx);

  console.log('portrait and landscape sheets in one document');
  [docx] = await convert.convertFile(draw('mixed', 'mixed'), 'docx');
  d = await read(docx);
  const mixed = d.xml.match(/<w:pgSz [^>]*\/>/g) || [];
  expect('each sheet has its own size, and only the landscape one is marked landscape', mixed.length === 3 && !/orient/.test(mixed[0] + mixed[2]) && /w:w="16840" w:h="11900" w:orient="landscape"/.test(mixed[1]), mixed.join(' '));
  fs.rmSync(docx);

  console.log('a sheet stored sideways (/Rotate)');
  [docx] = await convert.convertFile(draw('turned', 'turned'), 'docx');
  d = await read(docx);
  const sizes = d.xml.match(/<w:pgSz [^>]*\/>/g) || [];
  expect('the sideways sheet keeps the size it is shown at', sizes.length === 2 && sizes.every((z) => /w:w="11900" w:h="16840"/.test(z)), sizes.join(' '));
  const box = (d.xml.match(/<w:txbxContent>.*?<\/w:txbxContent>/s) || [''])[0];
  const order = ['Second sheet line 1', 'Second sheet line 2', 'Second sheet line 3'].map((t) => box.indexOf(t));
  expect('its text is real text in a box turned a quarter, in reading order, none of it a picture', /<a:xfrm rot="5400000">/.test(d.xml) && order[0] >= 0 && order[0] < order[1] && order[1] < order[2] && !/<pic:pic>/.test(d.xml), box.slice(0, 200));
  fs.rmSync(docx);

  console.log('a form on a sheet stored turned');
  for (const angle of [90, 180, 270]) {
    [docx] = await convert.convertFile(draw(`turnedform-${angle}`, 'turnedform', String(angle)), 'docx');
    d = await read(docx);
    const [, sheet, rest] = /^(.*<w:txbxContent>.*<\/w:txbxContent>)(.*)$/s.exec(d.xml) || [];
    expect(`${angle}: no drawing floats inside the turned text box (Word never finishes saving such a file as PDF)`, !!sheet && !sheet.slice(sheet.indexOf('<w:txbxContent>')).includes('<wp:anchor'));
    // where the middle of a point of the upright sheet of 842 by 595 is shown
    const shown = (x, y) => ({ 90: [595 - y, x], 180: [842 - x, 595 - y], 270: [y, 842 - x] })[angle];
    const shapes = [...rest.matchAll(/<wp:posOffset>(-?\d+)<.*?<wp:posOffset>(-?\d+)<.*?<wp:extent cx="(\d+)" cy="(\d+)".*?prst="(\w+)"/gs)].map((m) => ({ kind: m[5], w: m[3] / 12700, h: m[4] / 12700, x: (+m[1] + m[3] / 2) / 12700, y: (+m[2] + m[4] / 2) / 12700 }));
    const at = (kind, x, y) => shapes.find((s) => s.kind === kind && Math.hypot(s.x - shown(x, y)[0], s.y - shown(x, y)[1]) < 1.5);
    const ticks = [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => at('rect', 75 + c * 240, 339 + r * 40)));
    expect(`${angle}: the nine boxes to tick are on the sheet where the PDF shows them`, ticks.every(Boolean), JSON.stringify(shapes));
    const round = at('roundRect', 210, 65);
    const upright = angle !== 180;
    expect(`${angle}: so is the rounded box, on its side when the sheet is`, !!round && (round.h > round.w) === upright, JSON.stringify(round));
    expect(`${angle}: so is the rule at the foot`, !!at('line', 210, 540), JSON.stringify(shapes));
    expect(`${angle}: all the text is there, and the picture`, !missingFrom(d.text, ['Fill in every part of this form', 'The office reads every form twice', 'Choice 00', 'Choice 22']).length && /<pic:pic>/.test(d.xml));
    fs.rmSync(docx);
  }

  console.log('a logo beside a word in a shaded cell');
  for (const angle of [0, 90, 180, 270]) {
    [docx] = await convert.convertFile(draw(`logocell-${angle}`, 'logocell', String(angle)), 'docx');
    d = await read(docx);
    const logo = (d.xml.match(/<wp:anchor (?:(?!<\/wp:anchor>).)*<pic:pic.*?<\/wp:anchor>/gs) || []);
    expect(`turned by ${angle}: the logo lies in front of the colour of its cell`, logo.length === 1 && /behindDoc="0"/.test(logo[0]) && /<w:shd /.test(d.xml + await d.zip.file('word/styles.xml').async('string')), logo.map((x) => x.slice(0, 160)).join(' | '));
    const styles = await d.zip.file('word/styles.xml').async('string');
    const [defaults, normal] = [/<w:docDefaults>.*?<\/w:docDefaults>/s, /<w:style [^>]*w:styleId="Normal".*?<\/w:style>/s].map((re) => (re.exec(styles) || [''])[0]);
    const look = (xml) => [/w:ascii="([^"]+)"/, /<w:sz w:val="(\d+)"/, /w:after="(\d+)"/, /w:line="(\d+)"/].map((re) => re.exec(xml)?.[1]).join();
    expect(`turned by ${angle}: the defaults of the file say what its Normal style says, for a table in a text box`, look(defaults) === look(normal) && /Arial,22,0,240/.test(look(normal)), `${look(defaults)} | ${look(normal)}`);
    fs.rmSync(docx);
  }

  console.log('a wide photo at the foot of a page, with its caption');
  [docx] = await convert.convertFile(draw('foot', 'foot'), 'docx');
  d = await read(docx);
  expect('the photo is placed on the page, so a taller paragraph above cannot push it to the next sheet', /<wp:anchor /.test(d.xml) && !/<wp:inline /.test(d.xml), (d.xml.match(/<wp:(anchor|inline)/) || [''])[0]);
  expect('so is the caption under it, still text', /<w:framePr [^>]*\/>[^]*?Caption of the photo/.test(d.xml), d.text);
  fs.rmSync(docx);

  console.log('a footer near the bottom edge');
  [docx] = await convert.convertFile(draw('footer', 'footer'), 'docx');
  d = await read(docx);
  expect('the footer is placed at its position on the sheet, so taller text above cannot push it onto a new sheet', /<w:framePr [^>]*w:vAnchor="page"[^>]*\/>(?:(?!<\/w:p>).)*Footer of the page/s.test(d.xml), d.text);
  expect('the body text is ordinary paragraphs', !/<w:framePr [^>]*\/>(?:(?!<\/w:p>).)*Body line 1/s.test(d.xml) && d.text.includes('Body line 4'));
  fs.rmSync(docx);

  console.log('a word turned by an angle that is not a quarter');
  [docx] = await convert.convertFile(draw('stamp', 'stamp'), 'docx');
  d = await read(docx);
  const angle = Number((/<a:xfrm rot="(\d+)"/.exec(d.xml) || [])[1]) / 60000;
  expect('it is real text in a text box turned 330 degrees clockwise, which is the 30 up to the right that the PDF shows', d.text.includes('APPROVED') && Math.abs(angle - 330) < 1, String(angle));
  const sharp = require('sharp');
  let green = 0;
  for (const name of Object.keys(d.zip.files).filter((n) => n.startsWith('word/media/'))) {
    const { data, info } = await sharp(await d.zip.file(name).async('nodebuffer')).raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += info.channels) green += data[i] < 80 && data[i + 1] > 120 && data[i + 2] < 80;
  }
  expect('the word is not also in a picture, while the frame it crosses still is', green === 0 && /<pic:pic>/.test(d.xml), `${green} green pixels`);
  fs.rmSync(docx);

  console.log('a turned word across running text');
  for (const [name, extra] of [['watermark', ''], ['watermark-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'watermark', extra), 'docx');
    d = await read(docx);
    let dark = 0;
    for (const media of Object.keys(d.zip.files).filter((f) => /^word\/media\//.test(f))) {
      const { data } = await require('sharp')(await d.zip.file(media).async('nodebuffer')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i += 3) if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 90) dark++;
    }
    expect(`${name}: the running text under the turned word is written once, and no picture holds it as well`,
      d.text.split('Running paragraph number 1 ').length === 2 && d.text.split('Running paragraph number 6 ').length === 2 && dark < 20, `${dark} dark pixels in the pictures`);
    fs.rmSync(docx);
  }

  console.log('text the sheet does not show');
  const hiddenWords = (xml) => [...xml.matchAll(/<w:r><w:rPr>(?:(?!<\/w:rPr>).)*<w:vanish\/>(?:(?!<\/w:rPr>).)*<\/w:rPr><w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('|');
  for (const [name, extra, hides, shows] of [['hiding', '', ['Covered words', 'Same as the ground', 'Invisible mode'], ['Visible black line', 'White on a dark box']],
    ['hiding-other', 'other', ['Covered words', 'Same as the ground', 'Invisible mode'], ['Visible black line', 'White on a dark box']]]) {
    [docx] = await convert.convertFile(draw(name, 'hiding', extra), 'docx');
    d = await read(docx);
    const gone = hiddenWords(d.xml);
    expect(`${name}: what the sheet hides is written as hidden text, so the words are in the file`, hides.every((t) => gone.includes(t)) && !missingFrom(d.text, hides).length, gone);
    expect(`${name}: what the sheet shows is not hidden, white text on a dark box included`, shows.every((t) => !gone.includes(t)) && !missingFrom(d.text, shows).length, gone);
    expect(`${name}: the hidden text takes no room, so the page is still one sheet`, (d.xml.match(/<w:sectPr/g) || []).length === 1);
    fs.rmSync(docx);
  }

  console.log('text in a clip mode is not hidden text');
  for (const [name, extra, hides, shows, clipped] of [['clipmode', '', 'Invisible mode', 'Plain visible line', 'Clipped mode'], ['clipmode-line', 'other', 'Invisible', 'Plain', 'Clipped']]) {
    [docx] = await convert.convertFile(draw(name, 'clipmode', extra), 'docx');
    d = await read(docx);
    const gone = hiddenWords(d.xml);
    expect(`${name}: the invisible mode is hidden text, and the clip mode is neither hidden text nor written as text, since the picture shows through its letters`,
      gone === hides && !d.text.includes(clipped) && !missingFrom(d.text, [shows]).length, `hidden "${gone}", text "${d.text.slice(0, 120)}"`);
    fs.rmSync(docx);
  }

  console.log('pages larger than Word allows');
  for (const [name, extra, ratio] of [['huge', '', 1700 / 2400], ['huge-banner', 'banner', 3000 / 400]]) {
    [docx] = await convert.convertFile(draw(name, 'huge', extra), 'docx');
    d = await read(docx);
    const sheet = /<w:pgSz w:w="(\d+)" w:h="(\d+)"/.exec(d.xml) || [];
    const [pw, ph] = [Number(sheet[1]), Number(sheet[2])];
    expect(`${name}: the page is scaled to fit the largest sheet Word has, in proportion, with its text and its link`,
      Math.max(pw, ph) <= 31680 && Math.max(pw, ph) > 31000 && Math.abs(pw / ph - ratio) < 0.02 * ratio && /<w:hyperlink /.test(d.xml) && !missingFrom(d.text, ['Visit the example site', 'A second line of the page that Word must still hold as text']).length, `${pw} x ${ph} twips`);
    fs.rmSync(docx);
  }

  console.log('frames and the foot of the sheet');
  for (const [name, extra] of [['captions', ''], ['captions-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'captions', extra), 'docx');
    d = await read(docx);
    const frame = (word) => (new RegExp(`<w:framePr([^>]*)/>(?:(?!</w:p>).)*${word}`, 's').exec(d.xml) || [])[1] || '';
    expect(`${name}: the frame of one line has no width, so Word sizes it to its text, and the frame of two lines keeps one`,
      frame('One line caption') !== '' && !/w:w=/.test(frame('One line caption')) && /w:w="\d+"/.test(frame('First of two')), `${frame('One line caption')} | ${frame('First of two')}`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['footrow', ''], ['footrow-letter', 'letter']]) {
    [docx] = await convert.convertFile(draw(name, 'footrow', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a title and a number in the last 30 pt of the sheet are placed on it, not set after the text, where Word's own foot margin would push them to a new sheet`,
      isFramed(d, 'Annual report') && isFramed(d, 'Page 7') && !missingFrom(d.text, ['Annual report', 'Page 7']).length, 'not placed');
    fs.rmSync(docx);
  }

  console.log('placed text is written before the text that flows');
  for (const [name, extra] of [['fieldfoot', ''], ['fieldfoot-letter', 'letter']]) {
    [docx] = await convert.convertFile(draw(name, 'fieldfoot', extra), 'docx');
    d = await read(docx);
    const paras = d.xml.match(/<w:p>(?:(?!<\/w:p>).)*<\/w:p>/gs) || [];
    const framed = paras.map((p, i) => (/<w:framePr /.test(p) ? i : -1)).filter((i) => i >= 0);
    const flow = paras.findIndex((p) => !/<w:framePr /.test(p));
    expect(`${name}: the frames of a page are before its running text, so a page the text fills does not push them to the next sheet`,
      framed.length >= 2 && Math.max(...framed) < flow && !missingFrom(d.text, ['Annual report', 'Page 7', 'number 0', 'number 40']).length, `${framed.length} frames, flow from ${flow}, last frame ${Math.max(...framed)}`);
    expect(`${name}: the check boxes stand in the running text, not in frames`, (d.xml.match(/☐/g) || []).length === 2 && !framed.some((i) => paras[i].includes('☐')));
    expect(`${name}: the page is one section`, (d.xml.match(/<w:sectPr/g) || []).length === 1);
    fs.rmSync(docx);
  }

  console.log('a box or a row that reaches the foot of the sheet');
  for (const [name, extra, limit] of [['fullbar', '', 842], ['fullbar-slide', 'slide', 540]]) {
    [docx] = await convert.convertFile(draw(name, 'fullbar', extra), 'docx');
    d = await read(docx);
    const heights = [...d.xml.matchAll(/<w:trHeight w:val="(\d+)"/g)].map((m) => Number(m[1]));
    expect(`${name}: no row is as tall as the sheet, so the paragraph after it does not start a new sheet`, heights.length > 0 && heights.every((h) => h <= (limit - 4) * 20), heights.join());
    expect(`${name}: the number on the bar is kept`, !missingFrom(d.text, ['Agenda', 'Item number 5', '2']).length);
    fs.rmSync(docx);
  }

  console.log('a line near the foot of a full page');
  for (const [name, extra] of [['footnear', ''], ['footnear-a4', 'a4']]) {
    [docx] = await convert.convertFile(draw(name, 'footnear', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a line in the last 5 % of the sheet is placed on it, and the text above stays in the flow`, isFramed(d, 'Cat. No.') && isFramed(d, 'Rev. 3-2024') && !isFramed(d, 'number 5,'), 'not placed');
    fs.rmSync(docx);
  }
  [docx] = await convert.convertFile(draw('footnear-runon', 'footnear', 'runon'), 'docx');
  d = await read(docx);
  expect('body text that goes on to the foot of the sheet stays in its paragraph', !/<w:framePr /.test(d.xml) && !missingFrom(d.text, ['number 0,', 'number 48,']).length, (d.xml.match(/<w:framePr /g) || []).length + ' frames');
  fs.rmSync(docx);

  console.log('a rule below all the text');
  for (const [name, extra] of [['footrule', ''], ['footrule-bar', 'bar']]) {
    [docx] = await convert.convertFile(draw(name, 'footrule', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a rule below everything is a line on the sheet and not a paragraph with a long space before it`, /prst="line"/.test(d.xml) && !/<w:pBdr><w:bottom/.test(d.xml) && !missingFrom(d.text, ['number 0', 'number 7']).length, (d.xml.match(/<w:pBdr>.*?<\/w:pBdr>/) || [''])[0]);
    fs.rmSync(docx);
  }

  console.log('a sheet stored sideways');
  for (const [name, what, angle, boxes] of [['sideways-drawing', 'drawing', '90', true], ['sideways-drawing-270', 'drawing', '270', true], ['sideways-text', 'text', '90', false], ['sideways-text-270', 'text', '270', false]]) {
    [docx] = await convert.convertFile(draw(name, 'sideways', what, angle), 'docx');
    d = await read(docx);
    const turned = (d.xml.match(/<wps:txbx>/g) || []).length;
    const sheet = /<w:pgSz w:w="(\d+)" w:h="(\d+)"/.exec(d.xml) || [];
    expect(`${name}: ${boxes ? 'a drawing with labels on a sideways sheet is a picture with a text box for each label' : 'running text on a sideways sheet stays flowing text in the one turned page'}, on one sheet the shape the PDF shows`,
      (d.xml.match(/<w:sectPr/g) || []).length === 1 && Number(sheet[1]) < Number(sheet[2]) && (boxes ? turned >= 5 && !missingFrom(d.text, ['North gate', 'Plant room']).length : turned === 1 && !missingFrom(d.text, ['line 1 of', 'line 14 of']).length), `${turned} text boxes, ${sheet[1]} x ${sheet[2]}`);
    fs.rmSync(docx);
  }

  for (const angle of ['90', '180', '270']) {
    [docx] = await convert.convertFile(draw(`level-${angle}`, 'level', angle), 'docx');
    d = await read(docx);
    const sheet = /<w:pgSz w:w="(\d+)" w:h="(\d+)"/.exec(d.xml) || [];
    expect(`text that is upright on a sheet stored turned by ${angle} degrees is ordinary text on a sheet the shape the PDF shows`,
      !/<wps:txbx>|<pic:pic/.test(d.xml) && Number(sheet[1]) > Number(sheet[2]) && !missingFrom(d.text, ['line 1 of', 'line 6 of']).length, `${sheet[1]} x ${sheet[2]}`);
    const linked = (d.xml.match(/<w:hyperlink .*?<\/w:hyperlink>/gs) || []).join(' ').replace(/<[^>]+>/g, '');
    expect(`turned by ${angle} degrees, its link is on the same words and what the PDF crops away stays away`, /line 6 of/.test(linked) && !/line 5 of/.test(linked) && !d.text.includes('Cropped away'), linked);
    fs.rmSync(docx);
  }

  console.log('the same logo at the top of every page');
  [docx] = await convert.convertFile(draw('logo', 'logo'), 'docx');
  d = await read(docx);
  const headerPart = d.zip.file('word/header1.xml') ? await d.zip.file('word/header1.xml').async('string') : '';
  const headerRels = d.zip.file('word/_rels/header1.xml.rels') ? await d.zip.file('word/_rels/header1.xml.rels').async('string') : '';
  expect('the logo is one picture in the header part, related from it, and not on the pages', (headerPart.match(/<pic:pic>/g) || []).length === 1 && /relationships\/image"/.test(headerRels) && !/<pic:pic>/.test(d.xml), `${(headerPart.match(/<pic:pic>/g) || []).length} in the header`);
  expect('every page has the same header, so the logo is edited once', (d.xml.match(/<w:headerReference /g) || []).length === 1 && !d.zip.file('word/header2.xml') && !missingFrom(d.text, ['Body text of page 1', 'Body text of page 3']).length);
  fs.rmSync(docx);

  console.log('a turned head that a clip path hides whole');
  for (const size of ['9', '12']) {
    [docx] = await convert.convertFile(draw(`turnedclip-${size}`, 'turnedclip', size), 'docx');
    d = await read(docx);
    const run = (word) => (new RegExp(`<w:r>(?:(?!</w:r>).)*${word}(?:(?!</w:r>).)*</w:r>`, 's').exec(d.xml) || [''])[0];
    expect(`the turned head the clip hides is hidden text, the upright one is shown (${size} pt)`, /<w:vanish\/>/.test(run('Variance')) && !/<w:vanish\/>/.test(run('Region')), run('Variance').slice(0, 200));
    fs.rmSync(docx);
  }

  console.log('the text of a stamp annotation');
  for (const [name, size] of [['a stamp', '14'], ['a larger stamp', '20']]) {
    [docx] = await convert.convertFile(draw(`annots-stamp${size}`, 'annots', size, 'stamp'), 'docx');
    d = await read(docx);
    expect(`${name}: its word is hidden text, because the picture of the page already shows it, and the page's own text is text`,
      hiddenOf(d.xml).includes('DRAFT') && !/DRAFT/.test(textOf(shown(d.xml))) && /Body line 4 of the page text/.test(textOf(shown(d.xml))), `${hiddenOf(d.xml)} | ${textOf(shown(d.xml)).slice(0, 80)}`);
    fs.rmSync(docx);
  }
  for (const [name, kind] of [['a note drawn as free text', 'free'], ['a highlight', 'lit']]) {
    [docx] = await convert.convertFile(draw(`annots-${kind}`, 'annots', '12', kind), 'docx');
    d = await read(docx);
    expect(`${name} is not a stamp: the page text and the note stay text`, /Body line 1 of the page text/.test(textOf(shown(d.xml))) && !hiddenRuns(d.xml).length
      && (kind !== 'free' || /Reviewer note here/.test(textOf(shown(d.xml)))), hiddenOf(d.xml));
    fs.rmSync(docx);
  }
});
