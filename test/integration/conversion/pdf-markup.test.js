// SPDX-License-Identifier: AGPL-3.0-or-later
// What Markdown and HTML made from a PDF must get right as markup: table cells, list markers, addresses, listings and pictures with a mask.
// Needs the PDF engine (skipped without it).   node test/integration/conversion/pdf-markup.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const MARKERS = [['1.', 'The seller delivers.'], ['2.', 'The buyer pays.'], ['3.', 'These goods are left out:'], ['(a)', 'samples;'], ['(b)', 'goods on loan;'], ['5.', 'The court is in Kuala Lumpur.'], null,
  ['a)', 'Small letter one.'], ['b)', 'Small letter two.'], null, ['i.', 'Roman one.'], ['ii.', 'Roman two.'], ['iii.', 'Roman three.'], null, ['7)', 'Seven with a bracket.']];

const MAKE = `
import json, sys, pymupdf
folder, markers = sys.argv[1], json.loads(sys.argv[2])
def new():
    doc = pymupdf.open()
    return doc, doc.new_page(width=595, height=842)
doc, p = new()
p.insert_text((60, 60), "The columns of the store are listed here for the people who keep it.", fontsize=11)
rows = [["Column", "Kind", "Meaning"], ["snake_case_id", "whole_number", "the key_of a row"], ["created_at", "date", "first_seen | or <b> *now*"], ["__init__", "text", "C:\\\\temp\\\\new"]]
for r in range(5):
    p.draw_line((60, 100 + r * 24), (510, 100 + r * 24))
for c in range(4):
    p.draw_line((60 + c * 150, 100), (60 + c * 150, 196))
for r, row in enumerate(rows):
    for c, v in enumerate(row):
        p.insert_text((66 + c * 150, 116 + r * 24), v, fontsize=10)
doc.save(folder + "/table.pdf")
doc, p = new()
for i, marker in enumerate(markers):
    if marker:
        p.insert_text((90 if marker[0][0] == "(" else 60, 80 + i * 18), " ".join(marker), fontsize=11)
doc.save(folder + "/clauses.pdf")
paint = pymupdf.open().new_page(width=200, height=100)
paint.draw_rect(paint.rect, color=None, fill=(0.2, 0.5, 0.8))
picture = paint.get_pixmap()
doc, p = new()
for i, uri in enumerate(["https://example.com/a (b)/c d", "https://example.com/plain?q=1&r=[2]#top"]):
    p.insert_text((60, 100 + 40 * i), "Link number %d" % i, fontsize=11)
    p.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(58, 86 + 40 * i, 140, 104 + 40 * i), "uri": uri})
for i, t in enumerate(["Write this in your file:", chr(96) * 3 + "js", "let x = 1;", chr(96) * 3, "and save it."]):
    p.insert_text((60, 300 + 14 * i), t, fontname="cour", fontsize=10)
p.insert_text((60, 420), "Use ", fontsize=11); p.insert_text((90, 420), "a" + chr(96) + "b", fontname="cour", fontsize=10); p.insert_text((140, 420), "in the shell.", fontsize=11)
p.insert_image(pymupdf.Rect(60, 500, 260, 600), pixmap=picture)
doc.save(folder + "/50% #2 (a).pdf")
for name, w, h in (("same", 200, 100), ("smaller", 100, 50), ("larger", 400, 200)):
    doc, p = new()
    p.insert_text((60, 60), "A page with one picture that has a soft edge, and some words above it.", fontsize=11)
    mask = pymupdf.Pixmap(pymupdf.csGRAY, pymupdf.IRect(0, 0, w, h), False); mask.clear_with(255); mask.set_rect(pymupdf.IRect(0, 0, w // 2, h), (60,))
    p.insert_image(pymupdf.Rect(60, 100, 260, 200), stream=picture.tobytes("png"), mask=mask.tobytes("png"))
    doc.save(folder + "/mask-%s.pdf" % name)
`;

