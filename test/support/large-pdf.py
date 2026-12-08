# SPDX-License-Identifier: AGPL-3.0-or-later
"""Large PDFs for the benchmarks, made at run time and never committed. The same seed gives the same bytes.

  python large-pdf.py make <out.pdf> <jpg|txt> <pages> <bytes_per_page> [seed]
  python large-pdf.py lock <in.pdf> <out.pdf> <password>
  python large-pdf.py sign <in.pdf> <out.pdf>
  python large-pdf.py annots <out.pdf> <mixed|note|highlight|ink> <count> [seed]
  python large-pdf.py photo <out.pdf> <width> <height> [pages] [seed]

make writes the file by hand so that it needs almost no memory. jpg: one JPEG of random noise per page (it does not compress, as a scan does
not), with text and vector on top; bytes_per_page is the size of the JPEG. txt: text and vector only, about bytes_per_page of content per
page. The page tree is two levels deep, as in real files. Prints the size. lock encrypts with AES-256 under the password. sign appends an
approval signature field with a value, which is all the editing helper looks at to treat a file as signed; it is not a real signature.
annots writes one page holding that many annotations with appearance streams, by hand because adding them one by one through PyMuPDF takes
minutes: sticky notes with popups (flags that stop them turning with the page), highlights that multiply, and ink strokes.
photo writes pages that are each a single JPEG of that many pixels with an sRGB colour profile, which pdf.js decodes in JavaScript unless it is told not to.
"""
import random
import shutil
import sys

import pymupdf

PAGES_PER_NODE = 100


