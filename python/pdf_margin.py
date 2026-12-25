# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: writes a PDF as it is saved (PyMuPDF, run as a separate process). It is written whole, so nothing that was replaced or
deleted is left in it, and its comments can be read on the page itself, in a margin beside it, for readers that show a comment only
while the pointer is over it.

usage: python pdf_margin.py <in.pdf> <out.pdf>
The first line of standard input is read as pdf_edit.py reads it. When there is a comment to show, <out.pdf> goes on with one update and
then the line "%PomeloMargin <n>": the first n bytes of <out.pdf> are the PDF without either. The update widens every page that has a
comment on text or a note, draws the margin and deletes those comments from the page. Prints {"comments": n} and OK. Nothing is written
when the document is signed. Exit codes: 0 done, 1 failed (one line on stderr), 2 the PDF engine is not installed.
"""
import html
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

import helper

helper.require("The PDF engine", "pymupdf")
import pymupdf  # noqa: E402
from pymupdf import mupdf  # noqa: E402

import pdf_ops  # noqa: E402

KINDS = ("Highlight", "Underline", "StrikeOut", "Squiggly", "Text")
WIDTH = 190
EDGE = 10
PAD = 8
GAP = 6
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
STYLE = "* {font-family: sans-serif; font-size: 8.5px; line-height: 1.3; margin: 0; color: #1a1a1f} span {font-size: 7.5px; color: #5c5c66}"


def when(text):
    """A PDF date as the reader's own day and time, or nothing for one that cannot be read."""
    m = re.match(r"D:(\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d)(\d\d)?)?(?:([Zz+-])(\d\d)?'?(\d\d)?)?", text or "")
    if not m:
        return ""
    try:
        made = datetime(*(int(n or 0) for n in m.groups()[:6]))
        if m[7]:
            offset = timedelta(hours=int(m[8] or 0), minutes=int(m[9] or 0))
            made = made.replace(tzinfo=timezone(-offset if m[7] == "-" else offset)).astimezone()
    except (ValueError, OverflowError, OSError):
        return ""
    day = "%d %s %d" % (made.day, MONTHS[made.month - 1], made.year)
    return "%s, %02d:%02d" % (day, made.hour, made.minute) if m[4] else day


def commented(page):
    hidden = pymupdf.PDF_ANNOT_IS_HIDDEN | pymupdf.PDF_ANNOT_IS_NO_VIEW
    return [a for a in page.annots() if a.type[1] in KINDS and a.info.get("content", "").strip() and not a.flags & hidden]


def with_comments(doc):
    """The indices of the pages that have a comment to show. Only pages with annotations are loaded: loading 10,000 takes 0.2 s."""
    pdf = pymupdf._as_pdf_document(doc)
    held = (i for i in range(doc.page_count) if mupdf.pdf_is_array(mupdf.pdf_dict_gets(mupdf.pdf_lookup_page_obj(pdf, i), "Annots")))
    return [i for i in held if commented(doc[i])]


def widen(doc, page):
    """Adds the margin to the side of the page that is shown on the right, whichever way the page is turned."""
    media, crop = page.mediabox, page.cropbox
    box = [crop.x0, media.y1 - crop.y1, crop.x1, media.y1 - crop.y0]
    side, by = {0: (2, WIDTH), 90: (3, WIDTH), 180: (0, -WIDTH), 270: (1, -WIDTH)}[page.rotation]
    box[side] += by
    whole = [min(media.x0, box[0]), min(media.y0, box[1]), max(media.x1, box[2]), max(media.y1, box[3])]
    for key, values in (("MediaBox", whole), ("CropBox", box)):
        doc.xref_set_key(page.xref, key, "[%g %g %g %g]" % tuple(values))
    return doc.reload_page(page)


def taken(page):
    """What the margin needs of each comment, placed as the page is shown, from the top of the page down. The comments are deleted: a
    viewer shows a comment under the pointer even when it is hidden."""
    found = []
    comments = commented(page)
    for a in comments:
        info = a.info
        quads = a.vertices if a.type[1] != "Text" else None
        rects = [pymupdf.Quad(quads[i:i + 4]).rect for i in range(0, len(quads) - 3, 4)] if quads else [a.rect]
        color = a.colors.get("stroke") or ()
        found.append({
            "kind": a.type[1], "rects": [r * page.rotation_matrix for r in rects], "words": info["content"].strip(),
            "who": info.get("title", "").strip(), "date": when(info.get("creationDate") or info.get("modDate")),
            "color": tuple(color) if len(color) == 3 else (1.0, 0.8, 0.2),
        })
    for xref in [a.xref for a in comments]:
        page.delete_annot(page.load_annot(xref))
    return sorted(found, key=lambda c: (c["rects"][0].y0, c["rects"][0].x0))


