// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF -> DOCX on small PDFs drawn here: the Word file must be editable (real paragraphs, lists and tables, no frames of loose
// lines), keep what the page looks like, and say plainly what is wrong with a PDF it cannot read. Needs the PDF engine
// (skipped without it); the scan test also needs the OCR component.   node test/integration/conversion/pdf-layout.test.js
// For real-world pages and a similarity score against the original, see test/fidelity/run.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn, spawnSync } = require('child_process');
const { once } = require('events');
const JSZip = require('jszip');
const convert = require('../../../src/features/conversion');
const log = require('../../../src/shared/node/log');
const { scriptPath } = require('../../../src/shared/node/paths');

const { expect, failed } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

// argv: out.pdf, then what to draw
const MAKE_PDF = `
import os, sys, pymupdf
doc = pymupdf.open()
kind = sys.argv[2]
if kind == "text":                                  # many pages of nothing but text: the case that used to take seconds a page
    for n in range(int(sys.argv[3])):
        page = doc.new_page(width=595, height=842)
        for i in range(40):
            page.insert_text((60, 70 + i * 18), "Page %d line %d: plain text on a white page, the most common kind of PDF." % (n + 1, i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "dense":                                 # 2,000 small pieces of text on one page, as a paper's formulas and tables draw them
    page = doc.new_page(width=595, height=842)
    for n in range(2000):
        page.insert_text((30 + n % 20 * 27, 30 + n // 20 * 7.9), str(1000 + n), fontname=("helv", "tibo")[n % 2], fontsize=4)
    doc.save(sys.argv[1]); sys.exit()
if kind == "edge":                                  # text that starts left of the sheet
    page = doc.new_page(width=595, height=842)
    page.insert_text((-10, 100), "Text that starts past the left edge of the sheet", fontname="helv", fontsize=11)
    page.insert_text((60, 130), "Text inside the sheet", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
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
if kind == "stretched":                             # a justified paragraph drawn word by word, and a row of figures
    page = doc.new_page(width=595, height=842)
    rows = ["Every request is read by two people before the", "panel decides whether a meeting will be needed for it", "and the applicant hears from the office within a week"]
    for i, row in enumerate(rows):
        words = row.split()
        gap = (260 - sum(pymupdf.get_text_length(w, fontname="helv", fontsize=10) for w in words)) / (len(words) - 1)
        x = 60
        for w in words:
            page.insert_text((x, 100 + i * 14), w, fontname="helv", fontsize=10)
            x += pymupdf.get_text_length(w, fontname="helv", fontsize=10) + gap
    page.insert_text((60, 142), "ends here.", fontname="helv", fontsize=10)
    x = 60
    for n in ("317", "334", "351", "368", "385", "402"):
        page.insert_text((x, 220), n, fontname="helv", fontsize=10)
        x += pymupdf.get_text_length(n, fontname="helv", fontsize=10) + 9
    doc.save(sys.argv[1]); sys.exit()
if kind == "backdrop":                              # a large picture with text on it and text below it
    page = doc.new_page(width=595, height=842)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 84), False)
    for yy in range(84):
        for xx in range(60):
            pix.set_pixel(xx, yy, (20 + xx * 3, 60 + yy, 120))
    page.insert_image(pymupdf.Rect(0, 0, 595, 600), pixmap=pix)
    for i in range(3):
        page.insert_text((60, 100 + i * 20), "Text on the picture, line %d" % (i + 1), fontname="helv", fontsize=12, color=(1, 1, 1))
    page.insert_text((60, 700), "Plain text below the picture", fontname="helv", fontsize=12)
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
if kind == "footer":                                # body text, and a footer near the bottom edge
    page = doc.new_page(width=595, height=842)
    for i in range(4):
        page.insert_text((60, 100 + i * 16), "Body line %d of the page" % (i + 1), fontname="helv", fontsize=11)
    page.insert_text((60, 815), "Footer of the page 1 / 2", fontname="helv", fontsize=8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "report":                                # four pages with a running title from the second page on, a footer with the page number, a title, headings, a list and a caption
    for n in range(4):
        page = doc.new_page(width=595, height=842)
        if n:
            page.insert_text((60, 40), "Quarterly Review", fontname="helv", fontsize=9)
        page.insert_text((60, 810), "Ref. QR-2026-%d" % 7, fontname="helv", fontsize=9)
        page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(58, 800, 140, 813), "uri": "https://example.com/report"})
        page.insert_text((470, 810), "Page %d of 4" % (n + 1), fontname="helv", fontsize=9)
        if n == 0:
            page.insert_text((60, 120), "Annual Statement", fontname="hebo", fontsize=30)
        page.insert_text((60, 190), "Section %d" % (n + 1), fontname="hebo", fontsize=18)
        for i in range(3):
            page.insert_text((60, 220 + i * 14), "Ordinary body text, line %d on page %d." % (i + 1, n + 1), fontname="helv", fontsize=11)
        if n == 1:
            page.insert_text((60, 290), "•", fontname="helv", fontsize=11)
            page.insert_text((76, 290), "A list item that matters", fontname="helv", fontsize=11)
            page.insert_text((60, 330), "Figure 1. The plant at dusk.", fontname="helv", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "columns":                               # two justified columns, the right one reaching the right edge of its cell
    page = doc.new_page(width=595, height=842)
    text = "Every request is read by two people before the panel decides whether a meeting will be needed for it, and the applicant hears from the office within a week of the decision. "
    page.insert_textbox(pymupdf.Rect(60, 100, 280, 200), text, fontname="helv", fontsize=10, align=3)
    page.insert_textbox(pymupdf.Rect(320, 107, 535, 207), text, fontname="helv", fontsize=10, align=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "flow":                                  # a title over two columns of running text, each of several paragraphs
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 80), "Findings of the review", fontname="hebo", fontsize=18)
    para = "Every request is read by two people before the panel decides whether a meeting will be needed for it, and the applicant hears from the office within a week of the decision. "
    for x0, tag in ((60, "Left"), (320, "Right")):
        y = 110
        for k in range(3):
            page.insert_textbox(pymupdf.Rect(x0, y, x0 + 215, y + 96), "%s column paragraph %d. %s" % (tag, k + 1, para), fontname="helv", fontsize=10, align=3)
            y += 110
    doc.save(sys.argv[1]); sys.exit()
if kind == "uneven":                                # two columns of running text, the right one shorter
    page = doc.new_page(width=595, height=842)
    para = "Every request is read by two people before the panel decides whether a meeting will be needed for it, and the applicant hears from the office within a week of the decision. "
    for x0, count in ((60, 3), (320, 2)):
        for k in range(count):
            page.insert_textbox(pymupdf.Rect(x0, 110 + k * 110, x0 + 215, 206 + k * 110), "Paragraph %d. %s" % (k + 1, para), fontname="helv", fontsize=10, align=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "equation":                              # two columns of running text, an equation with its number at the column's edge in the left one
    page = doc.new_page(width=595, height=842)
    para = "Every request is read by two people before the panel decides whether a meeting will be needed for it, and the applicant hears from the office within a week. "
    page.insert_textbox(pymupdf.Rect(60, 110, 280, 175), para, fontname="helv", fontsize=10, align=3)
    page.insert_text((100, 214), "x = y + z", fontname="helv", fontsize=10)
    page.insert_text((266, 214), "(3)", fontname="helv", fontsize=10)
    page.insert_textbox(pymupdf.Rect(60, 230, 280, 295), para, fontname="helv", fontsize=10, align=3)
    page.insert_textbox(pymupdf.Rect(320, 110, 535, 310), para * 4, fontname="helv", fontsize=10, align=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "tablecol":                              # two columns of running text, a ruled table inside the left one
    page = doc.new_page(width=595, height=842)
    para = "Every request is read by two people before the panel decides whether a meeting will be needed for it, and the applicant hears from the office within a week. "
    page.insert_textbox(pymupdf.Rect(60, 110, 280, 175), para, fontname="helv", fontsize=10, align=3)
    for r in range(3):
        for c in range(2):
            rect = pymupdf.Rect(60 + c * 100, 200 + r * 20, 160 + c * 100, 220 + r * 20)
            page.draw_rect(rect, color=(0.4, 0.4, 0.4), width=0.8)
            page.insert_text((rect.x0 + 6, rect.y0 + 14), "cell %d%d" % (r, c), fontname="helv", fontsize=9)
    page.insert_textbox(pymupdf.Rect(60, 280, 280, 345), para, fontname="helv", fontsize=10, align=3)
    page.insert_textbox(pymupdf.Rect(320, 110, 535, 360), para * 5, fontname="helv", fontsize=10, align=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "dropcap":                               # a large first letter beside the first three lines of a paragraph
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 134), "T", fontname="helv", fontsize=30)
    for i, t in enumerate(("he best views are free, but the", "guided sunrise hike is worth every", "cent and ends with a proper breakfast.")):
        page.insert_text((84, 110 + i * 12), t, fontname="helv", fontsize=10)
    for i, t in enumerate(("Wake early and walk down to the water while", "the light is still soft and the streets belong")):
        page.insert_text((60, 148 + i * 12), t, fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "narrowcap":                             # a large first letter whose box reaches past its ink: the first line tucks under it, and the second line opens a new paragraph
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 60), "Arrivals", fontname="helv", fontsize=16)
    page.insert_text((60, 122), "J", fontname="helv", fontsize=30)
    page.insert_text((70, 110), "ust past the harbour wall they waited.", fontname="helv", fontsize=10)
    page.insert_text((82, 122), "Nobody had expected the boats so early, and", fontname="helv", fontsize=10)
    for i, t in enumerate(("the quay was still being washed down when the", "first of them tied up and began to unload.")):
        page.insert_text((60, 134 + i * 12), t, fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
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
if kind == "chart":                                 # a picture that two gridlines cross, with labels at the left
    page = doc.new_page(width=595, height=842)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 30), False)
    for yy in range(30):
        for xx in range(60):
            pix.set_pixel(xx, yy, (20 + xx * 3, 60 + yy * 4, 120))
    page.insert_image(pymupdf.Rect(100, 100, 400, 250), pixmap=pix, keep_proportion=False)
    for y, label in ((120, "96"), (190, "48")):
        page.draw_line((60, y), (535, y), color=(0.8, 0.8, 0.8), width=0.5)
        page.insert_text((62, y - 3), label, fontname="helv", fontsize=9)
    page.insert_text((60, 300), "Revenue by quarter", fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "beside":                                # a photo with text wrapped round it
    page = doc.new_page(width=595, height=842)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), False)
    for yy in range(40):
        for xx in range(40):
            pix.set_pixel(xx, yy, (20 + xx * 3, 60 + yy * 3, 120))
    page.insert_image(pymupdf.Rect(60, 100, 160, 200), pixmap=pix)
    for i in range(6):
        page.insert_text((165, 110 + i * 15), "Text wrapped round the photo, line %d" % (i + 1), fontname="helv", fontsize=10)
    for i in range(3):
        page.insert_text((60, 225 + i * 15), "Text below the photo runs the full width of the column, line %d" % (i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "tall":                                  # a shaded panel more than half a page high
    page = doc.new_page(width=595, height=842)
    page.draw_rect(pymupdf.Rect(50, 100, 270, 600), color=(0.6, 0.6, 0.6), fill=(0.95, 0.95, 0.9))
    for i in range(3):
        page.insert_text((70, 130 + i * 20), "Text inside the panel, line %d" % (i + 1), fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "unknownfont":                           # a font Windows does not have
    page = doc.new_page(width=595, height=842)
    buf = open(os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "arial.ttf"), "rb").read()
    page.insert_font(fontname="PomeloNoSuchSans", fontbuffer=buf)
    page.insert_text((60, 100), "Set in a font that is not installed", fontname="PomeloNoSuchSans", fontsize=12)
    doc.save(sys.argv[1]); sys.exit()
if kind == "centred":                              # a centred title on two lines of different widths
    page = doc.new_page(width=595, height=842)
    for i, t in enumerate(("A centred title that runs onto", "a second line")):
        w = pymupdf.get_text_length(t, fontname="hebo", fontsize=18)
        page.insert_text(((595 - w) / 2, 100 + i * 22), t, fontname="hebo", fontsize=18)
    page.insert_text((60, 200), "Body text under the title.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "words":                                # lines that start with a word beginning in "o", and two real bullets
    page = doc.new_page(width=595, height=842)
    for i, t in enumerate(("The cost rose by a factor of two in the year,", "of the parts listed here only the first", "on the next line a word starts the same way", "or one more, and then the paragraph ends.")):
        page.insert_text((60, 100 + i * 14), t, fontname="helv", fontsize=11)
    for i, t in enumerate(("o A real bullet written as the letter o", "• A bullet glyph")):
        page.insert_text((60, 200 + i * 16), t, fontname="helv", fontsize=11)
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
if kind == "caption":                               # a photo with a dark band drawn over its foot (with an extra argument: over its top) and a white caption on the band
    page = doc.new_page(width=595, height=842)
    top = len(sys.argv) > 3
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of text above the photo, number %d." % i, fontname="helv", fontsize=11)
    photo = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 160, 100), False)
    photo.clear_with(225)
    page.insert_image(pymupdf.Rect(60, 200, 400, 400), stream=photo.tobytes("jpeg"))
    page.draw_rect(pymupdf.Rect(60, 200, 400, 230) if top else pymupdf.Rect(60, 370, 400, 400), color=None, fill=(0.4, 0.0, 0.0) if top else (0.1, 0.15, 0.3))
    page.insert_text((70, 220 if top else 390), "Caption on the band", fontname="helv", fontsize=11, color=(1, 1, 1))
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
if kind == "faint":                                 # a see-through word over black text, and a see-through box on paper with text in it (with an extra argument: other opacities, colours and size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 14 if other else 24
    page.insert_text((60, 100), "Black text that a pale word crosses", fontname="helv", fontsize=size)
    page.insert_text((60, 100), "STAMP", fontname="hebo", fontsize=size, color=(0.2, 0.2, 0.6) if other else (1, 0, 0), fill_opacity=0.6 if other else 0.3)
    page.draw_rect(pymupdf.Rect(60, 300, 400, 360), color=None, fill=(0.2, 0.4, 0.6) if other else (0, 0, 1), fill_opacity=0.4 if other else 0.5)
    page.insert_text((75, 335), "Text in the tinted box", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "veil":                                  # a very faint box over running text (with an extra argument: another colour, opacity, size and place)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 14 if other else 12
    for i in range(6):
        page.insert_text((60, 100 + i * 20), "Running paragraph number %d goes straight across the whole width of the sheet." % (i + 1), fontname="helv", fontsize=size)
    box = pymupdf.Rect(50, 128, 480, 206) if other else pymupdf.Rect(50, 140, 420, 200)
    page.draw_rect(box, color=None, fill=(0.2, 0.3, 0.9) if other else (1, 0.8, 0), fill_opacity=0.2 if other else 0.15)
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
if kind == "leaders":                               # contents lines: a title, a run of spaced dots and a page number, in one piece (with an extra argument: solid dots as a piece of their own, another size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 10 if other else 12
    for i, (title, number) in enumerate((("Introduction", "3"), ("Methods and materials", "14"), ("Results", "127"))):
        y = 120 + i * 24
        wide = pymupdf.get_text_length(title, fontname="helv", fontsize=size)
        if other:
            page.insert_text((60, y), title, fontname="helv", fontsize=size)
            dots = "." * int((460 - 60 - wide) / pymupdf.get_text_length(".", fontname="helv", fontsize=size))
            page.insert_text((60 + wide + 6, y), dots + " " + number, fontname="helv", fontsize=size)
        else:
            dots = ". " * int((470 - 60 - wide) / pymupdf.get_text_length(". ", fontname="helv", fontsize=size))
            page.insert_text((60, y), title + " " + dots + number, fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "stroke":                                # menu lines: a name, a dotted stroke along the baseline and a price (with an extra argument: a dashed one, another size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 10 if other else 12
    for i, (name, price) in enumerate((("Tomato soup", "4.50"), ("Grilled halloumi with herbs", "9.00"), ("Lemon tart", "5.25"))):
        y = 120 + i * 24
        wide = pymupdf.get_text_length(name, fontname="helv", fontsize=size)
        page.insert_text((60, y), name, fontname="helv", fontsize=size)
        page.insert_text((450, y), price, fontname="helv", fontsize=size)
        page.draw_line((60 + wide + 6, y), (444, y), color=(0.3, 0.3, 0.3), width=1.0, dashes="[4 3] 0" if other else "[1 3] 0")
    doc.save(sys.argv[1]); sys.exit()
if kind == "huge":                                  # a page larger than Word's 22 inches, portrait (with an extra argument: a long banner), with a link on a line of its text
    banner = len(sys.argv) > 3
    page = doc.new_page(width=3000 if banner else 1700, height=400 if banner else 2400)
    size = 60 if banner else 40
    page.insert_text((60, 150), "Visit the example site", fontname="helv", fontsize=size)
    page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(60, 150 - size, 60 + 12 * size, 150 + size / 4), "uri": "https://example.com/"})
    page.insert_text((60, 300), "A second line of the page that Word must still hold as text", fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "spaced":                                # a word whose letters are set apart one by one (with an extra argument: another size and spacing), among ordinary lines
    page = doc.new_page(width=595, height=842)
    size, extra = (10, 0.6) if len(sys.argv) > 3 else (14, 1.0)
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of running text number %d." % i, fontname="helv", fontsize=11)
    buf = open(os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "arial.ttf"), "rb").read()
    page.insert_font(fontname="Trk", fontbuffer=buf, set_simple=True)
    font = pymupdf.Font(fontbuffer=buf)
    x = 60
    for ch in "TRACKED":
        page.insert_text((x, 200), ch, fontname="Trk", fontsize=size)
        x += font.text_length(ch, fontsize=size) + extra
    page.insert_text((60, 260), "A closing ordinary line of text.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "marker":                                # short words after a bullet (with an extra argument: after a number, in another size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    buf = open(os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "arial.ttf"), "rb").read()
    page.insert_font(fontname="Trk", fontbuffer=buf, set_simple=True)
    for i, word in enumerate(("Gym", "Pool", "Spa")):
        page.insert_text((60, 100 + i * 16), ("%d. %s" % (i + 1, word)) if other else ("• " + word), fontname="Trk", fontsize=12 if other else 11)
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
if kind == "microtext":                             # the same label, set very small on a coloured bar, three times at three heights (with an extra argument: smaller, dark on yellow)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Ordinary line of running text number %d." % i, fontname="helv", fontsize=11)
    for y in (300, 450, 600):
        page.draw_rect(pymupdf.Rect(50, y - 8, 90, y + 10), color=None, fill=(1, 0.9, 0.3) if other else (0.1, 0.3, 0.7))
        page.insert_text((53, y), "Gate in: seal and", fontname="helv", fontsize=1.5 if other else 2, color=(0, 0, 0) if other else (1, 1, 1))
        page.insert_text((53, y + 3), "damage check", fontname="helv", fontsize=1.5 if other else 2, color=(0, 0, 0) if other else (1, 1, 1))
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
if kind == "sheetgrid":                            # a spreadsheet page: a ruled grid of 30 rows and 5 columns, a header band that runs on past the grid and off the sheet, every third row shaded (extra argument: the grid as thin filled rectangles, on Letter paper)
    other = len(sys.argv) > 3
    page = doc.new_page(width=612 if other else 595, height=792 if other else 842)
    xs, top, row = [50, 140, 230, 320, 410, 500], 60, 14
    page.draw_rect(pymupdf.Rect(50, top, 900, top + row), color=None, fill=(0.0, 0.13, 0.38))
    for r in range(1, 30):
        if r % 3 == 0:
            page.draw_rect(pymupdf.Rect(50, top + r * row, 500, top + (r + 1) * row), color=None, fill=(0.85, 0.9, 0.95))
    for r in range(30):
        for c in range(5):
            text = ("Cost centre", "Region", "Budget", "Actual", "Variance")[c] if r == 0 else ("CC-%d" % (4100 + r), "Region %d" % (r % 4), "%d,%03d" % (r * 7, r * 13), "%d,%03d" % (r * 6, r * 11), "%d" % (r * 3))[c]
            page.insert_text((xs[c] + 3, top + r * row + 10), text, fontname="helv", fontsize=8, color=(1, 1, 1) if r == 0 else (0, 0, 0))
    for r in range(31):
        y = top + r * row
        if other:
            page.draw_rect(pymupdf.Rect(50, y - 0.25, 500, y + 0.25), color=None, fill=(0.6, 0.6, 0.6))
        else:
            page.draw_line((50, y), (500, y), color=(0.6, 0.6, 0.6), width=0.5)
    for x in xs:
        if other:
            page.draw_rect(pymupdf.Rect(x - 0.25, top, x + 0.25, top + 30 * row), color=None, fill=(0.6, 0.6, 0.6))
        else:
            page.draw_line((x, top), (x, top + 30 * row), color=(0.6, 0.6, 0.6), width=0.5)
    doc.save(sys.argv[1]); sys.exit()
if kind == "shadedrows":                            # a ledger of narrow columns whose texts nearly touch, every second row shaded by one rectangle across the first three columns (extra argument: wider columns and a larger size)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    size, xs, top, row = (10, [50, 96, 176, 256, 336], 60, 16) if other else (8, [50, 86, 150, 210, 290], 60, 13)
    for r in range(16):
        y = top + r * row
        if r % 2 == 1:
            page.draw_rect(pymupdf.Rect(xs[0], y, xs[3], y + row), color=None, fill=(0.95, 0.95, 0.95))
        page.draw_rect(pymupdf.Rect(xs[3], y, xs[4], y + row), color=None, fill=(0.9, 0.95, 0.6 + r / 60))
        bar = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 10, 4), False)
        bar.clear_with(120)
        page.insert_image(pymupdf.Rect(xs[3] + 1, y + 2, xs[3] + 1 + 3 + 2 * r, y + row - 2), pixmap=bar)
        page.draw_line((xs[0], y), (xs[4], y), color=(0.6, 0.6, 0.6), width=0.5)
        if other:
            page.draw_rect(pymupdf.Rect(xs[0], y - 0.25, xs[4], y + 0.25), color=None, fill=(0.6, 0.6, 0.6))
        cells =("CC-%d" % (4100 + r), ("Northern", "Sabah", "East Coast", "Sarawak")[r % 4], "L. Wong", "%d,%03d" % (r * 7, r * 13))
        for c in range(4):
            page.insert_text((xs[c] + 1, y + row - 3.5), cells[c], fontname="helv", fontsize=size)
    for x in xs:
        page.draw_line((x, top), (x, top + 16 * row), color=(0.6, 0.6, 0.6), width=0.5)
    page.draw_line((xs[0], top + 16 * row), (xs[4], top + 16 * row), color=(0.6, 0.6, 0.6), width=0.5)
    doc.save(sys.argv[1]); sys.exit()
if kind == "chevrons":                              # three filled chevrons down the left, white labels on them, white outlined rounded boxes beside them, only two holding text, all inside a hairline frame (extra argument: other colours and sizes)
    other = len(sys.argv) > 3
    page = doc.new_page(width=720 if other else 960, height=405 if other else 540)
    fill = (0.8, 0.4, 0.1) if other else (0.27, 0.45, 0.77)
    page.insert_text((40, 60), "How a container moves", fontname="helv", fontsize=24)
    k = 0.75 if other else 1.0
    page.draw_rect(pymupdf.Rect(37.3 * k, 156.7 * k, 920.5 * k, 380.6 * k), color=(0, 0, 0), width=0.14)
    for i in range(3):
        y = (160 + i * 68) * k
        page.draw_polyline([(40 * k, y), (69.4 * k, y + 12 * k), (98.8 * k, y), (98.8 * k, y + 72 * k), (69.4 * k, y + 84 * k), (40 * k, y + 72 * k)], fill=fill, color=fill, closePath=True)
        page.insert_text((46 * k, y + 44 * k), ("Gate in", "Vessel out", "Yard stack")[i], fontname="helv", fontsize=6 * k, color=(1, 1, 1))
        page.draw_rect(pymupdf.Rect(98.8 * k, y, 920 * k, y + 54.6 * k), color=fill, fill=(1, 1, 1), radius=0.2)
    page.insert_text((110 * k, 190 * k), "Quay: crane moves 28 per hour", fontname="helv", fontsize=14 * k)
    page.insert_text((110 * k, 258 * k), "Gate out: release by customs", fontname="helv", fontsize=14 * k)
    doc.save(sys.argv[1]); sys.exit()
if kind == "panel":                                 # running text and a small outlined panel of figures at the foot of the right column, as a climate chart is (extra argument: A4 paper and a larger panel)
    other = len(sys.argv) > 3
    w, h = (595, 842) if other else (612, 792)
    page = doc.new_page(width=w, height=h)
    for i in range(34):
        page.insert_text((50, 60 + i * 14), "Ordinary line of running text number %d which fills the left of the page." % i, fontname="helv", fontsize=10)
    x0, y0, side = (w - 200, h - 330, 150) if other else (w - 190, h - 290, 140)
    page.draw_rect(pymupdf.Rect(x0 - 8, y0 - 8, x0 + side + 40, y0 + 190), color=(0.8, 0.8, 0.8), width=0.8)
    for c in range(12):
        x = x0 + c * (side + 20) / 12
        page.insert_text((x, y0 + 10), "JFMAMJJASOND"[c], fontname="helv", fontsize=6)
        for r in range(3):
            page.insert_text((x, y0 + 30 + r * 40), "%d" % (20 + c + r * 5), fontname="helv", fontsize=6)
        page.draw_rect(pymupdf.Rect(x, y0 + 60 - c, x + 5, y0 + 80), color=None, fill=(0.3, 0.5, 0.8))
    doc.save(sys.argv[1]); sys.exit()
if kind == "bars":                                  # a column chart on a page of text: three bars of one colour drawn as one path, a second series, gridlines and labels above the bars (extra argument: each bar as a closed run of lines, other colours)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    for i in range(3):
        page.insert_text((60, 80 + i * 14), "Ordinary line of running text number %d above the chart." % i, fontname="helv", fontsize=10)
    for y in (200, 240, 280, 320):
        page.draw_line((70, y), (400, y), color=(0.85, 0.85, 0.85), width=0.5)
    series = ((0.9, 0.5, 0.2) if not other else (0.2, 0.6, 0.3), (0.27, 0.45, 0.77))
    shape = page.new_shape()
    for i, top in enumerate((230, 215, 250)):
        x = 100 + i * 100
        if other:
            shape.draw_polyline([(x + 30, top), (x + 60, top), (x + 60, 340), (x + 30, 340)])
            shape.draw_line((x + 30, 340), (x + 30, top))
        else:
            shape.draw_rect(pymupdf.Rect(x + 30, top, x + 60, 340))
    shape.finish(fill=series[0], color=None, closePath=other)
    shape.commit()
    for i, top in enumerate((250, 240, 260)):
        page.draw_rect(pymupdf.Rect(100 + i * 100, top, 130 + i * 100, 340), color=None, fill=series[1])
        page.insert_text((105 + i * 100, top - 6), "%d" % (45800 + i * 3100), fontname="helv", fontsize=7)
    page.insert_text((60, 420), "A line of running text below the chart.", fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "clipped":                               # a long title in a cell that is narrower than it: the page's clip path cuts the title off (extra argument: another size, place and width, or "edge": no clip path, the title runs over the foot of the sheet)
    edge = len(sys.argv) > 3 and sys.argv[3] == "edge"
    other = len(sys.argv) > 3 and not edge
    page = doc.new_page(width=595, height=842)
    size, x, y, wide = (9, 80, 300, 60) if other else (12, 60, 841 if edge else 100, 100)
    page.insert_text((x, y), "Harbourline Logistics Berhad: cost centre ledger", fontname="helv", fontsize=size)
    if not edge:
        page.clean_contents()
        xref = page.get_contents()[0]
        clip = b"q %d %d %d %d re W n\\n" % (x, 842 - y - size, wide, size * 1.5)
        doc.update_stream(xref, clip + doc.xref_stream(xref) + b"\\nQ\\n")
    page.insert_text((60, 500), "An ordinary line below the title.", fontname="helv", fontsize=11)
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
if kind == "stripedrows":                           # thirty rows of figures, every other row on a shaded band that spans the page, no lines (with an extra argument: other size, colour and band)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size, pitch = (9, 19) if other else (11, 22)
    for i in range(40 if other else 30):
        y = 80 + i * pitch
        if i % 2 == 0:
            page.draw_rect(pymupdf.Rect(40, y - pitch + 6, 555, y + 6), color=None, fill=(0.85, 0.9, 0.8) if other else (0.94, 0.95, 0.97))
        for j, x in enumerate((50, 200, 330, 450)):
            page.insert_text((x, y), ("Item %d" % i, "Units %d" % (i * 3), "Cost %d.50" % (i + 10), "Total %d" % (i * 7))[j], fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "ruledpaper":                            # running text inside rules down both sides and along the foot: the rules are one figure whose box covers the sheet and whose ink does not (with an extra argument: another pitch and place)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    pitch, left, right = (18, 70, 540) if other else (24, 100, 580)
    for i in range(28):
        page.insert_text((left + 6, 80 + i * pitch), "Line %d of the ruled page runs across the sheet from the left edge to the right edge." % (i + 1), fontname="helv", fontsize=9)
    page.draw_line((left, 10), (left, 800), color=(0, 0, 0), width=1)
    page.draw_line((right, 10), (right, 800), color=(0, 0, 0), width=1)
    page.draw_line((left, 780), (right, 780), color=(0, 0, 0), width=1)
    doc.save(sys.argv[1]); sys.exit()
if kind == "mathpage":                              # paragraphs of running text and rows of short pieces of an equation, with a small picture (with an extra argument: other size)
    page = doc.new_page(width=595, height=842)
    size = 10 if len(sys.argv) > 3 else 11
    pic = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 60), False)
    pic.clear_with(120)
    page.insert_image(pymupdf.Rect(450, 40, 510, 100), stream=pic.tobytes("png"))
    y = 120
    for p in range(3):
        for i in range(5):
            page.insert_text((72, y), "Paragraph %d line %d holds a sentence that fills the width of the page." % (p + 1, i + 1), fontname="helv", fontsize=size)
            y += 1.4 * size
        y += 8
        for r in range(6):
            for x, t in zip((100, 150, 200, 290, 420), ("E%d" % (p * 6 + r), "=", "m", "c2", "(%d)" % (p * 6 + r + 1))):
                page.insert_text((x, y), t, fontname="helv", fontsize=size)
            y += 1.8 * size
        y += 8
    doc.save(sys.argv[1]); sys.exit()
if kind == "examgrid":                              # a box and a ruled grid of short labels that touch, with a sentence of instructions inside both, on a page of plain text (with an extra argument: other size)
    page = doc.new_page(width=595, height=842)
    size = 10 if len(sys.argv) > 3 else 9
    for i in range(8):
        page.insert_text((50, 70 + i * 14), "Plain text of the exam paper runs across the page, line %d." % (i + 1), fontname="helv", fontsize=size)
    page.draw_rect(pymupdf.Rect(50, 363, 420, 391), color=(0, 0, 0), width=1)
    page.draw_rect(pymupdf.Rect(397, 397, 533, 437), color=None, fill=(0.9, 0.91, 0.92))
    for k in range(11):
        page.draw_line((397, 397 + k * 19.8), (533, 397 + k * 19.8), color=(0, 0, 0), width=0.7)
    for x in (397, 476, 533):
        page.draw_line((x, 397), (x, 615), color=(0, 0, 0), width=0.7)
    page.insert_text((410, 412), "Question", fontname="hebo", fontsize=size)
    page.insert_text((490, 412), "Mark", fontname="hebo", fontsize=size)
    for k in range(8):
        page.insert_text((430, 450 + k * 19.8), str(k + 1), fontname="helv", fontsize=size)
    page.insert_text((55, 430), "Instructions", fontname="hebo", fontsize=size)
    page.insert_text((55, 450), "Use black ink or black ball-point pen. Draw diagrams in pencil.", fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "chartlabels":                           # a line chart with its axis labels on a page of plain text (with an extra argument: other labels and size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 10 if other else 9
    for i in range(20):
        page.insert_text((60, 60 + i * 13), "Plain text above the chart runs across the page, line %d of the report." % (i + 1), fontname="helv", fontsize=9)
    page.draw_line((120, 400), (120, 580), color=(0, 0, 0), width=1)
    page.draw_line((120, 580), (420, 580), color=(0, 0, 0), width=1)
    points = [(120, 560), (180, 520), (240, 540), (300, 470), (360, 440), (420, 420)]
    for a, b in zip(points, points[1:]):
        page.draw_line(a, b, color=(0.8, 0.1, 0.1), width=2)
    for k, v in enumerate(("0", "5", "10", "15", "20") if other else ("0", "50", "100", "150", "200")):
        page.insert_text((125, 556 - k * 35), v, fontname="helv", fontsize=size)
    for k, m in enumerate(("Q1", "Q2", "Q3", "Q4", "Q5", "Q6") if other else ("Jan", "Feb", "Mar", "Apr", "May", "Jun")):
        page.insert_text((140 + k * 45, 574), m, fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "wordmark":                              # a mark drawn in vector next to its name on one line, then a paragraph (with an extra argument: a taller mark and another size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    page.draw_oval(pymupdf.Rect(68, 43, 102, 90 if other else 81), color=None, fill=(0.2, 0.5, 0.35))
    page.draw_line((85, 47), (85, 86 if other else 77), color=(1, 1, 1), width=1)
    page.insert_text((104, 70 if other else 66), "Verdant and Co", fontname="hebo", fontsize=16 if other else 14)
    for i in range(10):
        page.insert_text((68, 160 + i * 15), "Dear customer, this paragraph of the letter runs across the page and on to line %d of it." % (i + 1), fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "fragments":                             # rows of pieces of mathematics placed at points, with a fraction bar and a small picture, among a few lines of text (with an extra argument: other places)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    pic = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 30), False)
    pic.clear_with(150)
    page.insert_image(pymupdf.Rect(480, 40, 540, 70), stream=pic.tobytes("png"))
    for i in range(3):
        page.insert_text((72, 70 + i * 14), "A sentence of the thesis that runs across the whole width of the page, line %d." % (i + 1), fontname="helv", fontsize=11)
    for r in range(12):
        y = 160 + r * 32
        for x, t in zip((90, 130, 180, 250, 330, 420) if not other else (100, 160, 205, 300, 360, 450), ("x", "=", "a", "+", "b", "%d" % r)):
            page.insert_text((x, y), t, fontname="helv", fontsize=11)
        page.draw_line((170, y - 14), (230, y - 14), color=(0, 0, 0), width=0.8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "beyond":                                # a column of running text on the left, a picture behind a label on the right (with an extra argument: the label on another line)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    pic = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 100, 40), False)
    pic.clear_with(200)
    page.insert_image(pymupdf.Rect(430, 700 if other else 100, 530, 740 if other else 140), stream=pic.tobytes("png"))
    page.insert_text((450, 725 if other else 125), "Label on picture", fontname="helv", fontsize=9, color=(0, 0, 0))
    for i in range(12):
        page.insert_text((72, 100 + i * 14), "A column of text at the left of the sheet, line %d." % (i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "statement":                             # a statement: a header band, rows of date, two-line description, category and figures, every other row shaded, a rule under each row, printers' marks in the margin (with an extra argument: Letter paper, fills only, other columns, the marks at the right edge)
    other = len(sys.argv) > 3
    page = doc.new_page(width=612 if other else 595, height=792 if other else 842)
    left, right = (36, 560) if other else (42.5, 552.8)
    pitch, size = (27.0, 9) if other else (23.2, 8)
    cols = (44, 100, 290, 400) if other else (48.5, 91, 306, 424.9)
    page.draw_rect(pymupdf.Rect(left, 100, right, 116), color=None, fill=(0.04, 0.36, 0.48))
    for x, t in zip(cols, ("Date", "Description", "Category", "Amount")):
        page.insert_text((x, 111), t, fontname="hebo", fontsize=size, color=(1, 1, 1))
    for i in range(22 if other else 30):
        top = 116 + i * pitch
        if i % 2 == 0:
            page.draw_rect(pymupdf.Rect(left, top, right, top + pitch), color=None, fill=(0.96, 0.97, 0.98))
        if not other:
            page.draw_line((left, top + pitch), (right, top + pitch), color=(0.87, 0.89, 0.91), width=0.25)
        page.insert_text((cols[0], top + 11), "%d Aug" % (i + 1), fontname="helv", fontsize=size)
        page.insert_text((cols[1], top + 11), "SHOP NUMBER %d" % i, fontname="helv", fontsize=size)
        if not other or i % 3:
            page.insert_text((cols[1], top + 19), "CARD 4417 REF %d" % (i * 7), fontname="helv", fontsize=size - 2)
        page.insert_text((cols[2], top + 11), ("Groceries", "Transport", "Health")[i % 3], fontname="helv", fontsize=size)
        figure = "%d.%02d" % (i * 3 + 5, i * 7 % 100)
        page.insert_text((cols[3] + 60 - pymupdf.get_text_length(figure, fontname="helv", fontsize=size), top + 11), figure, fontname="helv", fontsize=size)
    for y in (160, 172, 230):
        x = 586 if other else 11.3
        page.draw_rect(pymupdf.Rect(x, y, x + 17, y + 2.3), color=None, fill=(0, 0, 0))
    doc.save(sys.argv[1]); sys.exit()
if kind == "indexcols":                             # an index in three columns, each entry a name and its page number flush right, the columns eight points apart (with an extra argument: two columns, numbers of one to three digits, another size)
    page = doc.new_page(width=595, height=842)
    other = len(sys.argv) > 3
    size = 10 if other else 8.5
    page.insert_text((48.5, 90), "Index", fontname="hebo", fontsize=26)
    starts = (50, 300) if other else (48.5, 214.6, 380.7)
    wide = 238 if other else 158
    for c, x in enumerate(starts):
        for i in range(24):
            number = str(i * 7 + 3 if other else i + 3)
            page.insert_text((x, 120 + i * 13), "Entry %d of column %d" % (i + 1, c + 1), fontname="helv", fontsize=size)
            page.insert_text((x + wide - pymupdf.get_text_length(number, fontname="helv", fontsize=size), 120 + i * 13), number, fontname="helv", fontsize=size)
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
if kind == "scan-sideways":                         # a landscape page stored with /Rotate 270, its picture and its invisible text layer turned with it; argument: the size of the text : the angle to show it at, 270 being upright
    size, angle = map(int, sys.argv[3].split(":"))
    words = ["Cost summary for the harbour depot", "The first line of the report runs across the page.", "A second line follows it on the same sheet."]
    src = pymupdf.open(); sp = src.new_page(width=842, height=595)
    for i, t in enumerate(words):
        sp.insert_text((60, 100 + i * 30), t, fontname="helv", fontsize=size + (6 if i == 0 else 0))
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=100), rotate=270)
    for i, t in enumerate(words):
        page.insert_text((495 - i * 30, 60), t, fontname="helv", fontsize=size + (6 if i == 0 else 0), rotate=270, render_mode=3)
    page.set_rotation(angle)
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-faint":                            # one dark line and the show-through of the other side of the sheet; argument: grey of the ghost : mirror or plain : size
    grey, how, size = sys.argv[3].split(":")
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    sp.draw_rect(sp.rect, color=None, fill=(0.97, 0.97, 0.97))
    sp.insert_text((60, 120), "Delivery note for the harbour depot", fontname="helv", fontsize=float(size) + 4, color=(0.1, 0.1, 0.1))
    for i, t in enumerate(("Back of the sheet printed in another ink that shows through", "A second line of the same ghost text on the back page", "And a third line that nobody can read in daylight")):
        kw = dict(morph=(pymupdf.Point(297, 421), pymupdf.Matrix(-1, 0, 0, 1, 0, 0))) if how == "mirror" else {}
        sp.insert_text((60, 300 + i * 30), t, fontname="helv", fontsize=float(size), color=(float(grey),) * 3, **kw)
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=150))
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-photo":                            # a picture of a page with an invisible text layer; argument: how much of the light is left at the far side of the sheet : the angle each line differs from the one above
    shade, bend = (float(v) for v in sys.argv[3].split(":"))
    lines = ["Water supply review for the northern districts", "The first line of the note is set across the page.", "A second line follows it on the same sheet.", "And a third line closes the paragraph.", "Contact the office on the number printed above."]
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    for i in range(40):
        g = 1 - (1 - shade) * i / 39
        sp.draw_rect(pymupdf.Rect(i * 595 / 40, 0, (i + 1) * 595 / 40 + 1, 842), color=None, fill=(0.96 * g,) * 3)
    page = doc.new_page(width=595, height=842)
    def put(p, mode):
        for i, t in enumerate(lines):
            p.insert_text((60, 150 + i * 40), t, fontname="helv", fontsize=12, color=(0.1,) * 3, render_mode=mode, morph=(pymupdf.Point(60, 150 + i * 40), pymupdf.Matrix((i - 2) * bend)))
    put(sp, 0)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=100))
    put(page, 3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-stamp":                            # a scan with a red stamp; argument: over (the stamp lies across two lines, the page carries a text layer) or tilt (a stamp turned by an angle below the text, no layer) : the angle : the size of the text
    how, tilt, size = sys.argv[3].split(":")
    tilt, size = float(tilt), float(size)
    lines = ["Delivery note for the harbour depot at Pasir Gudang", "The goods listed below were received in good order on the date shown.", "Any damage must be reported to the office within seven days of this date.",
             "A second copy of this note is kept with the shipping documents.", "Questions about this delivery should be sent to the records office."]
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    sp.draw_rect(sp.rect, color=None, fill=(0.96, 0.96, 0.96))
    for i, t in enumerate(lines):
        sp.insert_text((60, 150 + i * 28), t, fontname="helv", fontsize=size, color=(0.1,) * 3)
    red = (0.8, 0.1, 0.15)
    if how == "over":
        sp.insert_text((330, 230), "RECEIVED", fontname="hebo", fontsize=size * 2.2, color=red)
        sp.draw_rect(pymupdf.Rect(320, 195, 480, 245), color=red, width=2)
    else:
        pivot = pymupdf.Point(250, 420)
        sp.insert_text(pivot, "RECEIVED 09 NOV 2026", fontname="hebo", fontsize=size * 2, color=red, morph=(pivot, pymupdf.Matrix(tilt)))
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=150))
    if how == "over":
        for i, t in enumerate(lines):
            page.insert_text((60, 150 + i * 28), t, fontname="helv", fontsize=size, render_mode=3)
        page.insert_text((330, 230), "RECEIVED", fontname="hebo", fontsize=size * 2.2, render_mode=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-pen":                              # a scan of black print with two lines written over it by hand in a coloured pen, all with a text layer; argument: blue or green : the size of the text
    pen, size = sys.argv[3].split(":")
    size = float(size)
    ink = {"blue": (0.1, 0.2, 0.75), "green": (0.05, 0.5, 0.2)}[pen]
    lines = ["Delivery note for the harbour depot at Pasir Gudang", "The goods listed below were received in good order on the date shown.", "Checked against the order and signed for by the night supervisor.",
             "Two crates were damaged and are to be returned to the supplier.", "Questions about this delivery should be sent to the records office."]
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    sp.draw_rect(sp.rect, color=None, fill=(0.96, 0.96, 0.96))
    page = doc.new_page(width=595, height=842)
    for i, t in enumerate(lines):
        by_hand = i in (2, 3)
        sp.insert_text((60, 150 + i * 28), t, fontname="heit" if by_hand else "helv", fontsize=size, color=ink if by_hand else (0.1,) * 3)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=150))
    for i, t in enumerate(lines):
        page.insert_text((60, 150 + i * 28), t, fontname="heit" if i in (2, 3) else "helv", fontsize=size, render_mode=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-signature":                        # a scan of a letter with an underlined printed title and, as large, a signature whose letters run into one another, all with a text layer; argument: the size of the two
    size = float(sys.argv[3])
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    page = doc.new_page(width=595, height=842)
    lines = [(100, "Terms and Conditions of Supply", "hebo", size)] + [(150 + i * 20, t, "helv", 11) for i, t in enumerate(("The goods are sent within ten days of the order.", "Payment is due thirty days after the invoice.", "Yours sincerely,"))] + [(290, "Head of Records", "helv", 11)]
    for y, t, font, s in lines:
        sp.insert_text((60, y), t, fontname=font, fontsize=s)
    sp.draw_line((60, 100 + 0.12 * size), (60 + pymupdf.get_text_length(lines[0][1], fontname="hebo", fontsize=size), 100 + 0.12 * size), width=0.06 * size)
    name, x = "Margaret Okafor Lindqvist", 60
    for c in name:
        sp.insert_text((x, 255), c, fontname="tiit", fontsize=size)
        x += pymupdf.get_text_length(c, fontname="tiit", fontsize=size) - (0.12 * size if c != " " else 0)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=150))
    for y, t, font, s in lines + [(255, name, "tiit", size * (x - 60) / pymupdf.get_text_length(name, fontname="tiit", fontsize=size))]:
        page.insert_text((60, y), t, fontname=font, fontsize=s, render_mode=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-mixed":                            # a scan slanted by an angle whose text layer sets each word at the height of its own box and puts the last three words of a row on a baseline of their own; argument: the angle : the size of the text : how far those words stand off the row
    tilt, size, drift = (float(v) for v in sys.argv[3].split(":"))
    rows = ["Thank you for your letter of 2 November. As you asked, we have closed the account.", "The closing balance has been transferred to your account at the bank in full.", "Interest was added on the day of closure and a final statement will follow soon."]
    jit = [1.0, 0.9, 1.1, 0.95, 1.15, 0.9, 1.05, 0.95]
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    page = doc.new_page(width=595, height=842)
    def put(p, x, y, t, s, mode):
        p.insert_text((x, y), t, fontname="helv", fontsize=s, render_mode=mode, morph=(pymupdf.Point(60, 150), pymupdf.Matrix(tilt)))
    for i, row in enumerate(rows):
        x = 60.0
        for k, w in enumerate(row.split()):
            put(sp, x, 150 + i * 24, w, size, 0)
            put(page, x, 150 + i * 24 + (drift if k >= len(row.split()) - 3 else 0), w, size * jit[(k + i) % len(jit)], 3)
            x += pymupdf.get_text_length(w + " ", fontname="helv", fontsize=size)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=100), overlay=False)
    doc.save(sys.argv[1]); sys.exit()
if kind == "layer":                                 # a scan that carries a text layer: the picture of a page with a title, three lines and a signature, and the text of them drawn invisibly over it
    # (with an extra argument "under": the text drawn first and the picture over it; "skew": the lines of the layer slanted by 1.5 degrees)
    how = sys.argv[3] if len(sys.argv) > 3 else ""
    ink = pymupdf.open(); ip = ink.new_page(width=595, height=842)
    lines = [(60, 100, "Quarterly Report of the Harbour", 26)] + [(60, 200 + i * 20, t, 11) for i, t in enumerate(("The first line of the letter runs across the page.", "A second line follows it on the same sheet.", "And a third line closes the paragraph."))]
    for x, y, t, size in lines:
        ip.insert_text((x, y), t, fontname="helv", fontsize=size)
    for i in range(14):
        ip.draw_line((60 + i * 6, 340 + (i % 3) * 9), (95 + i * 8, 372 - (i % 4) * 7), color=(0, 0, 0), width=2.5)
    pix = ip.get_pixmap(dpi=100)
    page = doc.new_page(width=595, height=842)
    def text():
        for x, y, t, size in lines + [(60, 368, "Okafor", 26)]:
            kw = dict(morph=(pymupdf.Point(297, 421), pymupdf.Matrix(1.5))) if how == "skew" else {}
            page.insert_text((x, y), t, fontname="helv", fontsize=size, render_mode=0 if how == "under" else 3, color=(0, 0, 0), **kw)
    if how == "under":
        text()
    page.insert_image(page.rect, pixmap=pix)
    if how != "under":
        text()
    doc.save(sys.argv[1]); sys.exit()
if kind == "mathfonts":                             # a line in a font named CMMI10 (the italic letters of a TeX paper) and one in XYZABC+CMSY10 (its symbols), among running text (with an extra argument: LMMathItalic10 and MSAM10, another size)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    size = 16 if other else 11
    page.insert_text((72, 90), "A sentence of running text before the equation.", fontname="cour", fontsize=size)
    for name, file in (("mm", "times.ttf"), ("ms", "arial.ttf")):
        page.insert_font(fontname=name, fontfile="C:/Windows/Fonts/" + file, set_simple=True)
    page.insert_text((72, 130), "x + y = z", fontname="mm", fontsize=size)
    page.insert_text((72, 170), "( a = b )", fontname="ms", fontsize=size)
    page.insert_text((72, 210), "A sentence of running text after the equation.", fontname="cour", fontsize=size)
    doc.save(sys.argv[1]); doc.close()
    names = {"TimesNewRomanPSMT": "LMMathItalic10-Regular" if other else "CMMI10", "ArialMT": "QWERTY+MSAM10" if other else "XYZABC+CMSY10"}
    doc = pymupdf.open(sys.argv[1])
    for f in doc[0].get_fonts():
        if f[3] in names:
            doc.xref_set_key(f[0], "BaseFont", "/" + names[f[3]])
    doc.save(sys.argv[1] + ".tmp"); doc.close(); os.replace(sys.argv[1] + ".tmp", sys.argv[1]); sys.exit()
if kind == "mathletters":                           # letters of the mathematical alphabets (U+1D44E and its neighbours) drawn from a font that has them, among running text (with an extra argument: other letters and another size)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    size = 16 if other else 11
    page.insert_text((72, 90), "A sentence of running text before the equation.", fontname="helv", fontsize=size)
    text = "\u{1D6FC} + \u{1D6FD} = \u{1D7D8}" if other else "\u{1D44E} + \u{1D44F} = \u{1D450}"
    font = pymupdf.Font(fontfile="C:/Windows/Fonts/seguisym.ttf")
    tw = pymupdf.TextWriter(page.rect)
    tw.append((72, 130), text, font=font, fontsize=size)
    tw.write_text(page)
    page.insert_text((72, 170), "A sentence of running text after the equation.", fontname="helv", fontsize=size)
    xref = [f for f in page.get_fonts() if f[3].startswith("Segoe")][0][0]
    cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange %d beginbfchar %s endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"
    rows = ["<%04x> <%s>" % (font.has_glyph(ord(c)), c.encode("utf-16-be").hex()) for c in sorted(set(text))]
    doc.update_stream(int(doc.xref_get_key(xref, "ToUnicode")[1].split()[0]), (cmap % (len(rows), " ".join(rows))).encode())
    doc.save(sys.argv[1]); sys.exit()
if kind == "rtl":                                   # an Arabic paragraph of two lines and a Hebrew one, set right to left and shaped by the PDF writer (with an extra argument: a Latin word and a number in the Hebrew line, another size)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    css = "@font-face{font-family:AR;src:url(arial.ttf)} body{font-family:AR;font-size:%dpt}" % (16 if other else 13)
    fonts = pymupdf.Archive("C:/Windows/Fonts")
    arabic = "\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645 \u0647\u0630\u0627 \u0646\u0635 \u0639\u0631\u0628\u064a \u0637\u0648\u064a\u0644 \u064a\u0644\u0641 \u0639\u0644\u0649 \u0623\u0643\u062b\u0631 \u0645\u0646 \u0633\u0637\u0631 \u0648\u0627\u062d\u062f \u0641\u064a \u0627\u0644\u0635\u0641\u062d\u0629 \u0644\u0644\u0627\u062e\u062a\u0628\u0627\u0631"
    hebrew = "\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd \u05d6\u05d4\u05d5 \u05e4\u05e1\u05e7\u05d4 \u05d1\u05e2\u05d1\u05e8\u05d9\u05ea \u05d0\u05e8\u05d5\u05db\u05d4 \u05e9\u05e2\u05d5\u05d8\u05e4\u05ea \u05d1\u05de\u05e1\u05e4\u05e8 \u05e9\u05d5\u05e8\u05d5\u05ea \u05d1\u05d3\u05e3 \u05d4\u05d6\u05d4 \u05dc\u05d1\u05d3\u05d9\u05e7\u05d4"
    if other:
        hebrew += " PDF 123 \u05d1\u05e1\u05d5\u05e3"
    page.insert_text((72, 90), "A sentence of running text above the right-to-left paragraphs.", fontname="helv", fontsize=11)
    page.insert_htmlbox(pymupdf.Rect(300, 120, 540, 260), '<p dir="rtl">%s</p>' % arabic, css=css, archive=fonts)
    page.insert_htmlbox(pymupdf.Rect(300, 280, 540, 460), '<p dir="rtl">%s</p>' % hebrew, css=css, archive=fonts)
    doc.save(sys.argv[1]); sys.exit()
if kind == "rtlorder":                              # an Arabic, a Hebrew and an English line, each letter where it stands, with names, brackets, a time and a date, and an Arabic list item of two lines (with an extra argument: brackets and a lam-alef glyph stored as Word stores them)
    word = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    turned = lambda t: t[::-1] if word else t[::-1].translate(str.maketrans("()", ")("))
    font = pymupdf.Font(fontfile="C:/Windows/Fonts/arial.ttf")
    tw = pymupdf.TextWriter(page.rect)
    tw.append((200, 100), turned(") 08:15 \u0633\u064e\u0639\u0631").replace(turned("08:15"), "08:15") + "Ramses" + turned("\u0627\u0644\u0633\ufefb\u0645 ("), font=font, fontsize=14)
    tw.append((200, 200), turned("\u05d4\u05e8\u05db\u05d1\u05ea (\u05e7\u05d5 4) \u05e9\u05dc 10/12 \u05e1\u05d5\u05e3").replace(turned("10/12"), "10/12"), font=font, fontsize=14)
    tw.append((72, 300), "The sign reads " + turned("\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd") + " and ends in English words", font=font, fontsize=14)
    item = ("\u0627\u0644\u0628\u0646\u062f 45% \u0645\u0646" + " \u0639\u062f\u062f \u0627\u0644\u0637\u0644\u0627\u0628 \u0641\u064a \u0627\u0644\u0645\u062f\u0631\u0633\u0629" * 2, "\u0641\u064a \u0627\u0644\u0645\u062f\u064a\u0646\u0629")
    for y, t in zip((400, 418), item):
        tw.append((500 - font.text_length(t, 14), y), turned(t).replace("%54", "%45"), font=font, fontsize=14)
    tw.append((510, 400), ".1", font=font, fontsize=14)
    tw.append((72, 500), turned("\u0627\u0644\u0639\u0631\u0628\u064a\u0629") + " (Arab)", font=font, fontsize=14)
    tw.write_text(page)
    if word:
        xref = page.get_fonts()[0][0]
        cmap = int(doc.xref_get_key(xref, "ToUnicode")[1].split()[0])
        doc.update_stream(cmap, doc.xref_stream(cmap).replace(b"endcmap", b"1 beginbfchar <%04x> <06440627> endbfchar endcmap" % font.has_glyph(0xfefb)))
    doc.save(sys.argv[1]); sys.exit()
if kind == "rtlshort":                              # one short Arabic line that ends a little before the right edge of the text
    page = doc.new_page(width=595, height=842)
    for i in range(3):
        page.insert_text((72, 90 + i * 14), "A sentence of running text that reaches across the whole width of the column on the page.", fontname="helv", fontsize=11)
    page.insert_htmlbox(pymupdf.Rect(300, 160, 480, 200), '<p dir="rtl">\\u0645\\u0631\\u062d\\u0628\\u0627</p>', css="@font-face{font-family:AR;src:url(arial.ttf)} body{font-family:AR;font-size:13pt}", archive=pymupdf.Archive("C:/Windows/Fonts"))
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
if kind == "amounts":                               # a coloured page with a column of amounts that end at one edge
    page = doc.new_page(width=595, height=842)
    page.draw_rect(page.rect, color=None, fill=(0.85, 1, 0.96))
    for i, t in enumerate(("3,927.00", "34,742.00", "5,104.00")):
        page.insert_text((500 - pymupdf.get_text_length(t, "helv", 9), 200 + i * 12), t, fontname="helv", fontsize=9)
    for i in range(12):
        page.insert_text((60, 200 + i * 12), "Line %d of the return, as the office prints it" % (i + 1), fontname="helv", fontsize=9)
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
if kind == "narrow":                                # a line in Arial whose embedded subset carries the metrics of Courier New, so that measuring the embedded font would squeeze it (with an extra argument: another size and line)
    other = len(sys.argv) > 3
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="nr", fontfile="C:/Windows/Fonts/arial.ttf", set_simple=True)
    page.insert_text((72, 100), "A fictional form for software testing." if other else "A line of narrow text for the foot of the page.", fontname="nr", fontsize=9 if other else 6.5)
    page.insert_text((72, 140), "Ordinary text in Helvetica beside it.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); doc.close()
    doc = pymupdf.open(sys.argv[1])
    font = [f for f in doc[0].get_fonts() if f[4] == "nr"][0][0]
    descriptor = int(doc.xref_get_key(font, "FontDescriptor")[1].split()[0])
    doc.update_stream(int(doc.xref_get_key(descriptor, "FontFile2")[1].split()[0]), open("C:/Windows/Fonts/cour.ttf", "rb").read())
    doc.xref_set_key(font, "BaseFont", "/AAAAAA+ArialMT")
    doc.xref_set_key(descriptor, "FontName", "/AAAAAA+ArialMT")
    doc.save(sys.argv[1] + ".tmp"); doc.close(); os.replace(sys.argv[1] + ".tmp", sys.argv[1]); sys.exit()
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
if kind == "running":                               # three pages of words with a running title and a page number at the foot; the title and the number are drawn after the words; with an extra argument they are drawn before them, as Word prints a header and a footer
    top = len(sys.argv) > 3
    for p in range(3):
        page = doc.new_page(width=595, height=842)
        def furniture():
            page.insert_text((72, 60 if top else 800), "Quarterly review of the estuary survey", fontname="helv", fontsize=9)
            page.insert_text((500, 800), "Page %d of 3" % (p + 1), fontname="helv", fontsize=9)
        if top:
            furniture()
        for i in range(8):
            page.insert_text((72, 120 + i * 20), "alpha%d bravo%d charlie%d delta%d echo%d" % (p * 8 + i, p * 8 + i, p * 8 + i, p * 8 + i, p * 8 + i), fontname="helv", fontsize=11)
        if not top:
            furniture()
    doc.save(sys.argv[1]); sys.exit()
if kind == "poster":                                # text set freely on a coloured page, as on a slide or a flyer
    page = doc.new_page(width=595, height=842)
    page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.1, 0.2, 0.45))
    page.draw_circle((460, 620), 90, color=None, fill=(0.95, 0.7, 0.1))
    page.insert_text((60, 150), "SUMMER SALE", fontname="hebo", fontsize=40, color=(1, 1, 1))
    for i, t in enumerate(("Everything half price this week,", "while the sun is out and the", "shelves are full.")):
        page.insert_text((60, 230 + i * 16), t, fontname="helv", fontsize=12, color=(1, 1, 1))
    page.insert_text((400, 625), "Open daily 9 to 5", fontname="hebo", fontsize=12, color=(0.1, 0.2, 0.45))
    page.insert_text((60, 800), "www.example.com", fontname="helv", fontsize=10, color=(0.8, 0.8, 0.9))
    doc.save(sys.argv[1]); sys.exit()
if kind == "figures":                               # a column of figures of the same width, on a coloured page or (with an extra argument) on paper
    page = doc.new_page(width=595, height=842)
    paper = len(sys.argv) > 3
    if not paper:
        page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.1, 0.2, 0.45))
    for i, t in enumerate(("1,198,420", "1,079,115", "496,302.0", "431,066.5")):
        page.insert_text((60, 150 + i * 18), t, fontname="helv", fontsize=14 if paper else 10, color=(0, 0, 0) if paper else (1, 1, 1))
    doc.save(sys.argv[1]); sys.exit()
if kind == "tight":                                 # running text set tighter than the font's own line height, on paper or (extra argument design) on a coloured page or (cjk) in Chinese
    page = doc.new_page(width=595, height=842)
    design, chinese = sys.argv[3:] == ["design"], sys.argv[3:] == ["cjk"]
    if design:
        page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.1, 0.2, 0.45))
    for i in range(6):
        text = "\\u8fd9\\u662f\\u7b2c %d \\u884c\\uff0c\\u6392\\u5f97\\u5f88\\u7d27\\u7684\\u4e00\\u6bb5\\u6587\\u5b57\\u8fd8\\u5728\\u7ee7\\u7eed" if chinese else "Tightly set line number %d of a paragraph that runs on."
        page.insert_text((60, 100 + i * (13 if chinese else 11)), text % (i + 1), fontname="china-s" if chinese else "helv", fontsize=12, color=(1, 1, 1) if design else (0, 0, 0))
    doc.save(sys.argv[1]); sys.exit()
if kind == "writtenorder":                          # a coloured page with two columns whose rows line up, written down the left column and then down the right one
    page = doc.new_page(width=595, height=842)
    page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.1, 0.2, 0.45))
    page.draw_circle((460, 620), 90, color=None, fill=(0.95, 0.7, 0.1))
    for x, side in ((60, "Left"), (330, "Right")):
        for i in range(3):
            page.insert_text((x, 150 + i * 120), "%s paragraph %d" % (side, i + 1), fontname="helv", fontsize=14, color=(1, 1, 1))
    doc.save(sys.argv[1]); sys.exit()
if kind == "across":                                # label and value rows written across, then three columns written down each column
    page = doc.new_page(width=595, height=842)
    for i in range(4):
        page.insert_text((60, 100 + i * 20), "Label %d" % (i + 1), fontname="helv", fontsize=11)
        page.insert_text((200, 100 + i * 20), "Value %d" % (i + 1), fontname="helv", fontsize=11)
    page.insert_text((60, 230), "A sentence that runs across the whole width of the page between the two blocks.", fontname="helv", fontsize=11)
    for x, name in ((60, "Left"), (200, "Middle"), (340, "Right")):
        for i in range(3):
            page.insert_text((x, 300 + i * 14), "%s column line %d" % (name, i + 1), fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "designtable":                           # a 3 x 3 ruled table on a coloured page, then rows of a table drawn with no rules
    page = doc.new_page(width=595, height=842)
    page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.9, 0.95, 1.0))
    page.draw_circle((480, 700), 80, color=None, fill=(0.95, 0.7, 0.1))
    page.insert_text((60, 100), "PRICE LIST", fontname="hebo", fontsize=30)
    for r in range(3):
        for c in range(3):
            rect = pymupdf.Rect(60 + c * 150, 200 + r * 30, 210 + c * 150, 230 + r * 30)
            page.draw_rect(rect, color=(0.4, 0.4, 0.4), fill=(0.1, 0.3, 0.5) if r == 0 else None, width=0.8)
            page.insert_text((rect.x0 + 8, rect.y0 + 19), ["Item", "Unit", "Price"][c] if r == 0 else "cell %d%d" % (r, c), fontname="helv", fontsize=11, color=(1, 1, 1) if r == 0 else (0, 0, 0))
    for i, (a, b) in enumerate((("-sS", "TCP SYN scan"), ("-sU", "UDP scan"), ("-sA", "TCP ACK scan"), ("-sW", "TCP window scan"))):
        page.insert_text((60, 400 + i * 14), a, fontname="helv", fontsize=10)
        page.insert_text((140, 400 + i * 14), b, fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "wordtable":                             # a table as Word draws it: 0.5 pt rules as filled rectangles, each shaded cell a whole-cell fill plus an inset one
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 80), "Quarterly figures", fontname="hebo", fontsize=16)
    for i in range(4):
        page.insert_text((60, 110 + i * 14), "The figures below are in thousands and have not been audited at the date of writing.", fontname="helv", fontsize=11)
    cols, ink = [60, 200, 340, 480], (0.79, 0.83, 0.88)
    rows = [(200, 224, (0.07, 0.16, 0.29)), (224, 248, (0.93, 0.95, 0.97)), (248, 272, None), (272, 296, (0.93, 0.95, 0.97)), (296, 320, None)]
    for r, (y0, y1, fill) in enumerate(rows):
        for c in range(3):
            x0, x1 = cols[c], cols[c + 1]
            if fill:
                page.draw_rect(pymupdf.Rect(x0, y0, x1, y1), color=None, fill=fill)
                page.draw_rect(pymupdf.Rect(x0 + 5.4, y0, x1 - 5.4, y1), color=None, fill=fill)
            page.insert_text((x0 + 5.4, y0 + 16), ["Region", "Units", "Revenue"][c] if r == 0 else "r%dc%d" % (r, c), fontname="hebo" if r == 0 else "helv", fontsize=11, color=(1, 1, 1) if r == 0 else (0, 0, 0))
    for y in [200, 224, 248, 272, 296, 320]:
        page.draw_rect(pymupdf.Rect(60, y - 0.25, 480, y + 0.25), color=None, fill=ink)
    for x in cols:
        page.draw_rect(pymupdf.Rect(x - 0.25, 200, x + 0.25, 320), color=None, fill=ink)
    doc.save(sys.argv[1]); sys.exit()
if kind == "bandtable":                             # a ruled table whose header and stripes are one rectangle for the whole row ("cell": one for each cell, "wide": four columns in other colours)
    page = doc.new_page(width=595, height=842)
    mode = sys.argv[3] if len(sys.argv) > 3 else "row"
    cols = [60, 160, 260, 360, 460] if mode == "wide" else [60, 200, 340, 480]
    navy, band = ((115 / 255, 26 / 255, 51 / 255), (245 / 255, 230 / 255, 179 / 255)) if mode == "wide" else ((0.07, 0.16, 0.29), (0.93, 0.95, 0.97))
    page.insert_text((60, 80), "Quarterly figures", fontname="hebo", fontsize=16)
    for i in range(4):
        page.insert_text((60, 110 + i * 14), "The figures below are in thousands and have not been audited at the date of writing.", fontname="helv", fontsize=11)
    for r, (y0, y1, fill) in enumerate([(200, 224, navy), (224, 248, band), (248, 272, None), (272, 296, band), (296, 320, None)]):
        if fill and mode == "cell":
            for c in range(len(cols) - 1):
                page.draw_rect(pymupdf.Rect(cols[c], y0, cols[c + 1], y1), color=None, fill=fill)
        elif fill:
            page.draw_rect(pymupdf.Rect(cols[0], y0, cols[-1], y1), color=None, fill=fill)
        for c in range(len(cols) - 1):
            page.insert_text((cols[c] + 5.4, y0 + 16), ["Region", "Units", "Revenue", "Margin"][c] if r == 0 else "r%dc%d" % (r, c), fontname="hebo" if r == 0 else "helv", fontsize=11, color=(1, 1, 1) if r == 0 else (0, 0, 0))
    for y in [200, 224, 248, 272, 296, 320]:
        page.draw_rect(pymupdf.Rect(cols[0], y - 0.25, cols[-1], y + 0.25), color=None, fill=(0.79, 0.83, 0.88))
    for x in cols:
        page.draw_rect(pymupdf.Rect(x - 0.25, 200, x + 0.25, 320), color=None, fill=(0.79, 0.83, 0.88))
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
if kind == "scatter":                               # short pieces of text at many left edges and nothing drawn: an ordinary page, not a design
    page = doc.new_page(width=595, height=842)
    for i in range(20):
        page.insert_text((40 + (i % 7) * 70, 60 + i * 30), "Item %d" % i, fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "tracked":                               # a letter-spaced title that reaches the right edge of its column
    page = doc.new_page(width=595, height=842)
    buf = open(os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "arialbd.ttf"), "rb").read()
    page.insert_font(fontname="Trk", fontbuffer=buf, set_simple=True)
    page.insert_text((45, 70), "Seller name", fontname="hebo", fontsize=13)
    page.insert_text((45, 90), "Street 12", fontname="helv", fontsize=9)
    page.insert_text((409, 70), "INVOICE", fontname="Trk", fontsize=30)
    page.insert_text((387, 100), "NUMBER", fontname="helv", fontsize=8)
    page.insert_text((461, 100), "INV-2026-1", fontname="hebo", fontsize=9.5)
    for xref in page.get_contents():
        data = doc.xref_stream(xref)
        if b"/Trk 30 Tf" in data:
            doc.update_stream(xref, data.replace(b"/Trk 30 Tf", b"/Trk 30 Tf 3 Tc"))
    doc.save(sys.argv[1]); sys.exit()
if kind == "outlined":                              # two outlined boxes a few points apart, each a numbered paragraph set flush
    page = doc.new_page(width=595, height=842)
    for k, (y0, y1) in enumerate(((120, 180), (187, 230))):
        page.draw_rect(pymupdf.Rect(108, y0, 540, y1), color=(0.27, 0.27, 0.27), width=0.75)
        page.insert_text((120, y0 + 16), "(%d) First line of the party text, a company" % (k + 1), fontname="helv", fontsize=11)
        page.insert_text((120, y0 + 31), "second line of the same paragraph.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "nested":                                # a table whose cells are an outer colour with a lighter tint inset in each, one row two lines tall
    page = doc.new_page(width=842, height=595)
    cols = [57, 137, 216, 296, 376]
    mid, dark, light = (0.48, 0.63, 0.8), (0.31, 0.51, 0.74), (0.83, 0.88, 0.93)
    rows = [(111, 125, "head", ["Line", "Apr", "May", "Jun"]), (126, 152, "tint", ["Product revenue", "317", "334", "351"]), (153, 180, "white", ["Service revenue", "426", "443", "460"]),
            (181, 195, "tint", ["Subscriptions", "535", "552", "569"]), (196, 209, "white", ["Cost of sales", "644", "661", "678"]), (210, 224, "tint", ["Gross profit", "753", "770", "787"])]
    for y0, y1, tone, cells in rows:
        for k, text in enumerate(cells):
            x0, x1 = cols[k], cols[k + 1]
            if tone == "head":
                page.draw_rect(pymupdf.Rect(x0, y0, x1, y1), color=None, fill=mid)
                page.draw_rect(pymupdf.Rect(x0 + 5, y0, x1 - 6, y1), color=None, fill=dark)
            elif tone == "tint":
                page.draw_rect(pymupdf.Rect(x0, y0, x1, y1), color=None, fill=light)
                page.draw_rect(pymupdf.Rect(x0 + 5, y0, x1 - 6, min(y1, y0 + 13)), color=None, fill=light)
            page.insert_text((x0 + 8, y0 + 10), text, fontname="helv", fontsize=9)
        page.draw_rect(pymupdf.Rect(cols[0], y1, cols[-1], y1 + 1), color=None, fill=mid)
    doc.save(sys.argv[1]); sys.exit()
if kind == "manypictures":                          # 250 tiny pictures on the first page, a few on the second
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 4, 4), False)
    pix.clear_with(90)
    for count in (250, 5):
        page = doc.new_page(width=595, height=842)
        for i in range(count):
            x, y = 40 + (i % 25) * 20, 120 + (i // 25) * 20
            page.insert_image(pymupdf.Rect(x, y, x + 8, y + 8), pixmap=pix)
        page.insert_text((60, 700), "Pictures above", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "limits":                                # a heading, a pull quote, a letter's closing and signature, and rows whose first cell has a trailing space
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 100), "Section One", fontname="hebo", fontsize=18)
    page.insert_text((60, 130), '"Trust is built one careful decision at a time."', fontname="heit", fontsize=18)
    for i in range(3):
        page.insert_text((60, 165 + i * 14), "Ordinary body text, line %d of the letter." % (i + 1), fontname="helv", fontsize=11)
    page.insert_text((60, 240), "Yours sincerely", fontname="helv", fontsize=11)
    page.insert_text((60, 270), "A. Rahman", fontname="heit", fontsize=20)
    for i, flag in enumerate(("-sS", "-sT", "-sU ", "-sA")):
        page.insert_text((60, 340 + i * 14), flag, fontname="helv", fontsize=12)
        page.insert_text((60 + pymupdf.get_text_length(flag, fontname="helv", fontsize=12) + 50, 340 + i * 14), "scan type %d" % (i + 1), fontname="helv", fontsize=12)
    doc.save(sys.argv[1]); sys.exit()
if kind == "abstract":                              # a title, then an indented paragraph that wraps by itself and ends in a line break before its keywords
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 80), "A Title That Spans The Width Of The Whole Page", fontname="hebo", fontsize=18)
    words = "We measured the response of the system under a range of operating conditions and report the mean of five independent runs. The effect saturates above a critical threshold, in agreement with the theoretical prediction. The experiment was repeated by a second group using different equipment, and the outcome was consistent within uncertainty.".split()
    rows, row = [], ""
    for w in words:
        if pymupdf.get_text_length(row + " " + w, fontname="helv", fontsize=9) > 420:
            rows.append(row); row = w
        else:
            row = (row + " " + w).strip()
    rows += [row, "both synthetic and experimental data."]
    for i, row in enumerate(rows):
        page.insert_text((80, 110 + i * 11.2), row, fontname="helv", fontsize=9)
    page.insert_text((80, 110 + len(rows) * 11.2), "Keywords:", fontname="hebo", fontsize=9)
    page.insert_text((80 + pymupdf.get_text_length("Keywords: ", fontname="hebo", fontsize=9), 110 + len(rows) * 11.2), "sensing networks, coupling", fontname="helv", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "logo":                                  # the same small picture at the top of each of three pages, and a line of text
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 30, 12), False)
    pix.clear_with(60)
    for n in range(3):
        page = doc.new_page(width=595, height=842)
        page.insert_image(pymupdf.Rect(60, 30, 120, 54), pixmap=pix)
        page.insert_text((60, 200), "Body text of page %d" % (n + 1), fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "circle":                                # a wide photo cropped to a circle
    page = doc.new_page(width=595, height=842)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 200, 100), False)
    for yy in range(100):
        for xx in range(200):
            pix.set_pixel(xx, yy, (xx, 120 + yy, 200 - xx))
    page.insert_image(pymupdf.Rect(60, 60, 260, 160), stream=pix.tobytes("jpeg"))
    page.clean_contents()
    xref = page.get_contents()[0]
    cx, cy, r, k = 160, 842 - 110, 50, 0.5523 * 50
    clip = "%g %g m %g %g %g %g %g %g c %g %g %g %g %g %g c %g %g %g %g %g %g c %g %g %g %g %g %g c h W n " % (
        cx + r, cy, cx + r, cy + k, cx + k, cy + r, cx, cy + r, cx - k, cy + r, cx - r, cy + k, cx - r, cy,
        cx - r, cy - k, cx - k, cy - r, cx, cy - r, cx + k, cy - r, cx + r, cy - k, cx + r, cy)
    doc.update_stream(xref, b"q " + clip.encode() + doc.xref_stream(xref) + b" Q")
    page.insert_text((60, 200), "A photo in a circle", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "cards":                                 # white cards on a pale page, each with a faint shadow drawn under it
    page = doc.new_page(width=595, height=842)
    page.draw_rect(page.rect, color=None, fill=(0.96, 0.97, 0.98))
    for i in range(3):
        x = 60 + i * 170
        shape = page.new_shape()
        shape.draw_rect(pymupdf.Rect(x, 100, x + 170, 220))
        shape.finish(color=None, fill=(0, 0, 0), fill_opacity=0.12)
        shape.commit()
        page.draw_rect(pymupdf.Rect(x + 12, 108, x + 158, 212), color=(0.8, 0.8, 0.8), fill=(1, 1, 1))
        page.insert_text((x + 20, 150), "Card %d" % (i + 1), fontname="helv", fontsize=14)
        page.insert_text((x + 20, 175), "A figure for the card", fontname="helv", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "zwlist":                                # bullets written as a glyph and a zero-width character; extra: "font:hex of the character", more: the size
    face, zw = sys.argv[3].split(":")
    size = float(sys.argv[4])
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="zf", fontfile="C:/Windows/Fonts/" + face + ".ttf")
    for i, t in enumerate(("First item of the plan", "Second item of the plan", "Third item that runs a little longer than the others")):
        page.insert_text((72, 100 + i * 24), "\\u25cf" + chr(int(zw, 16)), fontname="zf", fontsize=size)
        page.insert_text((96, 100 + i * 24), t, fontname="zf", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "zapflist":                              # nested items under bullets larger and lower than their text, the inner ones in a ZapfDingbats that is not embedded; extra: "bare" for a font with no encoding, more: the size
    size = float(sys.argv[4])
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 70), "Before you start, make sure that you have all of these.", fontname="helv", fontsize=size)
    for i, (x, face, mark, t) in enumerate(((60, "helv", chr(0xb7), "A cluster on version four"), (76, "zadb", "l", "the shim for older clusters"), (76, "zadb", "l", "no shim for the oldest ones"), (92, "zadb", "n", "see the upgrade path"), (60, "helv", chr(0xb7), "An access key"))):
        y = 100 + i * 2 * size
        page.insert_text((x, y + 0.2 * size), mark, fontname=face, fontsize=1.26 * size)
        page.insert_text((x + 1.5 * size, y), t, fontname="helv", fontsize=size)
    page.insert_text((60, 130 + 10 * size), "%", fontname="zadb", fontsize=size)
    page.insert_text((60 + 5 * size, 130 + 10 * size), "Checked by the operator", fontname="helv", fontsize=size)
    if sys.argv[3] == "bare":
        doc.xref_set_key(next(f[0] for f in page.get_fonts() if f[3] == "ZapfDingbats"), "Encoding", "null")
    doc.save(sys.argv[1]); sys.exit()
if kind == "badmap":                                # a font whose text map gives half of a surrogate pair for "A"; extra: the hex it maps to, more: the size
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "A line of plain words after the letter", fontname="helv", fontsize=float(sys.argv[4]))
    cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <41> <%s> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end" % sys.argv[3]
    x = doc.get_new_xref()
    doc.update_object(x, "<<>>")
    doc.update_stream(x, cmap.encode(), new=True)
    doc.xref_set_key(doc.get_page_fonts(0)[0][0], "ToUnicode", "%d 0 R" % x)
    doc.save(sys.argv[1]); sys.exit()
if kind == "lostlig":                               # words set with one glyph for two letters, which the text map leaves out; extra: the name the font has for that glyph, of three or six letters, more: the size
    size = float(sys.argv[4])
    page = doc.new_page(width=595, height=842)
    font = pymupdf.Font("tiro")
    old, code = ("sun", 0x263c) if len(sys.argv[3]) == 3 else ("female", 0x2640)
    xref = page.insert_font(fontname="lg", fontbuffer=font.buffer.replace(old.encode(), sys.argv[3].encode()))
    doc.xref_set_key(xref, "BaseFont", "/ABCDEF+NimbusRoman-Regular")
    glyphs = lambda t: "".join("%04x" % font.has_glyph(code if c == "#" else ord(c)) for c in t)
    lines = ("Give up on the target a#er this long", "The last word of this line is micro-so#", "# begins this line")
    page.insert_text((72, 100), " ", fontname="helv")
    drawn = "q 0 0 300 842 re W n BT /lg 11 Tf 280 500 Td <%s> Tj ET Q " % glyphs("aaa bbb ccc ddd")
    drawn += " ".join("BT /lg %g Tf 72 %g Td <%s> Tj ET" % (size, 742 - i * 2 * size, glyphs(t)) for i, t in enumerate(lines))
    doc.update_stream(page.get_contents()[0], drawn.encode())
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
if kind == "frameline":                             # a frame filled as one outline traced round its outer and inner edges, with a divider, and text in it; extra: the frame's height
    h = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    x0, y0, x1, xm, t = 29, 36, 562, 188, 0.5
    pts = [(x1, y0), (x1 - t, y0), (x1 - t, y0 + h - t), (xm + t, y0 + h - t), (xm + t, y0), (xm, y0), (xm, y0 + h - t), (x0 + t, y0 + h - t), (x0 + t, y0), (x0, y0), (x0, y0 + h), (x1, y0 + h), (x1, y0)]
    sh = page.new_shape()
    sh.draw_polyline(pts)
    sh.finish(color=None, fill=(0, 0, 0), even_odd=True, closePath=True)
    sh.draw_rect(pymupdf.Rect(x0, y0 - t, x1, y0))
    sh.finish(color=None, fill=(0, 0, 0))
    sh.commit()
    page.insert_text((200, y0 + h / 2), "COURSE INFORMATION FOR THIS TERM", fontname="hebo", fontsize=11)
    page.insert_text((40, y0 + h / 2), "Faculty", fontname="helv", fontsize=11)
    page.insert_text((40, y0 + h + 40), "An ordinary line below the frame.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "wraplist":                              # numbered statements whose second line starts under the number, one statement on one line, each with a bold T / F after it; extra: the labels
    labels = sys.argv[3].split(",")
    page = doc.new_page(width=595, height=842)
    page.insert_text((65, 80), "Circle T if the statement is true or F if it is false.", fontname="helv", fontsize=11)
    rows = (("Passive reconnaissance interacts directly with the target's systems and therefore", "shows up clearly in the target's logs."),
            ("Open-Source Intelligence relies only on illegally obtained information.",),
            ("Metadata embedded in a photograph can reveal the camera or phone model, the", "date taken, and the GPS location of the shot."))
    y = 110
    for label, row in zip(labels, rows):
        page.insert_text((65, y), label, fontname="hebo", fontsize=11)
        for k, part in enumerate(row):
            x = 80 if k == 0 else 65
            page.insert_text((x, y), part + ("    " if k == len(row) - 1 else ""), fontname="helv", fontsize=11)
            if k == len(row) - 1:
                page.insert_text((x + pymupdf.get_text_length(part + "    ", fontname="helv", fontsize=11), y), "T  /  F", fontname="hebo", fontsize=11)
            y += 15.5
        y += 6
    doc.save(sys.argv[1]); sys.exit()
if kind == "justpair":                              # a justified paragraph whose one line is held as two pieces a wide gap apart; extra: the size
    size = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    lines = ["Write the abstract, research background, the problem", "definition and the research objectives of the study,", None, "and contribution."]
    left, right = 100.0, 100.0 + pymupdf.get_text_length(lines[0], fontname="helv", fontsize=size)
    for i, t in enumerate(lines):
        y = 100 + i * size * 1.15
        if t is None:
            a, b = "with three objectives,", "research questions, the scope"
            page.insert_text((left, y), a, fontname="helv", fontsize=size)
            page.insert_text((right - pymupdf.get_text_length(b, fontname="helv", fontsize=size), y), b, fontname="helv", fontsize=size)
        else:
            page.insert_text((left, y), t, fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "obullet":                               # items after an "o" bullet in Courier, the text after it starting with a space and running on to a second line a little right of the text, as Word sets a hanging indent; extra: the size
    size = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    y = 100
    for first, second in (("Write the abstract, research background, problem", "definition and the research objectives."), ("Include a comparative table of the methods,", "datasets and findings of the works.")):
        page.insert_text((171, y), "o", fontname="cour", fontsize=size)
        gap = pymupdf.get_text_length("o", fontname="cour", fontsize=size)
        page.insert_text((171 + gap, y), " " + first, fontname="helv", fontsize=size)
        page.insert_text((171 + gap + pymupdf.get_text_length(" ", fontname="helv", fontsize=size) + 0.4 * size, y + size * 1.15), second, fontname="helv", fontsize=size)
        y += size * 3
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-plain":                            # the picture of a page of plain lines and no text layer; extra: the size
    size = float(sys.argv[3])
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    for i, t in enumerate(["The records office keeps a copy of every delivery note", "for seven years, and a second copy goes to the depot."]):
        sp.insert_text((60, 150 + i * size * 1.6), t, fontname="helv", fontsize=size)
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=150))
    doc.save(sys.argv[1]); sys.exit()
if kind == "scan-dark":                             # the picture of a page with a line of print and a dark panel of light text, as a screenshot of a terminal; extra: the panel's colour as r,g,b
    ground = tuple(float(v) for v in sys.argv[3].split(","))
    src = pymupdf.open(); sp = src.new_page(width=595, height=842)
    sp.insert_text((60, 120), "The table below shows the users of the system and their roles.", fontname="helv", fontsize=12)
    sp.draw_rect(pymupdf.Rect(60, 150, 460, 260), color=None, fill=ground)
    for i, t in enumerate(["mysql> describe users;", "id      int        NO   PRI", "email   varchar    NO   UNI"]):
        sp.insert_text((72, 178 + i * 26), t, fontname="cour", fontsize=13, color=(0.95, 0.95, 0.95))
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, pixmap=sp.get_pixmap(dpi=150))
    doc.save(sys.argv[1]); sys.exit()
if kind == "wordbox":                               # a one-cell box as Word prints it: a tinted fill, a tinted fill for each line inside it and 0.5 pt borders as thin filled rectangles, then a heading; extra: how far the box is moved right
    dx = float(sys.argv[3])
    page = doc.new_page(width=612, height=792)
    tint, rule = (0.98, 0.96, 0.9), (0.79, 0.83, 0.88)
    page.draw_rect(pymupdf.Rect(56.2 + dx, 481.2, 530.6 + dx, 542.2), color=None, fill=tint)
    for y0, y1 in ((481.2, 495.8), (495.8, 510.7), (510.7, 525.4), (525.4, 542.2)):
        page.draw_rect(pymupdf.Rect(61.2 + dx, y0, 525.6 + dx, y1), color=None, fill=tint)
    for r in ((55.4, 480.7, 55.9, 481.2), (55.9, 480.7, 530.9, 481.2), (530.9, 480.7, 531.4, 481.2), (55.4, 481.2, 55.9, 542.2), (55.4, 542.2, 55.9, 542.6),
              (55.9, 542.2, 530.9, 542.6), (530.9, 481.2, 531.4, 542.2), (530.9, 542.2, 531.4, 542.6)):
        page.draw_rect(pymupdf.Rect(r[0] + dx, r[1], r[2] + dx, r[3]), color=None, fill=rule)
    for i, t in enumerate(["SAFE AND OFFLINE. The sandbox is a teaching tool with make-believe data;", "nothing you type leaves your browser and there is no real system anywhere."]):
        page.insert_text((61 + dx, 500 + i * 14), t, fontname="helv", fontsize=10)
    page.insert_text((61, 580), "Before you start", fontname="hebo", fontsize=13)
    doc.save(sys.argv[1]); sys.exit()
if kind == "tagged":                                # a page saved with tags, as Word writes it: short lines that are paragraphs of their own, a heading in body size, a paragraph of three lines, a table with no rules, closing paragraphs; extra: the text size, more: "replaced", a tag that says what its text reads as, or "ruled", a grid whose heading has no tag
    fs = float(sys.argv[3])
    page = doc.new_page(width=612, height=792)
    page.insert_font(fontname="helv")
    y, parts = 90.0, []                             # (tag, [(text, x, y)]), a table as ("Table", rows of (text, x, y))
    for t in ("Objective", "Background", "Overview", "Detailed design"):
        parts.append(("P", [(t, 72, y)])); y += 1.3 * fs
    y += 1.2 * fs
    parts.append(("H2", [("Scope of the work", 72, y)])); y += 1.6 * fs
    parts.append(("P", [(t, 72, y + k * 1.3 * fs) for k, t in enumerate(["The board asked for a review of the stores before the year ends, and for a",
                                                                         "list of what is kept, where it is kept and what it is worth, so that the",
                                                                         "insurance can be set at the right figure."])])); y += 5 * fs
    grid = [((72, "Item"), (220, "Qty"), (320, "Price")), ((72, "Pens"), (220, "12"), (320, "3.40")), ((72, "Paper"), (220, "500"), (320, "6.10"))]
    if sys.argv[4:] == ["touching"]:
        grid = [((72, "Area"), (200, "Amount"), (285, "Supplier"), (331, "Name")), ((72, "Parks"), (200, "1,490.00"), (300, "20059"), (331, "Teal Ltd")), ((72, "Roads"), (200, "435.00"), (300, "18940"), (331, "Oak and Sons"))]
    if sys.argv[4:] == ["headless"]:
        grid = [((269, "Subtotal"), (346, "Tax"), (400, "Duty"), (480, "Total")), ((72, "Parcels"), (286, "97.98"), (484, "98.97")), ((72, "Letters"), (286, "16.90"), (484, "16.91"))]
    if sys.argv[4:] == ["crowded"]:
        grid = [((72, "Item"), (320, "Price"), (400, "Total")), ((72, "Pens"), (150, "blue")), ((72, "Paper"), (150, "white"))]
    parts.append(("Table", [[(t, x, y + r * 1.6 * fs) for x, t in row] for r, row in enumerate(grid)])); y += 5.5 * fs
    for t in () if sys.argv[4:] == ["footed"] else ("The prices hold until the end of the year.", "Orders go through the office.", "Deliveries come on Mondays.", "Returns go back the same way."):
        parts.append(("P", [(t, 72, y)])); y += 2 * fs
    xref = lambda: doc.get_new_xref()
    root, top, tree, stream = xref(), xref(), xref(), xref()
    mcids, body, kids = [], [], []
    def mark(el, text, x, yy):
        body.append("/Span <</MCID %d>> BDC BT /helv %g Tf %g %g Td (%s) Tj ET EMC" % (len(mcids), fs, x, 792 - yy, text))
        mcids.append(el)
        return len(mcids) - 1
    for tag, lines in parts:
        el = xref(); kids.append(el)
        if tag != "Table":
            ks = [mark(el, *ln) for ln in lines]
            doc.update_object(el, "<</Type/StructElem/S/%s/P %d 0 R/Pg %d 0 R/K[%s]>>" % (tag, top, page.xref, " ".join(map(str, ks))))
            if sys.argv[4:] == ["replaced"] and lines[0][0] == "Overview":
                doc.xref_set_key(el, "ActualText", "(Summary)")
            continue
        rows = []
        if sys.argv[4:] == ["ruled"]:                # the heading is there again after a page break, which LibreOffice leaves out of the tags
            edges, sides = [792 - lines[0][0][2] + 1.1 * fs] + [792 - row[0][2] - 0.5 * fs for row in lines], (66, 214, 314, 380)
            body += ["0.5 w %g %g m %g %g l S" % (sides[0], e, sides[-1], e) for e in edges] + ["0.5 w %g %g m %g %g l S" % (x, edges[0], x, edges[-1]) for x in sides]
            body[:0] = ["/Artifact BMC BT /helv %g Tf %g %g Td (%s) Tj ET EMC" % (fs, x, 792 - yy, t) for t, x, yy in lines.pop(0)]
        for row in lines:
            tr = xref(); rows.append(tr); cells = []
            for cell in row:
                td = xref(); cells.append(td)
                doc.update_object(td, "<</Type/StructElem/S/TD/P %d 0 R/Pg %d 0 R/K %d>>" % (tr, page.xref, mark(td, *cell)))
            doc.update_object(tr, "<</Type/StructElem/S/TR/P %d 0 R/K[%s]>>" % (el, " ".join("%d 0 R" % c for c in cells)))
        doc.update_object(el, "<</Type/StructElem/S/Table/P %d 0 R/K[%s]>>" % (top, " ".join("%d 0 R" % r for r in rows)))
    if sys.argv[4:] == ["footed"]:
        body += ["/Artifact <</Type/Pagination>> BDC BT /helv %g Tf %g 40 Td (%s) Tj ET EMC" % (fs, x, t) for x, t in ((72, "Price list"), (530, "7"))]
    doc.update_object(stream, "<<>>")
    doc.update_stream(stream, "\\n".join(body).encode())
    page.set_contents(stream)
    doc.update_object(top, "<</Type/StructElem/S/Document/P %d 0 R/K[%s]>>" % (root, " ".join("%d 0 R" % k for k in kids)))
    doc.update_object(tree, "<</Nums[0[%s]]>>" % " ".join("%d 0 R" % m for m in mcids))
    doc.update_object(root, "<</Type/StructTreeRoot/K %d 0 R/ParentTree %d 0 R>>" % (top, tree))
    doc.xref_set_key(page.xref, "StructParents", "0")
    doc.xref_set_key(doc.pdf_catalog(), "StructTreeRoot", "%d 0 R" % root)
    doc.xref_set_key(doc.pdf_catalog(), "MarkInfo", "<</Marked true>>")
    doc.save(sys.argv[1]); sys.exit()
if kind == "clauses":                               # numbered clauses whose numbers stand left of their text, beside a column of notes; extra: the labels, more: "number x:text x"
    labels = sys.argv[3].split(",")
    x_num, x_text = (float(v) for v in sys.argv[4].split(":"))
    page = doc.new_page(width=595, height=842)
    body = "Each party keeps the other's information confidential and uses it only for the purpose of this Agreement, and returns it when the Agreement ends."
    for i, label in enumerate(labels):
        y = 100 + i * 58
        page.insert_text((x_num, y), label, fontname="helv", fontsize=10)
        page.insert_textbox(pymupdf.Rect(x_text, y - 9, 380, y + 40), body, fontname="helv", fontsize=10)
        page.insert_text((410, y), "Note %d on this clause" % (i + 1), fontname="helv", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "boxlist":                               # numbered paragraphs over a picture, so each is a text box; extra: the labels
    page = doc.new_page(width=595, height=842)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 84), False)
    for yy in range(84):
        for xx in range(60):
            pix.set_pixel(xx, yy, (170 + xx, 180 + yy // 2, 200))
    page.insert_image(pymupdf.Rect(0, 0, 595, 600), pixmap=pix)
    for i, label in enumerate(sys.argv[3].split(",")):
        y = 100 + i * 70
        page.insert_text((60, y), label, fontname="helv", fontsize=12)
        page.insert_text((90, y), "Each party keeps the other's information confidential and returns it", fontname="helv", fontsize=12)
        page.insert_text((90, y + 15), "when this Agreement ends, whichever comes first.", fontname="helv", fontsize=12)
    doc.save(sys.argv[1]); sys.exit()
if kind == "contents":                              # a contents page of two levels and the headed pages after it; extra: how the leader is drawn (text, apart, stroke), more: "none" to leave one entry without a heading
    rows = (("1", "Executive summary", 0, 3), ("1.1", "Key figures at a glance", 1, 3), ("2", "Service performance", 0, 4))
    page = doc.new_page(width=595, height=842)
    page.insert_text((70, 80), "Contents", fontname="hebo", fontsize=16)
    right = 535
    for i, (num, title, level, pg) in enumerate(rows):
        y = 110 + i * 18
        x_num, x_title = 70 + 11 * level, 94 + 24 * level
        if sys.argv[3] == "stroke":
            x_title, title = x_num, num + " " + title
        else:
            page.insert_text((x_num, y), num, fontname="helv", fontsize=10.5)
        end = pymupdf.get_text_length(str(pg), fontname="helv", fontsize=10.5)
        dot = pymupdf.get_text_length(".", fontname="helv", fontsize=10.5)
        used = pymupdf.get_text_length(title + " ", fontname="helv", fontsize=10.5)
        dots = int((right - x_title - used - end) / dot)
        if sys.argv[3] == "text":
            page.insert_text((x_title, y), title + " " + "." * dots + str(pg), fontname="helv", fontsize=10.5)
        else:
            page.insert_text((x_title, y), title, fontname="helv", fontsize=10.5)
            if sys.argv[3] == "apart":
                page.insert_text((x_title + used, y), "." * dots, fontname="helv", fontsize=10.5)
            else:
                page.draw_line((x_title + used, y), (right - end - 2, y), color=(0, 0, 0), width=0.8, dashes="[1 3] 0")
            page.insert_text((right - end, y), str(pg), fontname="helv", fontsize=10.5)
    for n, (num, title, level, pg) in enumerate(rows):
        page = doc.new_page(width=595, height=842)
        if len(sys.argv) > 4 and n == 2:
            title = "A different title"
        page.insert_text((60, 90), num, fontname="hebo", fontsize=14)
        page.insert_text((60 + pymupdf.get_text_length(num, fontname="hebo", fontsize=14) + 18, 90), title, fontname="hebo", fontsize=14)
        for k in range(6):
            page.insert_text((60, 130 + k * 14), "Ordinary body text of the section, line %d, set in the usual size." % (k + 1), fontname="helv", fontsize=10.5)
    doc.save(sys.argv[1]); sys.exit()
if kind == "outline":                               # headings with an outline and no contents page
    for n, title in enumerate(("Alpha plan", "Beta plan")):
        page = doc.new_page(width=595, height=842)
        page.insert_text((60, 90), title, fontname="hebo", fontsize=18)
        for k in range(6):
            page.insert_text((60, 130 + k * 14), "Ordinary body text of the section, line %d, set in the usual size." % (k + 1), fontname="helv", fontsize=10.5)
    doc.set_toc([[1, "Alpha plan", 1], [1, "Beta plan", 2]])
    doc.save(sys.argv[1]); sys.exit()
if kind == "numhead":                               # a heading of a section number and its title with a gap between them; extra: the size
    size = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    for k in range(5):
        page.insert_text((60, 70 + k * 14), "Ordinary body text before the heading, line %d, set in the usual size." % (k + 1), fontname="helv", fontsize=10.5)
    page.insert_text((60, 170), "2.3", fontname="hebo", fontsize=size)
    page.insert_text((60 + pymupdf.get_text_length("2.3", fontname="hebo", fontsize=size) + 1.3 * size, 170), "Interruptions and outages", fontname="hebo", fontsize=size)
    for k in range(5):
        page.insert_text((60, 200 + k * 14), "Ordinary body text after the heading, line %d, set in the usual size." % (k + 1), fontname="helv", fontsize=10.5)
    doc.save(sys.argv[1]); sys.exit()
RUNNING = "Pressure management works best when the zone is small and the meters are read often. Crews close the valves at night, record the flow at each inlet and compare it with what customers are billed, so that a loss shows up in days and not in months. "
def fill_lines(text, widths, size=10):
    words, out, k = text.split(), [], 0
    while words:
        line = words.pop(0)
        while words and pymupdf.get_text_length(line + " " + words[0], fontname="helv", fontsize=size) <= widths(k):
            line += " " + words.pop(0)
        out.append(line)
        k += 1
    return out
def small_picture():
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 40), False)
    for yy in range(40):
        for xx in range(60):
            pix.set_pixel(xx, yy, (30 + xx * 3, 80 + yy * 3, 140))
    return pix
def run_round(page, area, text, pitch=12, top=120, count=18, gap=12):
    # lines whose middle lies beside the area (x0, y0, x1, y1 at the left or right edge of the column 60 to 535) are as short as the area leaves it
    beside = lambda k: area[1] <= top + k * pitch - 3.5 <= area[3]
    left = area[0] <= 62
    width = lambda k: 475 - (area[2] - area[0] + gap) if beside(k) else 475
    lines = fill_lines(text * 8, width)[:count]
    for k, line in enumerate(lines):
        page.insert_text((area[2] + gap if left and beside(k) else 60, top + k * pitch), line, fontname="helv", fontsize=10)
    return lines
if kind == "wrap":                                  # a paragraph that runs round a picture at one edge of the column (extra: left or right; more: a caption under the picture)
    page = doc.new_page(width=595, height=842)
    pic = pymupdf.Rect(60, 150, 210, 230) if sys.argv[3] == "left" else pymupdf.Rect(385, 150, 535, 230)
    page.insert_image(pic, pixmap=small_picture(), keep_proportion=False)
    area = list(pic)
    if len(sys.argv) > 4:
        for k, t in enumerate(("Figure 2. The second intake on the", "river, seen from upstream")):
            page.insert_text((pic.x0, pic.y1 + 10 + k * 9), t, fontname="heit", fontsize=7.5)
        area[3] = pic.y1 + 21
    run_round(page, area, RUNNING)
    doc.save(sys.argv[1]); sys.exit()
if kind == "quote":                                 # a paragraph that runs round an outlined box at one edge of the column (extra: left or right)
    page = doc.new_page(width=595, height=842)
    box = pymupdf.Rect(60, 150, 190, 235) if sys.argv[3] == "left" else pymupdf.Rect(405, 150, 535, 235)
    page.draw_rect(box, color=(0.2, 0.3, 0.4), fill=None if sys.argv[3] == "left" else (0.9, 0.93, 0.97), width=1)
    for k, t in enumerate(("We used to get water", "only at night. Now the", "valves are set and the", "pressure is steady.")):
        page.insert_text((box.x0 + 8, box.y0 + 16 + k * 12), t, fontname="heit", fontsize=9)
    run_round(page, list(box), RUNNING)
    doc.save(sys.argv[1]); sys.exit()
if kind == "marked":                                # a phrase highlighted inside a line (extra: anything for one that runs over a line break)
    page = doc.new_page(width=595, height=842)
    lines = ["The annual figures were checked twice by the finance team before the report", "was sent to the board, and the highlighted phrase here needs a second reading", "because the number it quotes may change once the auditors have finished."]
    cut = lambda t, a, b: (60 + pymupdf.get_text_length(t[:a], fontname="helv", fontsize=11), 60 + pymupdf.get_text_length(t[:b], fontname="helv", fontsize=11))
    if len(sys.argv) > 3:
        x0, x1 = cut(lines[0], lines[0].index("before"), len(lines[0]))
        y0, y1 = cut(lines[1], 0, lines[1].index("and"))
        page.draw_rect(pymupdf.Rect(x0, 120 - 9, x1, 120 + 3), color=None, fill=(1, 1, 0))
        page.draw_rect(pymupdf.Rect(y0, 134 - 9, y1, 134 + 3), color=None, fill=(1, 1, 0))
    else:
        x0, x1 = cut(lines[1], lines[1].index("highlighted"), lines[1].index("here") + 4)
        page.draw_rect(pymupdf.Rect(x0, 134 - 9, x1, 134 + 3), color=None, fill=(1, 1, 0))
    for k, t in enumerate(lines):
        page.insert_text((60, 120 + k * 14), t, fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "lastcap":                               # a large letter that opens a paragraph, drawn after (or, with a second extra, before) the lines beside it; extra: its size
    size = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    def cap():
        page.insert_text((60, 88.6 + 0.905 * size), "T", fontname="helv", fontsize=size)
    if len(sys.argv) > 4:
        cap()
    lines = fill_lines(RUNNING * 3, lambda k: 475 - 0.55 * size if k < 3 else 475)[:6]
    for k, t in enumerate(lines):
        page.insert_text((60 + 0.55 * size if k < 3 else 60, 100 + k * 14), t[1:] if k == 0 else t, fontname="helv", fontsize=10.5)
    if len(sys.argv) <= 4:
        cap()
    doc.save(sys.argv[1]); sys.exit()
if kind == "hyphen":                                # lines that end at a hyphen: in left-aligned text, and in text justified to both edges (a broken word, a number); extra: the size
    size = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    first, words = "The invoice must be paid in full by the customer within a three-", "month period of receipt, and the supplier may add interest to late payments after that date.".split()
    second = words[0]
    for w in words[1:]:
        if pymupdf.get_text_length(second + " " + w, fontname="helv", fontsize=size) <= pymupdf.get_text_length(first, fontname="helv", fontsize=size) + 2.4 * size:
            second += " " + w
    for k, t in enumerate((first, second)):
        page.insert_text((60, 100 + k * 14), t, fontname="helv", fontsize=size)
    for top, rows in ((200, ["Every request is read by two people at the depart-", "ment before the panel decides whether a meeting is"]), (260, ["Every request is answered within forty-", "five days unless the panel asks for more time to read"])):
        for k, row in enumerate(rows):
            words = row.split()
            gap = (400 - sum(pymupdf.get_text_length(w, fontname="helv", fontsize=size) for w in words)) / (len(words) - 1)
            x = 60
            for w in words:
                page.insert_text((x, top + k * 14), w, fontname="helv", fontsize=size)
                x += pymupdf.get_text_length(w, fontname="helv", fontsize=size) + gap
        page.insert_text((60, top + 28), "needed, and the applicant hears back within a week.", fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "notes":                                # a page of text with raised marks and the notes they answer at its foot; extra: numbers (a short rule above them), symbols (no rule) or orphan (a note whose mark is not in the text)
    mode = sys.argv[3]
    page = doc.new_page(width=595, height=842)
    body = ["The water board reports its figures once a year to the members of the board", "and the figures for the year are checked by the finance team before they go out.", "Non-revenue water fell for the third year in a row across all six districts of the", "supply area, which the board puts down to pressure management and meter renewal.", "Customers who ask for a copy of the figures are sent one within a week of asking."]
    marks = {"numbers": ["1", "2"], "symbols": ["*", "\u00a7"], "orphan": ["1"]}[mode]
    for k, t in enumerate(body):
        page.insert_text((60, 100 + k * 14), t, fontname="helv", fontsize=10.5)
    for k, m in enumerate(marks):
        page.insert_text((60 + pymupdf.get_text_length(body[k * 2], fontname="helv", fontsize=10.5) + 1, 96.5 + k * 28), m, fontname="helv", fontsize=7)
    texts = {"numbers": ["1", "2"], "symbols": ["*", "\u00a7"], "orphan": ["1", "3"]}[mode]
    if mode != "symbols":
        page.draw_line((60, 690), (204, 690), width=0.5)
    for k, m in enumerate(texts):
        y = 706 + k * 24
        page.insert_text((60, y - 3), m, fontname="helv", fontsize=6.5)
        page.insert_text((66, y), "Note %s: the method is set out in the annual report." % ("one" if k == 0 else "two"), fontname="helv", fontsize=9)
        page.insert_text((66, y + 10), "It runs on to a second line here.", fontname="helv", fontsize=9)
    page.insert_text((280, 800), "Page 1", fontname="helv", fontsize=8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "notecols":                             # two columns of text with a raised mark and its note at the foot; extra: letter paper
    w, h = (612, 792) if len(sys.argv) > 3 else (595, 842)
    page = doc.new_page(width=w, height=h)
    page.insert_text((60, 80), "A paper with two columns of text", fontname="hebo", fontsize=16)
    words = ("The water board reports its figures once a year to the members of the board and the figures for the year are checked by the finance team before they go out. " * 40).split()
    lines, line = [], ""
    for word in words:
        if pymupdf.get_text_length(line + " " + word, fontname="helv", fontsize=10) > 215:
            lines.append(line.strip()); line = ""
        line += " " + word
    for k in range(44):
        page.insert_text((60, 120 + k * 12.5), lines[k], fontname="helv", fontsize=10)
        page.insert_text((310, 120 + k * 12.5), lines[k + 44], fontname="helv", fontsize=10)
    page.insert_text((60 + pymupdf.get_text_length(lines[2], fontname="helv", fontsize=10) + 1, 120 + 2 * 12.5 - 3.5), "1", fontname="helv", fontsize=7)
    page.draw_line((60, h - 97), (204, h - 97), width=0.5)
    page.insert_text((60, h - 85), "1", fontname="helv", fontsize=6)
    page.insert_text((66, h - 82), "Note one: the method is set out in the annual report.", fontname="helv", fontsize=9)
    page.insert_text((280, h - 30), "Page 1", fontname="helv", fontsize=8)
    doc.save(sys.argv[1]); sys.exit()
if kind == "scale":                                # two picture panels with a grid picture on one, a narrow colour scale against them, a caption under; extra: side of the scale
    page = doc.new_page(width=595, height=842)
    for i in range(3):
        page.insert_text((60, 100 + i * 14), "Text above the figure, line %d of the page" % (i + 1), fontname="helv", fontsize=10)
    def panel(rect, shade):
        pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 20), False)
        for yy in range(20):
            for xx in range(40):
                pix.set_pixel(xx, yy, (min(255, shade + xx * 3), 60 + yy * 4, 120))
        page.insert_image(rect, pixmap=pix)
    left = sys.argv[3] == "left"
    x0 = 120 if left else 100
    panel(pymupdf.Rect(x0, 200, x0 + 200, 300), 20)
    panel(pymupdf.Rect(x0 + 202, 200, x0 + 402, 300), 60)
    panel(pymupdf.Rect(x0 + 5, 205, x0 + 195, 295), 90)
    panel(pymupdf.Rect(x0 + 207, 205, x0 + 397, 295), 90)
    panel(pymupdf.Rect(x0 - 13, 200, x0 - 2, 300) if left else pymupdf.Rect(x0 + 404, 200, x0 + 415, 300), 140)
    page.insert_text((60, 330), "Figure 1. Two panels with a colour scale at the side.", fontname="helv", fontsize=9)
    for i in range(3):
        page.insert_text((60, 360 + i * 14), "Text under the figure, line %d of the page" % (i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "hyphens":                              # justified lines that end in a split word, or in the whole word; extra: size, extra2: yes or no, with -letter for Letter paper
    size = float(sys.argv[3]); split = sys.argv[4].startswith("yes")
    page = doc.new_page(width=612, height=792) if sys.argv[4].endswith("letter") else doc.new_page(width=595, height=842)
    page.insert_text((60, 70), "Report on the new building", fontname="hebo", fontsize=18)
    pairs = [("impor", "tant"), ("build", "ing"), ("govern", "ment"), ("depart", "ment"), ("require", "ments"), ("infra", "structure"), ("commit", "tee"), ("sched", "ule"), ("work", "shop"), ("agree", "ment"), ("proj", "ect"), ("account", "ing")]
    pool = "the council reviewed each proposal and decided that the funding for the new building could go ahead as soon as the committee had signed the schedule for the work".split()
    width = lambda ws: sum(pymupdf.get_text_length(w, fontname="helv", fontsize=size) for w in ws) + pymupdf.get_text_length(" ", fontname="helv", fontsize=size) * (len(ws) - 1)
    lines, k = [], 0
    for a, b in pairs:
        for head, tail in ((([], a + "-" if split else a + b)), (([b] if split else []), None)):
            words = list(head)
            while width(words + [pool[k % len(pool)]] + ([tail] if tail else [])) < 0.95 * 440:
                words.append(pool[k % len(pool)])
                k += 1
            lines.append(words + ([tail] if tail else []))
    lines.append("ends here.".split())
    y = 110
    for i, words in enumerate(lines):
        widths = [pymupdf.get_text_length(w, fontname="helv", fontsize=size) for w in words]
        gap = (440 - sum(widths)) / (len(words) - 1) if i < len(lines) - 1 else pymupdf.get_text_length(" ", fontname="helv", fontsize=size)
        x = 60
        for w, wd in zip(words, widths):
            page.insert_text((x, y), w, fontname="helv", fontsize=size)
            x += wd + gap
        y += size * 1.3
    doc.save(sys.argv[1]); sys.exit()
if kind == "axes":                                  # a plot drawn as curves, a legend inside it, tick labels one under another at its left and a row of them under it; extra: scale
    k = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    for i in range(8):
        page.insert_text((60, 100 + i * 14), "Text above the plot, line %d of the page, set in a plain paragraph of the report." % (i + 1), fontname="helv", fontsize=10)
    x0, y0, w, h = 150, 240, 200 * k, 120 * k
    page.draw_polyline([(x0, y0), (x0 + w * 0.3, y0 + h * 0.5), (x0 + w * 0.6, y0 + h * 0.6), (x0 + w, y0 + h)], color=(0.9, 0.1, 0.1), width=1.2)
    page.draw_polyline([(x0, y0 + h * 0.9), (x0 + w * 0.4, y0 + h * 0.7), (x0 + w, y0 + h * 0.4)], color=(0.1, 0.6, 0.9), width=1.2)
    page.insert_text((x0 + w * 0.5, y0 + h * 0.3), "red", fontname="helv", fontsize=7)
    page.insert_text((x0 + w * 0.5, y0 + h * 0.8), "blue", fontname="helv", fontsize=7)
    for i, t in enumerate(["20", "10", "0"]):
        page.insert_text((x0 - 18, y0 + 4 + i * h / 2), t, fontname="helv", fontsize=7)
    for i in range(5):
        page.insert_text((x0 + i * w / 4 - 2, y0 + h + 14), str(i), fontname="helv", fontsize=7)
    page.insert_text((x0 + w / 2 - 15, y0 + h + 26), "iter. (1e4)", fontname="helv", fontsize=7)
    page.insert_text((60, y0 + h + 60), "Figure 1. Error against iterations for two runs.", fontname="helv", fontsize=9)
    for i in range(8):
        page.insert_text((60, y0 + h + 90 + i * 14), "Text under the plot, line %d of the page, set in a plain paragraph of the report." % (i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "labelcol":                             # a table set l|cc: rules over and under all three columns, vertical rules only right of the first; extra: scale
    k = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    for i in range(8):
        page.insert_text((60, 100 + i * 14), "Text above the table, line %d of the page, set in a plain paragraph of the report." % (i + 1), fontname="helv", fontsize=10)
    xs = [150, 150 + 100 * k, 150 + 200 * k, 150 + 300 * k]
    rows = [("training data", "07+12", "07++12"), ("VGG-16", "73.2", "70.4"), ("ResNet-101", "76.4", "73.8"), ("Faster R-CNN", "75.0", "71.1")]
    for i in range(5):
        page.draw_line((xs[0], 200 + i * 18), (xs[3], 200 + i * 18), color=(0, 0, 0), width=0.5)
    for x in xs[1:]:
        page.draw_line((x, 200), (x, 272), color=(0, 0, 0), width=0.5)
    for i, row in enumerate(rows):
        for c, t in enumerate(row):
            page.insert_text((xs[c] + 8, 213 + i * 18), t, fontname="helv", fontsize=10)
    page.insert_text((60, 300), "Table 1. Error rates of two models.", fontname="helv", fontsize=9)
    for i in range(8):
        page.insert_text((60, 330 + i * 14), "Text under the table, line %d of the page, set in a plain paragraph of the report." % (i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "plotframe":                            # a plot: frame and gridlines in a grid, two long curves, tick labels; extra: scale
    k = float(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    for i in range(8):
        page.insert_text((60, 100 + i * 14), "Text above the plot, line %d of the page, set in a plain paragraph of the report." % (i + 1), fontname="helv", fontsize=10)
    x0, y0, w, h = 150, 240, 240 * k, 120 * k
    for i in range(4):
        page.draw_line((x0, y0 + i * h / 3), (x0 + w, y0 + i * h / 3), color=(0.6, 0.6, 0.6), width=0.5)
        page.draw_line((x0 + i * w / 3, y0), (x0 + i * w / 3, y0 + h), color=(0.6, 0.6, 0.6), width=0.5)
    n = 24
    page.draw_polyline([(x0 + w * j / n, y0 + h * (0.2 + 0.5 * ((j * 7) % 11) / 11)) for j in range(n + 1)], color=(0.9, 0.1, 0.1), width=1)
    page.draw_polyline([(x0 + w * j / n, y0 + h * (0.9 - 0.6 * j / n + 0.05 * ((j * 5) % 7) / 7)) for j in range(n + 1)], color=(0.1, 0.5, 0.9), width=1)
    page.insert_text((x0 + w * 0.5, y0 + h * 0.15), "red", fontname="helv", fontsize=7)
    page.insert_text((x0 + w * 0.5, y0 + h * 0.95), "blue", fontname="helv", fontsize=7)
    for i, t in enumerate(["30", "20", "10", "0"]):
        page.insert_text((x0 - 14, y0 + 3 + i * h / 3), t, fontname="helv", fontsize=7)
    for i in range(4):
        page.insert_text((x0 + i * w / 3 - 2, y0 + h + 12), str(i), fontname="helv", fontsize=7)
    page.insert_text((60, y0 + h + 40), "Figure 1. Error against iterations for two runs.", fontname="helv", fontsize=9)
    for i in range(8):
        page.insert_text((60, y0 + h + 70 + i * 14), "Text under the plot, line %d of the page, set in a plain paragraph of the report." % (i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "builtup":                              # a fraction or a sum between paragraphs, numbered at the right, or a fraction inside a line of text; extra: size, extra2: fraction, sum or inline
    size, mode = float(sys.argv[3]), sys.argv[4]
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="mm", fontfile="C:/Windows/Fonts/times.ttf", set_simple=True)
    times = pymupdf.Font(fontfile="C:/Windows/Fonts/times.ttf")
    text = lambda x, y, t, s=size, f="mm": page.insert_text((x, y), t, fontname=f, fontsize=s)
    width = lambda t, s=size: times.text_length(t, fontsize=s)
    for k in range(3):
        text(60, 100 + k * 14, "The paragraph above the equation runs on over line %d of the page." % (k + 1), 11, "helv")
    if mode == "inline":
        lead, small = "The leak rate is", 0.73 * size
        text(60, 200, lead, size, "helv")
        x = 60 + pymupdf.get_text_length(lead, fontname="helv", fontsize=size) + 5
        text(x + width("a+b", small) + 5, 200, "of the input volume, as measured on site.", size, "helv")
        text(x + 1, 200 - 0.59 * size, "a+b", small)
        page.draw_line((x - 1, 200 - 0.23 * size), (x + width("a+b", small) + 3, 200 - 0.23 * size), width=0.6)
        text(x + 1, 200 + 0.64 * size, "c+d", small)
    else:
        y = 300
        x = 180 + width("R=") + 2
        if mode == "fraction":
            text(x + 2, y - 0.9 * size, "a+b", size * 0.8)
            page.draw_line((x, y - 0.55 * size), (x + width("a+b", size * 0.8) + 4, y - 0.55 * size), width=0.7)
            text(x + 2, y + 0.75 * size, "c+d", size * 0.8)
            text(180, y, "R=")
            text(x + width("a+b", size * 0.8) + 8, y, "\u00d7100")
        else:
            text(x, y + 3, "S", size * 1.8)
            text(x + 3, y - 1.1 * size, "n", size * 0.7)
            text(x + 1, y + 1.05 * size, "i=1", size * 0.7)
            text(180, y, "R=")
            text(x + size * 1.5, y, "x")
            text(x + size * 2.4, y - 0.4 * size, "2", size * 0.7)
        text(520, y, "(1)", size, "helv")
    for k in range(3):
        text(60, 360 + k * 14, "The paragraph below the equation carries on from line %d of the page." % (k + 1), 11, "helv")
    doc.save(sys.argv[1]); doc.close()
    doc = pymupdf.open(sys.argv[1])
    for f in doc[0].get_fonts():
        if f[3] == "TimesNewRomanPSMT":
            doc.xref_set_key(f[0], "BaseFont", "/CMMI10")
    doc.save(sys.argv[1] + ".tmp"); doc.close(); os.replace(sys.argv[1] + ".tmp", sys.argv[1]); sys.exit()
if kind == "flipped":                               # a picture drawn turned over (its file has red above blue); extra: width, extra2: "stored" for a sheet stored with /Rotate 180
    page = doc.new_page(width=595, height=842)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), False)
    for yy in range(40):
        for xx in range(40):
            pix.set_pixel(xx, yy, (220, 30, 30) if yy < 20 else (30, 30, 220))
    side = float(sys.argv[3])
    page.insert_text((60, 100), "A picture drawn upside down", fontname="helv", fontsize=12)
    page.insert_image(pymupdf.Rect(60, 140, 60 + side, 140 + side * 0.6), stream=pix.tobytes("jpeg"), rotate=180)
    if len(sys.argv) > 4:
        page.set_rotation(180)
    doc.save(sys.argv[1]); sys.exit()
if kind == "title":                                 # a centred title of three lines on a sheet with nothing else; extra: size, extra2: sheet width
    size, width = float(sys.argv[3]), float(sys.argv[4])
    page = doc.new_page(width=width, height=842)
    for i, t in enumerate(("HARBOURMASTER", "WATCHMAN'S", "RECORD")):
        page.insert_text(((width - pymupdf.get_text_length(t, fontname="tiro", fontsize=size)) / 2, 150 + i * size * 1.3), t, fontname="tiro", fontsize=size)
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
if kind == "code":                                  # an indented block of fixed-pitch lines, the second to last reaching the right edge; extra: size, extra2: indent in blanks
    size, step = float(sys.argv[3]), int(sys.argv[4])
    page = doc.new_page(width=595, height=842)
    char = pymupdf.get_text_length("m", fontname="cour", fontsize=size)
    rows = ["[", " " * step + "{", " " * 2 * step + '"a": "short",', " " * 2 * step + '"file_path": "' + "p" * int((395 / char) - 24) + '",',
            " " * 2 * step + '"file_url": "' + "u" * int((460 / char) - 20) + '",', " " * 2 * step + '"id": "8",', " " * step + "}", "]"]
    for i, row in enumerate(rows):
        page.insert_text((60, 100 + i * size * 1.2), row, fontname="cour", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "listing":                               # a program with line numbers; extra: "gutter" for a title bar and the numbers in a shaded column, "frame" for one box round it all, "prose" for a gutter beside text in Helvetica; more: size,pitch
    size, pitch = map(float, sys.argv[4].split(","))
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 60), "The program below connects to the store and prints every order it holds in turn.", fontname="helv", fontsize=10)
    code = ["import orders", "", "def show(store):", "    for order in store.find(limit=20, newest=True,", (None, "                            closed=False):"), "        print(order)", "", "show(orders.open())"]
    top, bottom = 100, 100 + len(code) * pitch + 8
    page.draw_rect(pymupdf.Rect(60, top, 535, bottom), color=(0.8, 0.8, 0.8), fill=(0.96, 0.97, 0.98), width=0.6)
    if sys.argv[3] != "frame":
        page.draw_rect(pymupdf.Rect(60, top, 86, bottom), fill=(0.9, 0.92, 0.94), width=0)
        page.draw_line((86, top), (86, bottom), color=(0.8, 0.8, 0.8), width=0.6)
        page.draw_rect(pymupdf.Rect(60, top - 18, 535, top), color=(0.8, 0.8, 0.8), fill=(0.9, 0.9, 0.9), width=0.6)
        page.insert_text((66, top - 6), "show.py", fontname="cour", fontsize=size)
    ys = [top + 4 + pitch * (i + 0.8) for i in range(len(code))]
    numbered = [y for y, row in zip(ys, code) if isinstance(row, str)]
    for n, y in enumerate(numbered):
        page.insert_text((80 - 0.6 * size * len(str(n + 8)), y), str(n + 8), fontname="cour", fontsize=size, color=(0.5, 0.5, 0.5))
    for y, row in zip(ys, code):
        page.insert_text((94, y), row if isinstance(row, str) else row[1], fontname="helv" if sys.argv[3] == "prose" else "cour", fontsize=size)
    page.insert_text((60, bottom + 30), "The text goes on after the program with one more sentence of ordinary words.", fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "overflow":                              # a ruled sheet whose last column holds a note that runs on past the grid; extra: rows, extra2: columns
    rows, cols = int(sys.argv[3]), int(sys.argv[4])
    page = doc.new_page(width=842, height=595)
    for r in range(rows + 1):
        page.draw_line((60, 80 + r * 24), (60 + cols * 90, 80 + r * 24), color=(0.6, 0.6, 0.6), width=0.8)
    for c in range(cols + 1):
        page.draw_line((60 + c * 90, 80), (60 + c * 90, 80 + rows * 24), color=(0.6, 0.6, 0.6), width=0.8)
    for r in range(rows):
        for c in range(cols):
            page.insert_text((66 + c * 90, 96 + r * 24), "Note that goes on past the last rule of its row and then on for a good while after it" if c == cols - 1 and r > 0 else "cell %d %d" % (r, c), fontname="helv", fontsize=8)
    page.insert_text((60, 80 + rows * 24 + 30), "A closing paragraph below the table", fontname="helv", fontsize=10)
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
if kind == "numbered":                              # running text with numbered captions between; extra: the numbers, extra2: the word before each
    page = doc.new_page(width=595, height=842)
    for i, n in enumerate(sys.argv[3].split(",")):
        page.insert_text((60, 100 + i * 90), "Some running text between the captions of the page.", fontname="helv", fontsize=11)
        page.insert_text((60, 140 + i * 90), "%s %s. Water use in year %d" % (sys.argv[4], n, i + 1), fontname="heit", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "undertable":                            # a ruled grid and, half a point below its last rule by the middle of its line, a line of notes across its columns; extra: size, extra2: left edge
    size, left = float(sys.argv[3]), float(sys.argv[4])
    page = doc.new_page(width=595, height=842)
    for r in range(4):
        page.draw_line((left, 100 + r * 24), (left + 300, 100 + r * 24), color=(0.6, 0.6, 0.6), width=0.8)
    for c in range(4):
        page.draw_line((left + c * 100, 100), (left + c * 100, 172), color=(0.6, 0.6, 0.6), width=0.8)
    for r in range(3):
        for c in range(3):
            page.insert_text((left + 6 + c * 100, 116 + r * 24), "cell %d %d" % (r, c), fontname="helv", fontsize=9)
    page.insert_text((left, 400), "Sources", fontname="helv", fontsize=size)
    box = page.get_text("dict")["blocks"][-1]["lines"][0]["bbox"]
    page.insert_text((left, 400 + 172.5 - (box[1] + box[3]) / 2), "Notes: the figures above are rounded to the nearest whole number for every row", fontname="helv", fontsize=size)
    doc.save(sys.argv[1]); sys.exit()
if kind == "parts":                                 # tables that run over page breaks, their rows numbered through; extra: a list of pages, each what differs from \`usual\`
    import json
    usual = {"size": [595, 842], "left": 60, "cols": [120, 220, 130], "head": ["Date", "Description", "Amount"], "dark": True, "gap": 0, "rows": 29, "high": 24, "shade": False, "before": "", "after": "", "foot": "", "note": "", "then": [], "y": 60, "mast": [], "art": [], "photo": [], "news": 0}
    done = 0
    for more in json.loads(sys.argv[3]):
        sheet = dict(usual, **more)
        page, y = doc.new_page(width=sheet["size"][0], height=sheet["size"][1]), sheet["y"]
        for x, base, words in sheet["mast"]:
            page.insert_text((x, base), words, fontname="helv", fontsize=9)
        for box in sheet["art"]:
            page.draw_rect(pymupdf.Rect(box), color=None, fill=(0.8, 0.3, 0.1))
        for c in range(2 if sheet["news"] else 0):          # two columns of text above the table, from this height on
            words = " ".join("The office in quarter %d answers letters within a week of the day they come in." % (c * 5 + q) for q in range(5))
            page.insert_textbox(pymupdf.Rect(60 + c * 250, sheet["news"], 285 + c * 250, sheet["news"] + 150), words, fontname="helv", fontsize=10)
        if sheet["photo"]:
            pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 24), False)
            pix.set_rect(pix.irect, (200, 80, 30))
            page.insert_image(pymupdf.Rect(sheet["photo"]), pixmap=pix)
        for p in [sheet] + [dict(usual, **part) for part in sheet["then"]]:
            edges = [p["left"] + sum(p["cols"][:c]) for c in range(len(p["cols"]) + 1)]
            if p["before"]:
                page.insert_text((p["left"], y + 12), p["before"], fontname="hebo", fontsize=12); y += 30
            for r in range(-1 if p["head"] else 0, p["rows"]):
                dark, words = r < 0 and p["dark"], p["head"] if r < 0 else ["entry %d" % (done + 1), "row %d of the list" % (done + 1), "%d.50" % (100 + done)]
                for c in range(len(p["cols"])):
                    rect = pymupdf.Rect(edges[c], y, edges[c + 1], y + p["high"])
                    page.draw_rect(rect, color=(0.4, 0.4, 0.4), fill=(0.1, 0.3, 0.5) if dark else (0.9, 0.93, 1) if p["shade"] and r % 2 == 1 else None, width=0.8)
                    page.insert_text((rect.x0 + 8, y + p["high"] / 2 + 4), words[c % 3], fontname="hebo" if dark else "helv", fontsize=10, color=(1, 1, 1) if dark else (0, 0, 0))
                done += r >= 0
                y += p["high"] + (p["gap"] if r < 0 else 0)
            if p["after"]:
                page.insert_text((p["left"], y + 30), p["after"], fontname="helv", fontsize=11); y += 60
        page.insert_text((535 - pymupdf.get_text_length(sheet["foot"], fontsize=9), 812), sheet["foot"], fontname="helv", fontsize=9)
        if sheet["note"]:
            page.insert_text((61 + pymupdf.get_text_length(sheet["before"], fontname="hebo", fontsize=12), 67.5), "1", fontname="helv", fontsize=7)
            page.draw_line((60, 770), (204, 770), width=0.5)
            page.insert_text((60, 781), "1", fontname="helv", fontsize=6.5)
            page.insert_text((66, 784), sheet["note"], fontname="helv", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
if kind == "ledger":                                # tables with rules across them and none down them; extra: a list of pages, each what differs from \`usual\`
    import json
    usual = {"y": 100, "x0": 60, "x1": 535, "cols": [[60, "l"], [110, "l"], [380, "r"], [450, "r"], [535, "r"]], "head": [["Date", "Description", "Paid out", "Paid in", "Balance"]], "top": True, "shade": False,
             "rows": [["1 May", "Balance brought forward", "", "", "500.00"], ["2 May", "Card payment\\nCorner shop\\nReference 7001", "12.50", "", "487.50"], ["", "Salary", "", "1,300.00", "1,787.50"], ["9 May", "Rent", "900.00", "", "887.50"]],
             "lines": [-1], "before": "", "after": "", "labels": 0}
    for more in json.loads(sys.argv[3]):
        p = dict(usual, **more)
        page = doc.new_page(width=595, height=842)
        rule = lambda y: page.draw_line((p["x0"], y), (p["x1"], y), color=(0, 0, 0), width=0.7)
        def put(row, y, font):
            for (x, side), words in zip(p["cols"], row):
                for k, line in enumerate(words.split("\\n")):
                    page.insert_text((x - (pymupdf.get_text_length(line, fontname=font, fontsize=9) if side == "r" else 0), y + 12 * k), line, fontname=font, fontsize=9)
            return y + 12 * max(words.count("\\n") + 1 for words in row)
        y = p["y"]
        if p["before"]:
            page.insert_text((60, y - 30), p["before"], fontname="helv", fontsize=11)
        if p["shade"]:
            page.draw_rect(pymupdf.Rect(p["x0"], y, p["x1"], y + 6 + 12 * len(p["head"])), color=None, fill=(0.93, 0.94, 0.97))
        elif p["top"]:
            rule(y)
        y += 12
        for row in p["head"]:
            y = put(row, y, "hebo")
        if not p["shade"]:
            rule(y - 6)
        y += 8
        for r, row in enumerate(p["rows"]):
            y = put(row, y, "helv") + (6 if p["lines"] == "all" else 0)
            if p["lines"] == "all" or r - len(p["rows"]) in p["lines"]:
                rule(y - (13 if p["lines"] == "all" else 8)); y += 4
        for n in range(p["labels"]):
            page.draw_circle((70 + n * 83 % 440, 520 + n * 14), 12, color=None, fill=(0.2, 0.4, 0.7))
            page.insert_text((86 + n * 83 % 440, 523 + n * 14), "Label %d" % (n + 1), fontname="helv", fontsize=9)
        if p["after"]:
            page.insert_text((60, y + 30), p["after"], fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "noteover":                              # a ruled table with a box drawn over some of it; extra: {"at": its place, "fill", "border", "round", "bar", "dot", "words": its lines}
    import json
    p = json.loads(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 90), "Stock of the shops, counted in March and in June", fontname="helv", fontsize=11)
    for x in (60, 220, 380, 540):
        page.draw_line((x, 120), (x, 270), color=(0.6, 0.6, 0.6), width=0.7)
    for y in range(120, 271, 30):
        page.draw_line((60, y), (540, y), color=(0.6, 0.6, 0.6), width=0.7)
    for r, row in enumerate([["Shop", "March", "June"], ["Harbour", "140", "151"], ["Station", "82", "79"], ["Market", "64", "70"], ["Airport", "33", "38"]]):
        for c, word in enumerate(row):
            page.insert_text((68 + 160 * c, 139 + 30 * r), word, fontname="hebo" if r == 0 else "helv", fontsize=10)
    at = pymupdf.Rect(p["at"])
    page.draw_rect(at, color=p.get("border"), fill=p["fill"], width=1, radius=p.get("round"))
    if p.get("bar"):
        page.draw_rect(pymupdf.Rect(at.x0, at.y0, at.x0 + 4, at.y1), color=None, fill=(0.8, 0.3, 0.1))
    if p.get("dot"):
        page.draw_circle((at.x1 - 14, at.y0 + 14), 7, color=None, fill=(0.8, 0.3, 0.1))
    for n, line in enumerate(p["words"]):
        page.insert_text((at.x0 + 12, at.y0 + p.get("down", 17) + 13 * n), line, fontname="helv", fontsize=10)
    page.insert_text((60, 320), "The next count is in September.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "ruled":                                 # a ruled table; extra: {"rows", "at": the edges of its columns, "once": all rules are one drawing, "panel": a tinted box under it, "dot": where a mark is, "code": [row, column, where the ground of its words starts, the piece of it that shows]}
    import json
    p = json.loads(sys.argv[3])
    page = doc.new_page(width=595, height=842)
    xs, ys = p["at"], [150 + 24 * r for r in range(len(p["rows"]) + 1)]
    page.insert_text((60, 90), "What the visitors were told in May", fontname="helv", fontsize=11)
    if p.get("panel"):
        page.draw_rect(pymupdf.Rect(p["panel"]), color=(0.8, 0.85, 0.85), fill=(0.95, 0.96, 0.95), width=1)
        page.insert_text((p["panel"][0] + 10, p["panel"][1] + 18), "Sign here", fontname="hebo", fontsize=10)
    shape = page.new_shape()
    for a, b in [((xs[0], y), (xs[-1], y)) for y in ys] + [((x, ys[0]), (x, ys[-1])) for x in xs]:
        shape.draw_line(a, b)
        if not p.get("once"):
            shape.finish(color=(0.6, 0.6, 0.6), width=0.7)
    if p.get("once"):
        shape.finish(color=(0.6, 0.6, 0.6), width=0.7)
    shape.commit()
    for r, c, start, (x0, x1) in p.get("code", []):
        shape = page.new_shape()
        shape.draw_rect(pymupdf.Rect(start, ys[r] + 5, x1, ys[r] + 19))
        shape.finish(color=None, fill=(0.9, 0.92, 0.96))
        shape.totalcont = "q %g %g %g 18 re W n\\n%sQ\\n" % (x0, 842 - ys[r] - 21, x1 - x0, shape.totalcont)
        shape.commit()
    for r, row in enumerate(p["rows"]):
        for c, words in enumerate(row):
            page.insert_text((xs[c] + 6, ys[r] + 16), words, fontname="helv", fontsize=10)
    if p.get("dot"):
        page.draw_circle(p["dot"], 5, color=None, fill=(0.8, 0.3, 0.1))
    page.insert_text((60, 420), "The next visit is in September.", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "loose":                                 # text and lines anywhere; extra: {"width", "text": [x, baseline, size, words, font], "lines": [x0, y0, x1, y1], "pixels": the same, as stencils of one pixel}; the fonts of a paper: "typed", "maths", "sign" (no text map), "tall" (brackets), "short" (its text map drops the fifth digit), "letters" (mathematical ones), "renamed" (its text map gives letters for signs)
    import json, re
    p = json.loads(sys.argv[3])
    page = doc.new_page(width=p.get("width", 595), height=842)
    for x0, y0, x1, y1 in p.get("lines", []):
        page.draw_line((x0, y0), (x1, y1), color=(0, 0, 0), width=1)
    paper = {"typed": ("cour.ttf", "CourierNew", {}), "maths": ("times.ttf", "CMMI10", {}), "sign": ("seguisym.ttf", "CMEX10", {"\u2211": 0xF8EE}), "tall": ("times.ttf", "STIXMathExtensions", {}), "short": ("timesi.ttf", "LibertineMathMI", {"p": 0xD45D, "q": 0xD45E}), "letters": ("seguisym.ttf", "CambriaMath", {"k": 0xD835DC58, "K": 0xD835DC3E, "|": 0x0338, "*": 0x2605, **{c: ord(c) for c in "\u2208\u221a\u00b7\u02c6=("}}), "renamed": ("tiro", "txsys", {"\u2265": ord("g")})}
    drawn = lambda file: pymupdf.Font(fontfile="C:/Windows/Fonts/" + file) if "." in file else pymupdf.Font(file)
    used = {t[4]: page.insert_font(fontname=t[4], fontbuffer=drawn(paper[t[4]][0]).buffer, set_simple=t[4] == "maths") for t in p["text"] if len(t) > 4 and t[4] in paper}
    for x, y, size, words, *font in p["text"]:
        page.insert_text((x, y), words, fontname=font[0] if font else "helv", fontsize=size)
    data = doc.tobytes(); doc.close(); doc = pymupdf.open("pdf", data)
    content = doc[0].get_contents()[-1]
    stencils = ["q %g 0 0 %g %g %g cm BI /W 1 /H 1 /IM true /BPC 1 ID \\0 EI Q" % (x1 - x0, y1 - y0, x0, 842 - y1) for x0, y0, x1, y1 in p.get("pixels", [])]
    doc.update_stream(content, doc.xref_stream(content) + ("\\n" + "\\n".join(stencils)).encode())
    for name, xref in used.items():
        file, base, letters = paper[name]
        doc.xref_set_key(xref, "BaseFont", "/" + base)
        if name in ("sign", "tall", "short", "letters", "renamed"):
            doc.xref_set_key(int(re.search(r"\\d+", doc.xref_get_key(xref, "DescendantFonts")[1]).group()), "BaseFont", "/" + base)
        if letters:
            glyphs = drawn(file)
            cmap = doc.get_new_xref(); doc.update_object(cmap, "<<>>")
            doc.update_stream(cmap, ("/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange %d beginbfchar %s endbfchar endcmap CMapName currentdict /CMap defineresource pop end end"
                % (len(letters), " ".join("<%04x> <%04x>" % (glyphs.has_glyph(ord(c)), u) for c, u in letters.items()))).encode())
            doc.xref_set_key(xref, "ToUnicode", "%d 0 R" % cmap)
    doc.save(sys.argv[1]); sys.exit()
if kind == "planner":                               # three weeks of a calendar; extra: {"events": [first column, last column, week, line in the day, words, "|" between those of each day], "rules": the grid is lines, not cells, "clip": events end with their first day}
    import json
    p = json.loads(sys.argv[3])
    page = doc.new_page(width=842, height=595)
    page.insert_text((60, 80), "March", fontname="helv", fontsize=24)
    at = lambda c, r: pymupdf.Rect(60 + 140 * c, 110 + 90 * r, 200 + 140 * c, 200 + 90 * r)
    for r in range(3):
        for c in range(5):
            if not p.get("rules"):
                page.draw_rect(at(c, r), color=(0.8, 0.8, 0.8), fill=(1, 1, 1) if c < 4 else (1, 0.97, 0.93), width=1)
            page.insert_text((at(c, r).x1 - 18, at(c, r).y0 + 12), str(10 + 5 * r + c), fontname="helv", fontsize=9)
        page.insert_text((66, at(0, r).y1 - 8), "Call %s" % ["Rafael", "Ola", "Jin"][r], fontname="helv", fontsize=8)
    if p.get("rules"):
        for c in range(6):
            page.draw_line((60 + 140 * c, 110), (60 + 140 * c, 380), color=(0.6, 0.6, 0.6), width=0.7)
        for r in range(4):
            page.draw_line((60, 110 + 90 * r), (760, 110 + 90 * r), color=(0.6, 0.6, 0.6), width=0.7)
    for n, (c0, c1, r, line, words) in enumerate(p["events"]):
        bar = pymupdf.Rect(at(c0, r).x0 + 2, at(c0, r).y0 + 16 + 14 * line, at(c1, r).x1 - 2, at(c0, r).y0 + 28 + 14 * line)
        shape = page.new_shape()
        shape.draw_rect(bar, radius=None if p.get("square") else 0.2)
        shape.finish(color=None, fill=[(0.16, 0.62, 0.56), (0.91, 0.44, 0.32), (0.51, 0.22, 0.93)][n % 3])
        if p.get("clip"):
            shape.totalcont = "q %g %g %g %g re W n\\n%sQ\\n" % (bar.x0, 595 - bar.y1, at(c0, r).x1 - 2 - bar.x0, bar.height, shape.totalcont)
        shape.commit()
        for k, word in enumerate(words.split("|")):
            page.insert_text((bar.x0 + 4 + 140 * k, bar.y0 + 9), word, fontname="hebo", fontsize=7.5, color=(1, 1, 1))
    doc.save(sys.argv[1]); sys.exit()
page = doc.new_page(width=595, height=842)
if kind == "banner":
    page.draw_rect(pymupdf.Rect(40, 40, 555, 140), color=None, fill=(0.1, 0.2, 0.45))           # a coloured banner
    page.insert_text((60, 100), "Quarterly Report", fontname="hebo", fontsize=26, color=(1, 1, 1))  # white text on it
else:
    page.insert_text((60, 100), "Quarterly Report", fontname="hebo", fontsize=26)
page.insert_text((60, 190), "Revenue grew 18% while costs stayed flat.", fontname="helv", fontsize=11)
page.insert_text((60, 210), "Contact: ", fontname="helv", fontsize=11)
page.insert_text((112, 210), "team@example.com", fontname="heit", fontsize=11, color=(0, 0, 0.8))
page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(110, 198, 200, 214), "uri": "mailto:team@example.com"})
page.insert_text((60, 240), "\\u2022", fontname="helv", fontsize=11)
page.insert_text((78, 240), "A bullet that wraps onto a second line in the original", fontname="helv", fontsize=11)
page.insert_text((78, 254), "and keeps its indent.", fontname="helv", fontsize=11)
page.draw_line((60, 270), (535, 270), color=(0.5, 0.5, 0.5), width=1)                       # a rule
# a ruled table with a shaded header whose text is white
for r in range(3):
    for c in range(3):
        rect = pymupdf.Rect(60 + c * 150, 300 + r * 28, 210 + c * 150, 328 + r * 28)
        page.draw_rect(rect, color=(0.4, 0.4, 0.4), fill=(0.1, 0.3, 0.5) if r == 0 else None, width=0.8)
        page.insert_text((rect.x0 + 8, rect.y0 + 18), ["Region", "Today", "Target"][c] if r == 0 else "cell %d%d" % (r, c), fontname="helv", fontsize=10, color=(1, 1, 1) if r == 0 else (0, 0, 0))
if kind == "scan":                                  # the same page as a photograph of it: no text at all
    pix = page.get_pixmap(dpi=150)
    scan = pymupdf.open(); sp = scan.new_page(width=595, height=842); sp.insert_image(sp.rect, pixmap=pix)
    scan.save(sys.argv[1]); sys.exit()
if kind == "locked":
    doc.save(sys.argv[1], encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="secret", owner_pw="owner"); sys.exit()
doc.save(sys.argv[1])
`;

// Blanks are ignored: a run boundary can fall in the middle of a word, which is not a loss of text.
const squash = (s) => s.replace(/\s+/g, '');
const missingFrom = (text, wanted) => wanted.filter((t) => !squash(text).includes(squash(t)));

const read = async (docx) => {
  const zip = await JSZip.loadAsync(fs.readFileSync(docx));
  const xml = await zip.file('word/document.xml').async('string');
  const rels = await zip.file('word/_rels/document.xml.rels').async('string');
  return { zip, xml, rels, text: [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('') };
};

const isFramed = (d, word) => /<w:framePr /.test((new RegExp(`<w:p>(?:(?!</w:p>).)*${word}`, 's').exec(d.xml) || [''])[0].match(/<w:p>(?:(?!<w:p>).)*$/s)?.[0] || '');

(async () => {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('PDF engine not installed: skipped'); return; }
  const dir = tmp.dir('layout');
  const make = path.join(dir, 'make.py');
  fs.writeFileSync(make, MAKE_PDF);
  const draw = (name, kind, extra = '', more = '') => { const f = path.join(dir, `${name}.pdf`); execFileSync(engines.pdf, ['-W', 'ignore', make, f, kind, ...(extra ? [extra] : []), ...(more ? [more] : [])], { windowsHide: true }); return f; };
  const WANTED = ['Quarterly Report', 'Revenue grew 18%', 'team@example.com', 'A bullet that wraps', 'keeps its indent', 'Region', 'cell 21'];

  console.log('a designed page (white heading on a coloured banner)');
  let [docx] = await convert.convertFile(draw('designed', 'banner'), 'docx');
  let d = await read(docx);
  expect('all the text is there', !missingFrom(d.text, WANTED).length, missingFrom(d.text, WANTED).join(' | '));
  expect('it is editable: real paragraphs, no frames of loose lines', !/<w:framePr /.test(d.xml) && (d.xml.match(/<w:p[ >]/g) || []).length >= 8);
  expect('the banner is kept, behind or as shading, and the white heading is still white (readable)', /<w:color w:val="FFFFFF"\/>/.test(d.xml) && (/w:fill="1A3373"/i.test(d.xml) || /behindDoc="1"/.test(d.xml)));
  expect('the table is a real Word table with its shaded header', /<w:tbl>/.test(d.xml) && /w:fill="[0-9A-F]{6}"/i.test(d.xml));
  expect('the link points where it did', /Target="mailto:team@example\.com"/.test(d.rels));
  expect('a hyperlink is a child of its paragraph, never of a run', !/<w:r>(?:(?!<\/w:r>).)*<w:hyperlink/s.test(d.xml));
  expect('the bullet is a real list item', /<w:numPr>/.test(d.xml));
  expect('no table row clips its text (no exact row height), and a short row stays whole on a sheet', !/<w:trHeight [^>]*w:hRule="exact"/.test(d.xml) && /<w:cantSplit\/>/.test(d.xml));
  expect('the page is the same size (595 x 842 pt)', /w:pgSz w:w="11900" w:h="16840"/.test(d.xml));
  fs.rmSync(docx);

  console.log('a plain page');
  [docx] = await convert.convertFile(draw('plain', 'plain'), 'docx');
  d = await read(docx);
  expect('all the text is there', !missingFrom(d.text, WANTED).length, missingFrom(d.text, WANTED).join(' | '));
  expect('it is editable: no frames', !/<w:framePr /.test(d.xml));
  const wordCheck = (pdf, file) => JSON.parse(execFileSync(engines.pdf, ['-I', '-W', 'ignore', path.join(__dirname, '../../fidelity/compare.py'), '--docx-words', pdf, file], { encoding: 'utf8', windowsHide: true }));
  expect('the fidelity word check finds the words of the converted page', wordCheck(path.join(dir, 'plain.pdf'), docx).recall >= 0.97);
  fs.rmSync(docx);

  console.log('the fidelity word check on a hand-made DOCX');
  {
    const tiny = path.join(dir, 'tiny.pdf');
    execFileSync(engines.pdf, ['-W', 'ignore', '-c', 'import sys, pymupdf; d = pymupdf.open(); d.new_page().insert_text((50, 50), "Region Today Target"); d.save(sys.argv[1])', tiny], { windowsHide: true });
    const build = async (name, parts) => {
      const zip = new JSZip();
      for (const [part, body] of Object.entries(parts)) zip.file(`word/${part}.xml`, `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>${body}</w:p></w:body></w:document>`);
      const file = path.join(dir, `${name}.docx`);
      fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
      return file;
    };
    const split = '<w:r><w:t>Reg</w:t></w:r><w:r><w:t>ion</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Today</w:t><w:tab/></w:r>';
    const joined = wordCheck(tiny, await build('tabs', { document: `${split}<w:r><w:t>Target</w:t></w:r>` }));
    expect('words split over runs and separated by tabs all count', joined.recall === 1 && !joined.missing.length, JSON.stringify(joined));
    const footer = wordCheck(tiny, await build('footer', { document: split, footer1: '<w:r><w:t>Target</w:t></w:r>' }));
    expect('a word in a footer counts', footer.recall === 1, JSON.stringify(footer));
    const lost = wordCheck(tiny, await build('lost', { document: split }));
    expect('a word that is missing is named', lost.missing.join() === 'target' && lost.recall < 1, JSON.stringify(lost));
  }

  console.log('a page whose text starts left of the sheet');
  [docx] = await convert.convertFile(draw('edge', 'edge'), 'docx');
  d = await read(docx);
  expect('no page margin is negative (Word refuses to print the file)', !/w:(left|right|top|bottom)="-/.test(d.xml));
  expect('all the text is there', !missingFrom(d.text, ['left edge of the sheet', 'Text inside the sheet']).length);
  fs.rmSync(docx);

  console.log('a PDF with a very long title and subject, and a control character in the title');
  {
    const wordy = path.join(dir, 'wordy.pdf');
    execFileSync(engines.pdf, ['-W', 'ignore', '-c', 'import pymupdf, sys\nd = pymupdf.open(); d.new_page().insert_text((60, 100), "Body text")\nd.set_metadata({"author": "A. Writer", "subject": "s" * 256, "keywords": "k" * 255})\nd.xref_set_key(int(d.xref_get_key(-1, "Info")[1].split()[0]), "Title", "(Ti\\\\013tle " + "t" * 300 + ")"); d.save(sys.argv[1])', wordy], { windowsHide: true });
    [docx] = await convert.convertFile(wordy, 'docx');
    d = await read(docx);
    const core = await d.zip.file('docProps/core.xml').async('string');
    const prop = (tag) => (new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(core) || [])[1];
    expect('its layout is kept, with the first 255 characters of each and no control character', d.text === 'Body text' && prop('dc:title') === `Title ${'t'.repeat(249)}`
      && prop('dc:creator') === 'A. Writer' && prop('dc:subject') === 's'.repeat(255) && prop('cp:keywords') === 'k'.repeat(255), core);
    fs.rmSync(docx);
  }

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

  console.log('a justified paragraph drawn word by word');
  [docx] = await convert.convertFile(draw('stretched', 'stretched'), 'docx');
  d = await read(docx);
  const paras = d.xml.match(/<w:p[ >].*?<\/w:p>/gs) || [];
  const plain = (p) => p.replace(/<[^>]+>/g, '');
  const prose = paras.filter((p) => plain(p).includes('Every request'));
  expect('the words of the paragraph are one justified paragraph, not one paragraph a word', prose.length === 1 && /w:jc w:val="both"/.test(prose[0]) && plain(prose[0]).includes('panel decides whether a meeting') && plain(prose[0]).includes('hears from the office'), `${paras.length} paragraphs`);
  const figures = paras.filter((p) => plain(p).includes('317'));
  expect('a row of evenly spaced figures stays a tabbed row', figures.length === 1 && (figures[0].match(/<w:tab\/>/g) || []).length >= 5 && !/w:jc w:val="both"/.test(figures[0]), figures.join('').slice(0, 200));
  fs.rmSync(docx);

  console.log('a large picture with text on it and text below it');
  [docx] = await convert.convertFile(draw('backdrop', 'backdrop'), 'docx');
  d = await read(docx);
  expect('the picture is anchored before the first line of text, so it stays on its page when the text runs over', d.xml.indexOf('<wp:anchor') >= 0 && d.xml.indexOf('<wp:anchor') < d.xml.indexOf('<w:t'));
  fs.rmSync(docx);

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

  console.log('a report: a running title, a footer with the page number, headings, a list and a caption');
  [docx] = await convert.convertFile(draw('report', 'report'), 'docx');
  d = await read(docx);
  const part = async (name) => (d.zip.file(name) ? d.zip.file(name).async('string') : '');
  const footer = await part('word/footer1.xml');
  const header = await part('word/header1.xml');
  const sections = d.xml.match(/<w:sectPr[ >]/g) || [];
  expect('the footer is a footer part with a page and a page-count field', /<w:instrText [^>]*> PAGE <\/w:instrText>/.test(footer) && /<w:instrText [^>]*> NUMPAGES <\/w:instrText>/.test(footer) && footer.includes('Page') && footer.includes('Ref. QR-2026-7'), footer.slice(-300));
  const footerRels = await part('word/_rels/footer1.xml.rels');
  const linkId = (footer.match(/<w:hyperlink r:id="(rId\d+)"/) || [])[1];
  expect('a link in the footer is related to the footer part, not to the document', Boolean(linkId) && new RegExp(`Id="${linkId}"[^>]*Target="https://example.com/report"|Target="https://example.com/report"[^>]*Id="${linkId}"`).test(footerRels), footerRels);
  expect('the running title is a header part, set once', header.includes('Quarterly Review') && !(await part('word/header2.xml')));
  expect('neither is also written in the body', !/Quarterly Review|Ref\. QR|Page \d? ?of/.test(d.text) && !/<w:t[^>]*>of<\/w:t>/.test(d.xml), d.text.slice(0, 300));
  expect('page 1, which has no running title, has no header, and the others carry on with the first', (d.xml.match(/<w:headerReference /g) || []).length === 1 && d.xml.indexOf('<w:footerReference ') < d.xml.indexOf('</w:sectPr>') && (d.xml.match(/<w:footerReference /g) || []).length === 1 && sections.length === 4);
  expect('the title, the headings, the list item and the caption have their styles', /<w:pStyle w:val="Title"\/>(?:(?!<\/w:p>).)*Annual Statement/s.test(d.xml) && /<w:pStyle w:val="Heading2"\/>(?:(?!<\/w:p>).)*Section 2/s.test(d.xml) && /<w:pStyle w:val="ListParagraph"\/>(?:(?!<\/w:p>).)*A list item/s.test(d.xml) && /<w:pStyle w:val="Caption"\/>(?:(?!<\/w:p>).)*Figure (?:(?!<\/w:p>).)*\. The plan/s.test(d.xml));
  const styles = await part('word/styles.xml');
  const heading1 = (styles.match(/<w:style [^>]*w:styleId="Heading1".*?<\/w:style>/s) || [''])[0];
  expect('the styles are there, and a heading style adds no look and no keep-with-next of its own', ['Normal', 'Title', 'Heading1', 'Heading2', 'Heading3', 'ListParagraph', 'Caption'].every((id) => styles.includes(`w:styleId="${id}"`)) && !/<w:rPr>|<w:keepNext/.test(heading1), heading1);
  fs.rmSync(docx);

  console.log('two columns, the right one reaching the edge of its cell');
  [docx] = await convert.convertFile(draw('columns', 'columns'), 'docx');
  d = await read(docx);
  const cells = d.xml.match(/<w:tc>.*?<\/w:tc>/gs) || [];
  expect('the columns are table cells', cells.length === 2, `${cells.length} cells`);
  expect('a line that fills its cell to the edge is set a little narrower, so a rounding in Word cannot wrap it', cells.length === 2 && /<w:spacing w:val="-1"\/>/.test(cells[1]) && !/w:right="-/.test(cells[1]), (cells[1] || '').slice(0, 300));
  fs.rmSync(docx);

  console.log('running text in two columns');
  [docx] = await convert.convertFile(draw('flow', 'flow'), 'docx');
  d = await read(docx);
  const sects = d.xml.match(/<w:sectPr[ >].*?<\/w:sectPr>/gs) || [];
  expect('the columns are a Word section of two columns, not table cells', /<w:cols w:num="2"/.test(d.xml) && !/<w:tc>/.test(d.xml), (d.xml.match(/<w:cols [^>]*>/) || [''])[0]);
  expect('the section starts on the same sheet and the page keeps one size', sects.length === 3 && /<w:type w:val="continuous"\/>/.test(sects[1]) && new Set(sects.map((s) => (s.match(/<w:pgSz [^>]*>/) || [''])[0])).size === 1, sects.map((s) => s.slice(0, 60)).join(' | '));
  expect('columns that end together are parted by a column break, so Word does not balance them', /<w:br w:type="column"\/>/.test(d.xml));
  expect('the left column is read before the right one', d.text.indexOf('Left column paragraph 3') > -1 && d.text.indexOf('Left column paragraph 3') < d.text.indexOf('Right column paragraph 1'), d.text.slice(0, 200));
  expect('the title stays above the columns, in the first section', d.xml.indexOf('Findings of the review') < d.xml.indexOf('<w:cols '));
  fs.rmSync(docx);

  console.log('columns that end at different heights');
  [docx] = await convert.convertFile(draw('uneven', 'uneven'), 'docx');
  d = await read(docx);
  const breaks = d.xml.match(/<w:p>(?:(?!<\/w:p>).)*?<w:br w:type="column"\/><\/w:r><\/w:p>/gs) || [];
  expect('the first column ends in a column break', (d.xml.match(/<w:br w:type="column"\/>/g) || []).length === 1);
  expect('the break is a paragraph of its own, so it does not stretch the last line of the column or add a line to the next', breaks.length === 1 && !/<w:t[ >]/.test(breaks[0]), breaks.join(' | ').slice(0, 200));
  fs.rmSync(docx);

  console.log('an equation with its number, and a table, inside a column');
  [docx] = await convert.convertFile(draw('equation', 'equation'), 'docx');
  d = await read(docx);
  expect('the equation does not end the columns: both columns are one Word section', (d.xml.match(/<w:cols w:num="2"/g) || []).length === 1 && !/<w:tc>/.test(d.xml));
  expect('the equation and its number are one paragraph with a right tab at the edge of the column', /<w:tab w:val="right" [^>]*\/>(?:(?!<\/w:p>).)*x = y \+ z(?:(?!<\/w:p>).)*\(3\)/s.test(d.xml) || /x = y \+ z(?:(?!<\/w:p>).)*<w:tab\/>(?:(?!<\/w:p>).)*\(3\)/s.test(d.xml));
  fs.rmSync(docx);
  [docx] = await convert.convertFile(draw('tablecol', 'tablecol'), 'docx');
  d = await read(docx);
  expect('a table inside the left column stays in the columns, as a real Word table', (d.xml.match(/<w:cols w:num="2"/g) || []).length === 1 && (d.xml.match(/<w:tbl>/g) || []).length === 1 && d.xml.indexOf('<w:tbl>') < d.xml.indexOf('<w:cols '));
  const [indent, padding] = [/<w:tblInd w:w="(\d+)"/, /<w:tblCellMar>.*?<w:left w:w="(\d+)"/s].map((re) => Number((re.exec(d.xml) || [])[1]));
  expect('its indent counts its padding, for Word measures it to the text of a table that is not in a cell', padding > 0 && indent >= padding, `indent ${indent}, padding ${padding}`);
  fs.rmSync(docx);

  console.log('a drop capital');
  [docx] = await convert.convertFile(draw('dropcap', 'dropcap'), 'docx');
  d = await read(docx);
  const cap = /<w:p><w:pPr><w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"\/>(?:(?!<\/w:p>).)*<w:t[^>]*>T<\/w:t><\/w:r><\/w:p><w:p>(?:(?!<\/w:p>).)*?<w:t[^>]*>he best views/s;
  expect('the large letter is a Word drop capital over three lines, followed by the paragraph that starts after it', cap.test(d.xml), d.text.slice(0, 120));
  expect('the paragraph has no indent for the lines beside the capital', !/<w:ind [^>]*w:firstLine=/.test(d.xml.slice(d.xml.indexOf('he best views') - 600, d.xml.indexOf('he best views'))));
  fs.rmSync(docx);

  console.log('a picture that gridlines cross');
  [docx] = await convert.convertFile(draw('chart', 'chart'), 'docx');
  d = await read(docx);
  expect('the picture is placed on the page, so the labels do not stack under its height', /<wp:anchor /.test(d.xml) && !/<wp:inline /.test(d.xml), (d.xml.match(/<wp:(anchor|inline)/) || [''])[0]);
  expect('the labels are still text', !missingFrom(d.text, ['96', '48', 'Revenue by quarter']).length, d.text);
  fs.rmSync(docx);

  console.log('a photo with text wrapped round it');
  [docx] = await convert.convertFile(draw('beside', 'beside'), 'docx');
  d = await read(docx);
  expect('the photo is placed on the page and the text stays at its own height', /<wp:anchor /.test(d.xml) && !/<wp:inline /.test(d.xml), (d.xml.match(/<wp:(anchor|inline)/) || [''])[0]);
  expect('all the text is there', !missingFrom(d.text, ['Text wrapped round the photo, line 6', 'Text below the photo runs the full width of the column, line 3']).length, d.text);
  fs.rmSync(docx);

  console.log('a panel more than half a page high');
  [docx] = await convert.convertFile(draw('tall', 'tall'), 'docx');
  d = await read(docx);
  expect('its row may split across sheets, so Word does not clip it', !/<w:cantSplit\/>/.test(d.xml) && /<w:tbl>/.test(d.xml));
  expect('the text inside is there', !missingFrom(d.text, ['Text inside the panel, line 1', 'Text inside the panel, line 3']).length);
  fs.rmSync(docx);

  console.log('a font that Windows does not have');
  [docx] = await convert.convertFile(draw('unknownfont', 'unknownfont'), 'docx');
  d = await read(docx);
  const normal = ((await d.zip.file('word/styles.xml').async('string')).match(/<w:style [^>]*w:styleId="Normal".*?<\/w:style>/s) || [''])[0];
  expect('the text is set in an installed family chosen for it, not left to Word', /w:rFonts w:ascii="(Calibri|Arial|Segoe UI)"/.test(normal) && !/PomeloNoSuchSans/.test(d.xml + normal), normal);
  fs.rmSync(docx);

  console.log('a centred title on two lines');
  [docx] = await convert.convertFile(draw('centred', 'centred'), 'docx');
  d = await read(docx);
  const title = (d.xml.match(/<w:p>(?:(?!<\/w:p>).)*A centred title(?:(?!<\/w:p>).)*<\/w:p>/s) || [''])[0];
  expect('it is one centred paragraph with no hanging or first-line indent, so Word cannot push it off the left margin', /<w:jc w:val="center"\/>/.test(title) && title.includes('a second line') && !/w:hanging|w:firstLine/.test(title), title.slice(0, 300));
  fs.rmSync(docx);

  console.log('lines that start with a word beginning in o');
  [docx] = await convert.convertFile(draw('words', 'words'), 'docx');
  d = await read(docx);
  expect('"of", "on", "or" and "one" at the start of a line are kept as words', !missingFrom(d.text, ['of the parts', 'on the next line', 'or one more']).length, d.text);
  expect('only the letter o on its own and the bullet glyph make list items', (d.xml.match(/<w:numPr>/g) || []).length === 2, (d.xml.match(/<w:numPr>/g) || []).length + ' list items');
  fs.rmSync(docx);

  console.log('a poster: text set freely on a coloured page');
  [docx] = await convert.convertFile(draw('poster', 'poster'), 'docx');
  d = await read(docx);
  const POSTER = ['SUMMER SALE', 'Everything half price this week,', 'shelves are full.', 'Open daily 9 to 5', 'www.example.com'];
  const boxes = d.xml.match(/<wp:anchor [^>]*>(?:(?!<\/wp:anchor>).)*?<wps:txbx>.*?<\/wp:anchor>/gs) || [];
  expect('the text is real text, in text boxes', boxes.length === 4 && !missingFrom(d.text, POSTER).length && !/<w:t[ >]/.test(d.xml.replace(/<w:txbxContent>.*?<\/w:txbxContent>/gs, '')), missingFrom(d.text, POSTER).join(' | '));
  const heading = boxes.find((b) => b.includes('SUMMER SALE')) || '';
  const at = (re) => Number((heading.match(re) || [])[1]) / 12700;
  expect('the title box sits where the title is on the sheet', Math.abs(at(/<wp:positionH [^>]*><wp:posOffset>(\d+)</) - 60) < 4 && Math.abs(at(/<wp:positionV [^>]*><wp:posOffset>(\d+)</) - 115) < 12, heading.slice(0, 400));
  expect('the page without its text is one picture behind the text, the size of the sheet', (d.xml.match(/behindDoc="1"/g) || []).length === 1 && /<wp:extent cx="7556500" cy="10693400"\/>/.test(d.xml));
  expect('the page is one sheet: it cannot flow onto another', (d.xml.match(/<w:sectPr/g) || []).length === 1);
  fs.rmSync(docx);

  console.log('line spacing of running text');
  const tightPara = (x) => (x.match(/<w:p>(?:(?!<\/w:p>).)*Tightly(?:(?!<\/w:p>).)*<\/w:p>/s) || [''])[0];
  [docx] = await convert.convertFile(draw('tight', 'tight'), 'docx');
  d = await read(docx);
  const multiple = Number((/w:line="(\d+)" w:lineRule="auto"/.exec(tightPara(d.xml)) || [])[1]);
  expect('tight lines on a document page are a multiple of the font\'s own line height, below one and above a half, so they follow the font size', !/<wps:txbx>/.test(d.xml) && multiple > 150 && multiple < 240, String(multiple));
  fs.rmSync(docx);
  [docx] = await convert.convertFile(draw('tight-design', 'tight', 'design'), 'docx');
  d = await read(docx);
  expect('the same lines in a text box on a designed page keep an exact height', /<wps:txbx>/.test(d.xml) && /w:lineRule="exact"/.test(tightPara(d.xml)), tightPara(d.xml).slice(0, 300));
  fs.rmSync(docx);
  [docx] = await convert.convertFile(draw('tight-cjk', 'tight', 'cjk'), 'docx');
  d = await read(docx);
  expect('Chinese lines keep an exact height, since Word sets them in a font whose line height is not known and a multiple of it would move the page down',
    d.text.includes('\u884c') && /w:lineRule="exact"/.test(d.xml) && !/w:lineRule="auto"\/>(?:(?!<\/w:p>).)*\u884c/s.test(d.xml), (d.xml.match(/<w:spacing [^>]*>/g) || []).join(' ').slice(0, 300));
  fs.rmSync(docx);

  console.log('a column of figures');
  for (const [name, extra] of [['figures', ''], ['figures-paper', 'paper']]) {
    [docx] = await convert.convertFile(draw(name, 'figures', extra), 'docx');
    d = await read(docx);
    expect(`${name}: figures of the same width are not justified text, so Word cannot break one across two lines`, !/<w:jc w:val="both"\/>/.test(d.xml) && !missingFrom(d.text, ['1,198,420', '431,066.5']).length, d.xml.match(/<w:jc [^>]*>/g)?.join(' '));
    fs.rmSync(docx);
  }

  console.log('a designed page whose text the PDF wrote column by column');
  [docx] = await convert.convertFile(draw('writtenorder', 'writtenorder'), 'docx');
  d = await read(docx);
  const placed = ['Left paragraph 1', 'Left paragraph 2', 'Left paragraph 3', 'Right paragraph 1', 'Right paragraph 2', 'Right paragraph 3'].map((t) => d.xml.indexOf(t));
  expect('the text boxes are in the order the PDF wrote them, not row by row', placed.every((p, i) => p >= 0 && (!i || placed[i - 1] < p)), placed.join(' '));
  fs.rmSync(docx);

  console.log('label and value rows, and columns, on a flowing page');
  [docx] = await convert.convertFile(draw('across', 'across'), 'docx');
  d = await read(docx);
  const rowOrder = ['Label 1', 'Value 1', 'Label 2', 'Value 2', 'Label 4', 'Value 4'].map((t) => d.text.indexOf(t));
  expect('rows the PDF wrote across read label, value, label, value', rowOrder.every((p, i) => p >= 0 && (!i || rowOrder[i - 1] < p)), d.text.slice(0, 300));
  const acrossCells = [...d.xml.matchAll(/<w:tc>.*?<\/w:tc>/gs)].map((m) => m[0].replace(/<[^>]+>/g, ''));
  expect('three columns the PDF wrote down each column are the three cells of one row', acrossCells.length === 3 && acrossCells[0].includes('Left column line 3') && acrossCells[1].includes('Middle column line 1') && !acrossCells[0].includes('Middle'), acrossCells.join(' | '));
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

  console.log('tables on a designed page');
  [docx] = await convert.convertFile(draw('designtable', 'designtable'), 'docx');
  d = await read(docx);
  const tbls = d.xml.match(/<w:tbl>.*?<\/w:tbl>/gs) || [];
  const ruledTable = tbls.find((t) => t.includes('cell 22')) || '';
  const bareTable = tbls.find((t) => t.includes('TCP window scan')) || '';
  const inBoxes = [...d.xml.matchAll(/<w:txbxContent>(.*?)<\/w:txbxContent>/gs)].map((m) => m[1]).join('');
  expect('a ruled table and a table drawn with no rules are two Word tables placed on the sheet, one above the other',
    tbls.length === 2 && tbls.every((t) => /<w:tblpPr [^>]*w:vertAnchor="page"[^>]*w:tblpY="\d+"/.test(t) && /<w:tblOverlap w:val="overlap"\/>/.test(t)), `${tbls.length} tables`);
  expect('they have no side padding, which Word and LibreOffice would add to their position differently', tbls.every((t) => /<w:tblCellMar>(?:(?!<\/w:tblCellMar>).)*<w:left w:w="0"/s.test(t)), tbls.map((t) => (t.match(/<w:tblCellMar>.*?<\/w:tblCellMar>/s) || [''])[0]).join(' '));
  const tableStyle = async (zip, tbl) => {
    const id = (tbl.match(/<w:tblStyle w:val="(\w+)"/) || [])[1];
    return ((await zip.file('word/styles.xml').async('string')).match(new RegExp(`<w:style [^>]*w:styleId="${id}".*?</w:style>`, 's')) || [''])[0];
  };
  const ruledStyle = await tableStyle(d.zip, ruledTable);
  expect('the ruled table has its nine cells, and its rules and shaded header come from its table style; none of its text is in a text box',
    (ruledTable.match(/<w:tc>/g) || []).length === 9 && /<w:tblStylePr w:type="firstRow">.*w:fill="1A4D80"/is.test(ruledStyle) && /<w:left w:val="single"/.test(ruledStyle) && !/cell \d\d|Price/.test(inBoxes), ruledStyle.slice(0, 300));
  expect('the rows without rules are four rows of two cells with no borders, and are not in text boxes',
    (bareTable.match(/<w:tr>/g) || []).length === 4 && (bareTable.match(/<w:tc>/g) || []).length === 8 && !/w:val="single"/.test(bareTable) && !/TCP|-sS/.test(inBoxes), bareTable.slice(0, 300));
  expect('the heading is still a text box and no row is an exact height', /PRICE LIST/.test(inBoxes) && !/<w:trHeight [^>]*w:hRule="exact"/.test(d.xml));
  fs.rmSync(docx);

  console.log('a table drawn as Word draws one');
  [docx] = await convert.convertFile(draw('wordtable', 'wordtable'), 'docx');
  d = await read(docx);
  const wordTable = (d.xml.match(/<w:tbl>.*?<\/w:tbl>/s) || [''])[0];
  const wordStyle = await tableStyle(d.zip, wordTable);
  const left = Number((wordTable.match(/<w:tblCellMar>.*?<w:left w:w="(\d+)"/s) || [])[1]) / 20;
  expect('three columns, not one for each side of a rule, and no merged cell', (wordTable.match(/<w:gridCol /g) || []).length === 3 && !/gridSpan/.test(wordTable) && (wordTable.match(/<w:tr>/g) || []).length === 5, wordTable.slice(0, 400));
  expect('the table has a style of its own that holds the rule, the navy header and the grey stripe, and the first row repeats',
    /<w:tblBorders>.*w:color="C9D4E0"/s.test(wordStyle) && /<w:tblStylePr w:type="firstRow">.*w:fill="12294A"/s.test(wordStyle) && /<w:tblStylePr w:type="band1Horz">.*w:fill="EDF2F7"/s.test(wordStyle)
      && /<w:tblLook [^>]*w:firstRow="1"[^>]*w:noHBand="0"/.test(wordTable) && /<w:tr><w:trPr>(?:(?!<\/w:trPr>).)*<w:tblHeader\/>/s.test(wordTable), wordStyle.slice(0, 500));
  expect('the cells state no fill and no border, and the padding is the gap between a rule and its text', !/<w:shd |<w:tcBorders/.test(wordTable) && Math.abs(left - 5.5) < 0.6, `padding ${left} pt`);
  fs.rmSync(docx);

  console.log('a header and stripes drawn as one rectangle for a whole row');
  for (const [name, mode, navy, band] of [['bandrow', 'row', '12294A', 'EDF2F7'], ['bandwide', 'wide', '731A33', 'F5E6B3'], ['bandcell', 'cell', '12294A', 'EDF2F7']]) {
    [docx] = await convert.convertFile(draw(name, 'bandtable', mode), 'docx');
    d = await read(docx);
    const bandTable = (d.xml.match(/<w:tbl[ >].*?<\/w:tbl>/s) || [''])[0];
    const bandStyle = await tableStyle(d.zip, bandTable);
    expect(`${name}: the white header text has its navy header and the stripes are in the table style, and no picture is left behind`,
      new RegExp(`<w:tblStylePr w:type="firstRow">.*w:fill="${navy}"`, 's').test(bandStyle) && new RegExp(`<w:tblStylePr w:type="band1Horz">.*w:fill="${band}"`, 's').test(bandStyle) && !/<w:drawing>/.test(d.xml), bandStyle.slice(0, 400));
    fs.rmSync(docx);
  }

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

  console.log('see-through text and colour');
  for (const [name, extra, alpha, fill] of [['faint', '', 70000, '8080FF'], ['faint-other', 'other', 40000, 'ADC2D6']]) {
    [docx] = await convert.convertFile(draw(name, 'faint', extra), 'docx');
    d = await read(docx);
    const stamp = (d.xml.match(/<w:r><w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr><w:t[^>]*>STAMP<\/w:t>/s) || [''])[0];
    const val = Number((/<w14:alpha w14:val="(\d+)"\/>/.exec(stamp) || [])[1]);
    expect(`${name}: the see-through word keeps its transparency and the text under it is still there`, Math.abs(val - alpha) < 600 && /<w:color w:val="[0-9A-F]{6}"\/>/.test(stamp) && !missingFrom(d.text, ['Black text that a pale word crosses', 'STAMP']).length, `${val} in ${stamp.slice(0, 200)}`);
    expect(`${name}: the see-through box is shaded with the colour it makes on the paper`, d.xml.includes(`w:fill="${fill}"`) && !missingFrom(d.text, ['Text in the tinted box']).length, (d.xml.match(/w:fill="[0-9A-F]{6}"/g) || []).join(' '));
    fs.rmSync(docx);
  }

  console.log('a see-through box too faint for shading');
  for (const [name, extra] of [['veil', ''], ['veil-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'veil', extra), 'docx');
    d = await read(docx);
    let tinted = 0;
    for (const media of Object.keys(d.zip.files).filter((f) => /^word\/media\//.test(f))) {
      const { data } = await require('sharp')(await d.zip.file(media).async('nodebuffer')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i += 3) if (Math.min(data[i], data[i + 1], data[i + 2]) > 150 && Math.min(data[i], data[i + 1], data[i + 2]) < 235) tinted++;
    }
    expect(`${name}: the colour stays in a picture, and the lines under it are ordinary text and not a table`,
      !/<w:tbl[ >]/.test(d.xml) && tinted > 500 && !missingFrom(d.text, ['Running paragraph number 4', 'Running paragraph number 6']).length, `${(d.xml.match(/<w:tbl[ >]/g) || []).length} tables, ${tinted} tinted pixels`);
    fs.rmSync(docx);
  }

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

  console.log('dot leaders');
  for (const [name, kind, extra, tails] of [['leaders', 'leaders', '', ['3', '14', '127']], ['leaders-other', 'leaders', 'other', ['3', '14', '127']]]) {
    [docx] = await convert.convertFile(draw(name, kind, extra), 'docx');
    d = await read(docx);
    const stops = d.xml.match(/<w:tab w:val="right" w:leader="dot" w:pos="\d+"\/>/g) || [];
    expect(`${name}: each contents line is a title, a tab with a dot leader and its page number, and no run of dots is written`,
      stops.length === 3 && (d.xml.match(/<w:tab\/>/g) || []).length === 3 && !/[.·]{3,}/.test(d.text) && !missingFrom(d.text, ['Introduction', 'Methods and materials', 'Results', ...tails]).length, `${stops.length} stops, ${d.text.slice(0, 160)}`);
    fs.rmSync(docx);
  }
  for (const [name, extra, leader] of [['stroke', '', 'dot'], ['stroke-dashed', 'other', 'hyphen']]) {
    [docx] = await convert.convertFile(draw(name, 'stroke', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a ${leader === 'dot' ? 'dotted' : 'dashed'} stroke between a name and its price is the leader of the tab between them, and is not also drawn as a line`,
      new RegExp(`<w:tab w:val="(right|left)" w:leader="${leader}" w:pos="\\d+"/>`).test(d.xml) && !/prst="line"/.test(d.xml) && !missingFrom(d.text, ['Tomato soup', '4.50', 'Lemon tart', '5.25']).length, (d.xml.match(/<w:tabs>.*?<\/w:tabs>/) || [''])[0]);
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

  console.log('letter spacing');
  const spacingOf = (xml, word) => Number((new RegExp(`<w:rPr>(?:(?!</w:rPr>).)*?<w:spacing w:val="(-?\\d+)"/>(?:(?!</w:rPr>).)*</w:rPr><w:t[^>]*>${word}</w:t>`, 's').exec(xml) || [])[1] || 0);
  for (const [name, extra, twips] of [['spaced', '', 20], ['spaced-other', 'other', 12]]) {
    [docx] = await convert.convertFile(draw(name, 'spaced', extra), 'docx');
    d = await read(docx);
    expect(`${name}: letters set apart are written with that spacing`, Math.abs(spacingOf(d.xml, 'TRACKED') - twips) <= 3 && !missingFrom(d.text, ['TRACKED']).length, String(spacingOf(d.xml, 'TRACKED')));
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['marker', ''], ['marker-number', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'marker', extra), 'docx');
    d = await read(docx);
    const spaced = ['Gym', 'Pool', 'Spa'].filter((w) => spacingOf(d.xml, w) > 0);
    expect(`${name}: a short word after a list marker has no letter spacing, whatever the marker took of its box`, !spaced.length && !missingFrom(d.text, ['Gym', 'Pool', 'Spa']).length, spaced.join(' '));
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

  console.log('very small text on a coloured bar');
  for (const [name, extra] of [['microtext', ''], ['microtext-small', 'small']]) {
    [docx] = await convert.convertFile(draw(name, 'microtext', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the label is in the document each time it is drawn`, (d.text.match(/Gate in: seal and/g) || []).length === 3 && (d.text.match(/damage check/g) || []).length === 3, d.text.slice(0, 200));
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

  console.log('page class and tables');
  for (const [name, extra] of [['sheetgrid', ''], ['sheetgrid-rects', 'rects']]) {
    [docx] = await convert.convertFile(draw(name, 'sheetgrid', extra), 'docx');
    d = await read(docx);
    const rows = (d.xml.match(/<w:tr[ >]/g) || []).length;
    expect(`${name}: a ruled grid whose header band runs past it is a Word table of its rows, not a text box for each cell`, rows >= 30 && !/<wps:txbx>/.test(d.xml) && !missingFrom(d.text, ['CC-4129', 'Variance']).length, `${rows} rows`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['shadedrows', ''], ['shadedrows-wide', 'wide']]) {
    [docx] = await convert.convertFile(draw(name, 'shadedrows', extra), 'docx');
    d = await read(docx);
    const cells = (d.xml.match(/<w:tc>.*?<\/w:tc>/gs) || []).map((c) => c.replace(/<[^>]+>/g, ''));
    const joined = cells.filter((c) => /CC-41\d\d/.test(c) && /[A-Za-z]{4}/.test(c.replace(/CC-41\d\d/g, '')));
    const inline = (d.xml.match(/<w:tc>(?:(?!<\/w:tc>).)*<wp:inline/gs) || []).length;
    expect(`${name}: a text that runs on from one cell into the next, and a shaded row that runs across columns, give a cell for each column, and neither a bar on the row of a figure nor a rule drawn twice adds a line to it`, cells.length >= 16 * 4 && !joined.length && !inline && !/<w:pBdr>/.test(d.xml) && !missingFrom(d.text, ['CC-4115', 'East Coast']).length, `${cells.length} cells, joined: ${joined.slice(0, 2).join(' | ')}`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['chevrons', ''], ['chevrons-small', 'small']]) {
    [docx] = await convert.convertFile(draw(name, 'chevrons', extra), 'docx');
    d = await read(docx);
    expect(`${name}: filled shapes that are not rectangles stay in the file as a picture, with their white labels as text`, /<a:blip /.test(d.xml) && !missingFrom(d.text, ['Gate in', 'Vessel out', 'Yard stack', 'Quay: crane']).length);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['panel', ''], ['panel-a4', 'a4']]) {
    [docx] = await convert.convertFile(draw(name, 'panel', extra), 'docx');
    d = await read(docx);
    expect(`${name}: figures in a small outlined panel do not make a page of running text a designed page`, !/<wps:txbx>/.test(d.xml) && !missingFrom(d.text, ['number 0 ', 'number 33']).length, 'text boxes');
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['bars', ''], ['bars-lines', 'lines']]) {
    [docx] = await convert.convertFile(draw(name, 'bars', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the bars of a chart are not one shaded box`, !/w:fill="(E58033|33994D)"/i.test(d.xml) && /<a:blip /.test(d.xml) && !missingFrom(d.text, ['45800', 'below the chart']).length);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['clipped', ''], ['clipped-other', 'other'], ['clipped-edge', 'edge']]) {
    [docx] = await convert.convertFile(draw(name, 'clipped', extra), 'docx');
    d = await read(docx);
    const run = (word) => (new RegExp(`<w:r>(?:(?!</w:r>).)*${word}(?:(?!</w:r>).)*</w:r>`, 's').exec(d.xml) || [''])[0];
    const cut = extra !== 'edge';
    expect(`${name}: ${cut ? 'the part of a title that a clip path cuts off is hidden text, and all of it is still in the file' : 'letters cut by the edge of the sheet are not hidden'}`, cut === /<w:vanish\/>/.test(run('Berhad')) &&!/<w:vanish\/>/.test(run('Harbourline')) && !missingFrom(d.text, ['Harbourline Logistics Berhad: cost centre ledger']).length, run('Berhad').slice(0, 200));
    fs.rmSync(docx);
  }

  console.log('a rule below all the text');
  for (const [name, extra] of [['footrule', ''], ['footrule-bar', 'bar']]) {
    [docx] = await convert.convertFile(draw(name, 'footrule', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a rule below everything is a line on the sheet and not a paragraph with a long space before it`, /prst="line"/.test(d.xml) && !/<w:pBdr><w:bottom/.test(d.xml) && !missingFrom(d.text, ['number 0', 'number 7']).length, (d.xml.match(/<w:pBdr>.*?<\/w:pBdr>/) || [''])[0]);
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

  console.log('statements, ruled paper and equations are ordinary text');
  for (const [name, extra] of [['stripedrows', ''], ['stripedrows-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'stripedrows', extra), 'docx');
    d = await read(docx);
    expect(`${name}: shaded rows without lines are one Word table of ordinary text, not text boxes`, !/<wps:txbx>/.test(d.xml) && (d.xml.match(/<w:tbl[ >]/g) || []).length >= 1 && !missingFrom(d.text, ['Item 0', 'Total 203']).length, `${(d.xml.match(/<wps:txbx>/g) || []).length} text boxes, ${(d.xml.match(/<w:tbl[ >]/g) || []).length} tables`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['ruledpaper', ''], ['ruledpaper-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'ruledpaper', extra), 'docx');
    d = await read(docx);
    expect(`${name}: running text on ruled paper is ordinary text, not text boxes`, !/<wps:txbx>/.test(d.xml) && !missingFrom(d.text, ['Line 1 of', 'Line 28 of']).length, `${(d.xml.match(/<wps:txbx>/g) || []).length} text boxes`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['mathpage', ''], ['mathpage-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'mathpage', extra), 'docx');
    d = await read(docx);
    expect(`${name}: paragraphs with rows of short equation pieces are ordinary text, not text boxes`, !/<wps:txbx>/.test(d.xml) && !missingFrom(d.text, ['Paragraph 1 line 1', 'Paragraph 3 line 5', 'E17']).length, `${(d.xml.match(/<wps:txbx>/g) || []).length} text boxes`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['examgrid', ''], ['examgrid-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'examgrid', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the labels of a ruled box that holds a sentence are text, not part of a picture`, !missingFrom(d.text, ['Instructions', 'Use black ink or black ball-point pen', 'Question', 'Mark']).length, d.text.slice(0, 300));
    fs.rmSync(docx);
  }
  for (const [name, extra, words] of [['chartlabels', '', ['Mar', 'Jun']], ['chartlabels-other', 'other', ['Q3', 'Q6']]]) {
    [docx] = await convert.convertFile(draw(name, 'chartlabels', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the labels of a chart are text placed on the drawing, not pixels in it`, !missingFrom(d.text, words).length, d.text.slice(-200));
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['wordmark', ''], ['wordmark-tall', 'tall']]) {
    [docx] = await convert.convertFile(draw(name, 'wordmark', extra), 'docx');
    d = await read(docx);
    expect(`${name}: a logo with its name beside it is placed on the sheet, so the name does not drop below it`, /<wp:anchor /.test(d.xml) && !/<wp:inline/.test(d.xml) && !missingFrom(d.text, ['Verdant and Co']).length, `${(d.xml.match(/<wp:inline/g) || []).length} inline pictures`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['fragments', ''], ['fragments-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'fragments', extra), 'docx');
    d = await read(docx);
    expect(`${name}: pieces of mathematics that are no word stay text boxes at their places`, /<wps:txbx>/.test(d.xml), `${(d.xml.match(/<wps:txbx>/g) || []).length} text boxes`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['beyond', ''], ['beyond-low', 'low']]) {
    [docx] = await convert.convertFile(draw(name, 'beyond', extra), 'docx');
    d = await read(docx);
    const box = /<wp:positionH relativeFrom="page"><wp:posOffset>(\d+)<(?:(?!<\/w:txbxContent>).)*Label on picture/s.exec(d.xml);
    const frame = /<w:framePr([^>]*)\/>(?:(?!<\/w:p>).)*Label on picture/s.exec(d.xml);
    expect(`${name}: a label outside the text column keeps its place, as a text box beside text and else as a frame with a width, which Word would otherwise cut at the margin`, extra ? /w:w="\d+"/.test(frame?.[1]) : box?.[1] > 0 && !frame, frame?.[1]);
    fs.rmSync(docx);
  }

  console.log('a statement with shaded rows and rules, and an index of names and numbers');
  for (const [name, extra, last] of [['statement', '', 29], ['statement-other', 'other', 21]]) {
    [docx] = await convert.convertFile(draw(name, 'statement', extra), 'docx');
    d = await read(docx);
    const tables = (d.xml.match(/<w:tbl[ >]/g) || []).length;
    const columns = (d.xml.match(/<w:gridCol /g) || []).length;
    expect(`${name}: the rows are one Word table of four columns, with no nested table and no text box`, tables === 1 && columns === 4 && !/<wps:txbx>/.test(d.xml) && !missingFrom(d.text, ['SHOP NUMBER 0', `SHOP NUMBER ${last}`, 'Amount']).length, `${tables} tables, ${columns} columns`);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['indexcols', ''], ['indexcols-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'indexcols', extra), 'docx');
    d = await read(docx);
    const entry = (new RegExp('<w:p>(?:(?!</w:p>).)*Entry 24 of column 2(?:(?!</w:p>).)*</w:p>', 's').exec(d.xml) || [''])[0];
    expect(`${name}: a name and its number are one line with a tab to the number's edge, not two lines`, !/<w:br\/>/.test(d.xml) && /<w:tab w:val="right" w:leader="none"/.test(entry) && /<w:t[^>]*>\d+<\/w:t>/.test(entry) && !missingFrom(d.text, ['Entry 1 of column 1', extra ? 'Entry 24 of column 2' : 'Entry 24 of column 3']).length, entry.slice(0, 300));
    fs.rmSync(docx);
  }

  console.log('mathematics: the letters of a TeX paper and the characters of its symbol fonts');
  const runOf = (xml, text) => (xml.match(/<w:r>.*?<\/w:r>/gs) || []).find((r) => r.replace(/<[^>]+>/g, '').replace(/\s/g, '').includes(squash(text))) || '';
  for (const [name, extra, letters, symbols] of [['mathfonts', '', 'CMMI10', 'XYZABC+CMSY10'], ['mathfonts-other', 'other', 'LMMathItalic10', 'QWERTY+MSAM10']]) {
    [docx] = await convert.convertFile(draw(name, 'mathfonts', extra), 'docx');
    d = await read(docx);
    const italic = runOf(d.xml, 'x+y=z');
    const symbol = runOf(d.xml, '(a=b)');
    expect(`${name}: plain letters in ${letters} are italic text in a text family, since Cambria Math would set them upright`, /<w:i\/>/.test(italic) && !/Cambria Math/.test(italic) && /w:rFonts w:ascii="[^"]+"/.test(italic), italic);
    expect(`${name}: a span in ${symbols} is written in Cambria Math, and running text beside it is not`, /w:rFonts w:ascii="Cambria Math"/.test(symbol) && !/Cambria Math/.test(runOf(d.xml, 'before the equation')), symbol);
    fs.rmSync(docx);
  }
  for (const [name, extra] of [['mathletters', ''], ['mathletters-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'mathletters', extra), 'docx');
    d = await read(docx);
    const letters = runOf(d.xml, extra ? '\u{1D6FC}' : '\u{1D44E}');
    expect(`${name}: mathematical letters (U+1D400 to U+1D7FF) are written in Cambria Math`, /w:rFonts w:ascii="Cambria Math"/.test(letters) && letters.includes(extra ? '\u{1D6FD}' : '\u{1D44F}'), letters);
    fs.rmSync(docx);
  }

  console.log('right-to-left text');
  for (const [name, extra] of [['rtl', ''], ['rtl-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'rtl', extra), 'docx');
    d = await read(docx);
    const paras = d.xml.match(/<w:p[ >].*?<\/w:p>/gs) || [];
    const arabic = paras.find((p) => p.includes('مرحبا')) || '';
    const hebrew = paras.find((p) => p.includes('שלום')) || '';
    const inOrder = (p, words) => { const at = words.map((w) => squash(p.replace(/<[^>]+>/g, '')).indexOf(squash(w))); return at.every((i, k) => i >= 0 && (!k || i > at[k - 1])); };
    expect(`${name}: each paragraph is one right-to-left paragraph, aligned to its start, not a paragraph for each line`, /<w:bidi\/>/.test(arabic) && /<w:bidi\/>/.test(hebrew) && !/<w:jc w:val="right"/.test(arabic + hebrew) && paras.filter((p) => /<w:bidi\/>/.test(p)).length === 2, `${paras.length} paragraphs`);
    expect(`${name}: the words are in reading order, the letters are the base letters (Word shapes them), the runs are marked right to left`, inOrder(arabic, ['مرحبا', 'بالعالم', 'سطر', 'للاختبار']) && !/[\ufb50-\ufdff\ufe70-\ufeff]/.test(arabic) && /<w:rtl\/>/.test(arabic), arabic.replace(/<[^>]+>/g, '').slice(0, 120));
    expect(`${name}: so are the words of the Hebrew paragraph${extra ? ', with a Latin word and a number inside the line and a Hebrew word after them' : ''}`, inOrder(hebrew, extra ? ['שלום', 'לבדיקה', 'PDF', '123', 'בסוף'] : ['שלום', 'פסקה', 'לבדיקה']), hebrew.replace(/<[^>]+>/g, '').slice(0, 120));
    fs.rmSync(docx);
  }

  for (const [name, extra] of [['rtlorder', ''], ['rtlorder-word', 'word']]) {
    [docx] = await convert.convertFile(draw(name, 'rtlorder', extra), 'docx');
    d = await read(docx);
    // a run laid out from right to left in <>
    const lines = (d.xml.match(/<w:p[ >].*?<\/w:p>/gs) || []).map((p) => (p.match(/<w:r>.*?<\/w:r>/gs) || [])
      .map((r) => { const t = r.replace(/<[^>]+>/g, ''); return t && r.includes('<w:rtl/>') ? `<${t}>` : t; }).join('').replaceAll('><', '').replace(/\u00a0/g, ' ')).filter(Boolean);
    expect(`${name}: letters, names, brackets and numbers come in the order they are read, and Latin words, a time and a date stay out of the right-to-left runs`,
      lines.slice(0, 3).join('|') === '<السلام (>Ramses<) >08:15< سَعر>|<הרכבת (קו 4) של >10/12< סוף>|The sign reads <שלום עולם> and ends in English words', lines.join('|'));
    expect(`${name}: a word beside its translation at the left edge is read from the left`, lines.at(-1) === '<العربية> (Arab)', lines.at(-1));
    const item = (d.xml.match(/<w:p[ >].*?<\/w:p>/gs) || []).find((p) => p.includes('البند')) || '';
    expect(`${name}: a list item starts with its number, a percentage has its sign after it, and the second line starts under the text`,
      /^<1\. البند 45% من/.test(lines[3] || '') && /w:hanging="\d{3}"/.test(item), `${lines[3]} ${item.slice(0, 400)}`);
    fs.rmSync(docx);
  }
  const cut = execFileSync(engines.pdf, ['-W', 'ignore', '-c', [
    'import sys; sys.path.insert(0, sys.argv[1])', 'from pdf_flow.bidi import left_to_right, reading_order',
    'letter = lambda c, x: dict(c=c, origin=(x, 10), bbox=(x, 0, x + 5, 12))',
    'line = dict(dir=(1, 0), bbox=(20, 0, 105, 12), spans=[dict(size=10, chars=[letter("\\u05d1", 25), letter("\\u05d0", 20), letter("b", 33), letter("a", 100)])])',
    'print([ascii("".join(s["text"] for s in l["spans"])) for l in left_to_right(line, {})])',
    'print(*(ascii("".join(s["text"] for s in reading_order([dict(text=t)], True))) for t in ("PDF 12 \\u05d0", "PDF \\u0661\\u0662 \\u05d0")))',
  ].join('\n'), path.dirname(scriptPath('pdf_to_docx.py'))], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/);
  expect('two texts of one line with a hole between them, where a table has another cell, are two lines, and a gap as wide as a blank is a blank', cut[0] === `["'\\\\u05d0\\\\u05d1 b'", "'a'"]`, cut[0]);
  expect('a number belongs to the Latin word before it, and one in Arabic digits stands by itself', cut[1] === "'\\u05d0 PDF 12' '\\u05d0 \\u0661\\u0662 PDF'", cut[1]);

  [docx] = await convert.convertFile(draw('rtlshort', 'rtlshort'), 'docx');
  d = await read(docx);
  const short = (d.xml.match(/<w:p[ >].*?<\/w:p>/gs) || []).find((p) => p.includes('<w:bidi/>')) || '';
  const farSide = Number((/<w:ind [^>]*w:right="(\d+)"/.exec(short) || [])[1] || 0);
  expect('a short right-to-left line near the right edge is held there, with the rest of the width free, so Word cannot break it inside a word', short.includes('<w:bidi/>') && farSide < 400, (short.match(/<w:pPr>.*?<\/w:pPr>/s) || [''])[0]);
  fs.rmSync(docx);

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

  console.log('amounts that end at one edge on a coloured page');
  [docx] = await convert.convertFile(draw('amounts', 'amounts'), 'docx');
  d = await read(docx);
  fs.rmSync(docx);
  const amounts = (d.xml.match(/<wp:anchor .*?<\/wp:anchor>/gs) || []).find((a) => a.includes('34,742')) || '';
  const [boxLeft, boxWide] = [/<wp:positionH [^>]*><wp:posOffset>(\d+)/, /<wp:extent cx="(\d+)"/].map((p) => Number((p.exec(amounts) || [])[1]) / 12700);
  expect('their text box ends where the PDF has them and is wider than they are, so none wraps in a wider font', /<w:jc w:val="right"\/>/.test(amounts) && Math.abs(boxLeft + boxWide - 503) <= 1 && boxWide >= 1.08 * 43, `${boxLeft} + ${boxWide}`);

  console.log('check boxes drawn as squares');
  for (const [name, extra] of [['drawnboxes', ''], ['drawnboxes-other', 'other']]) {
    [docx] = await convert.convertFile(draw(name, 'drawnboxes', extra), 'docx');
    d = await read(docx);
    const numbering = await d.zip.file('word/numbering.xml').async('string');
    const glyphs = [...numbering.matchAll(/w:lvlText w:val="([^"]*)"/g)].map((m) => m[1]);
    expect(`${name}: each answer starts with an empty-box character from Segoe UI Symbol, not a round bullet`, (d.xml.match(/<w:numPr>/g) || []).length === 3 && glyphs.includes('☐') && !glyphs.includes('o') && /Segoe UI Symbol/.test(numbering) && !missingFrom(d.text, ['Employment', 'Study', 'Family reunion']).length, glyphs.join(' '));
    fs.rmSync(docx);
  }

  console.log('a font whose embedded subset has the metrics of another font');
  for (const [name, extra, line] of [['narrow', '', 'A line of narrow text for the foot of the page.'], ['narrow-other', 'other', 'A fictional form for software testing.']]) {
    [docx] = await convert.convertFile(draw(name, 'narrow', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the line is set at the width the PDF has, with no letter spacing squeezed into it`, !missingFrom(d.text, [line]).length && !/<w:spacing w:val="-\d+"\/>/.test(d.xml), (d.xml.match(/<w:spacing w:val="-?\d+"\/>/g) || []).join(' '));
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

  console.log('the order check leaves a running title out');
  {
    const check = (a, b) => JSON.parse(execFileSync(engines.pdf, ['-I', '-W', 'ignore', path.join(__dirname, '../../fidelity/compare.py'), draw(a[0], 'running', a[1]), draw(b[0], 'running', b[1])], { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 })).check;
    const same = check(['running-src', ''], ['running-top', 'top']);
    expect('a title that the source draws at the foot and the printout at the top is not a difference of order, and recall still counts it', same.order >= 0.99 && same.recall === 1, JSON.stringify(same));
    const swapped = check(['running-top2', 'top'], ['running-src2', '']);
    expect('nor is the other way round', swapped.order >= 0.99 && swapped.recall === 1, JSON.stringify(swapped));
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

  console.log('a scan that carries its own text layer');
  for (const [name, extra] of [['layer', ''], ['layer-under', 'under'], ['layer-skew', 'skew']]) {
    [docx] = await convert.convertFile(draw(name, 'layer', extra), 'docx');
    d = await read(docx);
    const sheetPic = /<wp:anchor [^>]*behindDoc="1"[^>]*>.*?<wp:extent cx="(\d+)" cy="(\d+)"/s.exec(d.xml) || [];
    const media = Object.keys(d.zip.files).find((n) => n.startsWith('word/media/'));
    const { data: grey, info: gi } = await require('sharp')(await d.zip.file(media).async('nodebuffer')).greyscale().raw().toBuffer({ resolveWithObject: true });
    const mean = (x0, y0, x1, y1) => { const k = gi.width / 595; let sum = 0, n = 0; for (let y = Math.floor(y0 * k); y < y1 * k; y++) for (let x = Math.floor(x0 * k); x < x1 * k; x++) { sum += grey[y * gi.width + x]; n++; } return sum / n; };
    expect(`${name}: the layer is the text, as paragraphs, without the OCR component, and the picture stays behind it the size of the sheet`,
      !missingFrom(d.text, ['Quarterly Report of the Harbour', 'The first line of the letter', 'second line follows', 'third line closes']).length && Math.abs(sheetPic[1] / 12700 - 595) < 1 && Math.abs(sheetPic[2] / 12700 - 842) < 1, `${d.text.slice(0, 120)} | ${sheetPic[1]}`);
    expect(`${name}: the lines that are text are painted out of the picture, a title on plain paper included, and a signature stays in it, its word hidden text`,
      mean(55, 200, 330, 262) > 245 && mean(55, 70, 400, 108) > 245 && mean(55, 340, 250, 380) < 235 && !d.xml.replace(/<w:p[ >](?:(?!<\/w:p>).)*<w:vanish\/>(?:(?!<\/w:p>).)*<\/w:p>/gs, '').includes('Okafor') && d.xml.includes('Okafor'), `lines ${mean(55, 200, 330, 262).toFixed(0)}, title ${mean(55, 70, 400, 108).toFixed(0)}, signature ${mean(55, 340, 250, 380).toFixed(0)}`);
    if (name === 'layer-skew') expect('a slanted layer is written level, not as turned boxes', !/<wps:txbx>/.test(d.xml) && !/ rot="/.test(d.xml));
    fs.rmSync(docx);
  }

  console.log('short pieces of text with nothing drawn');
  [docx] = await convert.convertFile(draw('scatter', 'scatter'), 'docx');
  d = await read(docx);
  expect('an ordinary page: the text is paragraphs, not text boxes', !/<wps:wsp/.test(d.xml) && !missingFrom(d.text, ['Item 0', 'Item 19']).length, d.text.slice(0, 200));
  fs.rmSync(docx);

  console.log('a letter-spaced title that reaches the edge of its column');
  [docx] = await convert.convertFile(draw('tracked', 'tracked'), 'docx');
  d = await read(docx);
  const lastLetter = d.xml.match(/<w:r><w:rPr>((?:(?!<\/w:rPr>).)*)<\/w:rPr><w:t[^>]*>E<\/w:t>/s);
  expect('the last letter is its own run without the letter spacing, which Word would add after it and wrap the word', /INVOIC<\/w:t>/.test(d.xml) && lastLetter && !/w:spacing/.test(lastLetter[1]), (d.xml.match(/.{80}INVOIC.{120}/s) || [''])[0]);
  fs.rmSync(docx);

  console.log('two outlined boxes a few points apart');
  [docx] = await convert.convertFile(draw('outlined', 'outlined'), 'docx');
  d = await read(docx);
  expect('each box keeps its four sides', (d.xml.match(/<w:tbl>/g) || []).length === 2 && (d.xml.match(/<w:left w:val="single"/g) || []).length === 2 && (d.xml.match(/<w:right w:val="single"/g) || []).length === 2, (d.xml.match(/<w:tcBorders>.*?<\/w:tcBorders>/s) || [''])[0]);
  expect('"(1)" that opens a paragraph set flush is text, not a list item', !/<w:numPr>/.test(d.xml) && d.text.includes('(1) First line') && d.text.includes('(2) First line'), d.text);
  fs.rmSync(docx);

  console.log('a table drawn as nested rectangles');
  [docx] = await convert.convertFile(draw('nested', 'nested'), 'docx');
  d = await read(docx);
  expect('it is one table', (d.xml.match(/<w:tbl[ >]/g) || []).length === 1, (d.xml.match(/<w:tbl[ >]/g) || []).length + ' tables');
  expect('its figures are text, not a picture; what the table does not paint is behind it, not in a cell', !/<wp:inline/.test(d.xml) && !missingFrom(d.text, ['317', '334', '426', '443', '535', '644', '787', 'Gross profit']).length, d.text);
  fs.rmSync(docx);

  console.log('a photo cropped to a circle');
  [docx] = await convert.convertFile(draw('circle', 'circle'), 'docx');
  d = await read(docx);
  expect('the real photo is kept, cropped and shown as an ellipse', /<a:srcRect /.test(d.xml) && /prst="ellipse"/.test(d.xml), (d.xml.match(/<pic:blipFill>.*?<\/pic:blipFill>/s) || [''])[0]);
  expect('it is there once, 100 x 100 pt', (d.xml.match(/<pic:pic>/g) || []).length === 1 && /<wp:extent cx="1270000" cy="1270000"\/>/.test(d.xml), (d.xml.match(/<wp:extent [^>]*>/g) || []).join(' '));
  fs.rmSync(docx);

  console.log('cards with a faint shadow');
  [docx] = await convert.convertFile(draw('cards', 'cards'), 'docx');
  d = await read(docx);
  expect('a transparent black shadow does not turn a card black', !/w:fill="000000"/.test(d.xml));
  expect('the text of the cards is there', !missingFrom(d.text, ['Card 1', 'Card 3', 'A figure for the card']).length);
  fs.rmSync(docx);

  console.log('a page with hundreds of pictures, then another page with pictures');
  [docx] = await convert.convertFile(draw('manypictures', 'manypictures'), 'docx');
  d = await read(docx);
  const ids = [...d.xml.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
  expect('the pictures are all there', ids.length >= 255, `${ids.length} drawings`);
  expect('every drawing id in the document is different, so Word has nothing to repair', new Set(ids).size === ids.length, `${ids.length - new Set(ids).size} repeated`);
  fs.rmSync(docx);

  console.log('a letter: a pull quote, a closing and signature, and rows that start with a flag');
  [docx] = await convert.convertFile(draw('limits', 'limits'), 'docx');
  d = await read(docx);
  const styled = (text) => ((d.xml.match(new RegExp(`<w:p>(?:(?!</w:p>).)*?${text}(?:(?!</w:p>).)*</w:p>`, 's')) || [''])[0].match(/<w:pStyle w:val="(\w+)"/) || [])[1];
  expect('a real heading is still a heading', styled('Section One') === 'Heading2', styled('Section One'));
  expect('a pull quote in quotation marks is not a heading', styled('Trust is built') === undefined, styled('Trust is built'));
  expect('a signature under a closing is not a heading', styled('A\\. Rahman') === undefined, styled('A\\. Rahman'));
  const flagParas = (d.xml.match(/<w:p>(?:(?!<\/w:p>).)*<\/w:p>/gs) || []).filter((p) => p.includes('-sU') || p.includes('scan type 3'));
  expect('a flag with a trailing space is not a list marker: it is not joined to the text beside it', !/<w:numPr>/.test(d.xml) && flagParas.length > 0 && !flagParas.some((p) => p.includes('-sU') && p.includes('scan type 3')), flagParas.join(' | ').slice(0, 300));
  const lastPara = (d.xml.match(/<w:p(?: [^>]*)?(?:\/>|>(?:(?!<\/w:p>).)*<\/w:p>)(?=<w:sectPr)/s) || ['none'])[0];
  expect('the last paragraph of the document is an ordinary one, so text typed at the end is visible', !/w:line="20"|<w:sz w:val="2"\/>/.test(lastPara), lastPara.slice(0, 300));
  fs.rmSync(docx);

  console.log('a paragraph that wraps by itself and ends in a line break');
  [docx] = await convert.convertFile(draw('abstract', 'abstract'), 'docx');
  d = await read(docx);
  const abstractPara = (d.xml.match(/<w:p>(?:(?!<\/w:p>).)*Keywords:(?:(?!<\/w:p>).)*<\/w:p>/s) || [''])[0];
  expect('it keeps the width of the PDF\'s lines as its right indent, so Word wraps it in the same places', /We measured/.test(abstractPara) && /<w:ind [^>]*w:right="\d+"/.test(abstractPara), abstractPara.slice(0, 300));
  fs.rmSync(docx);

  console.log('the same logo at the top of every page');
  [docx] = await convert.convertFile(draw('logo', 'logo'), 'docx');
  d = await read(docx);
  const headerPart = d.zip.file('word/header1.xml') ? await d.zip.file('word/header1.xml').async('string') : '';
  const headerRels = d.zip.file('word/_rels/header1.xml.rels') ? await d.zip.file('word/_rels/header1.xml.rels').async('string') : '';
  expect('the logo is one picture in the header part, related from it, and not on the pages', (headerPart.match(/<pic:pic>/g) || []).length === 1 && /relationships\/image"/.test(headerRels) && !/<pic:pic>/.test(d.xml), `${(headerPart.match(/<pic:pic>/g) || []).length} in the header`);
  expect('every page has the same header, so the logo is edited once', (d.xml.match(/<w:headerReference /g) || []).length === 1 && !d.zip.file('word/header2.xml') && !missingFrom(d.text, ['Body text of page 1', 'Body text of page 3']).length);
  fs.rmSync(docx);

  console.log('speed: 40 pages of plain text');
  {
    const t0 = Date.now();
    [docx] = await convert.convertFile(draw('long', 'text', '40'), 'docx');
    const seconds = (Date.now() - t0) / 1000;
    d = await read(docx);
    expect('converted in well under a minute (a blank-page check used to cost seconds a page)', seconds < 60, `${seconds.toFixed(1)} s`);
    expect('every page is a page of the Word file', (d.xml.match(/<w:pgSz /g) || []).length === 40);
    fs.rmSync(docx);
  }

  console.log('speed: one page of 2,000 pieces of text');
  {
    const lines = [];
    log.forwardTo((line) => lines.push(line));
    const t0 = Date.now();
    [docx] = await convert.convertFile(draw('dense', 'dense'), 'docx');
    const seconds = (Date.now() - t0) / 1000;
    log.forwardTo(null);
    d = await read(docx);
    const found = new Set(d.text.match(/\d{4}/g));
    expect('converted without the time growing with the square of the pieces', seconds < 25, `${seconds.toFixed(1)} s`);
    expect('every piece is text in the Word file', Array.from({ length: 2000 }, (_, n) => String(1000 + n)).every((n) => found.has(n)), `${found.size} found`);
    expect('the time the page took is in the debug log', lines.some((l) => /^pdf_to_docx\.py: page 1 took \d+\.\d s$/.test(l)), lines.join(' | '));
    fs.rmSync(docx);
  }

  console.log('PDFs that cannot be read: a reason a person can act on');
  {
    let message = '';
    try { await convert.convertFile(draw('locked', 'locked'), 'docx'); } catch (e) { message = e.message; }
    expect('a password-protected PDF says so', /password/i.test(message), message);
    const bad = path.join(dir, 'broken.pdf');
    fs.writeFileSync(bad, 'this is not a pdf at all');
    message = '';
    try { await convert.convertFile(bad, 'docx'); } catch (e) { message = e.message; }
    expect('a damaged file says so, without a path or a stack trace', /damaged|not a PDF/i.test(message) && !/[A-Z]:\\/.test(message), message);
    const empty = path.join(dir, 'empty.pdf');
    execFileSync(engines.pdf, ['-W', 'ignore', '-c', 'import pymupdf, sys\nd = pymupdf.open(); d.new_page(); d.save(sys.argv[1])', empty], { windowsHide: true });
    message = '';
    try { await convert.convertFile(empty, 'docx'); } catch (e) { message = e.message; }
    expect('a PDF with nothing on its pages says so, and no empty Word file is left', message === 'This PDF has no text or pictures to convert' && !fs.existsSync(path.join(dir, 'empty.docx')), message);
  }

  console.log('a scanned PDF (a picture of a page)');
  if (!engines.ocr) console.log('  OCR component not installed: skipped');
  else {
    // a private TEMP, so a copy left by anything else running on this PC cannot be mistaken for ours
    const savedTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP };
    process.env.TEMP = process.env.TMP = tmp.dir('ocr-temp');
    [docx] = await convert.convertFile(draw('scan', 'scan'), 'docx');
    const left = fs.readdirSync(os.tmpdir()).filter((n) => /^pomelo-ocr-.*\.pdf$/.test(n));
    Object.assign(process.env, savedTemp);
    d = await read(docx);
    const found = ['Quarterly Report', 'Revenue grew', 'team@example.com', 'A bullet that wraps'].filter((t) => squash(d.text.toLowerCase()).includes(squash(t.toLowerCase())));
    expect('the text of the scan is recognised and is real, editable text, the large heading on plain paper too', found.length === 4, `${found.length} of 4: ${d.text.slice(0, 120)}`);
    expect('and the temporary OCR copy of the PDF is deleted', left.length === 0, left.join(', '));
    const sheet = /<wp:anchor [^>]*behindDoc="1"[^>]*>.*?<wp:extent cx="(\d+)" cy="(\d+)"/s.exec(d.xml) || [];
    expect('the scan stays as one picture the size of the sheet behind the text', Math.abs(sheet[1] / 12700 - 595) < 1 && Math.abs(sheet[2] / 12700 - 842) < 1, `${sheet[1]} x ${sheet[2]}`);
    const sharp = require('sharp');
    const name = Object.keys(d.zip.files).find((n) => n.startsWith('word/media/'));
    const { data, info } = await sharp(await d.zip.file(name).async('nodebuffer')).greyscale().raw().toBuffer({ resolveWithObject: true });
    const mean = (x0, y0, x1, y1) => {
      const k = info.width / 595;
      let sum = 0, count = 0;
      for (let y = Math.floor(y0 * k); y < y1 * k; y++) for (let x = Math.floor(x0 * k); x < x1 * k; x++) { sum += data[y * info.width + x]; count++; }
      return sum / count;
    };
    expect('the lines that are text are painted out of the picture, the large heading on plain paper with them', mean(55, 185, 330, 262) > 250 && mean(55, 70, 300, 105) > 250,
      `text ${mean(55, 185, 330, 262).toFixed(0)}, heading ${mean(55, 70, 300, 105).toFixed(0)}`);
    fs.rmSync(docx);
  }

  console.log('bullets written with a zero-width character after them');
  for (const [face, zw, size] of [['arial', '200b', '11'], ['segoeui', 'feff', '14'], ['arial', '200b', '9']]) {
    [docx] = await convert.convertFile(draw(`zwlist-${face}-${size}`, 'zwlist', `${face}:${zw}`, size), 'docx');
    d = await read(docx);
    const items = ['First item of the plan', 'Second item of the plan', 'Third item that runs a little longer than the others'];
    expect(`each of the three items is a list item (${face}, U+${zw.toUpperCase()}, ${size} pt)`, (d.xml.match(/<w:numPr>/g) || []).length === 3 && !missingFrom(d.text, items).length, `${(d.xml.match(/<w:numPr>/g) || []).length} list items`);
    expect('no zero-width character reaches the document', !/[\u200b\ufeff\u2060]/.test(d.xml));
    fs.rmSync(docx);
  }

  console.log('nested bullets in a ZapfDingbats that is not embedded, larger than their text');
  for (const [encoding, size] of [['bare', '9.5'], ['encoded', '11']]) {
    [docx] = await convert.convertFile(draw(`zapflist-${encoding}`, 'zapflist', encoding, size), 'docx');
    d = await read(docx);
    const numbering = await d.zip.file('word/numbering.xml').async('string');
    const glyphOf = (text) => {
      const para = (d.xml.match(/<w:p[ >].*?<\/w:p>/gs) || []).find((p) => p.includes(`>${text}<`)) || '';
      const abstract = new RegExp(`<w:num w:numId="${(/<w:numId w:val="(\d+)"/.exec(para) || [])[1]}"[^>]*><w:abstractNumId w:val="(\\d+)"`).exec(numbering);
      return abstract && new RegExp(`<w:abstractNum w:abstractNumId="${abstract[1]}".*?<w:lvlText w:val="([^"]*)"`, 's').exec(numbering)[1];
    };
    const got = ['A cluster on version four', 'the shim for older clusters', 'no shim for the oldest ones', 'see the upgrade path', 'An access key'].map(glyphOf);
    expect(`each item is a list item with the PDF's own bullet (${encoding}, ${size} pt)`, got.join('') === '·●●■·', JSON.stringify(got));
    const half = Math.round(size * 1.26 * 2);
    expect(`the square keeps its own size, in a font that draws it as large as the PDF does (${encoding}, ${size} pt)`, new RegExp(`w:val="■"/>(?:(?!</w:lvl>).)*w:ascii="Segoe UI Symbol"(?:(?!</w:lvl>).)*<w:sz w:val="${half}"/>`, 's').test(numbering), (/<w:lvlText w:val="■".*?<\/w:lvl>/s.exec(numbering) || [''])[0]);
    expect(`a large bullet does not make its line taller (${encoding}, ${size} pt)`, (d.xml.match(/<w:numPr>(?:(?!<\/w:pPr>).)*w:lineRule="exact"/gs) || []).length === 5, (d.xml.match(/w:lineRule="[^"]*"/g) || []).join(' '));
    expect(`the items' text is not raised to half its size (${encoding}, ${size} pt)`, !/<w:vertAlign /.test(d.xml));
    expect(`a dingbat that is no bullet is the character it shows, in a font Windows has (${encoding}, ${size} pt)`, /<w:rFonts w:ascii="Segoe UI Symbol"(?:(?!<\/w:r>).)*>☎</s.test(d.xml), d.text.slice(-80));
    fs.rmSync(docx);
  }

  console.log('a text map that gives half of a surrogate pair');
  for (const [hex, size] of [['D835', '12'], ['DC450041', '16']]) {
    [docx] = await convert.convertFile(draw(`badmap-${hex}`, 'badmap', hex, size), 'docx');
    d = await read(docx);
    expect(`the page converts and keeps its words (U+${hex.slice(0, 4)}, ${size} pt)`, !missingFrom(d.text, ['line of plain words after the letter']).length && !/[\ud800-\udfff]/.test(d.xml), d.text.slice(0, 80));
    fs.rmSync(docx);
  }

  const parasOf = (xml) => (xml.match(/<w:p[ >].*?<\/w:p>/gs) || []).map((p) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));

  console.log('a ligature that the text map leaves out');
  for (const [name, size, letters] of [['f_t', '12', 'ft'], ['T_h.sc', '9.5', 'Th']]) {
    [docx] = await convert.convertFile(draw(`lostlig-${name}`, 'lostlig', name, size), 'docx');
    d = await read(docx);
    const wanted = [`Give up on the target a${letters}er this long`, `The last word of this line is micro-so${letters}`, `${letters} begins this line`];
    expect(`its words are whole, spelled from the font's name for the glyph (${name}, ${size} pt)`, !missingFrom(d.text, wanted).length && !d.text.includes('\ufffd'), d.text);
    expect(`its letters are not taken for text that a clip path hides (${name}, ${size} pt)`, !new RegExp(`<w:vanish/>(?:(?!</w:r>).)*<w:t[^>]*>[^<]*[${letters}]`, 's').test(d.xml));
    fs.rmSync(docx);
  }
  [docx] = await convert.convertFile(draw('lostlig-other', 'lostlig', 'x12', '12'), 'docx');
  d = await read(docx);
  expect('a lost glyph with any other name is not spelled out', !d.text.includes('x12') && !missingFrom(d.text, ['er this long']).length, d.text);
  fs.rmSync(docx);

  console.log('a turned head that a clip path hides whole');
  for (const size of ['9', '12']) {
    [docx] = await convert.convertFile(draw(`turnedclip-${size}`, 'turnedclip', size), 'docx');
    d = await read(docx);
    const run = (word) => (new RegExp(`<w:r>(?:(?!</w:r>).)*${word}(?:(?!</w:r>).)*</w:r>`, 's').exec(d.xml) || [''])[0];
    expect(`the turned head the clip hides is hidden text, the upright one is shown (${size} pt)`, /<w:vanish\/>/.test(run('Variance')) && !/<w:vanish\/>/.test(run('Region')), run('Variance').slice(0, 200));
    fs.rmSync(docx);
  }

  console.log('a frame filled as one outline round both its edges');
  for (const h of ['64', '40']) {
    [docx] = await convert.convertFile(draw(`frameline-${h}`, 'frameline', h), 'docx');
    d = await read(docx);
    expect(`the frame is not a black box over its text (${h} pt tall)`, !/w:fill="000000"/i.test(d.xml) && !/<\/a:prstGeom><a:solidFill><a:srgbClr val="000000"/.test(d.xml)
      && !missingFrom(d.text, ['COURSE INFORMATION FOR THIS TERM', 'An ordinary line below the frame.']).length, (d.xml.match(/w:fill="[^"]*"|<\/a:prstGeom><a:solidFill><a:srgbClr val="[^"]*"/g) || []).join(' '));
    fs.rmSync(docx);
  }

  console.log('numbered statements whose second line starts under the number');
  for (const labels of ['1.,2.,3.', 'a),b),c)']) {
    [docx] = await convert.convertFile(draw(`wraplist-${labels.replace(/\W/g, '')}`, 'wraplist', labels), 'docx');
    d = await read(docx);
    const ps = parasOf(d.xml);
    const together = (a, b) => ps.some((p) => p.includes(a) && p.includes(b));
    expect(`each statement is a paragraph of its own and no number runs on after the one before (${labels})`, !together('Passive', 'Open-Source') && !together('illegally', 'Metadata')
      && !missingFrom(d.text, ['shows up clearly in the target\'s logs.', 'date taken, and the GPS location of the shot.']).length, ps.filter((p) => p.trim()).map((p) => p.slice(0, 50)).join(' | '));
    fs.rmSync(docx);
  }

  console.log('a justified line held as two pieces a wide gap apart');
  for (const size of ['11', '13']) {
    [docx] = await convert.convertFile(draw(`justpair-${size}`, 'justpair', size), 'docx');
    d = await read(docx);
    const ps = parasOf(d.xml).map(squash);
    expect(`the two pieces stay in the paragraph, in order (${size} pt)`, ps.some((p) => p.includes(squash('of the study, with three objectives, research questions, the scope and contribution.'))), parasOf(d.xml).filter((p) => p.trim()).join(' | '));
    fs.rmSync(docx);
  }

  console.log('items after an "o" bullet whose text starts with a space');
  for (const size of ['11', '13']) {
    [docx] = await convert.convertFile(draw(`obullet-${size}`, 'obullet', size), 'docx');
    d = await read(docx);
    const ps = parasOf(d.xml).map(squash);
    expect(`each item runs on to its second line (${size} pt)`, ps.some((p) => p.includes(squash('problem definition and the research objectives.'))) && ps.some((p) => p.includes(squash('methods, datasets and findings'))), parasOf(d.xml).filter((p) => p.trim()).join(' | '));
    fs.rmSync(docx);
  }

  console.log('a one-cell box with half-point borders drawn as thin rectangles');
  for (const dx of ['0', '0.3']) {
    [docx] = await convert.convertFile(draw(`wordbox-${dx.replace('.', '')}`, 'wordbox', dx), 'docx');
    d = await read(docx);
    expect(`the borders are not pictures that push the text down (moved ${dx} pt)`, !/<a:blip /.test(d.xml) && !missingFrom(d.text, ['SAFE AND OFFLINE', 'Before you start']).length, `${(d.xml.match(/<a:blip /g) || []).length} pictures`);
    fs.rmSync(docx);
  }

  console.log('a page saved with tags');
  for (const size of ['10', '12']) {
    [docx] = await convert.convertFile(draw(`tagged-${size}`, 'tagged', size), 'docx');
    d = await read(docx);
    const ps = parasOf(d.xml).map((p) => p.trim()).filter(Boolean);
    const styles = await d.zip.file('word/styles.xml').async('string');
    const table = (d.xml.match(/<w:tbl>.*?<\/w:tbl>/s) || [''])[0];
    expect(`each line tagged as a paragraph is a paragraph of its own (${size} pt)`, ['Objective', 'Background', 'Overview', 'Detailed design'].every((t) => ps.includes(t)), ps.slice(0, 5).join(' | '));
    expect(`the line tagged H2 has the Heading 2 style (${size} pt)`, /<w:pStyle w:val="Heading2"\/>(?:(?!<\/w:p>).)*Scope of the work/s.test(d.xml), ps.slice(4, 6).join(' | '));
    expect(`the three lines tagged as one paragraph are one paragraph (${size} pt)`, ps.some((p) => p.startsWith('The board asked') && p.endsWith('at the right figure.')), ps.slice(5, 7).join(' | '));
    expect(`the table tagged with no rules is a Word table of three rows (${size} pt)`, (table.match(/<w:tr>/g) || []).length === 3 && ['Item', 'Pens', '3.40', 'Paper', '6.10'].every((t) => table.includes(t)), table.slice(0, 120));
    expect(`no empty paragraph stands after the table (${size} pt)`, /<\/w:tbl><w:p>(?:(?!<\/w:p>).)*The prices hold/s.test(d.xml), (d.xml.match(/<\/w:tbl>.{0,200}/s) || [''])[0]);
    expect(`the common gap is the Body Text style that the closing paragraphs take (${size} pt)`, /w:styleId="BodyText">(?:(?!<\/w:style>).)*w:before="\d+"/s.test(styles)
      && /<w:pStyle w:val="BodyText"\/>(?:(?!<\/w:p>).)*Orders go through the office/s.test(d.xml), (styles.match(/w:styleId="BodyText">.{0,160}/s) || [''])[0]);
    fs.rmSync(docx);
  }

  [docx] = await convert.convertFile(draw('tagged-replaced', 'tagged', '10', 'replaced'), 'docx');
  d = await read(docx);
  expect('a line whose tag says it reads as something else is written so', parasOf(d.xml).includes('Summary') && !d.text.includes('Overview'), parasOf(d.xml).slice(0, 5).join(' | '));
  fs.rmSync(docx);

  [docx] = await convert.convertFile(draw('tagged-ruled', 'tagged', '10', 'ruled'), 'docx');
  d = await read(docx);
  const ruled = d.xml.match(/<w:tbl>.*?<\/w:tbl>/gs) || [];
  expect('a ruled table whose heading is not in the tags is one table with the heading, its columns where the rules are', ruled.length === 1
    && (ruled[0].match(/<w:tr>/g) || []).length === 3 && ruled[0].includes('Item') && [...ruled[0].matchAll(/<w:gridCol w:w="(\d+)"/g)].every((m, k) => Math.abs(Number(m[1]) - [2960, 2000, 1320][k]) <= 20),
  `${ruled.length} tables, ${(d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/) || [''])[0]}`);
  fs.rmSync(docx);

  [docx] = await convert.convertFile(draw('tagged-touching', 'tagged', '10', 'touching'), 'docx');
  d = await read(docx);
  const cellsOf = (xml) => (xml.match(/<w:tr>.*?<\/w:tr>/gs) || []).map((tr) => (tr.match(/<w:tc>.*?<\/w:tc>/gs) || []).map((tc) => parasOf(tc).join('')));
  expect('cells the tags set apart are cells of their own when their text touches', JSON.stringify(cellsOf(d.xml))
    === JSON.stringify([['Area', 'Amount', 'Supplier', 'Name'], ['Parks', '1,490.00', '20059', 'Teal Ltd'], ['Roads', '435.00', '18940', 'Oak and Sons']]), JSON.stringify(cellsOf(d.xml)));
  fs.rmSync(docx);

  [docx] = await convert.convertFile(draw('tagged-footed', 'tagged', '10', 'footed'), 'docx');
  d = await read(docx);
  expect('the foot of the page is no part of a tagged table that the page ends with', JSON.stringify(cellsOf(d.xml))
    === JSON.stringify([['Item', 'Qty', 'Price'], ['Pens', '12', '3.40'], ['Paper', '500', '6.10']]) && !missingFrom(d.text, ['Price', 'list', '7']).length, JSON.stringify(cellsOf(d.xml)));
  fs.rmSync(docx);

  [docx] = await convert.convertFile(draw('tagged-headless', 'tagged', '10', 'headless'), 'docx');
  d = await read(docx);
  expect('a tagged table whose first column has no heading keeps that column', JSON.stringify(cellsOf(d.xml))
    === JSON.stringify([['', 'Subtotal', 'Tax', 'Duty', 'Total'], ['Parcels', '97.98', '', '98.97'], ['Letters', '16.90', '', '16.91']]), JSON.stringify(cellsOf(d.xml)));
  fs.rmSync(docx);

  [docx] = await convert.convertFile(draw('tagged-crowded', 'tagged', '10', 'crowded'), 'docx');
  d = await read(docx);
  const crowded = ['Item', 'Price', 'Total', 'Pens', 'blue', 'Paper', 'white'];
  expect('no text is lost when two cells of a tagged row stand in one column', !missingFrom(d.text, crowded).length, `missing: ${missingFrom(d.text, crowded).join(', ')}`);
  fs.rmSync(docx);

  console.log('numbered clauses whose numbers stand left of their text');
  for (const [labels, at] of [['1.,2.,3.', '60:74'], ['(a),(b),(c)', '90:112']]) {
    [docx] = await convert.convertFile(draw(`clauses-${at.replace(':', '-')}`, 'clauses', labels, at), 'docx');
    d = await read(docx);
    const [nx, tx] = at.split(':').map(Number);
    const inds = [...d.xml.matchAll(/<w:numPr>.*?<w:ind w:left="(\d+)" w:hanging="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(`the three clauses are numbered paragraphs whose number stands ${tx - nx} pt left of the text, at the margin (${labels})`,
      inds.length === 3 && inds.every(([left, hanging]) => Math.abs(left - (tx - nx) * 20) <= 20 && Math.abs(hanging - (tx - nx) * 20) <= 20), JSON.stringify(inds));
    fs.rmSync(docx);
  }

  console.log('numbered paragraphs in text boxes over a picture');
  for (const [labels, starts] of [['6.,7.,8.', [6, 7, 8]], ['(c),(d),(e)', [3, 4, 5]]]) {
    [docx] = await convert.convertFile(draw(`boxlist-${starts[0]}`, 'boxlist', labels), 'docx');
    d = await read(docx);
    const numbering = await d.zip.file('word/numbering.xml').async('string');
    const startOf = (id) => {
      const abstract = numbering.split(`<w:num w:numId="${id}"`)[1].match(/w:abstractNumId w:val="(\d+)"/)[1];
      return Number(numbering.split(`w:abstractNumId="${abstract}"`)[1].match(/<w:start w:val="(\d+)"/)[1]);
    };
    const got = [...d.xml.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => startOf(m[1]));
    expect(`each item counts from its own number, because a text box does not continue the list before it (${labels})`, JSON.stringify(got) === JSON.stringify(starts), JSON.stringify(got));
    fs.rmSync(docx);
  }

  console.log('contents pages: dot leaders, page numbers at the right edge, a table of contents field');
  for (const style of ['text', 'apart', 'stroke']) {
    [docx] = await convert.convertFile(draw(`contents-${style}`, 'contents', style), 'docx');
    d = await read(docx);
    const entries = d.xml.match(/<w:p>(?:(?!<\/w:p>).)*?(?:Executive summary|Key figures at a glance|Service performance)(?:(?!<\/w:p>).)*?<\/w:p>/gs) || [];
    const contents = entries.filter((p) => /<w:tab\/>/.test(p) && /<w:t[^>]*>\s*[34]\s*<\/w:t>/.test(p));
    expect(`each contents entry has a right tab with a dot leader to the page number (leader drawn as ${style})`,
      contents.length === 3 && contents.every((p) => /<w:tab w:val="right" w:leader="dot" w:pos="\d+"\/>/.test(p)), `${contents.length} entries`);
    expect('no contents title is squeezed with negative letter spacing', !contents.some((p) => /<w:spacing w:val="-\d+"\/>/.test(p)));
    const styles = await d.zip.file('word/styles.xml').async('string');
    expect('the entries are a Word table of contents that links to the headings it lists',
      / TOC \\o "1-3" \\h \\z \\u /.test(d.xml) && (d.xml.match(/w:anchor="_Toc\d+"/g) || []).length === 3 && (d.xml.match(/<w:bookmarkStart [^>]*w:name="_Toc\d+"/g) || []).length === 3
      && /w:styleId="TOC1"/.test(styles) && /w:styleId="TOC2"/.test(styles) && /<w:pStyle w:val="TOC2"\/>/.test(d.xml));
    fs.rmSync(docx);
  }
  [docx] = await convert.convertFile(draw('contents-missing', 'contents', 'text', 'none'), 'docx');
  d = await read(docx);
  expect('a contents list with an entry that no heading matches stays plain paragraphs', !/ TOC \\o /.test(d.xml) && !/w:anchor="_Toc/.test(d.xml) && /w:leader="dot"/.test(d.xml));
  fs.rmSync(docx);

  console.log('a PDF outline with no contents page');
  [docx] = await convert.convertFile(draw('outline', 'outline'), 'docx');
  d = await read(docx);
  expect('each outline entry bookmarks its heading, and no table of contents is made', (d.xml.match(/<w:bookmarkStart [^>]*w:name="section_\d+"/g) || []).length === 2 && !/ TOC \\o /.test(d.xml));
  fs.rmSync(docx);

  console.log('footnotes');
  for (const [name, mode] of [['numbers', 'numbers'], ['symbols', 'symbols'], ['orphan', 'orphan']]) {
    [docx] = await convert.convertFile(draw(`notes-${mode}`, 'notes', mode), 'docx');
    d = await read(docx);
    const notes = d.zip.file('word/footnotes.xml') ? await d.zip.file('word/footnotes.xml').async('string') : '';
    const wanted = mode === 'orphan' ? 1 : 2;
    expect(`${name}: each note with a raised mark in the text is a Word footnote, and the text holds a reference to it`,
      (notes.match(/<w:footnote w:id="\d+"/g) || []).length === wanted && (d.xml.match(/<w:footnoteReference /g) || []).length === wanted && /Note one: the method is set out/.test(notes), `${(notes.match(/<w:footnote w:id/g) || []).length} notes`);
    expect(`${name}: the notes are no longer paragraphs of the page`, !/Note one: the method/.test(d.text) && (mode === 'orphan' ? /Note two: the method/.test(d.text) : !/Note two: the method/.test(d.text)), d.text.slice(-200));
    if (mode === 'symbols') expect('a symbol is kept as the note\'s own mark', (d.xml.match(/w:customMarkFollows="1"/g) || []).length === 2 && /<w:t>\*<\/w:t>/.test(d.xml));
    else expect('a mark that is the number Word would give is Word\'s own', /<w:footnoteRef\/>/.test(notes) && !/customMarkFollows/.test(d.xml));
    fs.rmSync(docx);
  }

  console.log('a footnote under two columns');
  for (const [name, extra] of [['A4', ''], ['Letter', 'letter']]) {
    [docx] = await convert.convertFile(draw(`notecols-${name}`, 'notecols', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the page keeps its Word columns and its note stays a paragraph, because Word lays footnotes out badly under columns`,
      /<w:cols w:num="2"/.test(d.xml) && !d.zip.file('word/footnotes.xml') && /Note one: the method is set out/.test(d.text));
    fs.rmSync(docx);
  }

  console.log('a heading of a section number and a title');
  for (const size of ['14', '18']) {
    [docx] = await convert.convertFile(draw(`numhead-${size}`, 'numhead', size), 'docx');
    d = await read(docx);
    const head = (d.xml.match(/<w:p>(?:(?!<\/w:p>).)*?Interruptions and outages(?:(?!<\/w:p>).)*?<\/w:p>/s) || [''])[0];
    expect(`the number and the title are one paragraph with a tab stop at the title (${size} pt)`, />2\.3\s*<\/w:t>/.test(head) && /<w:tab\/>/.test(head) && /<w:tab w:val="left" w:pos="\d+"\/>/.test(head), head.slice(0, 300));
    fs.rmSync(docx);
  }

  console.log('a paragraph that runs round a picture or a box at the edge of the column');
  const outer = (xml) => xml.replace(/<w:txbxContent>.*?<\/w:txbxContent>/gs, '');
  const textOf = (xml) => [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
  const paraWith = (xml, word) => (outer(xml).match(new RegExp(`<w:p[ >](?:(?!</w:p>).)*${word}(?:(?!</w:p>).)*</w:p>`, 's')) || [''])[0];
  for (const [name, kind, extra, more] of [['right', 'wrap', 'right', ''], ['left with a caption', 'wrap', 'left', 'caption'], ['box on the left', 'quote', 'left', ''], ['filled box on the right', 'quote', 'right', '']]) {
    [docx] = await convert.convertFile(draw(`${kind}-${extra}-${more}`, kind, extra, more), 'docx');
    d = await read(docx);
    const para = paraWith(d.xml, 'Pressure management');
    expect(`the text beside the ${name} is one paragraph with no line breaks`, textOf(para).length >= 1200 && (para.match(/<w:br\/>/g) || []).length <= 1, `${textOf(para).length} characters`);
    expect(`the ${name} is anchored in it, to the column and the paragraph, with square wrapping`,
      /<wp:wrapSquare wrapText="bothSides"\/>/.test(para) && /relativeFrom="column"/.test(para) && /relativeFrom="paragraph"/.test(para));
    expect(`the ${name} sets no layout table beside the text`, !/<w:tbl>/.test(outer(d.xml)));
    if (more) expect('the caption goes with the picture, in a box that wraps the same way', /<w:txbxContent>(?:(?!<\/w:txbxContent>).)*Figure 2/s.test(d.xml));
    if (kind === 'quote') expect('the words of the box are in the box', /<w:txbxContent>(?:(?!<\/w:txbxContent>).)*We used to get water/s.test(d.xml));
    fs.rmSync(docx);
  }

  console.log('a highlighted phrase');
  for (const across of ['', 'across']) {
    [docx] = await convert.convertFile(draw(`marked-${across}`, 'marked', across), 'docx');
    d = await read(docx);
    const shaded = textOf((d.xml.match(/<w:r>(?:(?!<\/w:r>).)*?w:fill="FFFF00"(?:(?!<\/w:r>).)*?<\/w:r>/gs) || []).join(''));
    expect(across ? 'a highlight over the end of a line and the start of the next is shading on those words' : 'a highlight over part of a line is shading on those words',
      across ? /before the report/.test(shaded) && /was sent to the board,/.test(shaded) : /highlighted phrase here/.test(shaded) && !/second reading/.test(shaded), shaded);
    expect('the highlight is no shape behind the text', !/<w:drawing>/.test(d.xml));
    fs.rmSync(docx);
  }

  console.log('a drop capital narrower than its box');
  [docx] = await convert.convertFile(draw('narrowcap', 'narrowcap'), 'docx');
  d = await read(docx);
  expect('the letter is a Word drop capital over the two lines beside it, with the space above them ahead of it',
    /w:lineRule="exact"\/><w:rPr><w:sz w:val="2"\/><\/w:rPr><\/w:pPr><\/w:p><w:p><w:pPr><w:framePr w:dropCap="drop" w:lines="2"(?:(?!<\/w:p>).)*<w:t[^>]*>J<\/w:t><\/w:r><\/w:p><w:p><w:pPr><w:spacing w:before="0"(?:(?!<\/w:p>).)*?<w:t[^>]*>ust past/s.test(d.xml), d.text.slice(0, 120));
  expect('the second line keeps its indent', /<w:ind [^>]*w:(hanging|firstLine)="240"/.test(paraWith(d.xml, 'Nobody had expected')), paraWith(d.xml, 'Nobody had expected').slice(0, 200));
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

  console.log('a font Windows does not have');
  const named = execFileSync(engines.pdf, ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import pdf_fonts as f; print(f.latin("\u201cQuoted\u201d \u2014 and \ufb01ne\u2026"), f.latin("\u0395\u03bb"), f.stand_in("ABCDEF+PomeloVerdanaPro-Regular", 4, False, False, None, None), f.stand_in("ABCDEF+HelveticaLTStd-Roman", 4, False, False, None, None), f.stand_in("ABCDEF+HelveticaLTStd-Cond", 4, False, False, None, None) == "Arial")',
    path.join(__dirname, '..', '..', '..', 'python')], { encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }).trim();
  expect('curly quotes, dashes and ligatures are Latin text, a name that holds an installed family takes that family, and Helvetica but no narrow cut of it is Arial', named === 'True False Verdana Arial False', named);

  console.log('a drop capital drawn after, or before, the lines beside it');
  for (const [size, before] of [['48', ''], ['36', 'first']]) {
    [docx] = await convert.convertFile(draw(`lastcap-${size}`, 'lastcap', size, before), 'docx');
    d = await read(docx);
    expect(`the large letter is a Word drop capital over the three lines it stands beside (${size} pt)`,
      /<w:framePr w:dropCap="drop" w:lines="3"[^>]*\/>(?:(?!<\/w:p>).)*<w:t[^>]*>T<\/w:t>/s.test(d.xml));
    expect('the lines beside it and the lines under it are one paragraph', textOf(paraWith(d.xml, 'ressure management')).length >= 300);
    fs.rmSync(docx);
  }

  console.log('a hyphen at the end of a line');
  for (const size of ['10', '12']) {
    [docx] = await convert.convertFile(draw(`hyphen-${size}`, 'hyphen', size), 'docx');
    d = await read(docx);
    const flat = squash(d.text);
    expect(`a line that stops short of the right edge keeps its hyphen (${size} pt)`, /three-month/.test(flat), d.text);
    expect('a line justified to both edges loses the hyphen it was broken at', /department/.test(flat) && !/depart-/.test(flat), d.text);
    expect('a number from twenty-one to ninety-nine keeps its hyphen in justified text', /forty-five/.test(flat), d.text);
    fs.rmSync(docx);
  }

  console.log('a built-up equation');
  const hiddenRuns = (xml) => xml.match(/<w:r>(?:(?!<\/w:r>).)*<w:vanish\/>(?:(?!<\/w:r>).)*<\/w:r>/gs) || [];
  const shown = (xml) => xml.replace(/<w:r>(?:(?!<\/w:r>).)*<w:vanish\/>(?:(?!<\/w:r>).)*<\/w:r>/gs, '');
  for (const [name, size, mode, words] of [['a fraction', '11', 'fraction', ['a+b', 'c+d']], ['a fraction at 16 pt', '16', 'fraction', ['a+b', 'c+d']], ['a sum with limits', '12', 'sum', ['i=1', 'n']], ['a sum at 18 pt', '18', 'sum', ['i=1', 'n']]]) {
    [docx] = await convert.convertFile(draw(`builtup-${mode}-${size}`, 'builtup', size, mode), 'docx');
    d = await read(docx);
    const para = paraWith(d.xml, 'name="Equation');
    expect(`${name} is one inline picture in a paragraph of its own`, (d.xml.match(/<wp:inline /g) || []).length === 1 && para !== '' && !/<w:framePr /.test(para) && (d.xml.match(/<w:pgSz /g) || []).length === 1);
    expect(`${name}: the text of its parts follows the picture as hidden text and none of it shows`,
      words.every((w) => squash(textOf(hiddenRuns(para).join(''))).includes(w)) && !words.some((w) => w.length > 1 && squash(textOf(shown(d.xml))).includes(w)), textOf(hiddenRuns(para).join('')));
    expect(`${name}: its number is text in the same paragraph, after a tab`, /\(1\)/.test(textOf(shown(para))) && /<w:tab\/>/.test(para));
    expect(`${name}: the paragraphs round it stay text`, /above the equation runs on over line 1/.test(textOf(shown(d.xml))) && /below the equation carries on from line 3/.test(textOf(shown(d.xml))));
    fs.rmSync(docx);
  }
  for (const size of ['11', '14']) {
    [docx] = await convert.convertFile(draw(`builtup-inline-${size}`, 'builtup', size, 'inline'), 'docx');
    d = await read(docx);
    const para = paraWith(d.xml, 'name="Equation');
    expect(`a fraction inside a line of text stays in that paragraph, as an inline picture (${size} pt)`,
      /The leak rate is/.test(textOf(shown(para))) && /input volume, as measured on site/.test(textOf(shown(para))) && (d.xml.match(/<wp:inline /g) || []).length === 1 && !/<w:br\/>/.test(para));
    expect(`its numerator and denominator are not paragraphs of their own (${size} pt)`, !/a\+b/.test(textOf(shown(d.xml))) && /a\+b/.test(textOf(hiddenRuns(para).join(''))));
    fs.rmSync(docx);
  }

  console.log('a colour scale against the panels of a figure');
  for (const side of ['right', 'left']) {
    [docx] = await convert.convertFile(draw(`scale-${side}`, 'scale', side), 'docx');
    d = await read(docx);
    expect(`the scale on the ${side} keeps its place on the sheet with the panels, so the caption stays under them`, !/<wp:inline /.test(d.xml) && /Figure 1\./.test(d.text), `${(d.xml.match(/<wp:inline /g) || []).length} in-line pictures`);
    fs.rmSync(docx);
  }

  console.log('a table whose first column has no rule at its side');
  for (const [name, scale] of [['a table set l|cc', '1'], ['a wider one', '1.2']]) {
    [docx] = await convert.convertFile(draw(`labelcol-${scale}`, 'labelcol', scale), 'docx');
    d = await read(docx);
    const cell = (word) => new RegExp(`<w:tc>(?:(?!</w:tc>).)*${word}`, 's').test(d.xml);
    expect(`${name}: the column of labels is a column of the table`, /<w:tblGrid>(?:<w:gridCol [^>]*\/>){3}<\/w:tblGrid>/.test(d.xml) && cell('VGG-16') && cell('Faster R-CNN') && cell('73.2'), (d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/s) || [''])[0]);
    fs.rmSync(docx);
  }

  console.log('the frame and gridlines of a plot');
  for (const [name, scale] of [['a plot', '1'], ['a larger plot', '1.4']]) {
    [docx] = await convert.convertFile(draw(`plotframe-${scale}`, 'plotframe', scale), 'docx');
    d = await read(docx);
    expect(`${name}: its gridlines are not read as a table`, !/<w:tbl>/.test(d.xml) && /Text under the plot, line 1/.test(d.text), `${(d.xml.match(/<w:tbl>/g) || []).length} tables`);
    fs.rmSync(docx);
  }

  console.log('the closing paragraph of the last page');
  for (const [name, kind, small] of [['a page in two columns', 'flow', true], ['a page of text', 'text', false]]) {
    [docx] = await convert.convertFile(draw(`ending-${kind}`, kind, kind === 'text' ? '1' : ''), 'docx');
    d = await read(docx);
    const last = (d.xml.slice(0, d.xml.lastIndexOf('<w:sectPr')).match(/<w:p\/>$|<w:p>(?:(?!<w:p>).)*$/s) || [''])[0];
    expect(small ? `${name}: the paragraph that ends the document is one point high, so a full last column does not add a sheet` : `${name}: the paragraph that ends the document is an ordinary one, so text typed there has the body size`,
      /w:line="20" w:lineRule="exact"/.test(last) === small, last.slice(0, 200));
    fs.rmSync(docx);
  }

  console.log('justified lines that break words with a hyphen');
  for (const [name, size, mode] of [['A4 at 10 pt', '10', 'yes'], ['Letter at 11 pt', '11', 'yes-letter'], ['whole words at line ends', '10', 'no']]) {
    [docx] = await convert.convertFile(draw(`hyphens-${size}-${mode}`, 'hyphens', size, mode), 'docx');
    d = await read(docx);
    const settings = await d.zip.file('word/settings.xml').async('string');
    const body = paraWith(d.xml, 'council');
    const head = paraWith(d.xml, 'Report on');
    if (mode === 'no') expect(`${name}: Word is not asked to hyphenate`, !/<w:autoHyphenation/.test(settings) && !/suppressAutoHyphens/.test(d.xml));
    else {
      expect(`${name}: Word hyphenates, so its lines break where the original's did`, /<w:autoHyphenation\/>/.test(settings));
      expect(`${name}: the justified paragraph may hyphenate and the heading may not`, /<w:suppressAutoHyphens w:val="0"\/>/.test(body) && !/<w:suppressAutoHyphens w:val="0"\/>/.test(head), body.slice(0, 200));
      expect(`${name}: the broken words are whole in the text`, /important/.test(squash(d.text)) && /government/.test(squash(d.text)));
    }
    fs.rmSync(docx);
  }

  console.log('the labels around a plot drawn as curves');
  for (const [name, scale] of [['a small plot', '1'], ['a larger plot', '1.5']]) {
    [docx] = await convert.convertFile(draw(`axes-${scale}`, 'axes', scale), 'docx');
    d = await read(docx);
    expect(`${name}: the tick labels at its left and under it stand at their places, none is a paragraph of the text`,
      ['20', '10', 'iter.'].every((w) => isFramed(d, `>${w}`)) && /Text under the plot, line 1/.test(d.text), d.text.slice(0, 200));
    fs.rmSync(docx);
  }

  console.log('a scan stored sideways with a text layer');
  const hiddenOf = (xml) => squash(textOf(hiddenRuns(xml).join('')));
  const pixelsIn = async (d, [x0, y0, x1, y1]) => {
    const media = Object.keys(d.zip.files).find((n) => n.startsWith('word/media/'));
    const { data, info } = await require('sharp')(await d.zip.file(media).async('nodebuffer')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const k = info.width / 595;
    let n = 0, low = 255, coloured = 0;
    for (let y = Math.floor(y0 * k); y < y1 * k; y++) for (let x = Math.floor(x0 * k); x < x1 * k; x++) {
      const i = (y * info.width + x) * 3;
      n += data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 100 ? 1 : 0;
      low = Math.min(low, data[i], data[i + 1], data[i + 2]);
      coloured += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 60 ? 1 : 0;
    }
    return { red: n, low, coloured };
  };
  for (const size of ['11', '14']) {
    const said = ['Cost summary for the harbour depot', 'The first line of the report', 'A second line follows it'];
    [docx] = await convert.convertFile(draw(`scan-stored-sideways-${size}`, 'scan-sideways', `${size}:270`), 'docx');
    d = await read(docx);
    const picture = await d.zip.file(Object.keys(d.zip.files).find((n) => n.startsWith('word/media/'))).async('nodebuffer');
    const darkest = (await require('sharp')(picture).greyscale().stats()).channels[0].min;
    expect(`a scan that is upright on a sheet stored sideways is text once, and is painted out of the picture (${size} pt)`,
      said.every((t) => textOf(d.xml).split(t).length === 2) && !hiddenRuns(d.xml).length && darkest > 200, `${textOf(d.xml).slice(0, 160)} | darkest ${darkest}`);
    fs.rmSync(docx);
    [docx] = await convert.convertFile(draw(`scan-sideways-${size}`, 'scan-sideways', `${size}:90`), 'docx');
    d = await read(docx);
    expect(`the layer of a scan that is shown turned is written once, as hidden text, and does not print over the text of the picture (${size} pt)`,
      said.every((t) => hiddenOf(d.xml).includes(squash(t)) && !squash(textOf(shown(d.xml))).includes(squash(t))), `${hiddenOf(d.xml).slice(0, 80)} | ${textOf(shown(d.xml)).slice(0, 80)}`);
    fs.rmSync(docx);
  }

  console.log('a scan that carries the show-through of its other side');
  if (!engines.ocr) console.log('  OCR component not installed: skipped');
  else {
    for (const [name, spec] of [['mirrored text at 14 pt', '0.9:mirror:14'], ['plain text at 11 pt', '0.9:plain:11']]) {
      [docx] = await convert.convertFile(draw(`scan-faint-${spec.replace(/[:.]/g, '')}`, 'scan-faint', spec), 'docx');
      d = await read(docx);
      expect(`${name}: the dark line is text, the faint ghost of the other side is not written at all`,
        /Delivery/.test(textOf(shown(d.xml))) && squash(textOf(shown(d.xml))).length < 60 && !hiddenRuns(d.xml).length && !/Back|ghost|daylight/i.test(d.text), d.text.slice(0, 160));
      fs.rmSync(docx);
    }
  }

  console.log('a stamp on a scan');
  const LETTER = ['The goods listed below', 'Questions about this delivery'];
  [docx] = await convert.convertFile(draw('scan-stamp-over', 'scan-stamp', 'over:0:11'), 'docx');
  d = await read(docx);
  expect('lines under a stamp stay in the picture with their words hidden, the others are text', !missingFrom(textOf(shown(d.xml)), LETTER).length && !/Any damage|A second copy|RECEIVED/.test(textOf(shown(d.xml)))
    && ['Anydamage', 'Asecondcopy', 'RECEIVED'].every((t) => hiddenOf(d.xml).includes(t)), textOf(shown(d.xml)).slice(0, 200));
  expect('and the stamp keeps its pixels', (await pixelsIn(d, [320, 195, 480, 245])).red > 400, JSON.stringify(await pixelsIn(d, [320, 195, 480, 245])));
  fs.rmSync(docx);
  if (engines.ocr) {
    for (const [name, spec] of [['a stamp turned by 8 degrees', 'tilt:8:11'], ['a stamp turned the other way', 'tilt:-6:13']]) {
      [docx] = await convert.convertFile(draw(`scan-stamp-${spec.replace(/[:-]/g, '')}`, 'scan-stamp', spec), 'docx');
      d = await read(docx);
      expect(`${name}: the lines of the letter are text, the words of the stamp are hidden text`,
        !missingFrom(textOf(shown(d.xml)), LETTER).length && !/RECEIVED/.test(textOf(shown(d.xml))) && hiddenOf(d.xml).includes('RECEIVED'), textOf(shown(d.xml)).slice(0, 200));
      expect(`${name}: it keeps its pixels, not cut by a line of text`, (await pixelsIn(d, [200, 380, 460, 450])).red > 500, JSON.stringify(await pixelsIn(d, [200, 380, 460, 450])));
      fs.rmSync(docx);
    }
  }

  console.log('the spaces of text read from a scan');
  if (!engines.ocr) console.log('  OCR component not installed: skipped');
  else {
    for (const size of ['11', '14']) {
      [docx] = await convert.convertFile(draw(`scan-plain-${size}`, 'scan-plain', size), 'docx');
      d = await read(docx);
      expect(`the words are parted by ordinary spaces, so Word can wrap the lines (${size} pt)`, /records office keeps/.test(d.text) && !/\u00a0|&#160;|&#xa0;/i.test(d.text), JSON.stringify(d.text.slice(0, 80)));
      fs.rmSync(docx);
    }
    const [txt] = await convert.convertFile(draw('scan-plain-11', 'scan-plain', '11'), 'txt');
    const words = fs.readFileSync(txt, 'utf8');
    expect('and in plain text too', /records office keeps/.test(words) && !words.includes(' '), JSON.stringify(words.slice(0, 80)));
    fs.rmSync(txt);
  }

  console.log('light text on a dark panel in a scan');
  if (!engines.ocr) console.log('  OCR component not installed: skipped');
  else {
    for (const ground of ['0.05,0.05,0.05', '0.1,0.12,0.3']) {
      [docx] = await convert.convertFile(draw(`scan-dark-${ground.replace(/\D/g, '')}`, 'scan-dark', ground), 'docx');
      d = await read(docx);
      expect(`the print is text, the light lines on the panel stay in the picture with their words hidden (${ground})`, /table below shows the users/.test(textOf(shown(d.xml))) && !/describe|varchar/.test(textOf(shown(d.xml)))
        && hiddenOf(d.xml).includes('describeusers'), `${textOf(shown(d.xml)).slice(0, 120)} | ${hiddenOf(d.xml).slice(0, 80)}`);
      fs.rmSync(docx);
    }
  }

  console.log('writing by hand in a coloured pen on a scan');
  for (const [name, spec] of [['blue pen at 11 pt', 'blue:11'], ['green pen at 14 pt', 'green:14']]) {
    [docx] = await convert.convertFile(draw(`scan-pen-${spec.replace(':', '')}`, 'scan-pen', spec), 'docx');
    d = await read(docx);
    expect(`${name}: the printed lines are text, the lines in pen are not typed`,
      /The goods listed below/.test(textOf(shown(d.xml))) && /Questions about this delivery/.test(textOf(shown(d.xml))) && !/signed for|crates were damaged/.test(textOf(shown(d.xml))), textOf(shown(d.xml)).slice(0, 200));
    expect(`${name}: the pen keeps its pixels and its words are hidden text`, (await pixelsIn(d, [55, 195, 480, 240])).coloured > 300
      && ['signedforbythenightsupervisor', 'Twocrateswere'].every((t) => hiddenOf(d.xml).includes(t)), `${JSON.stringify(await pixelsIn(d, [55, 195, 480, 240]))} ${hiddenOf(d.xml).slice(0, 80)}`);
    fs.rmSync(docx);
  }

  console.log('a signature on a scan');
  for (const size of ['26', '34']) {
    [docx] = await convert.convertFile(draw(`scan-signature-${size}`, 'scan-signature', size), 'docx');
    d = await read(docx);
    const typed = textOf(shown(d.xml));
    expect(`${size} pt: the signature is not typed, it stays in the picture and its words are hidden text`,
      !/Okafor/.test(typed) && hiddenOf(d.xml).includes('MargaretOkaforLindqvist') && (await pixelsIn(d, [60, 235, 200, 258])).low < 90, `${typed} | ${JSON.stringify(await pixelsIn(d, [60, 235, 200, 258]))}`);
    expect(`${size} pt: a printed title as large, underlined, is text, and so are the lines round the signature`,
      ['Terms and Conditions of Supply', 'Yours sincerely,', 'Head of Records'].every((t) => typed.includes(t)) && (await pixelsIn(d, [60, 80, 200, 99])).low > 150, `${typed} | ${JSON.stringify(await pixelsIn(d, [60, 80, 200, 99]))}`);
    fs.rmSync(docx);
  }

  console.log('a line of a scan that the recogniser is not sure of');
  const unsure = path.join(dir, 'unsure.docx');
  execFileSync(engines.pdf, ['-W', 'ignore', '-c', [
    'import sys, types; sys.path.insert(0, sys.argv[1])',
    'import pymupdf, pdf_ocr, pdf_to_docx',
    'lines = [("The goods are sent within ten days of the order.", 0.98), ("Yours very truly,", 0.92), ("A. @2nstein", 0.72), ("Albert Okafor, head of records, on behalf of the whole department", 0.97)]',
    'ink = pymupdf.open(); page = ink.new_page(width=595, height=842)',
    'for i, (text, _) in enumerate(lines): page.insert_text((60, 150 + i * 12), text, fontname="cour", fontsize=10)',
    'scan = pymupdf.open(); scan.new_page(width=595, height=842).insert_image(page.rect, pixmap=page.get_pixmap(dpi=150)); src = sys.argv[2][:-5] + "-scan.pdf"; scan.save(src)',
    'k = pdf_ocr.DPI / 72; wide = lambda text: 60 + pymupdf.get_text_length(text, fontname="cour", fontsize=10)',
    'boxes = [[(60 * k, y * k), (wide(text) * k, y * k), (wide(text) * k, (y + 18) * k), (60 * k, (y + 18) * k)] for y, (text, _) in zip(range(137, 185, 12), lines)]',
    'pdf_ocr._engine = lambda png: types.SimpleNamespace(txts=[text for text, _ in lines], boxes=boxes, scores=[score for _, score in lines])',
    'pdf_to_docx.main(src, sys.argv[2])',
  ].join('\n'), path.dirname(scriptPath('pdf_to_docx.py')), unsure], { stdio: 'pipe', windowsHide: true });
  d = await read(unsure);
  const darkest = (await pixelsIn(d, [60, 172, 120, 174])).low;
  expect('it stays in the picture, as a signature does, and its words are hidden text', !/nstein/.test(textOf(shown(d.xml))) && hiddenOf(d.xml).includes('A.@2nstein'), textOf(shown(d.xml)));
  expect('the lines painted out just above and below it leave it there', darkest < 90, String(darkest));
  expect('the lines it is sure of are text and are painted out', ['The goods are sent within ten days', 'Yours very truly,', 'Albert Okafor, head of records'].every((w) => textOf(shown(d.xml)).includes(w))
    && (await pixelsIn(d, [60, 141, 280, 151])).low > 150, textOf(shown(d.xml)));
  fs.rmSync(unsure);

  console.log('a photographed page');
  for (const [name, spec] of [['unevenly lit', '0.6:0'], ['with curved lines', '1:1.2']]) {
    [docx] = await convert.convertFile(draw(`scan-photo-${spec.replace(/[:.]/g, '')}`, 'scan-photo', spec), 'docx');
    d = await read(docx);
    expect(`${name}: the photo is kept whole, no line of it is written over it`,
      !/Water supply|first line of the note|Contact the office/.test(textOf(shown(d.xml))) && (await pixelsIn(d, [55, 175, 330, 200])).low < 90, JSON.stringify(await pixelsIn(d, [55, 175, 330, 200])));
    expect(`${name}: all of its text layer is there as hidden text`, ['Watersupplyreview', 'Thefirstlineofthenote', 'Asecondlinefollows', 'Contacttheoffice'].every((t) => hiddenOf(d.xml).includes(t)), hiddenOf(d.xml).slice(0, 120));
    // LibreOffice joins a paragraph whose mark is hidden to the next one, and drops the drawings of a paragraph that holds only hidden text
    const paragraphs = d.xml.replace(/<w:txbxContent>.*?<\/w:txbxContent>/gs, '').match(/<w:p[ >].*?<\/w:p>/gs);
    expect(`${name}: no picture is anchored in or right after hidden text, so LibreOffice shows it too`,
      paragraphs.some((p) => p.includes('<wp:anchor')) && paragraphs.every((p, i) => !p.includes('<wp:anchor') || (!p.includes('<w:vanish/>') && !(paragraphs[i - 1] || '').includes('<w:vanish/></w:rPr></w:pPr>'))), paragraphs.map((p) => p.slice(0, 80)).join(' | '));
    fs.rmSync(docx);
  }
  [docx] = await convert.convertFile(draw('scan-photo-flat', 'scan-photo', '0.97:0'), 'docx');
  d = await read(docx);
  expect('a flat scan whose light and lines are even stays text over its picture, the lines painted out of it', /The first line of the note/.test(textOf(shown(d.xml))) && (await pixelsIn(d, [55, 175, 330, 200])).low > 150, JSON.stringify(await pixelsIn(d, [55, 175, 330, 200])));
  fs.rmSync(docx);

  console.log('a slanted scan whose layer sets every word at its own height');
  for (const [name, spec] of [['slanted by 1.1 degrees, the last words 9 points high', '1.1:11:-9'], ['slanted by 0.6 degrees at 12 pt, the last words 8 points low', '0.6:12:8']]) {
    [docx] = await convert.convertFile(draw(`scan-mixed-${spec.replace(/[:.-]/g, '')}`, 'scan-mixed', spec), 'docx');
    d = await read(docx);
    const rows = ['Thank', 'closing', 'Interest'].map((w) => paraWith(d.xml, w));
    const sizes = new Set(rows.flatMap((p) => [...p.matchAll(/<w:sz w:val="(\d+)"/g)].map((m) => m[1])));
    expect(`${name}: the last words of a line are in its paragraph, not on a row of their own`, ['closed the account', 'bank in full', 'will follow soon'].every((t, i) => squash(textOf(rows[i])).includes(squash(t))), rows.map((p) => textOf(p).length).join(' '));
    expect(`${name}: and its words are all in one size`, sizes.size <= 1, [...sizes].join(' '));
    fs.rmSync(docx);
  }

  console.log('a picture drawn turned over');
  for (const [name, side, stored] of [['on an upright sheet', '300', ''], ['smaller, on a sheet stored turned by 180 degrees', '180', 'stored']]) {
    [docx] = await convert.convertFile(draw(`flipped-${side}${stored}`, 'flipped', side, stored), 'docx');
    d = await read(docx);
    const media = Object.keys(d.zip.files).find((n) => n.startsWith('word/media/'));
    const { data, info } = await require('sharp')(await d.zip.file(media).async('nodebuffer')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (fy) => { const i = (Math.floor(info.height * fy) * info.width + Math.floor(info.width / 2)) * 3; return [data[i], data[i + 2]]; };
    expect(`${name}: the picture is cut as the page shows it, blue above red`, at(0.25)[1] > at(0.25)[0] + 100 && at(0.75)[0] > at(0.75)[1] + 100, JSON.stringify([at(0.25), at(0.75)]));
    fs.rmSync(docx);
  }

  console.log('an indented block of code with a long line');
  for (const [name, size, step] of [['10 pt with 2 blanks of indent', '10', '2'], ['9 pt with 4 blanks of indent', '9', '4']]) {
    [docx] = await convert.convertFile(draw(`code-${size}-${step}`, 'code', size, step), 'docx');
    d = await read(docx);
    const block = paraWith(d.xml, 'file_path');
    expect(`${name}: every line of the block ends where it did, so none loses its indent to the wrap`, (block.match(/<w:br\/>/g) || []).length === 7 && block.includes('"id"'), `${(block.match(/<w:br\/>/g) || []).length} breaks`);
    fs.rmSync(docx);
  }

  console.log('a program with line numbers');
  const WITH_NUMBERS = ['8|import orders', '9|', '10|def show(store):', '11|    for order in store.find(limit=20, newest=True,                            closed=False):', '12|        print(order)', '13|', '14|show(orders.open())'];
  for (const [name, look, size] of [['numbers in a shaded column', 'gutter', '8,12'], ['lines set tighter than the font', 'gutter', '10,10.5'], ['one box round numbers and code', 'frame', '8,12'], ['one box, lines set tighter than the font', 'frame', '10,10.5']]) {
    [docx] = await convert.convertFile(draw(`listing-${look}-${size}`, 'listing', look, size), 'docx');
    d = await read(docx);
    const rows = (d.xml.match(/<w:tr>(?:(?!<w:tr>).)*?<\/w:tr>/gs) || []).map((row) => row.split('</w:tc>').slice(0, -1).map((cell) => [...cell.matchAll(/<w:t[ >][^<]*?([^<>]*)<\/w:t>/g)].map((m) => m[1]).join('')).join('|'));
    expect(`${name}: each number is in a row with its own line of code, a wrapped line in the row of its number`, JSON.stringify(rows.filter((row) => /^\d+\|/.test(row))) === JSON.stringify(WITH_NUMBERS), JSON.stringify(rows));
    const pitch = Number(size.split(',')[1]);
    const heights = [...d.xml.matchAll(/<w:trHeight w:val="(\d+)"/g)].map((m) => m[1] / 20);
    expect(`${name}: the rows are as far apart as the lines of the PDF`, heights.filter((h) => Math.abs(h - pitch) <= 0.5).length === 4, heights.join(' '));
    const lines = [...d.xml.matchAll(/<w:tr>(?:(?!<w:tr>).)*?>1[234]<.*?<\/w:tr>/gs)].flatMap((m) => [...m[0].matchAll(/w:line="(\d+)" w:lineRule="(\w+)"/g)]);
    expect(`${name}: no line is taller than its row, which would move the rest of the page down`, lines.length === 6 && lines.every((m) => (m[2] === 'auto' ? (m[1] / 240) * 1.1328 * size.split(',')[0] : m[1] / 20) <= pitch + 0.1), lines.map((m) => `${m[1]} ${m[2]}`).join(', '));
    const inBox = /<w:tc>(?:(?!<\/w:tc>).)*<w:tbl>(?:(?!<\/w:tblPr>).)*<w:tblInd w:w="(\d+)"/s.exec(d.xml);
    expect(`${name}: inside a box the numbers start where they do in the PDF, for Word measures the indent of a table in a cell to its edge`, look === 'frame' ? inBox && inBox[1] === '0' : !inBox, inBox && inBox[1]);
    expect(`${name}: an empty line takes text in the font of the code`, /<w:pPr>(?:(?!<\/w:pPr>).)*<w:rPr><w:rFonts w:ascii="Courier New"(?:(?!<\/w:pPr>).)*<w:sz w:val="(?:16|20)"\/>(?:(?!<\/w:pPr>).)*<\/w:pPr><\/w:p><\/w:tc><\/w:tr>/s.test(d.xml));
    fs.rmSync(docx);
  }
  [docx] = await convert.convertFile(draw('listing-prose', 'listing', 'prose', '8,12'), 'docx');
  d = await read(docx);
  expect('numbers beside ordinary text are not cut into rows', (d.xml.match(/<w:tr>/g) || []).length === 2, `${(d.xml.match(/<w:tr>/g) || []).length} rows`);
  fs.rmSync(docx);

  console.log('a line just under a table');
  for (const [name, size, left] of [['8 pt', '8', '60'], ['10 pt, further right', '10', '120']]) {
    [docx] = await convert.convertFile(draw(`undertable-${size}`, 'undertable', size, left), 'docx');
    d = await read(docx);
    expect(`${name}: the line of notes is a paragraph after the table, not text in a cell of its last row`, /<w:tbl>/.test(d.xml) && d.xml.indexOf('Notes: the figures') > d.xml.lastIndexOf('</w:tbl>'), (d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/s) || [''])[0]);
    fs.rmSync(docx);
  }

  console.log('boxes in a row under connectors');
  for (const [name, w, gap] of [['190 pt boxes 20 apart', '190', '20'], ['130 pt boxes 40 apart', '130', '40']]) {
    [docx] = await convert.convertFile(draw(`orgrow-${w}`, 'orgrow', w, gap), 'docx');
    d = await read(docx);
    expect(`${name}: the three boxes are the cells of one row, not one under another`, /<w:tblGrid>(?:<w:gridCol [^>]*\/>){3}<\/w:tblGrid><w:tr>.*?Operations.*?Engineering.*?Commercial/s.test(d.xml), (d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/gs) || []).join(' '));
    fs.rmSync(docx);
  }

  console.log('the number of a caption');
  for (const [name, numbers, word, label] of [['figures 1, 2, 3', '1,2,3', 'Figure', 'Figure'], ['tables 1, 2 with the short word', '1,2', 'Table', 'Table'], ['figures 1 and 2 in the short form', '1,2', 'Fig.', 'Figure']]) {
    [docx] = await convert.convertFile(draw(`captions-${word.replace('.', '')}-${numbers.replace(/,/g, '')}`, 'numbered', numbers, word), 'docx');
    d = await read(docx);
    const fields = [...d.xml.matchAll(/ SEQ (\w+) \\\* ARABIC\s*</g)].map((m) => m[1]);
    expect(`${name}: each number is a SEQ field, so a caption added later renumbers`, fields.length === numbers.split(',').length && fields.every((f) => f === label)
      && d.text.includes(`${word} 1. Water use in year 1`), `${fields.join(' ')} | ${d.text.slice(0, 120)}`);
    fs.rmSync(docx);
  }
  [docx] = await convert.convertFile(draw('captions-gap', 'numbered', '1,3', 'Figure'), 'docx');
  d = await read(docx);
  expect('numbers that do not run 1, 2, 3 stay text, because a field would renumber them', !/ SEQ /.test(d.xml) && /Figure 3\. Water use in year 2/.test(d.text), d.text.slice(0, 120));
  fs.rmSync(docx);

  console.log('ruled lines one under another');
  for (const [name, mode, pitch] of [['strokes 20 pt apart', 'stroke', '20'], ['thin rectangles 26 pt apart', 'rect', '26']]) {
    [docx] = await convert.convertFile(draw(`noterules-${mode}`, 'noterules', mode, pitch), 'docx');
    d = await read(docx);
    const rules = d.xml.match(/<w:p><w:pPr><w:pBdr>.*?<\/w:p>/gs) || [];
    const inds = rules.map((p) => (p.match(/<w:ind [^>]*>/) || [''])[0]);
    expect(`${name}: no two ruled lines in a row are alike, because Word draws such paragraphs as one block with one rule`, rules.length >= 6 && inds.every((v, i) => !i || v !== inds[i - 1]), inds.join(' '));
    fs.rmSync(docx);
  }

  console.log('a note that runs on past the last column of a ruled sheet');
  for (const [name, rows, cols] of [['five rows, three columns', '5', '3'], ['eight rows, four columns', '8', '4']]) {
    [docx] = await convert.convertFile(draw(`overflow-${rows}`, 'overflow', rows, cols), 'docx');
    d = await read(docx);
    expect(`${name}: the notes beyond the grid are each placed on the sheet at their row, not paragraphs after the table`, isFramed(d, 'Note that goes on') && (d.xml.match(/<w:framePr /g) || []).length === Number(rows) - 1 && /<w:tbl>/.test(d.xml) && d.xml.indexOf('closing paragraph') > d.xml.lastIndexOf('</w:tbl>'), (d.xml.match(/<w:framePr /g) || []).length + ' frames');
    fs.rmSync(docx);
  }

  console.log('a centred title that sets the margins of its sheet');
  for (const [name, size, width] of [['26 pt on a small sheet', '26', '396'], ['18 pt on A4', '18', '595']]) {
    const pdf = draw(`title-${size}`, 'title', size, width);
    [docx] = await convert.convertFile(pdf, 'docx');
    d = await read(docx);
    const widest = Number(execFileSync(engines.pdf, ['-W', 'ignore', '-c', 'import sys, pymupdf; p = pymupdf.open(sys.argv[1])[0]; print(max(l["bbox"][2] - l["bbox"][0] for b in p.get_text("dict")["blocks"] for l in b["lines"]))', pdf], { encoding: 'utf8', windowsHide: true }));
    const mar = (k) => Number(d.xml.match(new RegExp(`<w:pgMar [^>]*w:${k}="(\\d+)"`))[1]);
    const ind = (k) => Number((paraWith(d.xml, 'HARBOURMASTER').match(new RegExp(`<w:ind [^>]*w:${k}="(-?\\d+)"`)) || [0, 0])[1]);
    const room = (Number(d.xml.match(/<w:pgSz w:w="(\d+)"/)[1]) - mar('left') - mar('right') - ind('left') - ind('right')) / 20;
    expect(`${name}: the paragraph is wider than its widest line, so a wider font does not break a word`, room >= widest + 4, `${room} against ${widest}`);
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

  console.log('a table that runs over page breaks');
  {
    // the debug log of the conversion, the rows of each table of the PDF, and the bottom margin of each section in points
    const convertParts = async (name, pages) => {
      const pdf = draw(`parts-${name.replace(/\W+/g, '-')}`, 'parts', JSON.stringify(pages)), file = path.join(dir, 'parts.docx');
      const r = spawnSync(engines.pdf, ['-W', 'ignore', scriptPath('pdf_to_docx.py'), pdf, file], { encoding: 'utf8', env: { ...process.env, POMELO_DEBUG: '1' }, windowsHide: true });
      const { xml, text, rels, zip } = await read(file);
      const tables = xml.match(/<w:tbl>.*?<\/w:tbl>/gs).filter((t) => t.includes('<w:tblStyle')).map((t) => t.match(/<w:tr>.*?<\/w:tr>/gs));
      const margins = [...xml.matchAll(/<w:pgMar [^>]*w:bottom="(\d+)"/g)].map((m) => m[1] / 20);
      const said = (String(r.stderr).match(/pages .*table.*/g) || []).join('; ');
      const above = {};                                                       // the header of each kind that the last section names
      for (const [, kind, id] of xml.slice(xml.lastIndexOf('<w:sectPr')).matchAll(/<w:headerReference w:type="(\w+)" r:id="(\w+)"/g)) {
        above[kind] = await zip.file(`word/${new RegExp(`Id="${id}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${id}"`).exec(rels).slice(1).find(Boolean)}`).async('string');
      }
      return { xml, text, tables, margins, said, above, summary: `${tables.map((rows) => `${rows.length} rows, ${headers(rows)} headers`).join(' | ')} | margins ${margins.join(' ')} | ${said}` };
    };
    const headers = (rows) => rows.filter((r) => r.includes('<w:tblHeader/>')).length;
    const entries = (rows) => rows.map((r) => (/>entry (\d+)</.exec(r) || [])[1]).filter(Boolean).join();
    const numbers = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i).join();
    const last = { rows: 5 }, bare = { head: null };

    // [what, its pages, how many rows of the table are not entries, how many of them Word repeats, the bottom margins between which every row stays on its page]
    for (const [what, pages, extra, repeat, low, high] of [
      ['three pages under a repeated header', [{}, {}, last], 1, 1, 38, 62],
      ['two pages without a header', [{ ...bare, rows: 30 }, { ...bare, rows: 5 }], 0, 0, 38, 62],
      ['a header on the first page only', [{}, { ...bare, rows: 5 }], 1, 0, 38, 62],
      ['a heading above the table on the first page, text under it on the last', [{ before: 'Payments of the year', rows: 27 }, {}, { ...last, after: 'Checked by the office' }], 1, 1, 38, 62],
      ['columns 1.5 pt apart', [{}, { left: 61.5, rows: 5 }], 1, 1, 38, 62],
      ['pages that end well above the foot of the sheet', [{ rows: 25 }, { rows: 25 }, last], 1, 1, 134, 158],
      ['low rows, which Word sets a quarter of a point higher', [{ high: 15, rows: 47 }, { high: 15, rows: 5 }], 1, 1, 34.8, 50],
      ['a later header with a little room under it', [{}, { gap: 3, rows: 5 }], 1, 1, 38, 62],
      ['a row with the words of the header but not its look', [{}, { dark: false, rows: 5 }], 2, 0, 38, 62],
    ]) {
      const t = await convertParts(what, pages);
      const total = pages.reduce((n, p) => n + (p.rows ?? 29), 0);
      expect(`${what}: one table in one section, every row once and in order`, t.tables.length === 1 && entries(t.tables[0]) === numbers(1, total) && t.margins.length === 1, t.summary);
      expect(`${what}: ${repeat ? 'one header, which Word repeats' : 'no row is repeated'}`, headers(t.tables[0]) === repeat && t.tables[0].length === total + extra, t.summary);
      expect(`${what}: the bottom margin keeps every row on its page`, t.margins[0] > low && t.margins[0] < high, t.summary);
      expect(`${what}: the rest of the text is there`, !missingFrom(t.text, pages.flatMap((p) => [p.before, p.after]).filter(Boolean)).length);
    }

    const shaded = await convertParts('shaded', [{ shade: true }, { shade: true, rows: 6 }]);
    const [, ...rows] = shaded.tables[0];
    expect('every second row keeps its colour when a later page starts on the other one', rows.length === 35 && rows.slice(29).every((r, i) => r.includes(i % 2 ? 'w:fill="E5EDFF"' : 'w:fill="auto"')), shaded.summary);

    const chain = await convertParts('a chain', [{}, { rows: 5, after: 'Now the second list', then: [{ cols: [200, 270], head: ['Name', 'Where'], rows: 20 }] }, { cols: [200, 270], head: ['Name', 'Where'], rows: 5 }]);
    expect('a page that ends one table and starts the next: two tables, each over its page break, in one section', chain.margins.length === 1
      && chain.tables.map(entries).join('|') === `${numbers(1, 34)}|${numbers(35, 59)}` && chain.tables.every((t) => headers(t) === 1), chain.summary);

    const tenth = await convertParts('a tenth page', [...Array.from({ length: 8 }, (_, i) => ({ foot: `Page ${i + 1}`, before: 'Contents', after: 'A page of text', ...bare, rows: 0 })), { foot: 'Page 9' }, { foot: 'Page 10', rows: 5 }]);
    expect('a page number that gets a digit more is still the same footer', tenth.tables.length === 1 && tenth.margins.length === 9, tenth.summary);

    // [what, its pages, what the log says]
    for (const [what, pages, why] of [
      ['columns 4 pt apart', [{}, { left: 64, rows: 5 }], 'the columns differ'],
      ['other columns', [{}, { cols: [120, 150, 100, 100], rows: 5 }], 'the columns differ'],
      ['the same columns under another header', [{}, { head: ['Name', 'Place', 'Price'], rows: 5 }], 'the second table has a header of its own'],
      ['a landscape page', [{}, { size: [842, 595], rows: 5 }], 'the pages have other sizes'],
      ['a first page with room for more rows', [{ rows: 12 }, {}], 'the next row had room on the page'],
      ['a page with a footnote', [{ before: 'Payments of the year', rows: 26, note: 'The method is set out in the annual report.' }, { rows: 5 }], 'a page has footnotes'],
      ['rows lower than a line of their text', [{ high: 10, rows: 70 }, { high: 10, rows: 5 }], 'the rows would not stay on their pages'],
    ]) {
      const t = await convertParts(what, pages);
      expect(`${what}: two tables on pages of their own, and the log says why`, t.tables.length === 2 && t.margins.length === 2 && t.said === `pages 1 and 2: table not joined, ${why}`, t.summary);
    }

    const words = (xml = '') => xml.replace(/<w:instrText[^>]*> (\w+) <\/w:instrText>.*?w:fldCharType="end"\/>/gs, '<w:t>{$1}</w:t>').replace(/<\/w:p>|<w:tab\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const bank = (line, more = {}) => ({ y: 170, rows: 24, mast: [[60, 100, 'Harbour Bank'], [400, 100, 'Account 1234 5678'], [400, 116, line]], art: [[60, 130, 535, 134]], ...more });
    const occursOnce = (xml, text) => xml.split(text).length === 2;

    const letter = await convertParts('a masthead on every page', [bank('Page 1 of 3'), bank('Page 2 of 3'), bank('Page 3 of 3', { rows: 5, after: 'Checked by the office' })]);
    expect('a masthead on every page: one table in one section, every row once and in order', letter.tables.length === 1 && letter.margins.length === 1 && entries(letter.tables[0]) === numbers(1, 53) && headers(letter.tables[0]) === 1, letter.summary);
    expect('a masthead on every page: Word repeats it as the header of the later pages, with their numbers', /Harbour Bank/.test(words(letter.above.default)) && /Account 1234 5678/.test(words(letter.above.default)) && /Page \{PAGE\} of \{NUMPAGES\}/.test(words(letter.above.default)), words(letter.above.default));
    expect('a masthead on every page: the first page keeps its own, and the text has it once', letter.xml.includes('<w:titlePg/>') && !/Harbour/.test(words(letter.above.first)) && occursOnce(letter.xml, 'Harbour Bank'), words(letter.above.first));
    expect('a masthead on every page: its band is in the header once', letter.above.default.split('<w:drawing>').length === 2, letter.summary);

    const sheetOf = (no, more) => bank('Kept for seven years', { mast: [...bank('').mast.slice(0, 2), [450, 40, `Sheet ${no}`]], ...more });
    const offset = await convertParts('numbers from 41', [sheetOf(41), sheetOf(42, { rows: 5 }), { ...bare, rows: 0, before: 'Contents' }]);
    const starts = [...offset.xml.matchAll(/<w:pgNumType w:start="(\d+)"\/>/g)].map((m) => m[1]).join();
    expect('page numbers that start at 41: they count on from there, and the pages after the table count as before', offset.tables.length === 1 && offset.margins.length === 2 && starts === '41,3', `${starts} | ${offset.summary}`);

    const later = await convertParts('a heading that says it goes on', [{ before: 'Payments of the year', rows: 28 }, { before: 'Payments of the year (continued)', rows: 5 }]);
    expect('a heading that says it goes on: one table, and the heading is the header of the later page', later.tables.length === 1 && entries(later.tables[0]) === numbers(1, 33) && words(later.above.default) === 'Payments of the year (continued)', `${words(later.above.default)} | ${later.summary}`);

    const early = await convertParts('an advert under the table', [bank('Page 1 of 3', { rows: 14, photo: [60, 580, 535, 770] }), bank('Page 2 of 3'), bank('Page 3 of 3', { rows: 5 })]);
    const broken = early.tables[0].findIndex((r) => r.includes('<w:pageBreakBefore/>'));
    expect('an advert under the table: Word is told to break the table there', early.tables.length === 1 && entries(early.tables[0]) === numbers(1, 43) && broken === 15 && occursOnce(early.xml, '<w:pageBreakBefore/>'), `${broken} | ${early.summary}`);
    expect('an advert under the table: it stays on the page of the rows above it', early.xml.split('<w:pageBreakBefore/>').map((part) => part.split('<wp:anchor ').length - 1).join() === '1,0' && !early.above.default.includes('<wp:anchor '), early.summary);

    const news = await convertParts('columns of text above the table', [bank('Page 1 of 3', { y: 330, news: 150, rows: 9, photo: [60, 610, 535, 770] }), bank('Page 2 of 3'), bank('Page 3 of 3', { rows: 5 })]);
    const kinds = [...news.xml.matchAll(/<w:sectPr.*?<\/w:sectPr>/gs)].map(([sect]) => `${/<w:type w:val="(\w+)"/.exec(sect)[1]}${sect.includes('<w:titlePg/>') ? ' with a first header' : ''}`);
    expect('columns of text above the table: the table goes on over the pages in the section that follows them', news.tables.length === 1 && entries(news.tables[0]) === numbers(1, 38)
      && kinds[0] === 'nextPage with a first header' && kinds.length > 1 && kinds.slice(1).every((kind) => kind === 'continuous'), `${kinds.join(', ')} | ${news.summary}`);

    const mark = await convertParts('a mark in the margin', [bank('Page 1 of 2'), bank('Page 2 of 2', { rows: 5, art: [...bank().art, [20, 300, 40, 304]] })]);
    expect('a drawing that only the later page has: it goes with the rows of that page, not into the header', mark.tables.length === 1 && mark.tables[0].slice(25).join('').includes('<wp:anchor ') && !mark.above.default.includes('<wp:anchor '), mark.summary);

    const apart = await convertParts('another heading', [bank('Page 1 of 2'), bank('Page 2 of 2', { rows: 5, before: 'Payments of the next year' })]);
    expect('a masthead with a new heading under it: the tables stay two', apart.tables.length === 2 && apart.margins.length === 2 && !apart.xml.includes('<w:titlePg/>'), apart.summary);

    const six = await convertParts('six', ['Rent', 'Food', 'Travel', 'Books', 'Repairs', 'Gifts'].map((before) => ({ before, rows: 27 })));
    expect('six tables under headings of their own stay six', six.tables.length === 6 && six.margins.length === 6 && !six.said, six.summary);
  }

  console.log('a table with rules across it and none down it');
  {
    const ledger = async (name, pages) => {
      const [file] = await convert.convertFile(draw(`ledger-${name.replace(/\W+/g, '-')}`, 'ledger', JSON.stringify(pages)), 'docx');
      const { xml, text } = await read(file);
      fs.rmSync(file);
      const cells = (row) => row.match(/<w:tc>.*?<\/w:tc>/gs).map((c) => c.replace(/<w:br\/>|<\/w:p>(?=<w:p>)/g, ' / ').replace(/<[^>]+>/g, '').trim());
      const tables = (xml.match(/<w:tbl>.*?<\/w:tbl>/gs) || []).map((t) => t.match(/<w:tr>.*?<\/w:tr>/gs).map((r) => cells(r).join(' | ')));
      return { xml, text, tables, summary: tables.map((t) => t.join(' // ')).join(' ### ') || 'no table' };
    };
    const heading = 'Date | Description | Paid out | Paid in | Balance';
    const rows = ['1 May | Balance brought forward |  |  | 500.00', '2 May | Card payment / Corner shop / Reference 7001 | 12.50 |  | 487.50', ' | Salary |  | 1,300.00 | 1,787.50', '9 May | Rent | 900.00 |  | 887.50'];
    const all = [heading, ...rows].join(' // ');
    const plain = [['1 May', 'Card payment', '12.50', '', '487.50'], ['2 May', 'Salary', '', '1,300.00', '1,787.50'], ['9 May', 'Rent', '900.00', '', '887.50'], ['12 May', 'Books', '20.00', '', '867.50']];

    // [what, how it is drawn, the rows of its table]
    for (const [what, page, wanted] of [
      ['rules above and below the heading and at the end', { before: 'Statement of May', after: 'Kept for seven years' }, all],
      ['no rule above the heading', { top: false }, all],
      ['a shaded heading and a rule under each row', { shade: true, lines: 'all' }, all],
      ['a heading in two languages', { head: [['Tarikh', 'Urus niaga', 'Debit', 'Kredit', 'Baki'], ['Date', 'Transaction', 'Debit', 'Credit', 'Balance']] }, ['Tarikh / Date | Urus niaga / Transaction | Debit / Debit | Kredit / Credit | Baki / Balance', ...rows].join(' // ')],
      ['a total under the last rule', { lines: [-2], rows: [...plain, ['Total', '', '932.50', '1,300.00', '']] }, [heading, ...plain.map((r) => r.join(' | ')), 'Total |  | 932.50 | 1,300.00 |'].join(' // ')],
      ['labels without a heading', { cols: [[60, 'l'], [400, 'r'], [535, 'r']], head: [['', 'This year', 'Last year']], rows: [['Income', '4,000', '3,500'], ['Costs', '1,000', '900'], ['Tax', '700', '610']] }, ' | This year | Last year // Income | 4,000 | 3,500 // Costs | 1,000 | 900 // Tax | 700 | 610'],
    ]) {
      const d = await ledger(what, [page]);
      expect(`${what}: one table with a row for each entry, and every figure in its column`, d.tables.length === 1 && d.tables[0].map((r) => r.trim()).join(' // ') === wanted.split(' // ').map((r) => r.trim()).join(' // '), d.summary);
      expect(`${what}: the rest of the page stays outside the table`, !missingFrom(d.text, [page.before, page.after].filter(Boolean)).length && !/Statement of May|seven years/.test(d.summary), d.summary);
    }

    const shape = (await ledger('its look', [{}])).xml.match(/<w:tbl>.*?<\/w:tbl>/s)[0];
    expect('the amounts are set flush right and the rules are borders of the cells', (shape.match(/<w:jc w:val="right"\/>/g) || []).length >= 8 && /<w:top w:val="single"/.test(shape) && /<w:bottom w:val="single"/.test(shape) && !/<w:(?:left|right) w:val="single"/.test(shape), shape.slice(0, 300));

    const month = (from, n) => Array.from({ length: n }, (_, i) => [`${from + i}`, `Payment ${from + i}`, `${from + i}.00`, '', `${1000 - from - i}.00`]);
    const two = await ledger('two pages', [{ y: 60, rows: month(1, 57) }, { y: 60, rows: month(58, 8) }]);
    expect('a list over two pages: one table with every entry once and in order', two.tables.length === 1 && two.tables[0].slice(1).map((r) => r.split(' | ')[0]).join() === month(1, 65).map((r) => r[0]).join(), two.summary.slice(0, 300));

    const wide = month(1, 57).map((r, i) => (i === 20 ? [r[0], 'Payment to the harbour office for the mooring', ...r.slice(2)] : r));
    const uneven = await ledger('columns between other texts', [{ y: 60, rows: wide }, { y: 60, rows: month(58, 8) }]);
    expect('a list whose text reaches further on one page: still one table', uneven.tables.length === 1 && uneven.tables[0].length === 66, uneven.summary.slice(0, 300));

    const drawn = await ledger('labels at points', [{ labels: 18 }]);
    expect('labels set at points of the page: they stay where they are, and the list above them is a table', drawn.tables.length === 1 && drawn.tables[0].map((r) => r.trim()).join(' // ') === all.split(' // ').map((r) => r.trim()).join(' // ')
      && (drawn.xml.match(/<wp:anchor |<w:framePr /g) || []).length >= 18, `${(drawn.xml.match(/<wp:anchor |<w:framePr /g) || []).length} placed | ${drawn.summary}`);

    // [what, how it is drawn]: what stands between rules and is no ledger
    const words = [['North', 'The river path\nis closed', 'Use the bridge\nby the mill'], ['South', 'The gate opens\nat eight', 'Ask the porter\nfor a key'], ['West', 'Mind the steps\nin the rain', 'Hold the rail\non the left']];
    for (const [what, page] of [
      ['columns of running text', { cols: [[60, 'l'], [180, 'l'], [380, 'l']], head: [['Side', 'What to know', 'What to do']], rows: words }],
      ['rules that belong to the figures only, their labels beside them', { x0: 330, cols: [[60, 'l'], [380, 'r'], [450, 'r'], [535, 'r']], head: [['', 'Spring', 'Summer', 'Autumn']], rows: plain.map((r, i) => [r[1], '1,200', '1,300', `1,40${i}`]) }],
    ]) {
      const d = await ledger(what, [page]);
      const texts = page.rows.flat().flatMap((t) => t.split('\n'));
      expect(`${what}: not made a table, and no word is lost`, !d.tables.length && !missingFrom(d.text, texts).length, d.summary);
    }
  }

  console.log('a box drawn over a table');
  {
    const cells = (row) => row.match(/<w:tc>.*?<\/w:tc>/gs).map((c) => c.replace(/<[^>]+>/g, '').trim()).join(' | ');
    const over = async (name, how) => {
      const [file] = await convert.convertFile(draw(`over-${name.replace(/\W+/g, '-')}`, 'noteover', JSON.stringify(how)), 'docx');
      const d = await read(file);
      const notes = [...d.xml.matchAll(/<wp:anchor (?:(?!<\/wp:anchor>).)*?<w:txbxContent>(.*?)<\/w:txbxContent>/gs)].map((m) => m[1]);
      const tables = d.xml.replace(/<w:drawing>.*?<\/w:drawing>/gs, '').match(/<w:tbl>.*?<\/w:tbl>/gs) || [];
      const rows = tables.map((t) => t.match(/<w:tr>.*?<\/w:tr>/gs).map(cells).join(' // ')).join(' ### ');
      return { ...d, notes, rows, summary: `${rows} | notes: ${notes.map((n) => n.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).join(' ### ') || 'none'}` };
    };
    const all = 'Shop | March | June // Harbour | 140 | 151 // Station | 82 | 79 // Market | 64 | 70 // Airport | 33 | 38';
    const words = ['Note. The figures of June were counted again after the move', 'and are the ones to use in the report of the year.'];
    const tint = [0.91, 0.94, 0.95];
    for (const [what, how] of [
      ['a tinted note with round corners over the last rows', { at: [60, 195, 540, 262], fill: tint, round: 0.15, words }],
      ['a white note with a border', { at: [60, 195, 540, 262], fill: [1, 1, 1], border: [0.3, 0.3, 0.3], words }],
      ['a note with a bar along its left edge', { at: [60, 195, 540, 262], fill: tint, bar: true, words }],
      ['a note with a drawing on it, over a part of two columns', { at: [150, 165, 345, 222], fill: tint, dot: true, words: ['Counted again in June', 'after the move'] }],
    ]) {
      const d = await over(what, how);
      expect(`${what}: the table keeps its rows and columns, with the text under the note`, d.rows === all, d.summary);
      expect(`${what}: its words are whole in one shape`, d.notes.length === 1 && !missingFrom(d.notes[0].replace(/<[^>]+>/g, ''), [how.words.join('')]).length, d.summary);
      expect(`${what}: no floating drawing inside the shape, which Word cannot save as PDF`, d.notes.length === 1 && !d.notes[0].includes('<wp:anchor'), d.summary);
      expect(`${what}: nothing is written twice`, [...how.words, 'Station', 'Market', 'Airport'].every((w) => squash(d.text).split(squash(w)).length === 2), d.text);
    }
    // [what, how it is drawn, the row its words are in]: grounds that belong to the table
    for (const [what, how, row] of [
      ['a ground that fills two whole rows', { at: [60, 180, 540, 240], fill: tint, words: ['Counted again in June', 'after the move'] }, 2],
      ['a chip as high as its line of text', { at: [300, 153, 360, 167], fill: tint, down: 10, words: ['recount'] }, 1],
    ]) {
      const d = await over(what, how);
      expect(`${what}: stays in the table`, !d.notes.length && !missingFrom(d.rows.split(' // ')[row] || '', how.words.slice(0, 1)).length, d.summary);
    }
  }

  console.log('bars over the days of a calendar');
  {
    const cells = (row) => row.match(/<w:tc>.*?<\/w:tc>/gs).map((c) => {
      const bars = [...c.matchAll(/<w:txbxContent>(.*?)<\/w:txbxContent>/gs)].map((m) => `[${m[1].replace(/<[^>]+>/g, '').trim()}]`);
      return [...bars, c.replace(/<w:drawing>.*?<\/w:drawing>/gs, '').replace(/<[^>]+>/g, '').trim()].join('');
    }).join(' | ');
    const planner = async (name, how) => {
      const [file] = await convert.convertFile(draw(`planner-${name.replace(/\W+/g, '-')}`, 'planner', JSON.stringify(how)), 'docx');
      const d = await read(file);
      return { ...d, rows: (d.xml.match(/<w:tbl[ >].*?<\/w:tbl>/gs) || []).map((t) => t.match(/<w:tr>.*?<\/w:tr>/gs).map(cells).join(' // ')).join(' ### ') };
    };
    const events = [[1, 3, 0, 0, 'Site survey'], [2, 4, 1, 0, 'Spring sale'], [3, 3, 1, 1, 'Board meeting'], [0, 1, 2, 0, 'Year-end close']];
    const week = 'Call Rafael | [Site survey]11 | 12 | 13 | 14 // 15Call Ola | 16 | [Spring sale]17 | [Board meeting]18 | 19 // [Year-end close]20Call Jin | 21 | 22 | 23 | 24';
    for (const [what, how] of [['days drawn as cells', {}], ['days between rules', { rules: true }], ['bars with square corners', { square: true }]]) {
      const d = await planner(what, { events, ...how });
      expect(`${what}: a row for each week, and each bar in one piece in the day it starts`, d.rows === `10${week}`, d.rows);
      expect(`${what}: every bar is written once`, events.every((e) => d.text.split(e[4]).length === 2), d.text);
      const wide = [...d.xml.matchAll(/<wp:extent cx="(\d+)"[^>]*>(?:(?!<\/wp:anchor>).)*<w:txbxContent>/gs)].map((m) => Math.round(m[1] / 12700));
      expect(`${what}: a bar is as wide as its days`, String(wide) === '416,416,136,276', String(wide));
    }
    for (const [what, how] of [['bars cut off at the end of their first day', { events, clip: true }], ['a band with a word for each of its days', { events: [[0, 3, 1, 0, 'Early|Late|Night|Rest']] }]]) {
      const d = await planner(what, how);
      expect(`${what}: no bar over several days`, !d.xml.includes('<w:txbxContent>') && how.events.every((e) => e[4].split('|').every((w) => d.text.split(w).length === 2)), d.rows);
    }
  }

  console.log('ruled tables that are easy to miss');
  {
    const cells = (row) => row.match(/<w:tc>.*?<\/w:tc>/gs).map((c) => c.replace(/<[^>]+>/g, '').trim()).join('|');
    const ruled = async (name, how) => {
      const [file] = await convert.convertFile(draw(`ruled-${name.replace(/\W+/g, '-')}`, 'ruled', JSON.stringify(how)), 'docx');
      const d = await read(file);
      return { ...d, tables: (d.xml.match(/<w:tbl>(?:(?!<w:tbl>).)*?<\/w:tbl>/gs) || []).map((t) => t.match(/<w:tr>.*?<\/w:tr>/gs).map(cells)) };
    };
    const at = [60, 220, 380, 540];
    const stock = [['Shop', 'March', 'June'], ['Harbour', '140', '151'], ['Station', '82', '79'], ['Market', '64', '70'], ['Airport', '33', '38']];
    const blank = Array(7).fill(['', '', '']);
    const hours = ['9:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];
    // [what, how it is drawn]
    for (const [what, how] of [
      ['all rules in one drawing', { rows: stock, once: true }],
      ['a log with nothing in it yet', { rows: [['Date', 'Work done', 'Name'], ...blank] }],
      ['a list of questions with room for the marks', { at: [60, 200, 300], rows: [['Question', 'Mark'], ...hours.map((h, i) => [`No ${i + 1}`, ''])] }],
      ['a timetable to fill in', { rows: [['', 'Monday', 'Tuesday'], ...hours.map((h) => [h, '', ''])] }],
      ['a table on a panel', { rows: stock, panel: [40, 110, 560, 300] }],
      ['one row in the middle of a panel', { rows: [['Signature', 'Date', 'Occupation']], panel: [40, 110, 560, 214] }],
      ['words on a ground of their own', { rows: stock, code: [[1, 0, 63, [63, 105]], [2, 1, 223, [223, 240]]] }],
      ['words whose ground is cut to a piece', { rows: stock, code: [[1, 1, -90, [223, 246]], [3, 1, 20, [223, 241]]] }],
    ]) {
      const d = await ruled(what, { at, ...how });
      expect(`${what}: one table with every row and cell`, d.tables.some((t) => t.join(' // ') === how.rows.map((r) => r.join('|')).join(' // ')), JSON.stringify(d.tables));
      const words = [...how.rows.flat().filter(Boolean), ...(how.panel ? ['Sign here'] : []), 'What the visitors were told in May', 'The next visit is in September.'];
      expect(`${what}: nothing is lost`, !missingFrom(d.text, words).length, missingFrom(d.text, words).join(' | '));
      if (how.code) expect(`${what}: the ground is the shading of the words`, (d.xml.match(/<w:shd [^>]*w:fill="E5EBF5"\/>/g) || []).length === 2 && !d.xml.includes('<wp:anchor'), (d.xml.match(/<w:shd [^>]*>/g) || []).join(' '));
    }
    for (const [what, panel, front] of [['a row on a panel', [40, 110, 560, 214], '0'], ['a row on paper', null, '1']]) {
      const d = await ruled(`${what} with a mark`, { at, rows: [['Signature', 'Date', 'Occupation']], panel, dot: [320, 162] });
      const placed = [...d.xml.matchAll(/behindDoc="(\d)"(?:(?!<\/wp:anchor>).)*<pic:pic>/gs)].map((m) => m[1]).join();
      expect(`${what}: a mark in a cell lies ${front === '0' ? 'in front of the panel, which would cover it' : 'behind the text'}`, placed === front, placed);
    }
    const puzzle = await ruled('a crossword', { at: [60, 90, 120, 150, 180, 210, 240, 270], rows: ['1  2   ', '   3  4', ' 5     ', '    6  ', '7      ', '  8  9 ', '       '].map((r) => [...r].map((c) => c.trim())) });
    expect('a crossword: its squares are not a table', !puzzle.tables.length, JSON.stringify(puzzle.tables));
  }

  console.log('what stands in Word takes no more room than in the PDF');
  {
    const loose = async (name, how) => read((await convert.convertFile(draw(`loose-${name}`, 'loose', JSON.stringify(how)), 'docx'))[0]);
    const number = (xml, of) => Number((new RegExp(`w:${of}="(-?\\d+)"`).exec(xml) || [])[1] || 0);
    const lead = [[60, 90, 10, 'The office reads every form twice before the panel meets on Monday.'], [60, 104, 10, 'It then writes to the applicant within a week of that day, by post.']];

    let d = await loose('figures', {
      lines: [[60, 152, 540, 152]],
      text: [...lead, ...['2%', '1%', '0%', '3%'].map((t, i) => [60 + 130 * i, 190, 40, t]), ...['INDEX', 'SOURCES', 'PRINTS', 'STUDENTS'].map((t, i) => [60 + 130 * i, 210, 9, t])],
    });
    expect('large figures side by side under a rule that touches them: one line', parasOf(d.xml).includes('2%1%0%3%') && parasOf(d.xml).includes('INDEXSOURCESPRINTSSTUDENTS'), parasOf(d.xml).join(' | '));

    const charges = [['28 Nov to 27 Dec', '0400123456', 'Test charge with a pro rata'], ['28 Nov to 27 Dec', '0400123456', 'Test charge'], ['29 Nov to 30 Dec', '0400123456', 'Another one']];
    d = await loose('charges', { text: [...lead, [60, 150, 15, 'Other charges and credits of the month of May'], ...charges.flatMap((row, r) => row.map((t, c) => [[60, 148, 250][c], 161 + 10.5 * r, 10, t])), [60, 222.5, 10, 'What follows the list.']] });
    const paras = d.xml.match(/<w:p[ >].*?<\/w:p>/gs);
    const at = (words) => paras.findIndex((p) => textOf(p).includes(words));
    expect('a list set so tightly that its lines touch: each entry is one line', charges.every((row) => parasOf(d.xml).includes(row.join(''))), parasOf(d.xml).join(' | '));
    const tall = paras.slice(at('Other charges'), at('What follows') + 1).reduce((sum, p, i) => sum + (i && number(p, 'before')) + number(p, 'line'), 0) / 20;
    expect('and the gap under it gives back what its lines take beyond the PDF', Math.abs(tall - 91.5) < 2, `${tall} pt from the heading to the line under the list, not 91.5`);

    const columns = [['The office opened in May and', 'was moved to the harbour in', 'June, where it still stands.'], ['Visitors come on Mondays to', 'hand in forms and to ask for', 'help with the longer ones.']];
    d = await loose('columns', { text: [...lead, [60, 150, 15, 'What the harbour office does for the people of the town'], ...columns.flatMap((lines, c) => lines.map((t, r) => [60 + 160 * c, 161 + 10.5 * r, 10, t]))] });
    expect('columns of text set just as tightly: one is read to its end before the next', columns.flat().every((t, i, all) => d.text.includes(t) && (!i || d.text.indexOf(t) > d.text.indexOf(all[i - 1]))), parasOf(d.xml).join(' | '));

    d = await loose('mark', { text: [...lead, [60, 150, 11, 'A form that is late (by a week or more),'], [249.5, 144, 7, ' '], [251.5, 150, 11, 'is read by the panel in the month'], [60, 163.4, 11, 'after it came in, and the applicant hears of it by post within a week of that day.']] });
    expect('a line that goes on after the raised blank of a note mark is one line', !d.xml.includes('<w:tbl>') && parasOf(d.xml).some((p) => p.includes('(by a week or more), is read by the panel in the month')), parasOf(d.xml).join(' | '));

    const sources = [['[54]', 'A. Dhar and G. Mandal, Letters on the harbour, volume 388 of 1996, page 51;'], ['[55]', 'D. Birmingham, I. Sachs and S. Sen, The office and its forms.'], ['[56]', 'M. Cvetic and F. Larsen, Reviews of the town, volume 56 of 1997, and later;']];
    d = await loose('sources', { text: sources.flatMap((row, r) => row.map((t, c) => [[60, 85][c], 100 + 13 * r, 10, t])) });
    expect('a numbered source that fills its line starts right after its number', ['A. Dhar', 'M. Cvetic'].every((w) => !/w:val="right"/.test(paraWith(d.xml, w)) && paraWith(d.xml, w).includes('<w:tab/>')), paraWith(d.xml, 'A. Dhar'));

    const ports = [['Port', 'Name'], ['21', 'FTP'], ['22', 'SSH'], ['23', 'Telnet'], ['25', 'SMTP'], ['53', 'DNS'], ['80', 'HTTP'], ['1099', 'RMI']];
    const grid = (xs, y, high) => [...ports, 0].map((_, r) => [xs[0], y + high * r, xs.at(-1), y + high * r]).concat(xs.map((x) => [x, y, x, y + high * ports.length]));
    d = await loose('ports', { lines: grid([60, 150, 300], 140, 12), text: [...ports.flatMap((row, r) => row.map((t, c) => [[66, 156][c], 150 + 12 * r, 10, t])), [60, 300, 10, 'What follows the ports.']] });
    const high = (d.xml.match(/<w:tr>.*?<\/w:tr>/gs) || []).map((row) => Math.max(number(row, 'trHeight w:val'), number(row, 'before') + number(row, 'line')));
    const down = (high.reduce((sum, h) => sum + h, 0) + number(paraWith(d.xml, 'What follows'), 'before')) / 20;
    expect('a table whose rows Word sets taller: the gap under it is smaller by as much', high.length === 8 && Math.abs(down - 149.2) < 2, `${down} pt from the top of the table to the line under it, not 149.2`);

    d = await loose('codes', { lines: grid([72, 107, 200], 140, 18), text: [...lead, ...ports.flatMap((row, r) => row.map((t, c) => [[77.5, 112][c], 153 + 18 * r, 11, t]))] });
    expect('a number as wide as its cell may use the padding of the cell, so Word does not break it', number(paraWith(d.xml, '1099'), 'right') < 0, paraWith(d.xml, '1099'));

    const seen = (xml) => textOf(shown(xml));
    const pictures = (xml) => (xml.match(/<wp:inline /g) || []).length;
    const page = [40, 54, 68].map((y) => [60, y, 10, 'The router sends each request to the expert that answers it best and soonest.']);
    d = await loose('short-map', { text: [...page, [60, 82, 10, 'The success rate is'], [152, 82, 10, 'pq', 'short'], [166, 82, 10, 'for each of the models.']] });
    expect('letters of mathematics whose text map lost their fifth digit are read as those letters', seen(d.xml).includes('\u{1D45D}\u{1D45E}') && !/[\uac00-\ud7ff](?![\udc00-\udfff])/.test(seen(d.xml)), seen(paraWith(d.xml, 'success rate')));

    const tight = 'we use it at\u00a0 all of the ten towns on the coast'.split(' ');
    d = await loose('tight', { text: tight.reduce(({ x, out }, w) => ({ x: x + 6 * w.length + 1.44, out: [...out, [x, 100, 10, w, 'typed']] }), { x: 60, out: [] }).out });
    expect('the narrow gaps between the words of a tight line are blanks, and none is added to a blank', seen(d.xml).includes(tight.join(' ').replace('\u00a0 ', '\u00a0')), JSON.stringify(seen(d.xml)));

    d = await loose('scripts', { text: [...page, [60, 82, 10, 'The length of the queue Q', 'cour'], [210.5, 78, 7, 'run'], [226, 82, 10, 'at each step is read here.', 'cour'], [210.5, 84.5, 7, 'n,t']] });
    expect('two scripts on one letter stay in its line', /queue Q(?:run|n,t){2}\s*at each step/.test(seen(paraWith(d.xml, 'length of the queue'))), seen(d.xml));

    d = await loose('over-title', { text: [[60, 82, 24, '1040', 'cour'], [120, 82, 12, 'Return of the year', 'cour'], [120, 69, 6, 'Department of the paper mill'], ...page.map(([x, y, ...t]) => [x, y + 100, ...t])] });
    expect('a small line over the second part of a title is not a script of it', !/Department/.test(seen(paraWith(d.xml, 'Return of the year'))), seen(paraWith(d.xml, 'Return of the year')));

    d = await loose('sum', { text: [...page, [200, 150, 11, 'x =', 'maths'], [222, 152, 16, '\u2211', 'sign'], [224, 164, 7, 'i=1', 'maths'], [226, 136, 7, 'n', 'maths'], [240, 150, 11, 'y', 'maths'], ...page.map(([x, y, ...t]) => [x, y + 160, ...t])] });
    expect('a sum sign without a text map is part of the picture of its equation, with its limits', pictures(d.xml) === 1 && !/i=1|x =/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml)}`);

    const spans = [1, 2, 3, 4, 5].map((n) => [`0.00${n}`, `[0.0${n} - 0.1${n}]`]);
    d = await loose('ruled', { lines: [[146, 112, 330, 112]], text: [[66, 107, 9, 'Router'], [150, 107, 9, 'Diff'], [240, 107, 9, 'Range'], ...spans.flatMap(([a, b], r) => [[66, 121 + 10 * r, 9, `Plan ${r}`], [150, 121 + 10 * r, 9, a, 'maths'], [240, 121 + 10 * r, 9, b, 'maths']]), ...page.map(([x, y, ...t]) => [x, y + 200, ...t])] });
    expect('the rule under the heads of a table is not a fraction bar: its figures stay text', !pictures(d.xml) && spans.flat().every((t) => seen(d.xml).includes(t)), `${pictures(d.xml)} pictures`);

    const fraction = (x) => [[x - 19, 126, 9, 'R =', 'maths'], [x, 119, 9, 'a+b', 'maths'], [x, 132, 9, 'c+d', 'maths']];
    d = await loose('tall-row', { lines: [[198, 123, 216, 123], [298, 123, 316, 123]], text: [...page, [60, 126, 9, 'Both rates'], ...fraction(200), ...fraction(300), ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    const row = paraWith(d.xml, 'Both rates');
    expect('a row of short pieces is as tall as the pictures of equations in it, and the gap above it is what is left', pictures(row) === 2 && number(row, 'line') > 400 && number(row, 'before') < 900, `${pictures(row)} pictures, ${number(row, 'before')} before, ${number(row, 'line')} high`);

    d = await loose('pixel-bar', { pixels: [[198, 122.8, 216, 123.3]], text: [...page, [200, 119, 9, 'a+b', 'maths'], [200, 132, 9, 'c+d', 'maths'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('a fraction bar stored as an image of one pixel joins what stands over and under it', pictures(d.xml) === 1 && !/a\+b|c\+d/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 300)}`);

    d = await loose('brackets', { lines: [[198, 123, 216, 123]], text: [...page, [178, 126, 9, 'ln', 'maths'], [192, 117, 9, '(', 'tall'], [200, 119, 9, 'a+b', 'maths'], [200, 132, 9, 'c+d', 'maths'], [220, 126, 9, '+ 1', 'maths'], [236, 117, 9, ')', 'tall'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('large brackets that hang from a line above the equation stay in its picture', pictures(d.xml) === 1 && !/[()]|ln|\+ 1/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 300)}`);

    d = await loose('deep-foot', { lines: [[198, 123, 242, 123]], text: [...page, [228, 119, 9, 'V', 'maths'], [199, 130, 9, '(', 'tall'], [205, 138, 9, 'exp(z + 1)', 'maths'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('what stands under a fraction bar beside a large sign, with its foot below that of the sign, stays in the picture with what is over the bar', pictures(d.xml) === 1 && !/V|exp\(/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 300)}`);

    d = await loose('pixel-rule', { pixels: [[198, 122.8, 242, 123.3]], text: [...page, [214, 119, 9, 'V', 'maths'], [200, 132, 9, 'c+d = fixed'], ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    expect('a rule stored as an image of one pixel is drawn when it is in no equation', d.xml.includes('<wp:anchor'), textOf(d.xml).slice(230, 300));

    d = await loose('close', { lines: [[198, 123, 216, 123]], text: [...page, ...fraction(200), ...page.map(([x, y, ...t]) => [x, y + 100, ...t])] });
    const points = (/<wp:inline .*?<wp:extent cx="\d+" cy="(\d+)"/s.exec(d.xml) || [])[1] / 12700;
    expect('the picture of an equation ends where the equation does, without the tops of the letters of the line under it', points > 15 && points < 20.5, `${points} pt high`);

    const about = (more, lines = []) => ({ lines, text: [...page, ...more, ...page.map(([x, y, ...t]) => [x, y + 120, ...t])] });
    const runs = (xml, word) => [...paraWith(shown(xml), word).matchAll(/<w:r>.*?<\/w:r>/gs)].map(([r]) => ({ text: textOf(r), size: number(r, 'sz'), up: (/vertAlign w:val="(\w+)"/.exec(r) || [])[1] }));

    d = await loose('raised', about([[60, 110, 10, 'The rate of the pair is'], [168, 110, 10, 'x', 'maths'], [173, 112, 7, 'i', 'maths'], [180, 110, 10, 'y', 'maths'], [185, 106, 7, '2', 'maths'], [194, 110, 10, 'for each of the models.']]));
    const small = runs(d.xml, 'rate of the pair').filter((r) => r.up);
    expect('scripts of a formula in a sentence are Word sub- and superscripts in the size of their line, which gets no taller', small.map((r) => r.text.trim() + r.up).join() === 'isubscript,2superscript'
      && small.every((r) => [0, 20].includes(r.size)) && !paraWith(d.xml, 'rate of the pair').includes('w:position'), JSON.stringify(small));

    d = await loose('step', about([[60, 112, 14, '3'], [74, 109, 10, 'Write to the office with the same words.']]));
    expect('a sentence beside a larger number is no superscript', !runs(d.xml, 'Write to the office').some((r) => r.up && r.text.includes('office')), JSON.stringify(runs(d.xml, 'Write to the office')));

    d = await loose('signs', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'a', 'maths'], [144, 110, 10, '\u2265', 'renamed'], [156, 110, 10, 'b', 'maths'], [164, 110, 10, 'in the town.']]));
    expect('a sign whose text map gives a letter is read by the name of its glyph', seen(d.xml).includes('a \u2265 b'), seen(paraWith(d.xml, 'It holds')));

    d = await loose('hat', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'a', 'maths'], [139.6, 110, 10, ' and', 'maths'], [161, 107.4, 10, '\u02c6', 'letters'], [160, 110, 10, 'd', 'maths'], [165, 110, 10, ' in the town.', 'maths']]));
    expect('a raised accent stays with its letter', /and\s*\u02c6\s*d in the town/.test(seen(d.xml)), seen(paraWith(d.xml, 'It holds')));

    d = await loose('crossed', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'a', 'maths'], [142, 110, 10, '|=', 'letters'], [156, 110, 10, 'b', 'maths'], [164, 110, 10, 'in the town.']]));
    expect('a stroke before the sign it crosses out is one sign with it', seen(d.xml).includes('\u2260') && !seen(d.xml).includes('\u0338'), seen(paraWith(d.xml, 'It holds')));

    d = await loose('gaps', about([[60, 110, 10, 'It holds for all'], [135, 110, 10, 'k', 'letters'], [142.5, 110, 10, '\u2208', 'letters'], [152.5, 110, 10, 'K', 'letters'], [160, 110, 10, '(', 'letters'], [163, 110, 10, 'here) and there.']]));
    expect('a gap after a mathematical letter is a blank, and the slant of a letter before a bracket is not', seen(d.xml).includes('\u{1D458} \u2208 \u{1D43E}('), seen(paraWith(d.xml, 'It holds')));

    d = await loose('stars', about([[60, 110, 10, 'The town gives it'], [145, 110, 10, '*', 'letters'], [155, 110, 10, '*', 'letters'], [165, 110, 10, '*', 'letters']]));
    expect('stars set apart get no blanks between them', seen(d.xml).includes('\u2605\u2605\u2605'), seen(paraWith(d.xml, 'The town gives')));

    const share = [[60, 110, 10, 'We set the rate to'], [148, 106, 7, 'a+b', 'maths'], [148, 116, 7, 'c+d', 'maths'], [164, 110, 10, 'for each of the models.']];
    d = await loose('share', about(share, [[147, 107.5, 160, 107.5]]));
    let sentence = paraWith(d.xml, 'We set the rate');
    expect('a small fraction in a sentence is one picture in it, with a blank on each side', pictures(sentence) === 1 && /rate to \ufffc? ?for each/.test(seen(sentence)) && !/a\+b|c\+d/.test(seen(d.xml)), seen(sentence));

    d = await loose('shares', about([...share, ...share.map(([x, y, ...t]) => [x, y + 14, ...t])], [[147, 107.5, 160, 107.5], [147, 121.5, 160, 121.5]]));
    expect('two of them on neighbouring rows are two pictures', pictures(d.xml) === 2 && !/a\+b|c\+d/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(paraWith(d.xml, 'We set the rate'))}`);

    d = await loose('words', about([[60, 110, 10, 'We set the rate to'], [148, 106, 7, 'forms read'], [150, 116, 7, 'forms sent'], [190, 110, 10, 'for each of the models.']], [[147, 107.5, 185, 107.5]]));
    expect('a small fraction of words is a picture too', pictures(d.xml) === 1 && !/forms (read|sent)/.test(seen(d.xml)), seen(d.xml).slice(230, 330));

    d = await loose('root', about([[60, 110, 10, 'We set the rate to'], [146, 110, 10, '\u221a', 'letters'], [154.5, 110, 10, 'x+y', 'maths'], [174, 110, 10, 'for each of the models.']], [[154.5, 101.5, 171, 101.5]]));
    expect('a root in a sentence is one picture', pictures(paraWith(d.xml, 'We set the rate')) === 1 && !/x\+y|\u221a/.test(seen(d.xml)), seen(d.xml).slice(230, 330));

    d = await loose('underlined', about([[60, 110, 10, 'The office opened in the town in May', 'helv'], [225, 106, 7, '[21]'], [240, 110, 10, 'and it is still open.']], [[225, 107.5, 236, 107.5]]));
    expect('an underlined note mark is no fraction and is not lost', !pictures(d.xml) && seen(d.xml).includes('[21]'), seen(paraWith(d.xml, 'The office opened')));

    d = await loose('amounts', about([[60, 110, 10, 'What the office owes to the bank'], [222, 110, 10, '3,361'], [60, 122, 10, 'What the office owes'], [208, 122, 10, '$'], [222, 122, 10, '14,155'], [60, 136, 10, 'What is left'], [208, 136, 10, '$'], [222, 136, 10, '14,365']],
      [112.5, 124.5, 126, 138.5].map((y) => [208, y, 250, y])));
    expect('the amounts of a sum are text, not a fraction', !pictures(d.xml) && ['3,361', '14,155', '14,365'].every((a) => seen(d.xml).includes(a)), `${pictures(d.xml)} pictures, ${seen(d.xml).slice(230, 330)}`);

    d = await loose('cases', about([[120, 130, 10, 'f =', 'maths'], ...[117.5, 126, 134.5].map((y) => [140, y, 10, '{', 'tall']), [152, 122, 10, 'one, if the form is late'], [152, 138, 10, 'two, otherwise'], [510, 130, 10, '(12)']]));
    const numbered = paraWith(d.xml, '\\(12\\)');
    expect('the cases beside a large brace are one picture, words included, and the number of the equation is on its line', pictures(numbered) === 1 && numbered.includes('<w:tab/>') && !/otherwise|if the form/.test(seen(d.xml)), `${pictures(d.xml)} pictures, ${seen(numbered)}`);

    const column = (x) => [60, 74, 88, 116, 130, 144].map((y) => [x, y, 10, 'The office reads every form that comes in here.']);
    d = await loose('beside', { text: [...column(60), ...column(300), [80, 102, 10, 'a = b', 'maths'], [257.3, 102, 10, '(9)'], [300, 102, 10, 'The office reads every form that comes in here.']] });
    const ninth = paraWith(d.xml, '\\(9\\)');
    expect('the number of an equation is no list number of the column beside it', /a ?= ?b/.test(seen(ninth)), seen(ninth) || seen(d.xml));

    const rows = [0, 1, 2, 3, 4].map((i) => 252 + 16.5 * i);
    const scores = (from) => ({
      lines: [[54, 248.5, 294, 248.5], ...rows.flatMap((y) => [[54, y + 13.2, 294, y + 13.2], [116, y, 116, y + 11]])],
      text: [...rows.flatMap((y, i) => [`${i + 1}.0`, '95.37', '94.91', '96.06', '95.14'].map((t, k) => [[70, 122, 156, 189, 263][k], y + 9, 10, t])),
        ...Array.from({ length: 12 }, (_, i) => [310, from + 12 * i, 10, 'The office reads every form that comes in here.'])],
    });
    for (const [name, from, place] of [['scores', 230, '<wps:txbx>'], ['scores-first', 400, '<w:framePr']]) {
      d = await loose(name, scores(from));
      const [, at, width, height] = (/<wp:positionV relativeFrom="page"><wp:posOffset>(\d+)<\/wp:posOffset><\/wp:positionV><wp:extent cx="(\d+)" cy="(\d+)"\/>(?:(?!<\/wp:anchor>).)*<pic:pic/s.exec(d.xml) || []).map((v) => v / 12700);
      expect(`${name}: the lines of a table whose words stand at fixed places are fixed as well, and drawn once`, d.xml.includes(place) && !/<w:(pBdr|tcBorders)>/.test(d.xml) && at <= 249 && at + height >= 331 && width >= 239, [at, width, height].join());
    }

    d = await loose('double', { lines: [[60, 204, 540, 204], [60, 208.8, 540, 208.8]], text: [...lead, [60, 198, 16, 'Culture'], [60, 230, 10, 'The town reads the forms that come in from the villages around it.']] });
    expect('a double rule under a heading is lines in the text and no picture', !d.xml.includes('<pic:pic') && (d.xml.match(/<w:pBdr>/g) || []).length === 2, `${(d.xml.match(/<pic:pic/g) || []).length} pictures, ${(d.xml.match(/<w:pBdr>/g) || []).length} lines`);

    d = await loose('months', {
      lines: [[100, 240, 100, 340], [100, 340, 280, 340], [100, 320, 160, 290], [160, 290, 220, 310], [220, 310, 280, 250], [100, 352, 280, 352], [100, 366, 280, 366], ...[100, 160, 220, 280].map((x) => [x, 352, x, 366])],
      text: [...['40', '30', '20', '10'].map((t, i) => [82, 244 + 24 * i, 9, t]), ...['May', 'June', 'July'].map((t, i) => [110 + 60 * i, 362, 9, t]), [150, 270, 9, 'Forms'],
        ...Array.from({ length: 14 }, (_, i) => [310, 210 + 12 * i, 10, 'The office reads every form that comes in here.'])],
    });
    const upright = [...d.xml.matchAll(/<wp:positionV relativeFrom="page"><wp:posOffset>(\d+)<\/wp:posOffset><\/wp:positionV><wp:extent cx="0" cy="(\d+)"/g)].filter((m) => Math.abs(m[1] / 12700 - 352) <= 1 && Math.abs(m[2] / 12700 - 14) <= 1);
    expect('so are the lines of the small grid under a chart', d.xml.includes('<wps:txbx>') && upright.length >= 4, `${upright.length} upright lines`);

    d = await loose('product', about([[60, 110, 10, 'We read the rate as the product of'], [60, 124, 10, '\u00b7', 'letters'], [68, 124, 10, 'and the length of the queue at each step.']]));
    expect('the dot of a product at the start of a line is not a bullet', !d.xml.includes('<w:numPr>') && seen(d.xml).includes('\u00b7'), seen(paraWith(d.xml, 'length of the queue')));

    d = await loose('title', { width: 960, text: [...['Reading the traffic of a network with', 'protocols, ports and the flags that tell', 'an analyst what happened'].map((t, i) => [80, 120 + 44 * i, 40, t]), [80, 300, 14, 'A short course in four parts']] });
    const title = paraWith(d.xml, 'Reading the traffic');
    const [, wide, right, left] = /<w:pgSz w:w="(\d+)".*?<w:pgMar [^>]*w:right="(\d+)"[^>]*w:left="(\d+)"/s.exec(d.xml).map(Number);
    const room = (wide - left - right - number(title, 'left') - number(title, 'right')) / 20;
    expect('a heading that sets the width of the page: its lines have room to spare', room > 660, `${room} pt for a line of 653.7`);
  }

  console.log('light text has something darker under it in every PDF drawn above');
  const bare = [], lost = [];
  const drawn = fs.readdirSync(dir).filter((n) => n.endsWith('.pdf') && fs.statSync(path.join(dir, n)).size < 150000);
  await Promise.all(['a', 'b', 'c', 'd'].map(async (writer) => {              // four at a time, or this is half of the suite's time
    for (let f = drawn.shift(); f; f = drawn.shift()) {
      const child = spawn(engines.pdf, ['-W', 'ignore', path.join(__dirname, '..', '..', '..', 'python', 'pdf_to_docx.py'), path.join(dir, f), path.join(dir, `ground-${writer}.docx`)],
        { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, POMELO_DEBUG: '1' }, windowsHide: true });
      let said = '';
      child.stderr.setEncoding('utf8').on('data', (text) => { said += text; });
      await once(child, 'close');
      bare.push(...(said.match(/light text with no ground under it: .*/g) || []).map((m) => `${f}: ${m}`));
      lost.push(...(said.match(/\d+ lines never written: .*/g) || []).map((m) => `${f}: ${m}`));
    }
  }));
  expect('no light run is written on bare paper', !bare.length, bare.join(' | '));
  expect('every line that was read is written', !lost.length, lost.join(' | '));

  console.log(failed() ? `\n${failed()} failed` : '\nall good');
  finish();
})().catch((e) => { console.error(e); finish(1); });
