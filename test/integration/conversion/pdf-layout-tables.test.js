// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: ruled, shaded and unruled tables, and what looks like one.
const fs = require('fs');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, missingFrom, isFramed } = require('../../support/word-xml');

const DRAWINGS = `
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
if kind == "figures":                               # a column of figures of the same width, on a coloured page or (with an extra argument) on paper
    page = doc.new_page(width=595, height=842)
    paper = len(sys.argv) > 3
    if not paper:
        page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.1, 0.2, 0.45))
    for i, t in enumerate(("1,198,420", "1,079,115", "496,302.0", "431,066.5")):
        page.insert_text((60, 150 + i * 18), t, fontname="helv", fontsize=14 if paper else 10, color=(0, 0, 0) if paper else (1, 1, 1))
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
`;

layoutSuite('layout-tables', DRAWINGS, async ({ draw }) => {
  let docx, d;

  console.log('a column of figures');
  for (const [name, extra] of [['figures', ''], ['figures-paper', 'paper']]) {
    [docx] = await convert.convertFile(draw(name, 'figures', extra), 'docx');
    d = await read(docx);
    expect(`${name}: figures of the same width are not justified text, so Word cannot break one across two lines`, !/<w:jc w:val="both"\/>/.test(d.xml) && !missingFrom(d.text, ['1,198,420', '431,066.5']).length, d.xml.match(/<w:jc [^>]*>/g)?.join(' '));
    fs.rmSync(docx);
  }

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

  console.log('a table drawn as nested rectangles');
  [docx] = await convert.convertFile(draw('nested', 'nested'), 'docx');
  d = await read(docx);
  expect('it is one table', (d.xml.match(/<w:tbl[ >]/g) || []).length === 1, (d.xml.match(/<w:tbl[ >]/g) || []).length + ' tables');
  expect('its figures are text, not a picture; what the table does not paint is behind it, not in a cell', !/<wp:inline/.test(d.xml) && !missingFrom(d.text, ['317', '334', '426', '443', '535', '644', '787', 'Gross profit']).length, d.text);
  fs.rmSync(docx);

  console.log('a frame filled as one outline round both its edges');
  for (const h of ['64', '40']) {
    [docx] = await convert.convertFile(draw(`frameline-${h}`, 'frameline', h), 'docx');
    d = await read(docx);
    expect(`the frame is not a black box over its text (${h} pt tall)`, !/w:fill="000000"/i.test(d.xml) && !/<\/a:prstGeom><a:solidFill><a:srgbClr val="000000"/.test(d.xml)
      && !missingFrom(d.text, ['COURSE INFORMATION FOR THIS TERM', 'An ordinary line below the frame.']).length, (d.xml.match(/w:fill="[^"]*"|<\/a:prstGeom><a:solidFill><a:srgbClr val="[^"]*"/g) || []).join(' '));
    fs.rmSync(docx);
  }

  console.log('a one-cell box with half-point borders drawn as thin rectangles');
  for (const dx of ['0', '0.3']) {
    [docx] = await convert.convertFile(draw(`wordbox-${dx.replace('.', '')}`, 'wordbox', dx), 'docx');
    d = await read(docx);
    expect(`the borders are not pictures that push the text down (moved ${dx} pt)`, !/<a:blip /.test(d.xml) && !missingFrom(d.text, ['SAFE AND OFFLINE', 'Before you start']).length, `${(d.xml.match(/<a:blip /g) || []).length} pictures`);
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

  console.log('a line just under a table');
  for (const [name, size, left] of [['8 pt', '8', '60'], ['10 pt, further right', '10', '120']]) {
    [docx] = await convert.convertFile(draw(`undertable-${size}`, 'undertable', size, left), 'docx');
    d = await read(docx);
    expect(`${name}: the line of notes is a paragraph after the table, not text in a cell of its last row`, /<w:tbl>/.test(d.xml) && d.xml.indexOf('Notes: the figures') > d.xml.lastIndexOf('</w:tbl>'), (d.xml.match(/<w:tblGrid>.*?<\/w:tblGrid>/s) || [''])[0]);
    fs.rmSync(docx);
  }

  console.log('a note that runs on past the last column of a ruled sheet');
  for (const [name, rows, cols] of [['five rows, three columns', '5', '3'], ['eight rows, four columns', '8', '4']]) {
    [docx] = await convert.convertFile(draw(`overflow-${rows}`, 'overflow', rows, cols), 'docx');
    d = await read(docx);
    expect(`${name}: the notes beyond the grid are each placed on the sheet at their row, not paragraphs after the table`, isFramed(d, 'Note that goes on') && (d.xml.match(/<w:framePr /g) || []).length === Number(rows) - 1 && /<w:tbl>/.test(d.xml) && d.xml.indexOf('closing paragraph') > d.xml.lastIndexOf('</w:tbl>'), (d.xml.match(/<w:framePr /g) || []).length + ' frames');
    fs.rmSync(docx);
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
});
