// SPDX-License-Identifier: AGPL-3.0-or-later
// Highlight, ink, text-box and picture stamp operations written by the PDF engine into pages of every kind (turned, offset, cropped, scaled, already
// annotated, protected) and with text in several scripts: where each mark lands, that it has an appearance, that the file is appended to
// and reads without repair. Needs the PDF engine (skipped without it).   node test/integration/pdf-workspace/annot-compat.test.js
const childProcess = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const conversion = require('../../../src/features/conversion');
const { check } = require('../../../src/features/pdf-workspace/ops');
const { createDocuments } = require('../../../src/features/pdf-workspace/documents');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const py = conversion.detectEngines().pdf;
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const dir = tmp.dir('annot-compat');
const at = (name) => path.join(dir, name);
const python = (code, ...args) => {
  const r = childProcess.spawnSync(py, ['-W', 'ignore', '-c', code, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

const MAKE = String.raw`import sys, pymupdf
name, turn, mode = sys.argv[1], int(sys.argv[2]), sys.argv[3]
d = pymupdf.open()
p = d.new_page(width=595, height=842)
p.insert_text((60, 120), "Alpha beta gamma delta", fontsize=20)
if mode == "offset":
    p.set_mediabox(pymupdf.Rect(100, 60, 695, 902))
if mode == "crop":
    p.set_cropbox(pymupdf.Rect(40, 50, 500, 700))
if mode == "unit":
    d.xref_set_key(p.xref, "UserUnit", "2")
if mode == "other":
    p.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(60, 100, 250, 125), "uri": "https://example.com/"})
p.set_rotation(turn)
if mode == "locked":
    d.save(name, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="open-me", owner_pw="owner-me")
else:
    d.save(name, expand=255)`;

const READ = String.raw`import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
if d.needs_pass: d.authenticate(sys.argv[2])
p = d[0]
turn = p.rotation_matrix
def shown(r): r = pymupdf.Rect(r) * turn; r.normalize(); return [r.x0, r.y0, r.x1, r.y1]
notes = []
for a in p.annots():
    pts = []
    for s in (a.vertices or []):
        if isinstance(s, tuple): pts.append(tuple(pymupdf.Point(s) * turn))
        else: pts.extend(tuple(pymupdf.Point(q) * turn) for q in s)
    pix = a.get_pixmap(alpha=False) if a.type[1] != "Link" else None
    notes.append({"type": a.type[1], "rect": shown(a.rect), "colors": a.colors, "opacity": a.opacity, "content": a.info.get("content", ""), "created": a.info.get("creationDate", ""), "points": pts,
      "ap": d.xref_get_key(a.xref, "AP")[0] != "null", "da": d.xref_get_key(a.xref, "DA")[1], "ink": bool(pix and any(c != 255 for c in pix.samples[:: pix.n]))})
words = [{"text": w[4], "rect": shown(w[:4])} for w in p.get_text("words")]
print(json.dumps({"annots": notes, "words": words, "size": [p.rect.width, p.rect.height], "repaired": d.is_repaired, "encrypted": d.metadata["encryption"], "rotation": p.rotation}))`;

const BEHIND = String.raw`import sys, pymupdf
d = pymupdf.open(sys.argv[1])
if d.needs_pass: d.authenticate(sys.argv[3])
for a in d[0].annots():
    if a.type[1] == "Underline":
        a.set_opacity(0.5)
    if a.type[1] == "Ink":
        stroke, whole = d.get_new_xref(), d.get_new_xref()
        d.update_object(stroke, d.xref_get_key(a.xref, "InkList")[1].strip()[1:-1])
        d.update_object(whole, "[%d 0 R]" % stroke)
        d.xref_set_key(a.xref, "InkList", "%d 0 R" % whole)
d.save(sys.argv[2], encryption=pymupdf.PDF_ENCRYPT_KEEP)`;

const list = (...ops) => { const file = at(`ops-${crypto.randomBytes(4).toString('hex')}.json`); fs.writeFileSync(file, JSON.stringify({ version: 1, ops: check(ops) })); return file; };
const run = (src, out, file, secrets) => conversion.runPdfTool('pdf_edit.py', [src, out, file], { src, secrets });
const look = (file, password = '') => JSON.parse(python(READ, file, password));
const near = (a, b, by) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by);
const hull = (points) => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
const reason = (promise) => promise.then(() => '', (e) => e.message);
const margin = (src, out, secrets) => conversion.runPdfTool('pdf_margin.py', [src, out], { src, secrets });
// The comments in a file, and the colour of its top right corner as it is shown.
const CORNER = String.raw`import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
if d.needs_pass: d.authenticate(sys.argv[2])
p = d[0]
pix = p.get_pixmap(alpha=False)
print(json.dumps({"corner": list(pix.pixel(pix.width - 4, 4)), "words": [a.info["content"] for a in p.annots() if a.info.get("content")]}))`;

// A white PNG with a red block at the corner that a page turned by `turn` shows at the top left, which is how the page sends a picture. "wide" is one that is too wide.
const PICTURE = String.raw`import base64, sys, pymupdf
turn = 0 if sys.argv[1] == "wide" else int(sys.argv[1])
w, h = (4097, 1) if sys.argv[1] == "wide" else (180, 72) if turn % 180 == 0 else (72, 180)
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, w, h), True)
pix.clear_with(255)
red = {0: (0, 0, 60, 36), 90: (0, h - 60, 36, h), 180: (w - 60, h - 36, w, h), 270: (w - 36, 0, w, 60)}[turn]
pix.set_rect(pymupdf.IRect(*red), (255, 0, 0, 255))
print(base64.b64encode(pix.tobytes("png")).decode())`;

const STAMPED = String.raw`import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
if d.needs_pass: d.authenticate(sys.argv[2])
p = d[0]
pix = p.get_pixmap(alpha=False)
found = [a for a in p.annots() if a.type[1] == "Stamp"]
r = pymupdf.Rect(found[0].rect) * p.rotation_matrix
r.normalize()
print(json.dumps({"count": len(found), "rect": [r.x0, r.y0, r.x1, r.y1], "first": list(pix.pixel(int(r.x0 + 15), int(r.y0 + 12))), "last": list(pix.pixel(int(r.x1 - 15), int(r.y1 - 12))), "repaired": d.is_repaired}))`;

// Adds one of each kind of annotation, a link and a form field to the file made above. One attachment annotation names a file it does not hold.
const MARKS = String.raw`import sys, pymupdf
d = pymupdf.open(sys.argv[1])
if d.needs_pass: d.authenticate(sys.argv[3])
p = d[0]
w, h = p.cropbox.width, p.cropbox.height
p.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(20, 20, 90, 34), "uri": "https://example.org/"})
mark = p.add_highlight_annot(pymupdf.Rect(60, 100, 250, 125)); mark.set_opacity(0.4); mark.set_info(content="Hidden-words"); mark.update()
bare = p.add_underline_annot(pymupdf.Rect(60, 100, 250, 125)); d.xref_set_key(bare.xref, "AP", "null")
p.add_ink_annot([[(w * 0.2, h * 0.5), (w * 0.4, h * 0.55)]])
p.add_freetext_annot(pymupdf.Rect(w * 0.2, h * 0.6, w * 0.6, h * 0.65), "Boxed", fontsize=14, rotate=p.rotation)
spot = p.add_text_annot((w * 0.5, h * 0.3), "Spot-words"); spot.set_popup(pymupdf.Rect(w * 0.5, h * 0.3, w * 0.8, h * 0.4)); spot.update()
p.add_file_annot((w * 0.3, h * 0.8), b"held-bytes", "held.txt")
lost = p.add_file_annot((w * 0.7, h * 0.8), b"x", "lost.txt"); d.xref_set_key(lost.xref, "FS", "<</Type/Filespec/F(lost.txt)>>")
field = pymupdf.Widget(); field.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT; field.field_name = "name"; field.rect = pymupdf.Rect(60, 300, 200, 320); field.field_value = "typed"; p.add_widget(field)
d.save(sys.argv[2], encryption=pymupdf.PDF_ENCRYPT_KEEP)`;

// How alike two files' first pages are at 100 dpi, the first without the notes whose icons flattening leaves out, and what the second holds.
const FLAT = String.raw`import json, sys, pymupdf
before, after = pymupdf.open(sys.argv[1]), pymupdf.open(sys.argv[2])
for d in (before, after):
    if d.needs_pass: d.authenticate(sys.argv[3])
p = before[0]
for x in [a.xref for a in p.annots(types=[pymupdf.PDF_ANNOT_TEXT])]: p.delete_annot(p.load_annot(x))
q = after[0]
a, b = p.get_pixmap(dpi=100), q.get_pixmap(dpi=100)
count = a.width * a.height
one, two = a.samples, b.samples
differ = sum(1 for i in range(count) if any(abs(one[i * 3 + c] - two[i * 3 + c]) > 16 for c in range(3))) if (a.width, a.height) == (b.width, b.height) else count
objects = "".join(after.xref_object(x) for x in range(1, after.xref_length()))
print(json.dumps({"alike": 1 - differ / count, "annots": len(list(q.annots())), "links": [len(p.get_links()), len(q.get_links())], "fields": [f.field_value for f in q.widgets()],
  "words": [t for t in ("Hidden-words", "Spot-words") if t in objects], "held": [after.embfile_get(n).decode() for n in after.embfile_names()],
  "repaired": after.is_repaired, "encrypted": after.metadata["encryption"]}))`;

const CASES = [
  ['upright', 0, 'plain'], ['turned 90', 90, 'plain'], ['turned 180', 180, 'plain'], ['turned 270', 270, 'plain'],
  ['a media box that does not start at 0, 0', 0, 'offset'], ['a turned page with a media box that does not start at 0, 0', 90, 'offset'],
  ['a crop box inside the media box', 0, 'crop'], ['a turned page with a crop box', 270, 'crop'],
  ['a user unit of 2', 0, 'unit'], ['an annotation made by another program', 0, 'other'], ['a protected file', 0, 'locked'],
];
const SECRET = { password: 'open-me' };

(async () => {
  for (const [name, turn, mode] of CASES) {
    console.log(name);
    const src = at(`${mode}-${turn}.pdf`);
    python(MAKE, src, String(turn), mode);
    const before = look(src, 'open-me');
    const line = hull(before.words.filter((w) => ['Alpha', 'beta', 'gamma', 'delta'].includes(w.text)).flatMap((w) => [[w.rect[0], w.rect[1]], [w.rect[2], w.rect[3]]]));
    const [w, h] = before.size;
    const quad = [line[0], line[1], line[2], line[1], line[0], line[3], line[2], line[3]];
    const stroke = [w * 0.2, h * 0.5, w * 0.4, h * 0.55, w * 0.6, h * 0.5];
    const box = [w * 0.2, h * 0.7, w * 0.6, h * 0.75];
    const out = at(`out-${mode}-${turn}.pdf`);
    await run(src, out, list(
      { op: 'annot.add', type: 'highlight', page: 1, color: [255, 216, 77], quads: [quad] },
      { op: 'annot.add', type: 'ink', page: 1, color: [0, 0, 0], thickness: 2, paths: [stroke] },
      { op: 'annot.add', type: 'freetext', page: 1, color: [200, 0, 0], rect: box, text: 'Hello cafe', size: 14, font: 'Helvetica' },
    ), mode === 'locked' ? SECRET : undefined);
    const after = look(out, 'open-me');
    const mine = after.annots.filter((a) => a.type !== 'Link');
    const kept = before.annots.length;
    expect('the three marks are there and what was there before is kept', mine.map((a) => a.type).join() === 'Highlight,Ink,FreeText' && after.annots.length === kept + 3, after.annots.map((a) => a.type).join());
    expect('every mark has an appearance, and the ink and the text show', mine.every((a) => a.ap) && mine[1].ink && mine[2].ink);
    expect('the page is as turned as before and the file reads without repair', after.rotation === before.rotation && after.repaired === false);
    expect('the highlight covers the line as it is shown, with the margin PyMuPDF gives its box', near(mine[0].rect, line, mode === 'unit' ? 14 : 7), JSON.stringify([mine[0].rect, line]));
    expect('the highlight is the colour asked for', near(mine[0].colors.stroke.map((c) => Math.round(c * 255)), [255, 216, 77], 1));
    expect('the stroke runs where it was drawn, as the page is shown', near(hull(mine[1].points), [stroke[0], Math.min(stroke[1], stroke[3], stroke[5]), stroke[4], Math.max(stroke[1], stroke[3], stroke[5])], 3), JSON.stringify([hull(mine[1].points), stroke]));
    expect('the text box starts at the corner it was given and holds the text', mine[2].content === 'Hello cafe' && near(mine[2].rect.slice(0, 2), box.slice(0, 2), 3), JSON.stringify([mine[2].rect, box]));
    if (mode !== 'locked') expect('it was appended: the file it started from is the start of the result', fs.readFileSync(out).subarray(0, fs.statSync(src).size).equals(fs.readFileSync(src)));
    else expect('a protected file stays protected with the same encryption', after.encrypted === before.encrypted && after.encrypted !== 'None', after.encrypted);

    console.log(`${name}: a picture stamp`);
    const stamped = at(`stamp-${mode}-${turn}.pdf`);
    const place = [w * 0.3, h * 0.2, w * 0.3 + 180, h * 0.2 + 72];
    await run(src, stamped, list({ op: 'annot.add', type: 'stamp', page: 1, rect: place, picture: python(PICTURE, String(turn)) }), mode === 'locked' ? SECRET : undefined);
    const sealed = JSON.parse(python(STAMPED, stamped, 'open-me'));
    expect('the stamp is one more mark, where it was put as the page is shown, and the file reads without repair', sealed.count === 1 && near(mode === 'unit' ? sealed.rect.slice(0, 2) : sealed.rect, mode === 'unit' ? place.slice(0, 2) : place, 3) && sealed.repaired === false, JSON.stringify([sealed.rect, place]));
    if (mode !== 'unit') expect('its picture is upright on the page as it is shown', sealed.first[0] > 200 && sealed.first[1] < 60 && sealed.last.every((c) => c > 240), JSON.stringify(sealed));

    console.log(`${name}: marks over text, comments, and changing what is there`);
    const second = at(`more-${mode}-${turn}.pdf`);
    const spot = [w * 0.7, h * 0.3];
    await run(out, second, list(
      { op: 'annot.add', type: 'underline', page: 1, color: [255, 0, 0], quads: [quad] },
      { op: 'annot.add', type: 'strikeout', page: 1, color: [0, 0, 255], quads: [quad] },
      { op: 'annot.add', type: 'highlight', page: 1, color: [255, 216, 77], opacity: 0, quads: [quad], contents: 'Said about the line' },
      { op: 'annot.add', type: 'note', page: 1, color: [255, 216, 77], at: spot, contents: 'A note on the page' },
    ), mode === 'locked' ? SECRET : undefined);
    const more = look(second, 'open-me').annots.filter((a) => a.type !== 'Link').slice(3);
    expect('the underline, the strike through, the comment and the note are there with an appearance', more.map((a) => a.type).join() === 'Underline,StrikeOut,Highlight,Text' && more.every((a) => a.ap), more.map((a) => a.type).join());
    expect('the underline and the strike through lie on the line, in the colours asked for', [more[0], more[1]].every((a) => near(a.rect, line, mode === 'unit' ? 14 : 7)) && near(more[0].colors.stroke.map((c) => Math.round(c * 255)), [255, 0, 0], 1) && near(more[1].colors.stroke.map((c) => Math.round(c * 255)), [0, 0, 255], 1), JSON.stringify([more[0].rect, more[1].rect, line]));
    expect('each mark carries the time it was made, in UTC', more.every((a) => /^D:\d{14}\+00'00'$/.test(a.created)), JSON.stringify(more.map((a) => a.created)));
    expect('the comment is a highlight that shows nothing and holds the words, so other readers list it as a comment', more[2].opacity === 0 && more[2].content === 'Said about the line' && !more[2].ink);
    expect('the note sits where it was put, as the page is shown', near(more[3].rect.slice(0, 2), spot, mode === 'unit' ? 24 : 20) && more[3].content === 'A note on the page', JSON.stringify([more[3].rect, spot]));

    const third = at(`changed-${mode}-${turn}.pdf`);
    const ink = look(second, 'open-me').annots.find((a) => a.type === 'Ink');
    const text = look(second, 'open-me').annots.find((a) => a.type === 'FreeText');
    const xrefs = JSON.parse(python('import sys, json, pymupdf\nd = pymupdf.open(sys.argv[1])\nif d.needs_pass: d.authenticate(sys.argv[2])\nfound = {}\nfor a in d[0].annots(): found.setdefault(a.type[1], a.xref)\nprint(json.dumps(found))', second, 'open-me'));
    await run(second, third, list(
      { op: 'annot.update', page: 1, xref: xrefs.Ink, paths: [stroke.map((v, i) => v + (i % 2 ? 10 : 40))] },
      { op: 'annot.update', page: 1, xref: xrefs.FreeText, rect: [text.rect[0], text.rect[1] + 30, text.rect[2], text.rect[3] + 30], contents: 'Changed words' },
      { op: 'annot.update', page: 1, xref: xrefs.Underline, contents: 'Why underlined' },
      { op: 'annot.update', page: 1, xref: xrefs.Highlight, color: [0, 200, 0] },
      { op: 'annot.delete', page: 1, xref: xrefs.Text },
    ), mode === 'locked' ? SECRET : undefined);
    const changed = look(third, 'open-me').annots.filter((a) => a.type !== 'Link');
    const of = (kind) => changed.find((a) => a.type === kind);
    expect('an ink stroke is placed again by its points, keeps its size and has an appearance that shows', near(of('Ink').rect, [ink.rect[0] + 40, ink.rect[1] + 10, ink.rect[2] + 40, ink.rect[3] + 10], 2) && of('Ink').ink, JSON.stringify([of('Ink').rect, ink.rect]));
    expect('a text box moves and its words change', near(of('FreeText').rect.slice(0, 2), [text.rect[0], text.rect[1] + 30], 3) && of('FreeText').content === 'Changed words' && of('FreeText').ink, JSON.stringify([of('FreeText').rect, text.rect]));
    expect('an underline gets a comment, a highlight a colour, and a note can be deleted', of('Underline').content === 'Why underlined' && near(of('Highlight').colors.stroke.map((c) => Math.round(c * 255)), [0, 200, 0], 1) && !changed.some((a) => a.type === 'Text'), changed.map((a) => a.type).join());
    expect('what was not touched is still there', changed.length === look(second, 'open-me').annots.filter((a) => a.type !== 'Link').length - 1);
    const solid = at(`solid-${mode}-${turn}.pdf`);
    const behind = at(`behind-${mode}-${turn}.pdf`);
    python(BEHIND, third, behind, 'open-me');
    await run(behind, solid, list(
      { op: 'annot.update', page: 1, xref: xrefs.Underline, opacity: 1 },
      { op: 'annot.update', page: 1, xref: xrefs.Ink, paths: [stroke] },
    ), mode === 'locked' ? SECRET : undefined);
    const whole = look(solid, 'open-me').annots;
    expect('a faint mark can be made solid again', look(behind, 'open-me').annots.find((a) => a.type === 'Underline').opacity === 0.5 && [1, -1].includes(whole.find((a) => a.type === 'Underline').opacity), String(whole.find((a) => a.type === 'Underline').opacity));
    expect('ink whose points are kept in objects of their own can be placed', near(whole.find((a) => a.type === 'Ink').rect, ink.rect, 2), JSON.stringify([whole.find((a) => a.type === 'Ink').rect, ink.rect]));
    const cleared = at(`cleared-${mode}-${turn}.pdf`);
    const comment = look(third, 'open-me').annots;
    const carrier = JSON.parse(python('import sys, json, pymupdf\nd = pymupdf.open(sys.argv[1])\nif d.needs_pass: d.authenticate(sys.argv[2])\nprint(json.dumps([a.xref for a in d[0].annots() if a.type[1] == "Highlight" and a.opacity == 0]))', third, 'open-me'));
    await run(third, cleared, list({ op: 'annot.update', page: 1, xref: carrier[0], contents: '' }), mode === 'locked' ? SECRET : undefined);
    expect('taking the words from a mark that shows nothing takes the mark', look(cleared, 'open-me').annots.filter((a) => a.type === 'Highlight').length === comment.filter((a) => a.type === 'Highlight').length - 1);
    console.log(`${name}: the margin for other readers`);
    const shown = at(`margin-${mode}-${turn}.pdf`);
    await margin(third, shown, mode === 'locked' ? SECRET : undefined);
    const bytes = fs.readFileSync(shown);
    const plain = Number(/\n%PomeloMargin (\d+)\n$/.exec(bytes.subarray(-40).toString('latin1'))?.[1]);
    const without = at(`without-${mode}-${turn}.pdf`);
    fs.writeFileSync(without, bytes.subarray(0, plain));
    expect('the file is the PDF as it was, then the margin, then the length of that PDF', JSON.stringify(look(without, 'open-me')) === JSON.stringify(look(third, 'open-me')), String(plain));
    const wide = look(shown, 'open-me');
    const unit = mode === 'unit' ? 2 : 1;
    expect('the page is wider by the margin on the side shown on the right, and as high as before', near(wide.size, [before.size[0] + 190 * unit, before.size[1]], 1) || near(wide.size, [before.size[0] + 190, before.size[1]], 1), JSON.stringify([wide.size, before.size]));
    const spotOf = (words, text) => words.find((word) => word.text === text)?.rect;
    expect('the text of the page is where it was', before.words.length > 0 && before.words.every((word) => near(spotOf(wide.words, word.text) ?? [], word.rect, 1)), JSON.stringify([before.words, wide.words.slice(0, before.words.length)]));
    expect('each comment is written in the margin', ['Said', 'Why', 'underlined'].every((text) => (spotOf(wide.words, text) ?? [0])[0] > before.size[0] - 1) && wide.words.filter((word) => word.text === 'Comment').length === 2, wide.words.map((word) => word.text).join(' '));
    const corner = JSON.parse(python(CORNER, shown, 'open-me'));
    expect('the margin is grey, and no comment is left for a viewer to pop up', near(corner.corner, [244, 244, 245], 2) && !corner.words.some((text) => /Said|Why/.test(text)), JSON.stringify(corner));
    expect('the file reads without repair, and a protected one stays protected', wide.repaired === false && wide.encrypted === before.encrypted, wide.encrypted);

    if (mode !== 'locked') expect('every one of these was appended: the file each started from is the start of the result', [[out, second], [second, third], [third, cleared]].every(([from, to]) => fs.readFileSync(to).subarray(0, fs.statSync(from).size).equals(fs.readFileSync(from))));

    console.log(`${name}: flattening`);
    const marked = at(`marked-${mode}-${turn}.pdf`);
    const flat = at(`flat-${mode}-${turn}.pdf`);
    python(MARKS, src, marked, 'open-me');
    await run(marked, flat, list({ op: 'annot.flatten' }), mode === 'locked' ? SECRET : undefined);
    const result = JSON.parse(python(FLAT, marked, flat, 'open-me'));
    expect('no annotation is left and the page looks the same at 100 dpi', result.annots === 0 && result.alike >= 0.995, JSON.stringify(result));
    expect('links and form fields stay, and the file an annotation held is now attached to the document', result.links[0] === result.links[1] && result.links[0] > 0 && result.fields.join() === 'typed' && result.held.join() === 'held-bytes', JSON.stringify(result));
    expect('no comment is left anywhere in the file', result.words.length === 0, result.words.join());
    expect('the file reads without repair, and a protected one stays protected', result.repaired === false && result.encrypted === look(marked, 'open-me').encrypted, result.encrypted);
  }

  console.log('text in several scripts');
  const plain = at('plain-0.pdf');
  for (const [name, text] of [['Latin with accents', 'Café naïve Zoë'], ['Greek', 'Ελληνικά'], ['Cyrillic', 'Привет мир'], ['Chinese', '你好世界'], ['Arabic', 'مرحبا بالعالم'], ['an emoji', 'Hi 😀']]) {
    const out = at(`text-${crypto.randomBytes(3).toString('hex')}.pdf`);
    const said = await reason(run(plain, out, list({ op: 'annot.add', type: 'freetext', page: 1, color: [0, 0, 0], rect: [60, 400, 400, 440], text, size: 16, font: 'Helvetica' })));
    const note = said ? null : look(out).annots.find((a) => a.type === 'FreeText');
    expect(`${name}: it is refused with a reason, or written with an appearance that shows`, said ? said.length > 0 : note.ap && note.content === text && note.ink, said || JSON.stringify(note));
    console.log(`    ${name}: ${said ? `refused (${said.split('\n').pop()})` : `written${note.ink ? ' and drawn' : ' but nothing is drawn'}`}`);
  }

  console.log('the fonts of a text box');
  for (const [font, resource] of [['Helvetica', 'Helv'], ['Times', 'TiRo'], ['Courier', 'Cour']]) {
    const out = at(`font-${font}.pdf`);
    await run(plain, out, list({ op: 'annot.add', type: 'freetext', page: 1, color: [0, 0, 0], rect: [60, 400, 400, 440], text: 'Hello cafe', size: 16, font }));
    const note = look(out).annots.find((a) => a.type === 'FreeText');
    expect(`${font} is written in the ${resource} font and drawn`, note.da.includes(`/${resource} `) && note.ink, note.da);
  }

  console.log('a margin through Save and open');
  const commented = at('changed-plain-0.pdf');
  const own = at('own.pdf');
  fs.copyFileSync(commented, own);
  const documents = createDocuments({ runPdfTool: conversion.runPdfTool });
  const first = await documents.open(own);
  await documents.apply(first.token, check([{ op: 'pages.rotate', pages: [1], by: 90 }]));
  await documents.save(first.token);
  const saved = look(own);
  expect('a saved file shows the margin to other readers', saved.words.some((word) => word.text === 'Comment'));
  documents.close(first.token);
  const again = await documents.open(own);
  const size = again.size;
  const read = at('read-back.pdf');
  fs.writeFileSync(read, Buffer.from(await documents.read(again.token, 0, size)));
  const back = look(read);
  expect('Pomelo opens it without the margin, with every comment still a comment', size < fs.statSync(own).size && !back.words.some((word) => word.text === 'Comment') && back.annots.filter((a) => a.content).length === look(commented).annots.filter((a) => a.content).length && back.repaired === false, JSON.stringify(back.annots.map((a) => [a.type, a.content])));
  await documents.closeAll();

  console.log('when there is no margin to draw');
  const none = at('none.pdf');
  await margin(plain, none);
  expect('a file with no comment is written whole, as it was', JSON.stringify(look(none).words) === JSON.stringify(look(plain).words) && !fs.readFileSync(none, 'latin1').includes('%PomeloMargin'));
  fs.rmSync(none);
  const signed = at('signed.pdf');
  python('import sys, pymupdf\nd = pymupdf.open(sys.argv[1])\nfield, value = d.get_new_xref(), d.get_new_xref()\nd.update_object(value, "<</Type/Sig>>")\nd.update_object(field, "<</FT/Sig/T(s)/V %d 0 R>>" % value)\nd.xref_set_key(d.pdf_catalog(), "AcroForm", "<</SigFlags 3/Fields[%d 0 R]>>" % field)\nd.save(sys.argv[2])', commented, signed);
  await margin(signed, none);
  expect('a signed one is left alone: nothing is written', !fs.existsSync(none));
  expect('a file that is not there is refused with a reason', (await reason(margin(at('missing.pdf'), none))).length > 0 && !fs.existsSync(none));

  console.log('what is refused');
  const mistakes = {
    'a page past the end': { op: 'annot.add', type: 'ink', page: 5, color: [0, 0, 0], thickness: 1, paths: [[1, 1, 5, 5]] },
    'a picture stamp that is not a PNG': { op: 'annot.add', type: 'stamp', page: 1, rect: [1, 1, 100, 40], picture: 'iVBORw0KGgoAAAAA' },
    'a picture stamp wider than 4096 pixels': { op: 'annot.add', type: 'stamp', page: 1, rect: [1, 1, 100, 40], picture: python(PICTURE, 'wide') },
    'a text box of blank text': { op: 'annot.add', type: 'freetext', page: 1, color: [0, 0, 0], rect: [1, 1, 100, 40], text: ' ', size: 12, font: 'Helvetica' },
  };
  for (const [what, op] of Object.entries(mistakes)) {
    const fileOp = at(`bad-${crypto.randomBytes(3).toString('hex')}.json`);
    fs.writeFileSync(fileOp, JSON.stringify({ version: 1, ops: [op] }));
    const out = at(`bad-${crypto.randomBytes(3).toString('hex')}.pdf`);
    expect(`${what} is refused and nothing is written`, (await reason(run(plain, out, fileOp))).length > 0 && !fs.existsSync(out));
  }
  const nothing = at('nothing.pdf');
  expect('flattening a file with no annotation is refused with a reason', (await reason(run(plain, nothing, list({ op: 'annot.flatten' })))).includes('there are no annotations to flatten') && !fs.existsSync(nothing));
  const unchecked = at('unchecked.json');
  fs.writeFileSync(unchecked, JSON.stringify({ version: 1, ops: [{ op: 'annot.add', type: 'highlight', page: 1, color: [255, 216, 77] }] }));
  expect('a highlight with no quads is refused by the helper itself', (await reason(run(plain, at('unchecked.pdf'), unchecked))).length > 0 && !fs.existsSync(at('unchecked.pdf')));
  finish();
})().catch((e) => { console.error(e); finish(2); });
