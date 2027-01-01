// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs a suite of PDF to Word checks on small PDFs that it draws, then two checks on every PDF it drew. Needs the PDF engine.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { once } = require('events');
const convert = require('../../src/features/conversion');
const { scriptPath } = require('../../src/shared/node/paths');
const { expect } = require('./expect');
const finish = require('./finish');
const tmp = require('./tmp');

// argv: out.pdf, then what to draw. The drawings that several suites use are here, the rest are in their suite.
const START = `
import os, sys, pymupdf
doc = pymupdf.open()
kind = sys.argv[2]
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
if kind == "text":                                  # many pages of nothing but text: the case that used to take seconds a page
    for n in range(int(sys.argv[3])):
        page = doc.new_page(width=595, height=842)
        for i in range(40):
            page.insert_text((60, 70 + i * 18), "Page %d line %d: plain text on a white page, the most common kind of PDF." % (n + 1, i + 1), fontname="helv", fontsize=10)
    doc.save(sys.argv[1]); sys.exit()
if kind == "edge":                                  # text that starts left of the sheet
    page = doc.new_page(width=595, height=842)
    page.insert_text((-10, 100), "Text that starts past the left edge of the sheet", fontname="helv", fontsize=11)
    page.insert_text((60, 130), "Text inside the sheet", fontname="helv", fontsize=11)
    doc.save(sys.argv[1]); sys.exit()
if kind == "footer":                                # body text, and a footer near the bottom edge
    page = doc.new_page(width=595, height=842)
    for i in range(4):
        page.insert_text((60, 100 + i * 16), "Body line %d of the page" % (i + 1), fontname="helv", fontsize=11)
    page.insert_text((60, 815), "Footer of the page 1 / 2", fontname="helv", fontsize=8)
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
if kind == "outline":                               # headings with an outline and no contents page
    for n, title in enumerate(("Alpha plan", "Beta plan")):
        page = doc.new_page(width=595, height=842)
        page.insert_text((60, 90), title, fontname="hebo", fontsize=18)
        for k in range(6):
            page.insert_text((60, 130 + k * 14), "Ordinary body text of the section, line %d, set in the usual size." % (k + 1), fontname="helv", fontsize=10.5)
    doc.set_toc([[1, "Alpha plan", 1], [1, "Beta plan", 2]])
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
`;

const END = `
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

async function nothingLost(engines, dir) {
  console.log('light text has something darker under it in every PDF drawn above');
  const bare = [], lost = [];
  const drawn = fs.readdirSync(dir).filter((n) => n.endsWith('.pdf') && fs.statSync(path.join(dir, n)).size < 150000);
  await Promise.all(['a', 'b', 'c', 'd'].map(async (writer) => {              // four at a time, or this is half of the suite's time
    for (let f = drawn.shift(); f; f = drawn.shift()) {
      const child = spawn(engines.pdf, ['-W', 'ignore', scriptPath('pdf_to_docx.py'), path.join(dir, f), path.join(dir, `ground-${writer}.docx`)],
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
}

async function layoutSuite(name, drawings, checks) {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('PDF engine not installed: skipped'); return; }
  const dir = tmp.dir(name);
  const make = path.join(dir, 'make.py');
  fs.writeFileSync(make, START + drawings + END);
  const draw = (name, kind, extra = '', more = '') => { const f = path.join(dir, `${name}.pdf`); execFileSync(engines.pdf, ['-W', 'ignore', make, f, kind, ...(extra ? [extra] : []), ...(more ? [more] : [])], { windowsHide: true }); return f; };
  await checks({ engines, dir, draw });
  await nothingLost(engines, dir);
  finish();
}

module.exports = { layoutSuite: (...suite) => layoutSuite(...suite).catch((e) => { console.error(e); finish(1); }) };
