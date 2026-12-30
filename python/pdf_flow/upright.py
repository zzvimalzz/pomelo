# SPDX-License-Identifier: AGPL-3.0-or-later
"""A page the PDF stores turned (/Rotate) whose text is upright as it is shown becomes an ordinary page."""
import pymupdf


def reads_level(page):
    """True when most letters of a page run from left to right as the page is shown."""
    shown = pymupdf.Matrix(page.rotation)
    level = letters = 0
    for block in page.get_text("dict", flags=pymupdf.TEXT_PRESERVE_LIGATURES)["blocks"]:
        for line in block["lines"]:
            n = sum(len(s["text"]) for s in line["spans"])
            letters += n
            level += n * ((pymupdf.Point(line["dir"]) * shown).x > 0.7)
    return level > letters / 2


def stand(page):
    """The page as it is shown, without its /Rotate. PyMuPDF turns the text but not the links, which already have their place as shown, and shows what the page crops away."""
    doc = page.parent
    links, annots = [(l["xref"], l["from"]) for l in page.get_links()], doc.xref_get_key(page.xref, "Annots")[1]
    sheet, shown = page.mediabox, page.cropbox
    page.set_mediabox(pymupdf.Rect(shown.x0, sheet.y1 - shown.y1, shown.x1, sheet.y1 - shown.y0))
    doc.xref_set_key(page.xref, "Annots", "null")
    page = doc.reload_page(page)
    page.remove_rotation()
    doc.xref_set_key(page.xref, "Annots", annots)
    for xref, box in links:
        doc.xref_set_key(xref, "Rect", "[%g %g %g %g]" % tuple(box * ~page.transformation_matrix))
