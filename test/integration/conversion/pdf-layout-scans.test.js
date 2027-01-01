// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: scans, with and without a text layer. Some need the OCR component.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const convert = require('../../../src/features/conversion');
const { scriptPath } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const tmp = require('../../support/tmp');
const { read, squash, missingFrom, textOf, paraWith, hiddenRuns, shown, hiddenOf } = require('../../support/word-xml');

const DRAWINGS = `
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
    # (with an extra argument "under": the text drawn first and the picture over it; "skew": the lines of the layer slanted by 1.5 degrees; "large": a sheet twice the size)
    how = sys.argv[3] if len(sys.argv) > 3 else ""
    k = 2 if how == "large" else 1
    ink = pymupdf.open(); ip = ink.new_page(width=595, height=842)
    lines = [(60, 100, "Quarterly Report of the Harbour", 26)] + [(60, 200 + i * 20, t, 11) for i, t in enumerate(("The first line of the letter runs across the page.", "A second line follows it on the same sheet.", "And a third line closes the paragraph."))]
    for x, y, t, size in lines:
        ip.insert_text((x, y), t, fontname="helv", fontsize=size)
    for i in range(14):
        ip.draw_line((60 + i * 6, 340 + (i % 3) * 9), (95 + i * 8, 372 - (i % 4) * 7), color=(0, 0, 0), width=2.5)
    pix = ip.get_pixmap(dpi=100)
    page = doc.new_page(width=595 * k, height=842 * k)
    def text():
        for x, y, t, size in lines + [(60, 368, "Okafor", 26)]:
            kw = dict(morph=(pymupdf.Point(297, 421), pymupdf.Matrix(1.5))) if how == "skew" else {}
            page.insert_text((x * k, y * k), t, fontname="helv", fontsize=size * k, render_mode=0 if how == "under" else 3, color=(0, 0, 0), **kw)
    if how == "under":
        text()
    page.insert_image(page.rect, pixmap=pix)
    if how != "under":
        text()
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
`;

layoutSuite('layout-scans', DRAWINGS, async ({ engines, dir, draw }) => {
  let docx, d;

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

  console.log('a scan stored sideways with a text layer');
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
  [docx] = await convert.convertFile(draw('layer-large', 'layer', 'large'), 'docx');
  d = await read(docx);
  const [print, sign] = [await pixelsIn(d, [55, 70, 400, 262]), await pixelsIn(d, [55, 335, 250, 380])];
  expect('on a sheet too large for Word, too, the lines that are text are painted out of the picture, and the signature is not', print.low > 200 && sign.low < 90, JSON.stringify([print, sign]));
  fs.rmSync(docx);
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
});
