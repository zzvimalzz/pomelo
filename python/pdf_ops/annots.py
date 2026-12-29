# SPDX-License-Identifier: AGPL-3.0-or-later
"""Markup that sits on a page without changing its content: a highlight, underline or strike through over text, ink, a free text box and a
note, and changes to the markup a page already holds.

Points arrive as the page shows them: in points from the top left corner of the page as it is displayed, turned as the page is turned.
PyMuPDF draws in the page's own frame, which is not turned, so every point goes through the page's derotation matrix first. A colour is
three whole numbers from 0 to 255. A page is counted from 1, in the document as the earlier operations of the list left it.
"""
import base64
import binascii
import re
from datetime import datetime, timezone

import pymupdf

from .pages import pick

KINDS = ("highlight", "underline", "strikeout", "ink", "freetext", "note", "stamp")
MAX_CONTENTS = 5000
MAX_PICTURE_SIDE = 4096
COMMENT = "Comment"
FONTS = {"Helvetica": "helv", "Times": "tiro", "Courier": "cour"}


def rgb(color):
    if not isinstance(color, list) or len(color) != 3 or any(type(c) is not int or not 0 <= c <= 255 for c in color):
        raise ValueError("a colour is three numbers from 0 to 255")
    return tuple(c / 255 for c in color)


def points(page, flat):
    if not isinstance(flat, list) or len(flat) < 2 or len(flat) % 2 or any(isinstance(v, bool) or not isinstance(v, (int, float)) for v in flat):
        raise ValueError("points come in pairs of numbers")
    return [pymupdf.Point(flat[i], flat[i + 1]) * page.derotation_matrix for i in range(0, len(flat), 2)]


def bounds(pts):
    return pymupdf.Rect(min(p.x for p in pts), min(p.y for p in pts), max(p.x for p in pts), max(p.y for p in pts))


def fade(annot, opacity):
    if opacity is None:
        return
    if not 0 <= opacity <= 1:
        raise ValueError("opacity is a number from 0 to 1")
    annot.set_opacity(opacity)


def words(contents):
    if not isinstance(contents, str) or not contents.strip() or len(contents) > MAX_CONTENTS or "\0" in contents:
        raise ValueError("a comment holds 1 to 5000 characters")
    return contents


def now():
    # PyMuPDF's own get_pdf_now reads the zone from the C library, which is an hour out on some Windows set-ups, so the time is written in UTC.
    return datetime.now(timezone.utc).strftime("D:%Y%m%d%H%M%S+00'00'")


def over_text(page, kind, color, opacity, quads, contents):
    if not isinstance(quads, list) or not quads or any(not isinstance(q, list) or len(q) != 8 for q in quads):
        raise ValueError("a mark over text needs the quads of the text it covers")
    made = getattr(page, "add_%s_annot" % kind)(quads=[bounds(points(page, q)).quad for q in quads])
    made.set_colors(stroke=rgb(color))
    fade(made, opacity)
    made.set_info(content=None if contents is None else words(contents), subject=None if contents is None else COMMENT, creationDate=now(), modDate=now())
    made.update()


def ink(page, color, opacity, thickness, paths):
    if not isinstance(paths, list) or not paths:
        raise ValueError("ink needs at least one stroke")
    if isinstance(thickness, bool) or not isinstance(thickness, (int, float)) or not 0 < thickness <= 100:
        raise ValueError("ink is between 0 and 100 points thick")
    made = page.add_ink_annot([[(p.x, p.y) for p in points(page, stroke)] for stroke in paths])
    made.set_colors(stroke=rgb(color))
    made.set_border(width=thickness)
    fade(made, opacity)
    made.update()


def freetext(page, color, rect, text, size, font):
    if not isinstance(text, str) or not text.strip() or len(text) > 5000 or "\0" in text:
        raise ValueError("a text box holds 1 to 5000 characters")
    if isinstance(size, bool) or not isinstance(size, (int, float)) or not 4 <= size <= 200:
        raise ValueError("text is between 4 and 200 points high")
    if font not in FONTS:
        raise ValueError("unknown font")
    box = bounds(points(page, rect))
    # The text is turned with the page so it reads upright in the displayed page.
    made = page.add_freetext_annot(box, text, fontsize=size, fontname=FONTS[font], text_color=rgb(color), fill_color=None, border_width=0, rotate=page.rotation)
    if made is None:
        raise ValueError("the text does not fit in its box")


def note(page, color, at, contents):
    spot = points(page, at)
    if len(spot) != 1:
        raise ValueError("a note sits at one point")
    made = page.add_text_annot(spot[0], words(contents), icon="Comment")
    made.set_info(creationDate=now(), modDate=now())
    made.set_colors(stroke=rgb(color))
    made.update()


