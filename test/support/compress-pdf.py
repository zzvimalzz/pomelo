# SPDX-License-Identifier: AGPL-3.0-or-later
"""PDFs for the Compress tests, made at run time with PyMuPDF and Pillow, and what the tests ask of a result.

  python compress-pdf.py make <name> <out.pdf>     name: photos, masked, flate, text, form, keep, odd, heavy, owner, pdfa, locked
  python compress-pdf.py facts <in.pdf>            prints JSON: the pictures (hash of their stored bytes, filter, size), form fields,
                                                   attachments, links, outline, XMP, soft masks and fonts
  python compress-pdf.py protection <in.pdf> [pw]  prints JSON: asks for a password, opens with it, signature fields and signed ones,
                                                   Perms, PDF/A label, permissions
  python compress-pdf.py drift <a.pdf> <b.pdf>     prints how far apart the pages look, 0 to 255, worst page

A picture is random noise, blurred a little, so that it neither compresses to nothing nor looks like a test pattern. The same seed gives
the same bytes.
"""
import hashlib
import io
import json
import os
import random
import sys
import zlib

import pymupdf
from PIL import Image, ImageFilter

ARIAL = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "arial.ttf")
LAB = "[/Lab << /WhitePoint [0.9505 1 1.089] /Range [-128 127 -128 127] >>]"
INDEXED = "[/Indexed /DeviceRGB 255 <%s>]" % ("00ff00" * 256)


def noise(seed, width, height, mode="RGB"):
    bands = len(mode)
    data = random.Random(seed).randbytes(width * height * bands)
    return Image.frombytes(mode, (width, height), data).filter(ImageFilter.GaussianBlur(1))


def jpeg(seed, width=800, height=600, mode="RGB", quality=98):
    out = io.BytesIO()
    noise(seed, width, height, mode).save(out, "JPEG", quality=quality)
    return out.getvalue()


def place(page, data, slot, columns=3):
    """The picture on the page at a 300 dpi size in a grid, and the xref of its image."""
    left, top = 20 + (slot % columns) * 190, 20 + (slot // columns) * 150
    return page.insert_image(pymupdf.Rect(left, top, left + 180, top + 135), stream=data)


def photos(doc):
    page = doc.new_page()
    place(page, jpeg(1), 0)
    place(page, jpeg(2, mode="L"), 1)
    place(page, jpeg(3, 40, 30), 2)
    place(page, jpeg(4, quality=60), 3)


def masked(doc):
    page = doc.new_page()
    mask = io.BytesIO()
    Image.new("L", (800, 600), 200).save(mask, "PNG")
    page.insert_image(pymupdf.Rect(20, 20, 200, 155), stream=jpeg(6), mask=mask.getvalue())


def flate(doc):
    page = doc.new_page()
    pixels = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 600, 400), False)
    pixels.set_rect(pixels.irect, (200, 90, 40))
    place(page, pixels.tobytes("png"), 0)
    stencil = place(page, pixels.tobytes("png"), 1)
    doc.update_stream(stencil, bytes(75 * 400), compress=True)
    for key, value in (("ColorSpace", "null"), ("BitsPerComponent", "1"), ("ImageMask", "true"), ("Width", "600"), ("Height", "400")):
        doc.xref_set_key(stencil, key, value)


def text(doc):
    page = doc.new_page()
    page.insert_font(fontname="Arial", fontfile=ARIAL)
    page.insert_text((72, 100), "The quick brown fox jumps over the lazy dog.", fontname="Arial", fontsize=14)
    return page


def form(doc):
    page = text(doc)
    field = pymupdf.Widget()
    field.field_name, field.field_type, field.field_value = "name", pymupdf.PDF_WIDGET_TYPE_TEXT, "Ada"
    field.rect, field.text_font = pymupdf.Rect(72, 150, 272, 175), "Arial"
    page.add_widget(field)


def keep(doc):
    page = doc.new_page()
    page.insert_font(fontname="Arial", fontfile=ARIAL)
    page.insert_text((72, 300), "Keep this text.", fontname="Arial", fontsize=14)
    place(page, jpeg(5), 0)
    clear = Image.new("RGBA", (300, 200), (30, 120, 220, 128))
    out = io.BytesIO()
    clear.save(out, "PNG")
    place(page, out.getvalue(), 1)
    field = pymupdf.Widget()
    field.field_name, field.field_type, field.field_value = "city", pymupdf.PDF_WIDGET_TYPE_TEXT, "Kuala Lumpur"
    field.rect = pymupdf.Rect(72, 350, 272, 375)
    page.add_widget(field)
    page.insert_link({"kind": pymupdf.LINK_URI, "from": pymupdf.Rect(72, 280, 200, 305), "uri": "https://example.com/"})
    doc.new_page()
    doc.set_toc([[1, "First", 1], [1, "Second", 2]])
    doc.embfile_add("note.txt", b"attached words")
    doc.set_xml_metadata('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>PomeloTest</dc:title></rdf:Description></rdf:RDF></x:xmpmeta>')


