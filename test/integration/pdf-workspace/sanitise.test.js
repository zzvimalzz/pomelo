// SPDX-License-Identifier: AGPL-3.0-or-later
// Removing hidden information with the real PDF engine: each of the six kinds on its own, on a PDF that holds all of them, what must
// stay, a protected file, and the refusals.
// Needs the PDF engine (skipped without it).   node test/integration/pdf-workspace/sanitise.test.js
const crypto = require('crypto');
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const conversion = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const py = conversion.detectEngines().pdf;
if (!py) { console.log('  PDF engine not installed: skipped'); finish(0); return; }

const dir = tmp.dir('sanitise');
const at = (name) => path.join(dir, name);
const PASSWORD = `Pw-${crypto.randomBytes(8).toString('hex')}`;
const KINDS = ['information', 'attachments', 'scripts', 'thumbnails', 'comments', 'hidden_text'];

const python = (code, ...args) => {
  const r = childProcess.spawnSync(py, ['-W', 'ignore', '-c', code, ...args], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

// A JPEG with a colour profile, with what a camera writes about it and a second picture after its end as phones add.
const JPEG = String.raw`import io
from PIL import Image, ImageCms
def jpeg(**more):
    pic = Image.effect_noise((64, 48), 60).convert("RGB")
    exif = Image.Exif()
    exif[0x010f] = "EXIFMARK camera"
    out = io.BytesIO()
    pic.save(out, "JPEG", quality=80, exif=exif, comment=b"EXIFMARK comment", icc_profile=ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes(), **more)
    small = io.BytesIO()
    pic.resize((8, 6)).save(small, "JPEG", exif=exif)
    return out.getvalue() + small.getvalue()
`;

const full = at('full.pdf');
python(String.raw`import re, sys, zlib, pymupdf
${JPEG}
d = pymupdf.open()
page = d.new_page()
page.insert_text((72, 100), "VISIBLEMARK words you can read")
page.insert_text((72, 140), "HIDDENMARK recognised text", render_mode=3)
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 40), False)
pix.set_rect(pix.irect, (200, 30, 30))
page.insert_image(pymupdf.Rect(300, 72, 340, 112), pixmap=pix)
page.add_highlight_annot(page.search_for("VISIBLEMARK")[0]).set_info(content="COMMENTMARK")
page.add_text_annot((400, 300), "NOTEMARK")
page.add_file_annot((400, 400), b"ATTACHEDMARK", "annotation-file.txt")
page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(72, 90, 200, 105), "uri": "https://example.com/"})
launch = d.get_new_xref()
d.update_object(launch, "<</S/Launch/F(calc.exe)>>")
page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(72, 200, 200, 220), "uri": "https://example.org/"})
d.xref_set_key(page.annot_xrefs()[-1][0], "A", "%d 0 R" % launch)
w = pymupdf.Widget()
w.field_type = pymupdf.PDF_WIDGET_TYPE_TEXT
w.field_name = "name"
w.field_value = "FIELDMARK"
w.rect = pymupdf.Rect(50, 500, 250, 520)
page.add_widget(w)
js = d.get_new_xref()
d.update_object(js, "<</S/JavaScript/JS(app.alert\\('SCRIPTMARK'\\))>>")
widget = [x for x, t, _ in page.annot_xrefs() if t == pymupdf.PDF_ANNOT_WIDGET][0]
d.xref_set_key(widget, "AA", "<</K %d 0 R>>" % js)
cat = d.pdf_catalog()
d.xref_set_key(cat, "OpenAction", "%d 0 R" % js)
d.xref_set_key(cat, "Names", "<</JavaScript <</Names[(start) %d 0 R]>>>>" % js)
d.xref_set_key(cat, "AA", "<</WC %d 0 R>>" % js)
d.xref_set_key(page.xref, "AA", "<</O %d 0 R>>" % js)
d.embfile_add("embedded.txt", b"EMBEDDEDMARK")
d.xref_set_key(cat, "AF", "[%s 0 R]" % re.search(r"(\d+) 0 R", d.xref_get_key(cat, "Names/EmbeddedFiles/Names")[1]).group(1))
d.xref_set_key(cat, "PageMode", "/UseAttachments")
d.set_metadata({"title": "TITLEMARK", "author": "AUTHORMARK", "subject": "s", "keywords": "k", "creator": "CREATORMARK", "producer": "PRODUCERMARK"})
d.set_xml_metadata("<x:xmpmeta xmlns:x='adobe:ns:meta/'>XMPMARK</x:xmpmeta>")
info = d.get_new_xref()
d.update_object(info, "<</Private(PIECEMARK)>>")
d.xref_set_key(cat, "PieceInfo", "<</Tool %d 0 R>>" % info)
d.xref_set_key(page.xref, "PieceInfo", "<</Tool %d 0 R>>" % info)
thumb = d.get_new_xref()
d.update_object(thumb, "<</Type/XObject/Subtype/Image/Width 1/Height 1/ColorSpace/DeviceGray/BitsPerComponent 8>>")
d.update_stream(thumb, b"\x80")
d.xref_set_key(page.xref, "Thumb", "%d 0 R" % thumb)
d.new_page().insert_text((72, 100), "SECONDPAGE")
d.set_toc([[1, "To page two", 2], [1, "Starts a program", 1], [1, "Starts one after a link", 1]])
marks = d.get_outline_xrefs()
for mark, action in zip(marks[1:], ("<</S/Launch/F(calc.exe)>>", "<</S/URI/URI(https://example.com/)/Next[<</S/Launch/F(calc.exe)>>]>>")):
    d.xref_set_key(mark, "Dest", "null")
    d.xref_set_key(mark, "A", action)
d = pymupdf.open("pdf", d.tobytes(expand=255))
page = d[0]
page.insert_image(pymupdf.Rect(300, 130, 364, 178), stream=jpeg(progressive=True))
page.insert_image(pymupdf.Rect(400, 130, 464, 178), stream=jpeg())
packed = page.get_images()[-1][0]
raw = d.xref_stream_raw(packed)
d.update_stream(packed, zlib.compress(raw), compress=False)
d.xref_set_key(packed, "Filter", "[/FlateDecode/DCTDecode]")
d.xref_set_key(packed, "DecodeParms", "[null<</ColorTransform 1>>]")
d.save(sys.argv[1])`, full);

const LOOK = String.raw`import json, sys, pymupdf
d = pymupdf.open(sys.argv[1])
if d.needs_pass and not d.authenticate(sys.argv[2]):
    print(json.dumps({"locked": True}))
    sys.exit()
cat = d.pdf_catalog()
page = d[0]
raw = b"".join(d.xref_stream_raw(x) or b"" for x in range(1, d.xref_length())) + b"".join(d.xref_object(x).encode("latin-1", "replace") for x in range(1, d.xref_length()))
kinds = [t for x, t, _ in page.annot_xrefs()]
shots = [d.extract_image(i[0]) for i in page.get_images() if d.extract_image(i[0])["ext"] == "jpeg"]
meta = d.metadata
print(json.dumps({
    "information": bool(meta.get("title") or meta.get("author") or meta.get("creator") or meta.get("producer")) or bool(d.get_xml_metadata().strip()) or d.xref_get_key(cat, "PieceInfo")[0] != "null" or d.xref_get_key(page.xref, "PieceInfo")[0] != "null",
    "attachments": d.embfile_count() + kinds.count(pymupdf.PDF_ANNOT_FILE_ATTACHMENT) + (d.xref_get_key(cat, "AF")[0] != "null"),
    "scripts": [d.xref_get_key(cat, "OpenAction")[0], d.xref_get_key(cat, "AA")[0], d.xref_get_key(cat, "Names/JavaScript")[0], d.xref_get_key(page.xref, "AA")[0],
                any(d.xref_get_key(x, "AA")[0] != "null" for x, t, _ in page.annot_xrefs()), any(d.xref_get_key(x, "A/S")[1] == "/Launch" for x, t, _ in page.annot_xrefs())],
    "bookmarks": [d.xref_get_key(x, "A")[0] != "null" for x in d.get_outline_xrefs()],
    "camera": sum(b"EXIFMARK" in s["image"] for s in shots),
    "profiles": sum(b"ICC_PROFILE" in s["image"] for s in shots),
    "thumbnails": d.xref_get_key(page.xref, "Thumb")[0],
    "comments": [t for t in kinds if t not in (pymupdf.PDF_ANNOT_WIDGET, pymupdf.PDF_ANNOT_LINK, pymupdf.PDF_ANNOT_POPUP)],
    "links": kinds.count(pymupdf.PDF_ANNOT_LINK),
    "opening": len(page.get_links()),
    "fields": [w.field_value for w in page.widgets()],
    "text": page.get_text(),
    "pages": d.page_count,
    "second": d[1].get_text().strip() if d.page_count > 1 else "",
    "encrypted": bool(d.metadata["encryption"]),
    "words": {w: (w.encode() in raw) for w in ("TITLEMARK", "XMPMARK", "PIECEMARK", "EMBEDDEDMARK", "ATTACHEDMARK", "SCRIPTMARK")},
}))`;
const look = (file, password = '') => JSON.parse(python(LOOK, file, password));
const pixels = (file) => python('import sys, pymupdf, hashlib\nd = pymupdf.open(sys.argv[1])\nprint(hashlib.sha1(d[0].get_pixmap(dpi=72).samples).hexdigest())', file);

const list = (...ops) => { const file = at(`ops-${crypto.randomBytes(4).toString('hex')}.json`); fs.writeFileSync(file, JSON.stringify({ version: 1, ops })); return file; };
const clean = (...on) => ({ op: 'sanitise', ...Object.fromEntries(KINDS.map((key) => [key, on.includes(key)])) });
const tool = (src, out, file, secrets) => conversion.runPdfTool('pdf_edit.py', [src, out, file], { src, secrets });
const reason = (promise) => promise.then(() => '', (e) => e.message);

(async () => {
  const before = look(full);
  expect('the test file holds all six kinds and the things that must stay', before.information && before.camera === 2 && before.bookmarks.join() === 'true,true,true' && before.attachments === 3 && before.scripts.every((v) => v !== 'null' && v !== false) && before.thumbnails === 'xref' && before.comments.length === 3 && before.links >= 2 && before.fields[0] === 'FIELDMARK' && before.text.includes('HIDDENMARK') && before.words.SCRIPTMARK, JSON.stringify(before));

  console.log('one box at a time');
  const results = {};
  for (const kind of KINDS) {
    const out = at(`only-${kind}.pdf`);
    const said = await tool(full, out, list(clean(kind)));
    expect(`${kind} alone writes the whole file`, /^\{"saved": "full"\}$/m.test(said));
    results[kind] = look(out);
  }
  const gone = (kind, now) => ({
    information: !now.information && now.camera === 0 && !now.words.TITLEMARK && !now.words.XMPMARK && !now.words.PIECEMARK,
    attachments: now.attachments === 0 && !now.words.EMBEDDEDMARK && !now.words.ATTACHEDMARK,
    scripts: now.scripts.every((v) => v === 'null' || v === false) && now.bookmarks.join() === 'true,false,false' && !now.words.SCRIPTMARK,
    thumbnails: now.thumbnails === 'null',
    comments: now.comments.length === 0,
    hidden_text: !now.text.includes('HIDDENMARK'),
  })[kind];
  for (const kind of KINDS) {
    expect(`${kind}: what it names is gone`, gone(kind, results[kind]), JSON.stringify(results[kind]));
    const others = KINDS.filter((k) => k !== kind && gone(k, results[kind]));
    expect(`${kind}: each of the other five is still there`, others.length === 0, others.join(', '));
    expect(`${kind}: the page text, links, form field and second page stay`, results[kind].text.includes('VISIBLEMARK') && results[kind].links === before.links && results[kind].fields[0] === 'FIELDMARK' && results[kind].second === 'SECONDPAGE' && results[kind].pages === 2);
  }
  expect('a link that opens a program loses that action with the scripts and stays a link', results.scripts.links === before.links && results.scripts.opening === before.opening - 1 && results.scripts.scripts[5] === false);
  expect('a bookmark that starts a program loses that action with the scripts and stays, as does one that goes to a page', results.scripts.bookmarks.length === 3 && results.comments.bookmarks.join() === 'true,true,true');
  expect('the pictures lose what the camera wrote with the information, and keep their colour profile', results.information.profiles === 2 && results.comments.camera === 2);
  expect('comments leaves the links and the form field', results.comments.links === before.links && results.comments.fields[0] === 'FIELDMARK');
  expect('hidden text leaves the visible text and the comments', results.hidden_text.text.includes('VISIBLEMARK') && results.hidden_text.comments.length === 3);

  console.log('the pages look the same');
  const plain = at('plain.pdf');
  python('import pymupdf, sys\nd = pymupdf.open(sys.argv[1])\nfor x, t in [(a.xref, a.type[0]) for a in d[0].annots()]:\n    if t == pymupdf.PDF_ANNOT_FILE_ATTACHMENT:\n        d[0].delete_annot(d[0].load_annot(x))\nd.save(sys.argv[2])', full, plain);
  const same = at('same.pdf');
  await tool(plain, same, list(clean('information', 'attachments', 'scripts', 'thumbnails')));
  expect('with the first four ticked, the pages are the same pictures at 72 dpi (the paper clip of a file attachment goes with the attachment)', pixels(same) === pixels(plain));
  const lookSame = look(same);
  expect('and the comments and the recognised text are still there', lookSame.comments.length === 2 && lookSame.text.includes('HIDDENMARK'));

  console.log('everything at once');
  const all = at('all.pdf');
  await tool(full, all, list(clean(...KINDS)));
  const none = look(all);
  expect('all six are gone and the visible text stays', KINDS.every((k) => gone(k, none)) && none.text.includes('VISIBLEMARK') && none.second === 'SECONDPAGE', JSON.stringify(none));

  console.log('a protected file');
  const locked = at('locked.pdf');
  python('import pymupdf, sys\nd = pymupdf.open(sys.argv[1])\nd.save(sys.argv[2], encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw=sys.argv[3], owner_pw="owner-" + sys.argv[3])', full, locked, PASSWORD);
  const lockedOut = at('locked-clean.pdf');
  await tool(locked, lockedOut, list(clean('information', 'attachments', 'comments')), { password: PASSWORD });
  const protectedNow = look(lockedOut, PASSWORD);
  expect('it keeps its password and loses what was ticked', protectedNow.encrypted && look(lockedOut).locked === true && !protectedNow.information && protectedNow.attachments === 0 && protectedNow.comments.length === 0 && protectedNow.text.includes('VISIBLEMARK'));
  expect('without the password nothing is written', (await reason(tool(locked, at('locked-none.pdf'), list(clean('information'))))).includes('password-protected') && !fs.existsSync(at('locked-none.pdf')));

  console.log('a file that has had pages deleted');
  const trimmed = at('trimmed.pdf');
  python('import pymupdf, sys\nd = pymupdf.open(sys.argv[1])\nd.new_page().insert_text((72, 100), "THIRD")\nd.delete_page(2)\nd.save(sys.argv[2], garbage=1)', full, trimmed);
  const trimmedOut = at('trimmed-clean.pdf');
  await tool(trimmed, trimmedOut, list(clean('information', 'scripts')));
  expect('free objects left by an earlier save do not stop it', !look(trimmedOut).information && look(trimmedOut).pages === 2);

  console.log('what is refused');
  for (const [what, op, why] of [
    ['nothing chosen', clean(), 'nothing was chosen'],
    ['a box that is not true or false', { ...clean('information'), scripts: 'yes' }, 'scripts is true or false'],
    ['a box missing', { ...clean('information'), comments: undefined }, 'sanitise takes'],
    ['a key it does not take', { ...clean('information'), redact: true }, 'sanitise takes'],
  ]) {
    const out = at(`refused-${crypto.randomBytes(3).toString('hex')}.pdf`);
    const message = await reason(tool(full, out, list(op)));
    expect(`${what} is refused with a reason and nothing is written`, message.includes(why) && !fs.existsSync(out), message);
  }
  finish();
})().catch((e) => { console.error(e); finish(2); });
