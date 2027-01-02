// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: lists, clauses, headings, contents pages, notes, equations and tagged PDFs.
const fs = require('fs');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, squash, missingFrom, parasOf, textOf, paraWith, hiddenRuns, shown } = require('../../support/word-xml');

const DRAWINGS = `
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
if kind == "numbered":                              # running text with numbered captions between; extra: the numbers, extra2: the word before each
    page = doc.new_page(width=595, height=842)
    for i, n in enumerate(sys.argv[3].split(",")):
        page.insert_text((60, 100 + i * 90), "Some running text between the captions of the page.", fontname="helv", fontsize=11)
        page.insert_text((60, 140 + i * 90), "%s %s. Water use in year %d" % (sys.argv[4], n, i + 1), fontname="heit", fontsize=9)
    doc.save(sys.argv[1]); sys.exit()
`;

layoutSuite('layout-structure', DRAWINGS, async ({ draw }) => {
  let docx, d;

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

  console.log('items after an "o" bullet whose text starts with a space');
  for (const size of ['11', '13']) {
    [docx] = await convert.convertFile(draw(`obullet-${size}`, 'obullet', size), 'docx');
    d = await read(docx);
    const ps = parasOf(d.xml).map(squash);
    expect(`each item runs on to its second line (${size} pt)`, ps.some((p) => p.includes(squash('problem definition and the research objectives.'))) && ps.some((p) => p.includes(squash('methods, datasets and findings'))), parasOf(d.xml).filter((p) => p.trim()).join(' | '));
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

  console.log('a built-up equation');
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
});