(async () => {
  const engines = convert.detectEngines();
  if (!engines.pdf) { console.log('  PDF engine not installed: skipped'); finish(); return; }
  const dir = tmp.dir('pdf-markup');
  execFileSync(engines.pdf, ['-W', 'ignore', '-c', MAKE, dir, JSON.stringify(MARKERS)], { windowsHide: true });
  const made = async (name, format) => { const [out] = await convert.convertFile(path.join(dir, `${name}.pdf`), format); return fs.readFileSync(out, 'utf8'); };
  const has = (name, whole, parts) => { const missing = parts.filter((part) => !whole.includes(part)); expect(name, !missing.length, missing.length ? `missing ${JSON.stringify(missing)} in ${whole}` : ''); };

  console.log('a table with low characters and Markdown signs');
  const [table, page] = await Promise.all([made('table', 'md'), made('table', 'html')]);
  has('Markdown keeps the table, each word whole and each sign a plain character', table, ['| Column | Kind | Meaning |\n|---|---|---|', '| snake\\_case\\_id | whole\\_number | the key\\_of a row |',
    '| created\\_at | date | first\\_seen \\| or \\<b\\> \\*now\\* |', '| \\_\\_init\\_\\_ | text | C:\\\\temp\\\\new |']);
  has('and HTML has the same cells', page, ['<td>snake_case_id</td><td>whole_number</td><td>the key_of a row</td>', '<td>first_seen | or &lt;b&gt; *now*</td>', '<td>__init__</td><td>text</td><td>C:\\temp\\new</td>']);

  console.log('the markers of clauses');
  const [clauses, list] = await Promise.all([made('clauses', 'md'), made('clauses', 'html')]);
  has('Markdown keeps every marker as it was printed', clauses, ['3. These', '- (a\\) samples;', '- (b\\) goods', '5. The court', '- a\\) Small', '- b\\) Small', '- i\\. Roman one', '- ii\\. Roman two', '- iii\\. Roman three', '7) Seven']);
  has('and HTML numbers them the same way', list, ['<ol type="a"><li style="list-style-type:\'(a) \'">samples;</li>', '<ol start="5"><li>The court', '<ol type="i"><li>Roman one.</li><li>Roman two.</li><li>Roman three.</li></ol>', '<ol start="7">']);

  console.log('addresses, listings and the folder of pictures');
  const odd = await made('50% #2 (a)', 'md');
  has('a link with blanks and brackets is one address, and a good address is left alone', odd, ['[Link number 0](https://example.com/a%20%28b%29/c%20d)', '[Link number 1](https://example.com/plain?q=1&r=[2]#top)']);
  has('a listing that holds a fence is inside a longer one, and so is code in a line', odd, ['````\nWrite this', '```js', 'and save it.\n````', '``a`b``']);
  const picture = /!\[[^\]]*\]\(([^)]*)\)/.exec(odd);
  expect('the address of a picture leads to its file, whatever the PDF is called', picture?.[1] === '50%25%20%232%20%28a%29_images/image-1.png' && fs.existsSync(path.join(dir, '50% #2 (a)_images', 'image-1.png')), String(picture?.[1]));

  console.log('a picture whose mask has another size');
  for (const [name, width] of [['same', 200], ['smaller', 200], ['larger', 400]]) {
    await made(`mask-${name}`, 'md');
    const file = path.join(dir, `mask-${name}_images`, 'image-1.png');
    const { data, info } = fs.existsSync(file) ? await sharp(file).raw().toBuffer({ resolveWithObject: true }) : { data: [], info: {} };
    const clear = (x) => data[((info.height / 2) * info.width + x * info.width) * info.channels + 3];
    expect(`${name}: the picture is kept, clear where the mask says`, info.width === width && info.channels === 4 && clear(0.25) === 60 && clear(0.75) === 255, JSON.stringify([info.width, info.height, clear(0.25), clear(0.75)]));
  }
  finish();
})().catch((e) => { console.error(e); finish(1); });