def stamp(page, rect, picture):
    try:
        data = base64.b64decode(picture, validate=True)
        shape = pymupdf.Pixmap(data)
    except (binascii.Error, TypeError, ValueError, RuntimeError):
        raise ValueError("a picture stamp needs a PNG")
    if max(shape.width, shape.height) > MAX_PICTURE_SIDE:
        raise ValueError("a picture stamp is at most %d pixels on a side" % MAX_PICTURE_SIDE)
    page.add_stamp_annot(bounds(points(page, rect)), stamp=data)


def add(doc, type, page, color=None, opacity=None, thickness=None, quads=None, paths=None, rect=None, text=None, size=None, font=None, contents=None, at=None, picture=None):
    if type not in KINDS:
        raise ValueError("unknown kind of markup")
    shown = doc[pick(doc, [page])[0]]
    if type in ("highlight", "underline", "strikeout"):
        over_text(shown, type, color, opacity, quads, contents)
    elif type == "ink":
        ink(shown, color, opacity, thickness, paths)
    elif type == "note":
        note(shown, color, at, contents)
    elif type == "stamp":
        stamp(shown, rect, picture)
    else:
        freetext(shown, color, rect, text, size, font)


def find(doc, page, xref):
    shown = doc[pick(doc, [page])[0]]
    for found in shown.annots():
        if found.xref == xref:
            return shown, found
    raise ValueError("that markup is not on the page any more")


def written_ink(doc, xref):
    """The points of an ink annotation as text, from the first stroke on. A writer may keep the strokes, or each of them, in an object of its own."""
    value = doc.xref_get_key(xref, "InkList")[1]
    for _ in range(2):
        behind = re.match(r"[\[\s]*(\d+) \d+ R", value)
        if behind:
            value = doc.xref_object(int(behind[1]))
    return value


def place_ink(shown, found, paths):
    if not isinstance(paths, list) or not paths:
        raise ValueError("ink needs at least one stroke")
    native = ~shown.transformation_matrix
    # The matrix leaves out where a crop box or media box starts, so it is corrected by where the first point was written in the file.
    written = [float(n) for n in re.findall(r"-?\d*\.?\d+(?:[eE]-?\d+)?", written_ink(shown.parent, found.xref))]
    if len(written) < 2 or not found.vertices or not found.vertices[0]:
        raise ValueError("this ink has no stroke to place")
    first = pymupdf.Point(found.vertices[0][0]) * native
    by = pymupdf.Matrix(1, 0, 0, 1, written[0] - first.x, written[1] - first.y)
    strokes = [[p * native * by for p in points(shown, stroke)] for stroke in paths]
    # An ink annotation has no rectangle to set: its points are the only thing that places it, in the page's own space.
    shown.parent.xref_set_key(found.xref, "InkList", "[%s]" % " ".join("[%s]" % " ".join("%g %g" % (p.x, p.y) for p in stroke) for stroke in strokes))
    found.update()


def update(doc, page, xref, color=None, opacity=None, rect=None, paths=None, contents=None):
    shown, found = find(doc, page, xref)
    kind = found.type[1]
    if contents is not None and not contents.strip() and (found.opacity == 0 or found.info.get("subject") == COMMENT) and kind in ("Highlight", "Underline", "StrikeOut", "Squiggly"):
        # A mark made for a comment, or a fully transparent one, is only there to carry that comment, so taking the comment away takes the mark too.
        shown.delete_annot(found)
        return
    if color is not None:
        found.set_colors(stroke=rgb(color))
    fade(found, opacity)
    if contents is not None:
        if len(contents) > MAX_CONTENTS or "\0" in contents:
            raise ValueError("a comment holds up to 5000 characters")
        found.set_info(content=contents, modDate=now())
    if rect is not None:
        if kind not in ("FreeText", "Stamp"):
            raise ValueError("this kind of markup cannot be moved")
        found.set_rect(bounds(points(shown, rect)))
    if paths is not None:
        if kind != "Ink":
            raise ValueError("only ink has strokes to place")
        place_ink(shown, found, paths)
    found.update()


def delete(doc, page, xref):
    shown, found = find(doc, page, xref)
    shown.delete_annot(found)


def flatten(doc):
    """Makes every annotation part of its page. A note is only taken away, because its icon is never shown on a page in Pomelo, and the
    file an attachment annotation holds becomes an attachment of the document, which baking alone would lose. Links and form fields stay."""
    found = [(page, a.xref, a.type[0]) for page in doc for a in page.annots()]
    if not found:
        raise ValueError("there are no annotations to flatten")
    for page, xref, kind in found:
        if kind == pymupdf.PDF_ANNOT_TEXT:
            page.delete_annot(page.load_annot(xref))
        elif kind == pymupdf.PDF_ANNOT_FILE_ATTACHMENT and doc.xref_get_key(xref, "FS/EF")[0] != "null":
            held = page.load_annot(xref)
            name = held.file_info["filename"]
            doc.embfile_add("%d %s" % (xref, name), held.get_file(), filename=name)
    doc.bake(annots=True, widgets=False)
