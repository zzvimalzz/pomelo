# SPDX-License-Identifier: AGPL-3.0-or-later
"""Small pieces of reading a PDF's text that the Word, PowerPoint and text/Markdown readers all need, written once.
Only what is really the same lives here; the readers keep their own line pipelines, which are tuned differently."""
import math
import re
from collections import Counter

import pymupdf

BAD_XML = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f" + chr(0xD800) + "-" + chr(0xDFFF) + chr(0xFFFE) + chr(0xFFFF) + "]")          # characters an XML file cannot hold
WEB = re.compile("(?:https?|mailto):", re.I)
PRIVATE = re.compile("[\ue000-\uf8ff]")
TEXT_FLAGS = pymupdf.TEXT_PRESERVE_WHITESPACE | pymupdf.TEXT_PRESERVE_LIGATURES
RTL = re.compile(r"[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]")      # Hebrew, Arabic, Syriac, Thaana and their presentation forms
FIGURE = re.compile(r"[^\W\d_]*\W*\d[\d\W]*")          # no letters but a currency's before its digits


def fit_dpi(width, height, dpi, pixels):
    """The resolution at which a page of this size in points has no more than `pixels`, `dpi` at most: a page may be 200 inches wide, which would take gigabytes."""
    return min(dpi, int(72 * math.sqrt(pixels / (width * height))))


def hexcolor(c):
    """A PyMuPDF colour integer as RRGGBB."""
    return "%02X%02X%02X" % ((c >> 16) & 255, (c >> 8) & 255, c & 255)


def has_unmapped_symbols(text, allowed):
    """True when the text holds a Private Use Area glyph (a symbol font's picture of a bullet or an arrow) that is not one of
    the `allowed` characters: it has no Unicode meaning, so re-typing it would show the wrong thing."""
    return any(c not in allowed for c in PRIVATE.findall(text))


def dominant_size(items, default=10.0):
    """items: (text, font size) pairs -> the size, in half points, that carries the most characters (the body text)."""
    sizes = Counter()
    for text, size in items:
        if text.strip():
            sizes[round(size * 2) / 2] += len(text)
    return sizes.most_common(1)[0][0] if sizes else default


def web_links(page):
    """[(where, address)] of the links that may go into a converted file: a PDF from anywhere can also hold one that runs a script or opens a file."""
    return [(pymupdf.Rect(l["from"]), l["uri"]) for l in page.get_links() if WEB.match(l.get("uri") or "")]


def redact_text(page, rects):
    """Remove the text under the rectangles from the page, and nothing else. They go in as the areas of one redaction, because PyMuPDF looks through the names of all the
    page's redactions each time one is added: a page with thousands took minutes. Applying them in batches is no way out, since text that stays can shift each time."""
    if not rects:
        return
    redaction = page.add_redact_annot(rects[0], fill=False)
    rotation = page.rotation
    page.set_rotation(0)                          # as add_redact_annot does; the matrix of a turned page leaves out its crop box
    to_pdf = ~page.transformation_matrix
    page.set_rotation(rotation)
    quads = [(r * to_pdf).quad for r in rects]
    points = " ".join("%.6f %.6f" % (p.x, p.y) for q in quads for p in (q.ul, q.ur, q.ll, q.lr))
    page.parent.xref_set_key(redaction.xref, "QuadPoints", "[%s]" % points)
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE, text=pymupdf.PDF_REDACT_TEXT_REMOVE)


def dedupe(lines, tolerance):
    """Text drawn twice at the same spot (a drop shadow, a fake bold) is one line. `lines` have .text, .x0 and .y0."""
    out = []
    for l in lines:
        if not any(abs(o.y0 - l.y0) < tolerance and abs(o.x0 - l.x0) < tolerance and o.text == l.text for o in out):
            out.append(l)
    return out