def odd_pictures(doc, page):
    """A CMYK picture, a Lab one, an indexed one and a stencil: none may be touched."""
    cmyk = io.BytesIO()
    noise(6, 800, 600, "RGB").convert("CMYK").save(cmyk, "JPEG", quality=98)
    place(page, cmyk.getvalue(), 0)
    doc.xref_set_key(place(page, jpeg(7), 1), "ColorSpace", LAB)
    doc.xref_set_key(place(page, jpeg(8, mode="L"), 2), "ColorSpace", INDEXED)
    stencil = place(page, jpeg(9, 800, 600, "L"), 3)
    doc.update_stream(stencil, zlib.compress(bytes(100 * 600)), compress=False)
    for key, value in (("Filter", "/FlateDecode"), ("ColorSpace", "null"), ("BitsPerComponent", "1"), ("ImageMask", "true")):
        doc.xref_set_key(stencil, key, value)


def odd(doc):
    inside = pymupdf.open()
    odd_pictures(inside, inside.new_page(width=600, height=400))
    page = doc.new_page(width=600, height=800)
    odd_pictures(doc, page)
    page.show_pdf_page(pymupdf.Rect(0, 400, 600, 800), inside, 0)


def heavy(doc):
    for number in range(3):
        page = doc.new_page(width=1200, height=1200)
        for slot in range(4):
            page.insert_image(pymupdf.Rect(10 + (slot % 2) * 590, 10 + (slot // 2) * 590, 590 + (slot % 2) * 590, 590 + (slot // 2) * 590), stream=jpeg(100 + number * 4 + slot, 2400, 2400))


def pdfa(doc):
    doc.new_page().insert_text((72, 100), "An archive copy.")
    doc.set_xml_metadata('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/></rdf:RDF></x:xmpmeta>')


def owner(doc):
    doc.new_page().insert_text((72, 100), "Anyone may open this.")


MAKERS = {"photos": photos, "masked": masked, "flate": flate, "text": text, "form": form, "keep": keep, "odd": odd, "heavy": heavy, "owner": owner, "pdfa": pdfa, "locked": photos}


def make(name, out):
    doc = pymupdf.open()
    MAKERS[name](doc)
    if name in ("owner", "locked"):
        doc.save(out, encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="owner-secret", user_pw="Sw0rdfish" if name == "locked" else "", permissions=pymupdf.PDF_PERM_PRINT)
    else:
        doc.save(out, garbage=0)


def protection(path, password):
    """Whether a file asks for a password, whether this one opens it, and what is left of signatures and the PDF/A label."""
    doc = pymupdf.open(path)
    locked = doc.needs_pass
    opens = not locked or doc.authenticate(password) > 0
    fields = [w.xref for page in doc for w in page.widgets()] if opens else []
    sealed = [x for x in fields if doc.xref_get_key(x, "V")[0] == "xref"]
    return {"locked": locked, "opens": opens, "fields": len(fields), "signed": len(sealed), "perms": opens and doc.xref_get_key(doc.pdf_catalog(), "Perms")[0] != "null", "archive": opens and "pdfaid:" in doc.get_xml_metadata(), "permissions": doc.permissions}


def facts(path):
    doc = pymupdf.open(path)
    pictures = []
    for xref in range(1, doc.xref_length()):
        if doc.xref_get_key(xref, "Subtype")[1] == "/Image":
            pictures.append({
                "sha": hashlib.sha256(doc.xref_stream_raw(xref)).hexdigest(), "filter": doc.xref_get_key(xref, "Filter")[1],
                "width": int(doc.xref_get_key(xref, "Width")[1]), "height": int(doc.xref_get_key(xref, "Height")[1]),
                "bytes": len(doc.xref_stream_raw(xref)), "mask": doc.xref_get_key(xref, "SMask")[0] != "null",
            })
    fonts = []
    for number in range(doc.page_count):
        for xref, _ext, _kind, name, _shown, _encoding in doc.get_page_fonts(number):
            fonts.append({"name": name, "bytes": len(doc.extract_font(xref)[3] or b"")})
    return {
        "pictures": pictures, "fonts": fonts, "pages": doc.page_count,
        "fields": {w.field_name: w.field_value for page in doc for w in page.widgets()},
        "attachments": doc.embfile_names(), "links": sum(len(page.get_links()) for page in doc), "outline": [e[1] for e in doc.get_toc()],
        "xmp": "PomeloTest" in doc.get_xml_metadata(),
    }


def drift(first, second):
    worst = 0
    with pymupdf.open(first) as a, pymupdf.open(second) as b:
        for x, y in zip(a, b):
            p, q = x.get_pixmap(dpi=50).samples, y.get_pixmap(dpi=50).samples
            worst = max(worst, sum(abs(m - n) for m, n in zip(p, q)) / len(p))
    return worst


if __name__ == "__main__":
    command, *rest = sys.argv[1:]
    if command == "make":
        make(*rest)
    elif command == "facts":
        print(json.dumps(facts(*rest)))
    elif command == "protection":
        print(json.dumps(protection(rest[0], rest[1] if len(rest) > 1 else "")))
    else:
        print(drift(*rest))
