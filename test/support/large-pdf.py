# SPDX-License-Identifier: AGPL-3.0-or-later
"""Large PDFs for the benchmarks, made at run time and never committed. The same seed gives the same bytes.

  python large-pdf.py make <out.pdf> <jpg|txt> <pages> <bytes_per_page> [seed]
  python large-pdf.py lock <in.pdf> <out.pdf> <password>
  python large-pdf.py sign <in.pdf> <out.pdf>

make writes the file by hand so that it needs almost no memory. jpg: one JPEG of random noise per page (it does not compress, as a scan does
not), with text and vector on top; bytes_per_page is the size of the JPEG. txt: text and vector only, about bytes_per_page of content per
page. The page tree is two levels deep, as in real files. Prints the size. lock encrypts with AES-256 under the password. sign appends an
approval signature field with a value, which is all the editing helper looks at to treat a file as signed; it is not a real signature.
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
    elif command == "lock":
        lock(*args)
    else:
        sign(*args)
