// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: text in columns, and text that runs round a picture, a box or a drop capital.
const fs = require('fs');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, missingFrom, textOf, outer, paraWith } = require('../../support/word-xml');

const DRAWINGS = `
if kind == "columns":                               # two justified columns, the right one reaching the right edge of its cell
    page = doc.new_page(width=595, height=842)
    text = "Every request is read by two people before the panel decides whether a meeting will be needed for it, and the applicant hears from the office within a week of the decision. "
    page.insert_textbox(pymupdf.Rect(60, 100, 280, 200), text, fontname="helv", fontsize=10, align=3)
    page.insert_textbox(pymupdf.Rect(320, 107, 535, 207), text, fontname="helv", fontsize=10, align=3)
    doc.save(sys.argv[1]); sys.exit()
if kind == "closecols":                             # two justified columns close to each other; extra: the points between them, extra2: how much lower the right one starts
    gap, lower = float(sys.argv[3]), float(sys.argv[4])
    page = doc.new_page(width=595, height=842)
    page.insert_text((57, 60), "Terms of the account", fontname="helv", fontsize=16)
    words = "the meter was read by hand each month and the sum was sent to the office where a clerk wrote it in the book before the end of the week".split()
    width, size = (480 - gap) / 2, lambda t: pymupdf.get_text_length(t, fontname="helv", fontsize=9)
    for c in range(2):
        k = 7 * c
        for row in range(20):
            line = ["left", "right"][c:c + 1] + ["%d" % row]
            while size(" ".join(line + [words[k % len(words)]])) <= width:
                line.append(words[k % len(words)]); k += 1
            x, space = 57 + c * (width + gap), (width - sum(map(size, line))) / (len(line) - 1)
            for w in line:
                page.insert_text((x, 100 + lower * c + row * 12), w, fontname="helv", fontsize=9); x += size(w) + space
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
`;

layoutSuite('layout-columns', DRAWINGS, async ({ draw }) => {
  let docx, d;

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

  console.log('columns only a few points apart');
  for (const [gap, lower] of [[4, 0], [4, 5], [6, 0], [6, 5]]) {
    [docx] = await convert.convertFile(draw(`closecols-${gap}-${lower}`, 'closecols', String(gap), String(lower)), 'docx');
    d = await read(docx);
    const heads = [...d.text.matchAll(/(left|right) ?(\d+) ?/g)].map((m) => `${m[1]} ${m[2]}`).join();
    const wanted = ['left', 'right'].flatMap((side) => Array.from({ length: 20 }, (_, i) => `${side} ${i}`)).join();
    expect(`${gap} points apart, the right one ${lower} lower: a Word section of two columns, each read down to its end`, /<w:cols w:num="2"/.test(d.xml) && !/<w:tbl>/.test(d.xml) && heads === wanted, heads);
    fs.rmSync(docx);
  }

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

  console.log('a photo with text wrapped round it');
  [docx] = await convert.convertFile(draw('beside', 'beside'), 'docx');
  d = await read(docx);
  expect('the photo is placed on the page and the text stays at its own height', /<wp:anchor /.test(d.xml) && !/<wp:inline /.test(d.xml), (d.xml.match(/<wp:(anchor|inline)/) || [''])[0]);
  expect('all the text is there', !missingFrom(d.text, ['Text wrapped round the photo, line 6', 'Text below the photo runs the full width of the column, line 3']).length, d.text);
  fs.rmSync(docx);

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

  console.log('a paragraph that runs round a picture or a box at the edge of the column');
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

  console.log('a drop capital drawn after, or before, the lines beside it');
  for (const [size, before] of [['48', ''], ['36', 'first']]) {
    [docx] = await convert.convertFile(draw(`lastcap-${size}`, 'lastcap', size, before), 'docx');
    d = await read(docx);
    expect(`the large letter is a Word drop capital over the three lines it stands beside (${size} pt)`,
      /<w:framePr w:dropCap="drop" w:lines="3"[^>]*\/>(?:(?!<\/w:p>).)*<w:t[^>]*>T<\/w:t>/s.test(d.xml));
    expect('the lines beside it and the lines under it are one paragraph', textOf(paraWith(d.xml, 'ressure management')).length >= 300);
    fs.rmSync(docx);
  }
});
