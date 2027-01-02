// SPDX-License-Identifier: AGPL-3.0-or-later
// PDF to Word: pictures, plots, posters, coloured panels and cards.
const fs = require('fs');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const { layoutSuite } = require('../../support/pdf-layout');
const { read, missingFrom, isFramed } = require('../../support/word-xml');

const DRAWINGS = `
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
`;

layoutSuite('layout-figures', DRAWINGS, async ({ draw }) => {
  let docx, d;

  console.log('a large picture with text on it and text below it');
  [docx] = await convert.convertFile(draw('backdrop', 'backdrop'), 'docx');
  d = await read(docx);
  expect('the picture is anchored before the first line of text, so it stays on its page when the text runs over', d.xml.indexOf('<wp:anchor') >= 0 && d.xml.indexOf('<wp:anchor') < d.xml.indexOf('<w:t'));
  fs.rmSync(docx);

  console.log('a picture that gridlines cross');
  [docx] = await convert.convertFile(draw('chart', 'chart'), 'docx');
  d = await read(docx);
  expect('the picture is placed on the page, so the labels do not stack under its height', /<wp:anchor /.test(d.xml) && !/<wp:inline /.test(d.xml), (d.xml.match(/<wp:(anchor|inline)/) || [''])[0]);
  expect('the labels are still text', !missingFrom(d.text, ['96', '48', 'Revenue by quarter']).length, d.text);
  fs.rmSync(docx);

  console.log('a panel more than half a page high');
  [docx] = await convert.convertFile(draw('tall', 'tall'), 'docx');
  d = await read(docx);
  expect('its row may split across sheets, so Word does not clip it', !/<w:cantSplit\/>/.test(d.xml) && /<w:tbl>/.test(d.xml));
  expect('the text inside is there', !missingFrom(d.text, ['Text inside the panel, line 1', 'Text inside the panel, line 3']).length);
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

  console.log('very small text on a coloured bar');
  for (const [name, extra] of [['microtext', ''], ['microtext-small', 'small']]) {
    [docx] = await convert.convertFile(draw(name, 'microtext', extra), 'docx');
    d = await read(docx);
    expect(`${name}: the label is in the document each time it is drawn`, (d.text.match(/Gate in: seal and/g) || []).length === 3 && (d.text.match(/damage check/g) || []).length === 3, d.text.slice(0, 200));
    fs.rmSync(docx);
  }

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

  console.log('a colour scale against the panels of a figure');
  for (const side of ['right', 'left']) {
    [docx] = await convert.convertFile(draw(`scale-${side}`, 'scale', side), 'docx');
    d = await read(docx);
    expect(`the scale on the ${side} keeps its place on the sheet with the panels, so the caption stays under them`, !/<wp:inline /.test(d.xml) && /Figure 1\./.test(d.text), `${(d.xml.match(/<wp:inline /g) || []).length} in-line pictures`);
    fs.rmSync(docx);
  }

  console.log('the frame and gridlines of a plot');
  for (const [name, scale] of [['a plot', '1'], ['a larger plot', '1.4']]) {
    [docx] = await convert.convertFile(draw(`plotframe-${scale}`, 'plotframe', scale), 'docx');
    d = await read(docx);
    expect(`${name}: its gridlines are not read as a table`, !/<w:tbl>/.test(d.xml) && /Text under the plot, line 1/.test(d.text), `${(d.xml.match(/<w:tbl>/g) || []).length} tables`);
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
});