def heights(cards, room):
    """The height each card gets: what its words need, all shrunk by one measure when the page cannot hold that."""
    need = []
    for body in cards:
        _, filled = pymupdf.Story(html=body, user_css=STYLE).place(pymupdf.Rect(0, 0, WIDTH - 2 * (EDGE + PAD), 100000))
        need.append(filled[3] + 2 * PAD)
    gap = min(GAP, room / (2 * len(need)))
    shrink = min(1.0, (room - gap * len(need)) / sum(need))
    return [h * shrink for h in need], gap


def places(found, high, gap, bottom):
    """Each card level with what it is about, pushed down past the one above and then up from the foot of the page."""
    tops, floor = [], GAP
    for c, h in zip(found, high):
        tops.append(max(c["rects"][0].y0 - PAD, floor))
        floor = tops[-1] + h + gap
    limit = bottom - GAP
    for i in range(len(tops) - 1, -1, -1):
        tops[i] = min(tops[i], limit - high[i])
        limit = tops[i] - gap
    return tops


def draw(page, found, first):
    wide, tall = page.rect.width, page.rect.height
    edge = wide - WIDTH
    page.draw_rect(pymupdf.Rect(edge, 0, wide, tall), color=None, fill=(0.955, 0.955, 0.96))
    cards = []
    for n, c in enumerate(found, first):
        body = html.escape(c["words"]).replace("\n", "<br>")
        cards.append("<div><b>%s</b> <span>%s</span></div><div>%s</div>" % (html.escape(c["who"] or "Comment %d" % n), c["date"], body))
    high, gap = heights(cards, tall - 2 * GAP)
    for c, body, top, h in zip(found, cards, places(found, high, gap, tall), high):
        color = c["color"]
        soft = tuple(1 - (1 - v) * 0.1 for v in color)
        ink = tuple(v * 0.85 for v in color)
        start, end = c["rects"][0], c["rects"][-1]

        def line(*points, width=0.8, dashes=None):
            page.draw_polyline(points, color=ink, width=width, dashes=dashes)

        for r in c["rects"]:
            if c["kind"] in ("Highlight", "Text"):
                page.draw_rect(r, color=None, fill=color, fill_opacity=0.25)
            else:
                y = (r.y0 + r.y1) / 2 if c["kind"] == "StrikeOut" else r.y1
                line((r.x0, y), (r.x1, y))
        if c["kind"] != "Text":
            line((start.x0, start.y0), (start.x0, start.y1))
            line((end.x1, end.y0), (end.x1, end.y1))
        card = pymupdf.Rect(edge + EDGE, top, wide - EDGE, top + h)
        line((end.x1, end.y1 + 1), (edge - EDGE, end.y1 + 1), (card.x0, card.y0 + min(PAD + 4, h / 2)), width=0.5, dashes="[2 1.5] 0")
        page.draw_rect(card, color=ink, fill=soft, width=0.6, radius=min(0.5, 5 / max(1, min(card.width, card.height))))
        inside = pymupdf.Rect(card.x0 + PAD, card.y0 + min(PAD, h / 4), card.x1 - PAD, card.y1)
        page.insert_htmlbox(inside, body, css=STYLE, scale_low=0)


def write(src, dst, password):
    """Returns how many comments are in the margin of <dst>."""
    doc = pdf_ops.open_doc(src, password, mapped=True)
    try:
        if pdf_ops.signatures.signed(doc):
            return 0
        marked = [] if doc.get_sigflags() > 0 else with_comments(doc)
        pdf_ops.save(doc, dst, False, garbage=0 if doc.is_repaired else 1)
    finally:
        if not doc.is_closed:
            doc.close()
    if not marked:
        return 0
    plain = os.path.getsize(dst)
    count = 0
    # The margins are drawn in a document of their own, as the pages are shown, so their fonts can be cut down to the letters used
    # without touching the fonts of the file.
    with pdf_ops.open_doc(dst, password) as doc, pymupdf.open() as margins:
        for i, number in enumerate(marked):
            page = widen(doc, doc[number])
            found = taken(page)
            draw(margins.new_page(width=page.rect.width, height=page.rect.height), found, count + 1)
            count += len(found)
            helper.progress((i + 1) / len(marked))
        # Each box of words brings its own copy of the fonts, so the copies are merged before they are cut down.
        lean = pymupdf.open("pdf", margins.tobytes(garbage=4))
        lean.subset_fonts()
        for i, number in enumerate(marked):
            page = doc[number]
            turned = page.rotation
            # PyMuPDF places a drawing without the origin of the page box while the page is turned, so it is laid on the page unturned.
            page.set_rotation(0)
            page.show_pdf_page(page.rect, lean, i, rotate=turned)
            page.set_rotation(turned)
        doc.saveIncr()
    with open(dst, "ab") as f:
        f.write(b"\n%%PomeloMargin %d\n" % plain)
    return count


def main(src, dst):
    secrets = {}
    try:
        secrets = pdf_ops.read_secrets()
        count = write(src, dst, secrets.get("password"))
    except SystemExit:
        raise
    except Exception as e:
        if os.path.exists(dst):
            helper._remove(dst)
        pdf_ops.fail(e, secrets)
    print(json.dumps({"comments": count}))
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
