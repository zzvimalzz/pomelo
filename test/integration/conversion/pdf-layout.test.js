// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: running text, its spacing and its fonts, whole designed and plain pages, PDFs that cannot be read, and speed.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const JSZip = require('jszip');
const convert = require('../../../src/features/conversion');
const log = require('../../../src/shared/node/log');
const { scriptPath } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, squash, missingFrom, parasOf, paraWith } = require('../../support/word-xml');

const DRAWINGS = `
if kind == "dense":                                 # 2,000 small pieces of text on one page, as a paper's formulas and tables draw them
    page = doc.new_page(width=595, height=842)
    for n in range(2000):
        page.insert_text((30 + n % 20 * 27, 30 + n // 20 * 7.9), str(1000 + n), fontname=("helv", "tibo")[n % 2], fontsize=4)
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
if kind == "tight":                                 # running text set tighter than the font's own line height, on paper or (extra argument design) on a coloured page or (cjk) in Chinese
    page = doc.new_page(width=595, height=842)
    design, chinese = sys.argv[3:] == ["design"], sys.argv[3:] == ["cjk"]
    if design:
        page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(0.1, 0.2, 0.45))
    for i in range(6):
        text = "\\u8fd9\\u662f\\u7b2c %d \\u884c\\uff0c\\u6392\\u5f97\\u5f88\\u7d27\\u7684\\u4e00\\u6bb5\\u6587\\u5b57\\u8fd8\\u5728\\u7ee7\\u7eed" if chinese else "Tightly set line number %d of a paragraph that runs on."
        page.insert_text((60, 100 + i * (13 if chinese else 11)), text % (i + 1), fontname="china-s" if chinese else "helv", fontsize=12, color=(1, 1, 1) if design else (0, 0, 0))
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
if kind == "title":                                 # a centred title of three lines on a sheet with nothing else; extra: size, extra2: sheet width
    size, width = float(sys.argv[3]), float(sys.argv[4])
    page = doc.new_page(width=width, height=842)
    for i, t in enumerate(("HARBOURMASTER", "WATCHMAN'S", "RECORD")):
        page.insert_text(((width - pymupdf.get_text_length(t, fontname="tiro", fontsize=size)) / 2, 150 + i * size * 1.3), t, fontname="tiro", fontsize=size)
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
`;

layoutSuite('layout', DRAWINGS, async ({ engines, dir, draw }) => {
  const WANTED = ['Quarterly Report', 'Revenue grew 18%', 'team@example.com', 'A bullet that wraps', 'keeps its indent', 'Region', 'cell 21'];
  let docx, d;

  console.log('a designed page (white heading on a coloured banner)');
  [docx] = await convert.convertFile(draw('designed', 'banner'), 'docx');
  d = await read(docx);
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

  console.log('a font whose embedded subset has the metrics of another font');
  for (const [name, extra, line] of [['narrow', '', 'A line of narrow text for the foot of the page.'], ['narrow-other', 'other', 'A fictional form for software testing.']]) {
    [docx] = await convert.convertFile(draw(name, 'narrow', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the line is set at the width the PDF has, with no letter spacing squeezed into it`, !missingFrom(d.text, [line]).length && !/<w:spacing w:val="-\d+"\/>/.test(d.xml), (d.xml.match(/<w:spacing w:val="-?\d+"\/>/g) || []).join(' '));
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

  console.log('a text map that gives half of a surrogate pair');
  for (const [hex, size] of [['D835', '12'], ['DC450041', '16']]) {
    [docx] = await convert.convertFile(draw(`badmap-${hex}`, 'badmap', hex, size), 'docx');
    d = await read(docx);
    expect(`the page converts and keeps its words (U+${hex.slice(0, 4)}, ${size} pt)`, !missingFrom(d.text, ['line of plain words after the letter']).length && !/[\ud800-\udfff]/.test(d.xml), d.text.slice(0, 80));
    fs.rmSync(docx);
  }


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

  console.log('a justified line held as two pieces a wide gap apart');
  for (const size of ['11', '13']) {
    [docx] = await convert.convertFile(draw(`justpair-${size}`, 'justpair', size), 'docx');
    d = await read(docx);
    const ps = parasOf(d.xml).map(squash);
    expect(`the two pieces stay in the paragraph, in order (${size} pt)`, ps.some((p) => p.includes(squash('of the study, with three objectives, research questions, the scope and contribution.'))), parasOf(d.xml).filter((p) => p.trim()).join(' | '));
    fs.rmSync(docx);
  }

  console.log('a font Windows does not have');
  const named = execFileSync(engines.pdf, ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import pdf_fonts as f; print(f.latin("\u201cQuoted\u201d \u2014 and \ufb01ne\u2026"), f.latin("\u0395\u03bb"), f.stand_in("ABCDEF+PomeloVerdanaPro-Regular", 4, False, False, None, None), f.stand_in("ABCDEF+HelveticaLTStd-Roman", 4, False, False, None, None), f.stand_in("ABCDEF+HelveticaLTStd-Cond", 4, False, False, None, None) == "Arial")',
    path.join(__dirname, '..', '..', '..', 'python')], { encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }).trim();
  expect('curly quotes, dashes and ligatures are Latin text, a name that holds an installed family takes that family, and Helvetica but no narrow cut of it is Arial', named === 'True False Verdana Arial False', named);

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
});
