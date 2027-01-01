// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: statements, ledgers and calendars, tables that run over page breaks, and boxes over a table.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const convert = require('../../../src/features/conversion');
const { scriptPath } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, squash, missingFrom } = require('../../support/word-xml');

const DRAWINGS = `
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
if kind == "amounts":                               # a coloured page with a column of amounts that end at one edge
    page = doc.new_page(width=595, height=842)
    page.draw_rect(page.rect, color=None, fill=(0.85, 1, 0.96))
    for i, t in enumerate(("3,927.00", "34,742.00", "5,104.00")):
        page.insert_text((500 - pymupdf.get_text_length(t, "helv", 9), 200 + i * 12), t, fontname="helv", fontsize=9)
    for i in range(12):
        page.insert_text((60, 200 + i * 12), "Line %d of the return, as the office prints it" % (i + 1), fontname="helv", fontsize=9)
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
`;

layoutSuite('layout-ledgers', DRAWINGS, async ({ engines, dir, draw }) => {
  let docx, d;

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

  console.log('amounts that end at one edge on a coloured page');
  [docx] = await convert.convertFile(draw('amounts', 'amounts'), 'docx');
  d = await read(docx);
  fs.rmSync(docx);
  const amounts = (d.xml.match(/<wp:anchor .*?<\/wp:anchor>/gs) || []).find((a) => a.includes('34,742')) || '';
  const [boxLeft, boxWide] = [/<wp:positionH [^>]*><wp:posOffset>(\d+)/, /<wp:extent cx="(\d+)"/].map((p) => Number((p.exec(amounts) || [])[1]) / 12700);
  expect('their text box ends where the PDF has them and is wider than they are, so none wraps in a wider font', /<w:jc w:val="right"\/>/.test(amounts) && Math.abs(boxLeft + boxWide - 503) <= 1 && boxWide >= 1.08 * 43, `${boxLeft} + ${boxWide}`);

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
});