def make(out, kind, pages, per_page, seed):
    rnd = random.Random(seed)
    jpg = kind == "jpg"
    side = int((per_page / 0.72) ** 0.5)
    nodes = (pages + PAGES_PER_NODE - 1) // PAGES_PER_NODE
    per = 3 if jpg else 2
    first_page_obj = 4 + nodes
    offsets = {}
    f = open(out, "wb", buffering=4 * 1024 * 1024)
    pos = 0

    def put(b):
        nonlocal pos
        f.write(b)
        pos += len(b)

    def obj(n, body):
        offsets[n] = pos
        put(b"%d 0 obj\n" % n + body + b"\nendobj\n")

    put(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
    obj(1, b"<< /Type /Catalog /Pages 2 0 R >>")
    obj(2, b"<< /Type /Pages /Count %d /Kids [%s] >>" % (pages, b" ".join(b"%d 0 R" % (4 + k) for k in range(nodes))))
    obj(3, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    for k in range(nodes):
        lo, hi = k * PAGES_PER_NODE, min(pages, (k + 1) * PAGES_PER_NODE)
        kids = b" ".join(b"%d 0 R" % (first_page_obj + per * i + per - 1) for i in range(lo, hi))
        obj(4 + k, b"<< /Type /Pages /Parent 2 0 R /Count %d /Kids [%s] >>" % (hi - lo, kids))
    for i in range(pages):
        base = first_page_obj + per * i
        if jpg:
            noise = pymupdf.Pixmap(pymupdf.csGRAY, side, side, rnd.randbytes(side * side), False)
            data = noise.tobytes("jpeg", jpg_quality=90)
            offsets[base] = pos
            put(b"%d 0 obj\n<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n"
                % (base, side, side, len(data)))
            put(data)
            put(b"\nendstream\nendobj\n")
            c, p = base + 1, base + 2
        else:
            c, p = base, base + 1
        lines = [b"BT /F1 12 Tf 72 740 Td (Page %d of %d) Tj ET" % (i + 1, pages)]
        if jpg:
            lines.append(b"q 400 0 0 400 100 200 cm /Im0 Do Q")
        lines.append(b"0.2 0.4 0.8 rg 72 100 200 40 re f 1 w 0 0 0 RG 72 150 m 540 150 l S")
        if not jpg:
            for j in range(max(1, per_page // 102)):
                words = bytes(rnd.choices(b"abcdefghij klmnopqrstuvwxyz", k=48))
                lines.append(b"BT /F1 9 Tf 72 %d Td (Line %d of page %d: %s) Tj ET" % (700 - (j % 55) * 12, j, i + 1, words))
        stream = b"\n".join(lines)
        obj(c, b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
        res = b"/Font << /F1 3 0 R >>" + (b" /XObject << /Im0 %d 0 R >>" % base if jpg else b"")
        obj(p, b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 612 792] /Contents %d 0 R /Resources << %s >> >>" % (4 + i // PAGES_PER_NODE, c, res))
    total = first_page_obj + per * pages
    xref = pos
    put(b"xref\n0 %d\n0000000000 65535 f \n" % total)
    for n in range(1, total):
        put(b"%010d 00000 n \n" % offsets[n])
    put(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (total, xref))
    f.close()
    print(pos)


def annots(out, kind, count, seed):
    rnd = random.Random(seed)
    kinds = ["note", "highlight", "ink"] if kind == "mixed" else [kind]
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [%s] >>",
        b"<< /Length 52 >>\nstream\nBT /F1 20 Tf 72 760 Td (Annotation test page) Tj ET\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]

    def form(box, body, resources=b""):
        return b"<< /Type /XObject /Subtype /Form /BBox [%.2f %.2f %.2f %.2f] %s /Length %d >>\nstream\n" % (*box, resources, len(body)) + body + b"\nendstream"

    listed = []
    for i in range(count):
        x, y = rnd.uniform(20, 540), rnd.uniform(20, 800)
        what = kinds[i % len(kinds)]
        at = len(objects) + 1
        listed.append(at)
        if what == "note":
            box = (x, y, x + 16, y + 16)
            objects.append(b"<< /Type /Annot /Subtype /Text /Rect [%.2f %.2f %.2f %.2f] /C [1 1 0] /Popup %d 0 R /P 3 0 R /F 28 /Contents (Note %d) /Name /Note /AP << /N %d 0 R >> >>"
                           % (*box, at + 2, i, at + 1))
            objects.append(form((0, 0, 16, 16), b"1 1 0 rg\n1 w\n0.5 0.5 15 15 re\nb\n1 0 0 -1 4 12 cm\n0 g\n0 0 8 1 re\n0 2 8 1 re\n0 4 8 1 re\n0 6 8 1 re\nf"))
            objects.append(b"<< /Type /Annot /Subtype /Popup /Parent %d 0 R /Rect [32 730 232 830] >>" % at)
        elif what == "highlight":
            box = (x, y, x + 34, y + 11)
            objects.append(b"<< /Type /Annot /Subtype /Highlight /C [1 1 0] /P 3 0 R /F 4 /QuadPoints [%.2f %.2f %.2f %.2f %.2f %.2f %.2f %.2f] /Rect [%.2f %.2f %.2f %.2f] /AP << /N %d 0 R >> >>"
                           % (box[0], box[3], box[2], box[3], box[0], box[1], box[2], box[1], *box, at + 1))
            objects.append(form(box, b"/H gs\n1 1 0 rg\n%.2f %.2f 34 11 re\nf" % (box[0], box[1]), b"/Resources << /ExtGState << /H << /Type /ExtGState /BM /Multiply >> >> >>"))
        else:
            box = (x, y, x + 34, y + 19)
            stroke = (x + 7, y + 7, x + 17, y + 12, x + 27, y + 7)
            objects.append(b"<< /Type /Annot /Subtype /Ink /BS << /Type /Border /W 1 >> /C [1 0 0] /P 3 0 R /F 4 /InkList [[%.2f %.2f %.2f %.2f %.2f %.2f]] /Rect [%.2f %.2f %.2f %.2f] /AP << /N %d 0 R >> >>"
                           % (*stroke, *box, at + 1))
            objects.append(form(box, b"1 w\n1 0 0 RG\n1 J\n1 j\n%.2f %.2f m\n%.2f %.2f l\n%.2f %.2f l\nS" % stroke))
    objects[2] = objects[2] % b" ".join(b"%d 0 R" % n for n in listed)
    with open(out, "wb") as f:
        f.write(b"%PDF-1.7\n")
        offsets = []
        for n, body in enumerate(objects, 1):
            offsets.append(f.tell())
            f.write(b"%d 0 obj\n" % n + body + b"\nendobj\n")
        xref = f.tell()
        f.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1))
        for at in offsets:
            f.write(b"%010d 00000 n \n" % at)
        f.write(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref))


def photo(out, width, height, seed, pages):
    rows = 64
    height -= height % rows
    ramp = bytes(v for x in range(width) for v in (60 + 120 * x // width, 90, 200 - 120 * x // width))
    xyz = lambda x, y, z: b"XYZ \0\0\0\0" + b"".join(int(round(v * 65536)).to_bytes(4, "big") for v in (x, y, z))
    gamma = b"curv\0\0\0\0\0\0\0\1\2\x33\0\0"
    desc = b"desc\0\0\0\0\0\0\0\5sRGB\0" + b"\0" * 79
    tags = [(b"desc", desc), (b"wtpt", xyz(0.9642, 1.0, 0.8249)), (b"rXYZ", xyz(0.4361, 0.2225, 0.0139)), (b"gXYZ", xyz(0.3851, 0.7169, 0.0971)),
            (b"bXYZ", xyz(0.1431, 0.0606, 0.7141)), (b"rTRC", gamma), (b"gTRC", gamma), (b"bTRC", gamma)]
    at = 128 + 4 + 12 * len(tags)
    table, data = b"", b""
    for name, body in tags:
        body += b"\0" * (-len(body) % 4)
        table += name + at.to_bytes(4, "big") + (len(body)).to_bytes(4, "big")
        data += body
        at += len(body)
    head = (at.to_bytes(4, "big") + b"\0\0\0\0" + b"\2\x10\0\0mntrRGB XYZ " + b"\0" * 12 + b"acsp" + b"\0" * 28
            + (int(0.9642 * 65536)).to_bytes(4, "big") + (65536).to_bytes(4, "big") + (int(0.8249 * 65536)).to_bytes(4, "big"))
    profile = head.ljust(128, b"\0") + len(tags).to_bytes(4, "big") + table + data
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"", b"<< /N 3 /Length %d >>\nstream\n" % len(profile) + profile + b"\nendstream"]
    total = 0
    for page in range(pages):
        noise = random.Random(seed + page).randbytes(width * 3 * rows).translate(bytes(0 if b < 128 else 24 for b in range(256)))
        block = bytes(a + b for a, b in zip(ramp * rows, noise))
        jpeg = pymupdf.Pixmap(pymupdf.csRGB, width, height, b"".join([block] * (height // rows)), False).tobytes("jpeg", jpg_quality=60)
        total += len(jpeg)
        at = len(objects) + 1
        objects.append(b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents %d 0 R /Resources << /XObject << /Im0 %d 0 R >> >> >>" % (at + 1, at + 2))
        objects.append(b"<< /Length 31 >>\nstream\nq 595 0 0 842 0 0 cm /Im0 Do Q\nendstream")
        objects.append(b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace [/ICCBased 3 0 R] /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n" % (width, height, len(jpeg)) + jpeg + b"\nendstream")
    objects[1] = b"<< /Type /Pages /Count %d /Kids [%s] >>" % (pages, b" ".join(b"%d 0 R" % (4 + 3 * i) for i in range(pages)))
    with open(out, "wb") as f:
        f.write(b"%PDF-1.7\n")
        offsets = []
        for n, body in enumerate(objects, 1):
            offsets.append(f.tell())
            f.write(b"%d 0 obj\n" % n + body + b"\nendobj\n")
        xref = f.tell()
        f.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1))
        for at in offsets:
            f.write(b"%010d 00000 n \n" % at)
        f.write(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref))
    print(total)


def lock(src, out, password):
    with pymupdf.open(src) as doc:
        doc.save(out, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw=password, owner_pw=password + "-owner")


def sign(src, out):
    shutil.copyfile(src, out)
    with pymupdf.open(out) as doc:
        page = doc[0]
        value, field = doc.get_new_xref(), doc.get_new_xref()
        doc.update_object(value, "<</Type/Sig/Filter/Adobe.PPKLite/SubFilter/adbe.pkcs7.detached/ByteRange[0 0 0 0]/Contents<%s>/M(D:20261121053000Z)/Name(Benchmark)>>" % ("0" * 400))
        doc.update_object(field, "<</Type/Annot/Subtype/Widget/FT/Sig/T(Signature1)/F 132/Rect[50 50 200 100]/V %d 0 R/P %d 0 R>>" % (value, page.xref))
        doc.xref_set_key(page.xref, "Annots", "[%d 0 R]" % field)
        doc.xref_set_key(doc.pdf_catalog(), "AcroForm", "<</Fields[%d 0 R]/SigFlags 3>>" % field)
        doc.saveIncr()


if __name__ == "__main__":
    command, args = sys.argv[1], sys.argv[2:]
    if command == "make":
        make(args[0], args[1], int(args[2]), int(args[3]), int(args[4]) if len(args) > 4 else 1)
    elif command == "annots":
        annots(args[0], args[1], int(args[2]), int(args[3]) if len(args) > 3 else 1)
    elif command == "photo":
        photo(args[0], int(args[1]), int(args[2]), int(args[4]) if len(args) > 4 else 1, int(args[3]) if len(args) > 3 else 1)
    elif command == "lock":
        lock(*args)
    else:
        sign(*args)
