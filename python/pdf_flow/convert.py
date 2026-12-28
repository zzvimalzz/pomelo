# SPDX-License-Identifier: AGPL-3.0-or-later
"""PDF -> DOCX, page by page; the entry point is convert()."""

import itertools
import math
import os
import re
import sys
import time

from docx import Document
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls, qn
import pymupdf

from pdf_ocr import lean, page_needs_ocr
from pdf_spans import BAD_XML, dominant_size, hexcolor, redact_text

from .ahead import read_ahead, readers
from .builder import Builder
from .common import HI_DPI, NS, area, inside, overlap, tw
from .diagrams import take_diagrams
from .fonts import FontMeter
from .hyphens import Hyphens
from .join import join
from .lines import HEADINGS, attach_markers, even_sizes, is_tagged, merge_rows, para_tag, read_lines
from .lists import Lists
from .maths import attach_scripts, equations
from .page import Page, flat_colour, page_kind
from .shapes import Fig, Img, Rule
from .strokes import dash_style
from .structure import ONE_POINT, Furniture, add_notes, attach, body_font, captions, contents, even_spacing, set_styles
from .typeface import set_typeface, typeface


def body_size(all_lines):
    return dominant_size((sp["text"], sp["size"]) for l in all_lines for sp in l.spans)


SHEET_MAX = 1584.0            # the longest side of a page Word can hold, 22 inches


def fit_sheets(doc):
    """A page longer than Word's largest sheet is placed, scaled to fit with its proportions, on a new page of that size, so its text is still text and its links stay."""
    big = [p.number for p in doc if max(p.rect.width, p.rect.height) > SHEET_MAX]
    if not big:
        return
    src = pymupdf.open("pdf", doc.tobytes())
    for n in big:
        sheet = doc[n].rect
        k = SHEET_MAX / max(sheet.width, sheet.height)
        links = doc[n].get_links()
        page = doc.new_page(n, width=sheet.width * k, height=sheet.height * k)
        page.show_pdf_page(page.rect, src, n)
        for link in links:
            page.insert_link(dict(link, **{"from": link["from"] * pymupdf.Matrix(k, k)}))
        doc.delete_page(n + 1)


def tags_only_sort(doc):
    """True when the document is tagged and its tags only say what each piece of text is. A tag with an ActualText changes what the text reads as; in a document with a
    damaged object that cannot be ruled out."""
    try:
        return is_tagged(doc) and not any("/ActualText" in doc.xref_object(xref, compressed=True) for xref in range(1, doc.xref_length()))
    except Exception:
        return False


def open_upright(src):
    """The document and two working copies, with /Rotate pages turned upright, and the rotation each page had: the text
    coordinates of a rotated page are those of the unrotated sheet, so reading them as they are scatters the page."""
    doc = pymupdf.open(src)
    if doc.needs_pass:
        raise RuntimeError("This PDF is password-protected")
    turns = {p.number: p.rotation for p in doc if p.rotation}
    if not turns and max(max(p.rect.width, p.rect.height) for p in doc) <= SHEET_MAX:
        copy = lambda: pymupdf.open(src)
    else:
        for p in doc:
            p.set_rotation(0)
        fit_sheets(doc)
        blob = doc.tobytes()
        doc.close()
        copy = lambda: pymupdf.open("pdf", blob)
        doc = copy()
    copies = doc, copy(), copy()
    if doc.is_form_pdf:
        for d in copies[1:]:
            d.bake(annots=False)                                       # redaction leaves the text of a form field where it is
    if tags_only_sort(doc):
        # MuPDF looks up the tag of every piece of text each time it goes through a page, over a second for a long list of references; only struct_tags needs them
        doc.tagged = copy()
        for d in copies:
            d.xref_set_key(d.pdf_catalog(), "StructTreeRoot", "null")
    return (*copies, turns)


def convert(src, dst, progress=lambda f: None, log=lambda m: None, original=None):
    """original: the PDF that src was made from when src is a copy with the text of scanned pages added (pdf_ocr.prepare); its pages are the pictures of the scans.
    -> False, and nothing is written, when no page has any text, table or drawing."""
    doc, work_all, work_keep, turns = open_upright(src)
    scans = pymupdf.open(original) if original and original != src else None
    meter = FontMeter(doc)
    out = Document()
    body = out.element.body
    for el in list(body):
        if el.tag != qn("w:sectPr"):
            body.remove(el)
    lists = Lists()
    lists.setup(out)

    # the size of ordinary text, for the whole document: headings and list detection key off it
    sample = []
    for page in list(doc)[:60]:
        meter.register(page)
        sample += [l for l in read_lines(page) if not l.rot]
    body_pt = body_size(sample)
    meter.headed = any((para_tag(l) or (0, ""))[1] in HEADINGS for l in sample)     # then a large line tagged as a paragraph is no heading
    meter.hyphens = Hyphens([l.text for l in sample])
    breaks = sum(1 for a, b in zip(sample, sample[1:]) if re.search(r"[^\W\d_]-$", a.text.rstrip()) and b.text.lstrip()[:1].islower())
    meter.hyphenating = breaks >= 10 and breaks >= 0.015 * len(sample)         # Word, which breaks lines greedily, sets such text over more lines unless it hyphenates too
    font = body_font(sample, body_pt, meter)
    half = max(2, round(body_pt * 2))
    meter.base = (font, half)

    n = len(doc)
    furniture = Furniture(doc, turns) if n > 1 else None
    states, ends = [], []
    count = 0 if scans is not None else readers(src, n)
    if count:
        log("%d processes read the pages" % count)
    for pno, ahead in enumerate(read_ahead(count, n, open_reader, (src, body_pt), read_plain)):
        progress(0.97 * pno / max(1, n))
        started = time.perf_counter()
        page = doc[pno]
        meter.register(page)
        source = scans[pno] if scans is not None and page_needs_ocr(scans[pno]) else None
        try:
            xml, sect, furn, end = convert_page(doc, work_all, work_keep, out, page, pno, meter, lists, body_pt, n, log, furniture, turn=turns.get(pno, 0), source=source, ahead=ahead)
        except Exception as e:                                         # one odd page must not lose the document: its text is kept
            log("page %d could not be rebuilt in full (%s); kept as text" % (pno + 1, type(e).__name__))
            xml, sect, furn, end = convert_page(doc, work_all, work_keep, out, page, pno, meter, lists, body_pt, n, log, None, safe=True, turn=turns.get(pno, 0), source=source)
        sections = xml.count("<w:sectPr>") + (pno == n - 1)
        if len(furn) != sections:
            log("page %d has %d sections but %d header and footer states" % (pno + 1, sections, len(furn)))
            furn = (list(furn) + list(furn[-1:]) * sections)[:sections]
        states.extend(furn)
        ends.append(end)
        for el in list(parse_xml(f'<w:body {NS}>{xml}</w:body>')):
            body.insert(-1, el)
        if pno == n - 1:
            final = body.find(qn("w:sectPr"))
            body.replace(final, parse_xml(sect))
        log("page %d took %.1f s" % (pno + 1, time.perf_counter() - started))
    if not any(map("".join, states)) and not any((t.text or "").strip() for t in body.iter(qn("w:t"))) and next(body.iter(qn("w:drawing"), qn("w:tbl")), None) is None:
        return False
    started = time.perf_counter()
    join(body, states, ends, list(lists.looks), meter, log)
    log("joining tables took %.1f s" % (time.perf_counter() - started))
    set_styles(out, font, half, lists.looks, meter.hyphenating)
    even_spacing(out)
    add_notes(out, lists.notes)
    contents(out, doc.get_toc())
    captions(out)
    attach(out, states, log, furniture and furniture.pictures)
    meta = doc.metadata or {}
    for key in ("title", "author", "subject", "keywords"):
        setattr(out.core_properties, key, BAD_XML.sub("", meta.get(key) or "")[:255])          # python-docx refuses a longer one
    out.save(dst)
    if scans is not None:
        scans.close()
    return True


def light_text_check(P, lines, containers, elements, owner):
    """Under POMELO_DEBUG, reports light text that has nothing darker under it in the Word file: a cell or box fill, a highlight or a picture. Word has no page behind it to
    lean on, so such text prints white on white."""
    def lum(rgb):
        lin = [v / 255 / 12.92 if v <= 10.3 else ((v / 255 + 0.055) / 1.055) ** 2.4 for v in rgb]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
    rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    for l in lines:
        light = [s for s in l.spans if s["text"].strip() and not s.get("hidden") and lum(rgb(hexcolor(s["color"]))) > 0.8]
        if not light:
            continue
        o = owner(l)
        fills = [s.get("hl") for s in light] + [o[2]["fill"] if o and o[0] == "cell" else None]
        fills += [c.fill for c in containers if c.kind == "box" and inside(l.bbox, c.bbox, 1.0)]
        if not any(f and lum(rgb(f)) < 0.8 for f in fills) and not any(e.kind == "img" and overlap(e.bbox, l.bbox) >= 0.5 * area(l.bbox) for e in elements):
            sys.stderr.write("page %d: light text with no ground under it: %s\n" % (P.pno + 1, l.text[:60]))


def boxes_of(l):
    out = [s["bbox"] for s in l.spans]
    if l.marker_box:
        out.append(l.marker_box)
    return out


def text_rects(lines, upright=False):
    """What to redact to remove the lines of text. A line's box is cut short on its thin side, so that the next line's letters are not taken with it; in lines known to be
    upright that is always its top and bottom, also for a letter taller than it is wide."""
    rects = []
    for l in lines:
        for bb in boxes_of(l):
            r = pymupdf.Rect(bb)
            if upright or r.width >= r.height:
                rects.append(pymupdf.Rect(r.x0, r.y0 + 0.18 * r.height, r.x1, r.y1 - 0.18 * r.height))
            else:
                rects.append(pymupdf.Rect(r.x0 + 0.18 * r.width, r.y0, r.x1 - 0.18 * r.width, r.y1))
    return rects


def ring(pix, box):
    """The colours of a ring of samples just outside a box of pixels."""
    x0, y0, x1, y1 = box
    around = []
    for x in range(x0, x1 + 1, 4):
        around += [(x, y0 - 3), (x, y1 + 3)]
    for y in range(y0, y1 + 1, 4):
        around += [(x0 - 3, y), (x1 + 3, y)]
    return [pix.pixel(x, y) for x, y in around if 0 <= x < pix.width and 0 <= y < pix.height]


def paper(pix, box):
    """The colour of the paper around a box of pixels: the median of a ring of samples just outside it."""
    seen = ring(pix, box)
    return tuple(sorted(c[i] for c in seen)[len(seen) // 2] for i in range(pix.n)) if seen else (255,) * pix.n


def joined_up(text, ink):
    """True for a line of writing whose letters run into one another, as a signature's do: it has fewer than 0.6 separate shapes of ink a letter, print has 0.7 and more
    (measured on 27 typefaces, scanned at 75 to 150 dpi). `ink`: how far each inked sample of the line, by row and column, lies from the paper's colour."""
    letters = sum(c.isdigit() or c.lower() != c.upper() for c in text)        # a script without capitals, such as Arabic, joins its letters in print too
    middle = sorted(ink.values())[int(0.9 * len(ink))] / 2                    # fainter samples are the blur of the scan, which joins printed letters
    left = {at for at, off in ink.items() if off > middle}
    tall = 0.25 * (max(ink)[0] - min(ink)[0] + 1)
    shapes = 0
    while left:
        edge, rows = [left.pop()], []
        while edge:
            row, col = edge.pop()
            rows.append(row)
            near = left & {(r, c) for r in (row - 1, row, row + 1) for c in (col - 1, col, col + 1)}
            left -= near
            edge += near
        shapes += max(rows) - min(rows) + 1 >= tall                            # a full stop, the dot of an i or an underline is not a letter
    return shapes < 0.6 * letters


def plain_title(l, pix, k):
    """A large line on a scan is text, not art (a logo, a stamp, a signature), when it is wider than four times its height, holds two words of letters and stands on plain
    paper in neutral ink: the paper round it is flat and what is inked inside it is grey or black, less than two fifths of it and not joined-up writing."""
    words = [w for w in l.text.split() if re.search(r"[^\W\d_]", w)]
    if len(words) < 2 or l.x1 - l.x0 <= 4 * (l.y1 - l.y0):
        return False
    box = (int(l.x0 * k), int(l.y0 * k), int(l.x1 * k), int(l.y1 * k))
    ground = flat_colour(ring(pix, box))
    if ground is None:
        return False
    ink = {}
    neutral = total = 0
    step = max(2, int(math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 20000)))        # at most about twenty thousand samples, whatever box a crafted layer claims; a pen's stroke is only three or four pixels wide
    for row, y in enumerate(range(box[1], box[3], step)):
        for col, x in enumerate(range(box[0], box[2], step)):
            c = pix.pixel(x, y)
            total += 1
            off = sum(abs(a - b) for a, b in zip(c, ground))
            if off > 60:
                ink[row, col] = off
                neutral += max(c) - min(c) <= 40
    return total > 0 and len(ink) <= 0.4 * total and neutral == len(ink) and not (ink and joined_up(l.text, ink))


def straighten(l, tilt, centre):
    """The line as an upright box: its length and thickness kept, its middle turned about the page's centre by minus `tilt` degrees, so the lines of a skewed scan stand level."""
    dx, dy = l.dir
    thick = (l.asc - l.desc) * l.size
    along = lambda b: (b[2] - b[0]) * abs(dx) + (b[3] - b[1]) * abs(dy) - 2 * thick * abs(dx) * abs(dy)
    long = along(l.bbox)
    cx, cy = (l.x0 + l.x1) / 2 - centre[0], (l.y0 + l.y1) / 2 - centre[1]
    t = math.radians(-tilt)
    cx, cy = centre[0] + cx * math.cos(t) - cy * math.sin(t), centre[1] + cx * math.sin(t) + cy * math.cos(t)
    parts = [along(sp["bbox"]) for sp in l.spans]
    x = cx - long / 2
    for sp, w in zip(l.spans, parts):
        w = w * long / (sum(parts) or 1)
        sp["bbox"] = (x, cy - thick / 2, x + w, cy + thick / 2)
        x += w
    l.x0, l.y0, l.x1, l.y1 = cx - long / 2, cy - thick / 2, cx + long / 2, cy + thick / 2
    l.base, l.rot, l.dir = l.y0 + l.asc * l.size, False, (1.0, 0.0)


def ink_colour(pix, box):
    """The colour a line of a scan is inked in: the middle of the pixels in its box that are clearly darker than the paper, as a colour number; None when there are none."""
    ground = paper(pix, box)
    seen = []
    step = max(2, int(math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 10000)))
    for y in range(max(0, box[1]), min(pix.height, box[3]), step):
        for x in range(max(0, box[0]), min(pix.width, box[2]), step):
            c = pix.pixel(x, y)
            if sum(ground) - sum(c) > 150:
                seen.append(c)
    if len(seen) < 8:
        return None
    seen.sort(key=sum)
    r, g, b = seen[len(seen) // 10][:3]                                # the darkest tenth, where the stroke's own colour is, not its antialiased edge
    return r << 16 | g << 8 | b


def inked_in_colour(pix, box):
    """True when a tenth or more of the ink in a box is a clear colour: a stamp across a line, which cannot be painted out without taking the stamp, or a pen's writing, which
    is not print and is not to be typed."""
    ground = paper(pix, box)
    step = max(2, int(math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 10000)))
    ink = colour = 0
    for y in range(max(0, box[1]), min(pix.height, box[3]), step):
        for x in range(max(0, box[0]), min(pix.width, box[2]), step):
            c = pix.pixel(x, y)
            if sum(ground) - sum(c) > 150:
                ink += 1
                colour += max(c) - min(c) > 30
    return ink >= 8 and colour >= 0.1 * ink


def on_dark(pix, box):
    """True when most of a line's box is dark: light letters on a dark ground, which typing them black on paper cannot show."""
    step = max(2, int(math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 10000)))
    seen = sorted(sum(pix.pixel(x, y)[:3]) for y in range(max(0, box[1]), min(pix.height, box[3]), step) for x in range(max(0, box[0]), min(pix.width, box[2]), step))
    return bool(seen) and seen[len(seen) // 2] < 3 * 110


def uneven(pix):
    """True when the paper's brightness differs by more than a tenth between the inner parts of the sheet (a grid of six by six, the outer ring left out): a photograph, not a scan (a scanner's lid shades its pages by a few percent)."""
    gray = pymupdf.Pixmap(pymupdf.csGRAY, pix)
    grey = gray.samples                                     # a property that copies the whole picture each time it is read
    cells = []
    for cy in range(1, 5):
        for cx in range(1, 5):
            x0, x1, y0, y1 = cx * gray.width // 6, (cx + 1) * gray.width // 6, cy * gray.height // 6, (cy + 1) * gray.height // 6
            seen = sorted(grey[y * gray.width + x] for y in range(y0, y1, max(1, (y1 - y0) // 50)) for x in range(x0, x1, max(1, (x1 - x0) // 50)))
            cells.append(seen[int(len(seen) * 0.85)])
    return max(cells) - min(cells) > 0.1 * max(cells)


def keep_in_picture(P, lines):
    """Lines of a scan that stay pixels in its picture: their words are kept as hidden text, so that search still finds them."""
    for l in lines:
        for s in l.spans:
            s["hidden"] = True
    P.hidden_lines += lines


def paint_quad(pix, corners, colour):
    """Fills the quadrilateral of a line, pixel row by pixel row."""
    ys = [c[1] for c in corners]
    for y in range(max(0, int(min(ys))), min(pix.height, int(max(ys)) + 1)):
        xs = []
        for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
            if (ay <= y + 0.5 < by) or (by <= y + 0.5 < ay):
                xs.append(ax + (y + 0.5 - ay) * (bx - ax) / (by - ay))
        if len(xs) >= 2:
            x0, x1 = max(0, int(min(xs))), min(pix.width, int(max(xs)) + 1)
            if x1 > x0:
                pix.set_rect(pymupdf.IRect(x0, y, x1, y + 1), colour)


def scan_page(P, source):
    """The picture of a scanned sheet, to lie behind its text, with the lines that become text painted out in the paper's colour around each. A line much larger
    than the body text (a logo, a signature, a stamp) stays in the picture unless it is a title on plain paper (`plain_title`); so does a line at another angle than
    the rest, a line with colour in its ink (a stamp, a pen), and a light line on dark ground (a screenshot of a terminal, a slide's band). When the lines of a skewed scan share one angle under 2 degrees they are written level (`straighten`) and
    painted out along their own slant. A photograph (`lean`, `uneven`) is left whole. A mark of one or two characters that is not a word, alone at the top or left
    edge, is noise and stays in the picture. P keeps only the lines that are text; the words of the others are hidden text."""
    dpi = min(HI_DPI, int(72 * math.sqrt(25e6 / (P.w * P.h))))
    pix = source.get_pixmap(dpi=dpi, alpha=False)
    k = dpi / 72
    angle = lambda l: math.degrees(math.atan2(l.dir[1], l.dir[0]))
    lines = [l for l in P.upright + P.rotated
             if not (len(l.text.strip()) <= 2 and not re.search(r"[^\W\d_]", l.text) and (l.y1 <= 0.1 * P.h or l.x1 <= 0.1 * P.w) and not any(m is not l and abs(m.base - l.base) <= 0.5 * l.size for m in P.upright))]
    tilt, photo = lean([angle(l) for l in lines if l.x1 - l.x0 >= 4 * (l.y1 - l.y0)])
    photo = photo or uneven(pix)
    text, shelved = [], list(lines) if photo else []
    kept = [l for l in P.hidden_lines if l.text.strip()]
    face = None if photo else typeface(pix, k, lines, P.meter and P.meter.print_family)
    for l in [] if photo else lines:
        slant = angle(l)
        shape = (int((l.x0 - 1) * k), int((l.y0 - 1) * k), int((l.x1 + 1) * k), int((l.y1 + 1) * k))
        if abs(slant - tilt) > 1.5 or (l.size > 1.6 * P.body and not plain_title(l, pix, k)) or inked_in_colour(pix, shape) or on_dark(pix, shape):
            shelved.append(l)
            continue
        ink = ink_colour(pix, shape)
        if ink is not None:
            for sp in l.spans:
                sp["color"] = ink
        lead = l.x0 - l.left
        if abs(slant) > 0.3:
            thick, long = (l.asc - l.desc) * l.size, ((l.x1 - l.x0) * abs(l.dir[0]) + (l.y1 - l.y0) * abs(l.dir[1]) - 2 * (l.asc - l.desc) * l.size * abs(l.dir[0]) * abs(l.dir[1]))
            cx, cy, c, s_ = (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, math.cos(math.radians(slant)), math.sin(math.radians(slant))
            quad = [((cx + along * c - sy * (0.625 * thick + 1) * s_) * k, (cy + along * s_ + sy * (0.625 * thick + 1) * c) * k)
                    for along, sy in ((-long / 2 - 1 - lead, -1), (long / 2 + 1, -1), (long / 2 + 1, 1), (-long / 2 - 1 - lead, 1))]
            xs, ys = [q[0] for q in quad], [q[1] for q in quad]
            paint_quad(pix, quad, paper(pix, (int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys)))))
        else:
            rise = min(0.4 * l.size, 0.015 * (l.x1 - l.x0))                # OCR text sits at the foot of the box found for a line, which on a skewed line is taller than the text by the skew over its width
            mid = (l.y0 + l.y1) / 2
            halfway = [(mid + (m.y0 + m.y1) / 2) / 2 for m in kept if m.x0 < l.x1 and m.x1 > l.x0]        # tightly set lines have boxes that reach into each other's rows
            top = max([l.y0 - rise] + [y for y in halfway if y < mid - 0.3 * l.size])
            foot = min([l.y1 + 1] + [y for y in halfway if y > mid + 0.3 * l.size])
            box = (int((l.x0 - lead - 1) * k), int(top * k), int((l.x1 + 1) * k), int(foot * k))
            pix.set_rect(pymupdf.IRect(box), paper(pix, box))
        if P.layer:
            ox, oy = l.spans[0]["origin"]
            mid = oy + ((l.x0 + l.x1) / 2 - ox) * math.tan(math.radians(slant)) - l.asc * l.size + 0.5 * (l.asc - l.desc) * l.size       # the middle of the line from its baseline: the box of a layer line is as tall as its tallest word
            l.y0, l.y1 = l.y0 + mid - (l.y0 + l.y1) / 2, l.y1 + mid - (l.y0 + l.y1) / 2
        if tilt or slant:
            straighten(l, tilt, (P.w / 2, P.h / 2))
        text.append(l)
    keep_in_picture(P, shelved)
    if P.layer:
        for b in sorted(text, key=lambda l: l.x0):
            mates = [m for m in text if m is not b and -0.5 * b.size < b.x0 - m.x1 < 0.8 * b.size and abs(m.base - b.base) <= 1.3 * b.size]
            if mates:                                                  # a recogniser that splits a line gives its pieces baselines of their own: a piece that starts within a word space of another stands on that one's row
                a = max(mates, key=lambda m: m.x1)
                b.y0, b.y1, b.base = b.y0 + a.base - b.base, b.y1 + a.base - b.base, a.base
    if face:
        set_typeface(text, face)
        if P.meter:
            P.meter.print_family = face.family
    P.upright, P.rotated = attach_markers(merge_rows(text, P.shapes)), []
    if P.layer and not face:
        even_sizes(P.upright)
    fig = Fig((0.0, 0.0, P.w, P.h), pix.tobytes("jpeg", jpg_quality=85), "jpg", floating=True)
    fig.overlay = True
    return fig


def read_page(doc, work_all, work_keep, page, pno, meter, body_pt, part, ids, safe=False, turn=0, source=None, notes_ok=True):
    """The page with all that is on it found and sorted out, before any of it is written; the arguments are those of convert_page. `part` and `ids` take the pictures of equations."""
    P = Page(doc, work_all[pno], work_keep[pno], page, pno, meter, body_pt)
    P.read()
    if turn and P.layer:
        keep_in_picture(P, P.upright + P.rotated)
        P.upright, P.rotated = [], []
    P.tbls = []
    P.diagrams = [] if safe or turn or P.layer else take_diagrams(P)
    if not safe:
        P.tables() if turn else P.tables_under_boxes()
    P.decorate()
    if not (safe or turn):
        equations(P, part, ids)
        P.upright = attach_scripts(P.upright)
    P.notes = P.find_notes() if notes_ok and not (safe or turn) else []
    # a page that is one big picture with a text layer is a scan, and so is a page whose text was read from a picture (source)
    P.scan = source is not None or P.layer
    source = source or page
    P.pictures(ocr_scan=P.scan)
    P.boxes()
    if safe:
        P.imgs, P.box_items = [], []
    # a colour that covers the whole page is the page's background: a one-pixel picture stretched behind everything
    P.page_fills = []
    P.background = []
    scanned = P.scan and not (safe or turn)
    if scanned:
        P.background.append(scan_page(P, source))
    for b in list(P.box_items):
        if area(b.bbox) >= 0.9 * P.w * P.h and b.fill:
            P.box_items.remove(b)
            P.page_fills.append((b.bbox, b.fill))
            rgb = tuple(int(b.fill[i:i + 2], 16) for i in (0, 2, 4))
            px = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 2, 2), False)
            px.clear_with(0)
            for xx in range(2):
                for yy in range(2):
                    px.set_pixel(xx, yy, rgb)
            P.background.append(Fig((0.0, 0.0, P.w, P.h), px.tobytes("png"), "png", floating=True))
            P.background[-1].overlay = True

    # redact the text we recreate from two copies of the page: one with all of it gone (to find leftovers), one that
    # keeps the text that belongs to a chart or a logo (to cut pictures from)
    rot_boxes = []
    for l in P.rotated:
        b = list(l.bbox)
        if area(b) > 0.25 * P.w * P.h:
            continue
        for o in rot_boxes:
            if overlap(tuple(b), tuple(o)) > 0 or (abs(o[0] - b[0]) < 30 and abs(o[1] - b[1]) < 30):
                o[:] = [min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3])]
                break
        else:
            rot_boxes.append(b)
    P.rot_boxes = [tuple(b) for b in rot_boxes]
    redact_text(P.work_all, text_rects(P.upright, upright=True))
    if safe or scanned:
        P.figs = []
    else:
        P.leftovers()
    P.figs = [f for f in P.figs if not any(overlap(f, r) > 0.8 * area(f) for r, _ in P.imgs) and not any(overlap(f, g) > 0.5 * area(f) for g in P.diagrams)] + P.diagrams
    P.kind, P.why = page_kind(P)
    return P


def open_reader(src, body_pt):
    """What a process that only reads pages (read_ahead) keeps from page to page."""
    global reading
    reading = (*open_upright(src), body_pt, Document().part, itertools.count())


def read_plain(pno):
    """The page for the process that writes the file, or None when it has something that is cut from the PDF, which that process does from its own copies."""
    doc, work_all, work_keep, turns, body_pt, part, ids = reading
    P = read_page(doc, work_all, work_keep, doc[pno], pno, None, body_pt, part, ids)
    if pno in turns or P.scan or P.kind == "design" or P.imgs or P.figs or P.rot_boxes or P.maths or P.page_fills:
        return None
    P.doc = P.page = P.work_all = P.work_keep = P.ground = None
    return P


def convert_page(doc, work_all, work_keep, out, page, pno, meter, lists, body_pt, n_pages, log, furniture, safe=False, turn=0, source=None, notes_ok=True, ahead=None):
    """-> (the page's XML, its section's properties, the XML of the header and of the footer of each of its sections, where its text ends or None).
    safe: only the text, as paragraphs (what a page falls back to when something exotic in it cannot be rebuilt).
    turn: the /Rotate of the page; it is built upright and shown turned, in a text box the size of the sheet.
    source: the page of the original PDF whose picture is the scan this page's text was read from.
    ahead: the page as read_plain gave it, when another process has read it."""
    P = ahead or read_page(doc, work_all, work_keep, page, pno, meter, body_pt, out.part, lists.drawing_ids, safe, turn, source, notes_ok)
    P.meter = meter
    notes, scan, all_lines = P.notes, P.scan, list(P.upright)
    first_note = len(lists.notes)
    if os.environ.get("POMELO_DEBUG"):
        sys.stderr.write("page %d: %s page (%s)\n" % (pno + 1, P.kind, P.why))
        for f in P.figs:
            if any(inside(f, t.bbox, 0) for t in P.tbls):
                sys.stderr.write("page %d: figure inside a table at %s\n" % (pno + 1, tuple(round(v) for v in f)))
    if P.kind == "design" and not (safe or scan):
        return (*design_page(P, out, meter, lists, pno, n_pages, turn), [("", "")], None)
    P.place_marks()
    P.uncover()
    if notes and not scan:
        P.apply_notes(notes, lists, out.part)
    logos = []
    if furniture and not (safe or scan or turn):
        for r, info in list(P.imgs):
            band = furniture.logo(info, P.h)
            if not band:
                continue
            if info["xref"] not in furniture.pictures:
                data = P.encode_image(info, r)
                if not data:
                    continue
                furniture.pictures[info["xref"]] = (data[0], next(lists.drawing_ids))
            logos.append((band, r, info["xref"]))
            P.imgs.remove((r, info))
    merged = []
    for b in P.rot_boxes:
        box = list(b)
        for f in list(P.figs):
            if f[0] - 8 <= box[2] and box[0] - 8 <= f[2] and f[1] - 8 <= box[3] and box[1] - 8 <= f[3]:
                box = [min(box[0], f[0]), min(box[1], f[1]), max(box[2], f[2]), max(box[3], f[3])]
                P.figs.remove(f)
        merged.append(tuple(box))
    P.rot_boxes = merged

    # the labels of a chart (five or more short pieces on a drawing, none a sentence) are placed on it as text, not left in the picture as pixels
    chart = set()
    for f in P.figs:
        if f in P.diagrams or any(inside(f, t.bbox, 0) for t in P.tbls):
            continue
        inside_lines = [l for l in P.upright if inside(l.bbox, f, 1.0)]
        labelled = len(inside_lines) >= 5 and sum(len(l.text) for l in inside_lines) / len(inside_lines) <= 16 and 8000 < area(f) <= 0.35 * P.w * P.h and not any(len(l.text.split()) > 5 for l in inside_lines)
        zone = (f[0] - 30, f[1] - 12, f[2] + 8, f[3] + 30)
        ticks = [l for l in P.upright if l not in inside_lines and inside(l.bbox, zone, 0) and len(l.text) <= 16 and len(l.text.split()) <= 3]
        stacked = any(sum(1 for m in ticks if abs(m.x0 - n.x0) <= 2 or abs(m.x1 - n.x1) <= 2) >= 3 for n in ticks)
        if labelled or (inside_lines and stacked and 8000 < area(zone) <= 0.35 * P.w * P.h):
            chart.update(id(l) for l in inside_lines + (ticks if stacked else []))
    if P.imgs or P.figs or P.rot_boxes:                             # what is cut from this copy
        redact_text(P.work_keep, text_rects(all_lines, upright=True) + text_rects(P.rotated))

    text_lines = list(P.upright)
    # elements
    elements = []
    tbls = P.tbls
    boxes = P.box_items
    # pictures: in line with the text, or behind it when text sits on top
    def sits_on(bb):
        return any(overlap(l.bbox, bb) >= 0.5 * area(l.bbox) for l in text_lines + P.hidden_lines)

    def ends_page(bb):
        # a wide picture at the foot of the page is placed, not set in the line: when Word sets the text above a little
        # taller, an in-line picture would move to a new sheet whole
        return bb[2] - bb[0] >= 0.6 * P.w and bb[3] >= 0.88 * P.h

    def in_margin(bb):
        # printers' marks (mailing and sorting bars) stand in the outer edge of the sheet; set in the line they would be a column of their own beside the text
        return bb[2] <= 0.08 * P.w or bb[0] >= 0.92 * P.w

    def before_panel(bb):
        # art in a table goes behind it, where the colour of a panel under the table would cover it
        return any(bx.fill and inside(bb, bx.bbox, 0) for bx in boxes) and not any(overlap(l.bbox, bb) > 0 for l in text_lines)

    # a photo cropped to a circle is placed as the photo itself, so the page copy the ring and shadow under it are cut from must not show it again
    placed = {}
    for r, info in P.imgs:
        if info.get("full"):
            placed[id(info)] = P.encode_image(info, r)
            if info.get("crop") and info["ellipse"] and info["unique"]:
                P.work_keep.delete_image(info["xref"])
    for r, info in P.imgs:
        data = placed.get(id(info)) or P.encode_image(info, r)
        if not data:
            continue
        # a bar on the same row as a figure in a cell (a data bar) is not a picture of its own: set in the cell it would add a line to the row, so it stays behind the table
        under = any(inside(r, c["bbox"], 1.0) and any(inside(l.bbox, c["bbox"], 1.0) and min(l.y1, r[3]) - max(l.y0, r[1]) >= 0.5 * (r[3] - r[1]) for l in text_lines) for t in tbls for c in t.cells)
        elements.append(Img(r, data[0], data[1], floating=under or sits_on(r) or ends_page(r) or in_margin(r), crop=info.get("crop"), ellipse=info.get("ellipse"), order=info.get("number") or 0))
        elements[-1].under_table = under
        elements[-1].in_front = under and before_panel(r)
    drawn_by_reader = [tuple(a.rect) for a in page.annots()]
    for f in P.figs:
        noted = any(overlap(f, a) >= 0.9 * area(f) for a in drawn_by_reader)
        on_note = noted and before_panel(f)
        data = P.render_clip(f, work=page if on_note else None)
        if not data:
            continue
        if f in P.diagrams:
            elements.append(Fig(f, data[0], data[1]))
            elements[-1].labels = [l for l in text_lines if inside(l.bbox, f, 1)]
            text_lines = [l for l in text_lines if l not in elements[-1].labels]
            continue
        # art inside a table (a bar across days, an icon) cannot sit in a cell: it stays behind the table at its place on the sheet
        under = any(inside(f, t.bbox, 0) for t in tbls) and not any(inside(f, b.bbox, 0) for b in P.over)
        drawn_on = any(overlap(l.bbox, f) >= 0.5 * area(f) for l in text_lines)       # a mark drawn over a line of text (an underline) is not a block of its own between two lines
        elements.append(Fig(f, data[0], data[1], floating=under or in_margin(f) or drawn_on or (sits_on(f) and area(f) > 600) or noted))
        elements[-1].under_table = under
        elements[-1].in_front = on_note or under and before_panel(f)
    pics = [e for e in elements if e.kind == "img"]
    layered = [a for a in pics if any(b is not a and overlap(a.bbox, b.bbox) >= 0.5 * min(area(a.bbox), area(b.bbox)) for b in pics)]
    for a in layered:
        a.floating = True                                           # a picture on a picture keeps its place on the page
    for a in pics:
        if any(b is not a and overlap((a.x0 - 3, a.y0 - 3, a.x1 + 3, a.y1 + 3), b.bbox) > 0 for b in layered):
            a.floating = True                                       # so does a strip against it (the colour scale of a figure), which set in the line would stand under the figure's room
    elements += P.background
    for b in P.rot_boxes:                                           # what surrounds turned text (a stamp's frame and colour) stays a picture
        data = P.render_clip(pymupdf.Rect(b) + (-2, -2, 2, 2))
        if data:
            fig = Fig(b, data[0], data[1], floating=True)
            fig.overlay = True
            elements.append(fig)
    # rules
    rules, free = [], []
    holders = [bx.bbox for bx in boxes if bx.border or bx.edges] + [t.bbox for t in tbls]
    art = [r for r, _ in P.imgs] + list(P.figs) + list(P.rot_boxes)
    for i, (o, pos, a, b, width, color, d) in enumerate(P.segments):
        edge_of_box = any(bx.border and min(b, bx.x1) - max(a, bx.x0) >= 0.9 * (b - a) and (abs(pos - bx.y0) <= 2 or abs(pos - bx.y1) <= 2) for bx in boxes)
        if o == "h" and i not in P.used_segments and (b - a) >= 0.28 * P.w and width <= 4 and not edge_of_box:
            rules.append(Rule((a, pos - width / 2, b, pos + width / 2), width, color, dash_style(d, width)))
        elif i not in P.used_segments and b - a >= 12 and not (safe or scan or turn):
            # a signature line or a separator; what a table, a box or a picture draws for itself is written already
            ends = (b - a) * 0.8
            on_edge = any((o == "h" and (abs(pos - h[1]) <= 2.5 or abs(pos - h[3]) <= 2.5) and min(b, h[2]) - max(a, h[0]) >= ends)
                          or (o == "v" and (abs(pos - h[0]) <= 2.5 or abs(pos - h[2]) <= 2.5) and min(b, h[3]) - max(a, h[1]) >= ends) for h in holders)
            mid = (((a + b) / 2, pos) if o == "h" else (pos, (a + b) / 2))
            if not on_edge and not any(inside((*mid, *mid), r, 1.0) for r in art + [t.bbox for t in tbls]):
                free.append((o, pos, a, b, width, color, dash_style(d, width)))
    joined = []
    for seg in sorted(free, key=lambda s: (s[0], round(s[1]), s[4], s[5], str(s[6]), s[2])):       # the cells of a row draw their rule piece by piece: touching pieces are one rule
        if joined and joined[-1][0] == seg[0] and abs(joined[-1][1] - seg[1]) <= 0.6 and joined[-1][4:] == seg[4:] and seg[2] - joined[-1][3] <= 2:
            joined[-1] = (*joined[-1][:3], max(joined[-1][3], seg[3]), *seg[4:])
        else:
            joined.append(seg)
    free = joined
    for e in pics:
        if any(e.y0 + 1 < (r.y0 + r.y1) / 2 < e.y1 - 1 and min(r.x1, e.x1) - max(r.x0, e.x0) >= 0.5 * (r.x1 - r.x0) for r in rules):
            e.floating = True
    # assign lines, pictures, boxes to the smallest container that holds them
    containers = tbls + boxes
    def owner(it):
        best, bb = None, it.bbox
        over = P.box_under(it)
        if over:
            return ("box", over, None)
        for c in containers:
            if c.kind == "tbl":
                for cell in c.cells:
                    if inside(bb, cell["bbox"], 0):
                        return ("cell", c, cell)
            elif inside(bb, c.bbox, 1.0) and (best is None or area(c.bbox) < area(best[1].bbox)):
                best = ("box", c, None)
        return best
    top_items = []
    behind = [e.bbox for e in elements if e.kind == "img" and e.floating and not getattr(e, "overlay", False) and not getattr(e, "under_table", False)]
    framed = [l for l in text_lines if id(l) in chart or any(overlap(l.bbox, b) >= 0.5 * area(l.bbox) for b in behind)]
    feet = [e.bbox for e in elements if e.kind == "img" and e.floating and ends_page(e.bbox) and not getattr(e, "under_table", False)]
    framed += [l for l in text_lines if l not in framed and any(0 <= l.y0 - b[3] <= 30 and l.x0 >= b[0] - 2 and l.x1 <= b[2] + 2 for b in feet)]
    # a spreadsheet lets a long text run on past its cell into the empty ones: after the table it would be a paragraph of its own and make the sheet longer
    spills = lambda l: any(c["bbox"][0] <= l.x0 + 1 <= c["bbox"][2] and c["bbox"][1] <= (l.y0 + l.y1) / 2 <= c["bbox"][3] for t in tbls for c in t.cells)
    spilled = [l for l in text_lines if l not in framed and owner(l) is None and spills(l)]
    taken = {"header": [], "footer": []}
    if furniture and not (safe or scan or turn):
        for l in text_lines:
            band = None if l in framed or owner(l) is not None else furniture.take(l, pno, P.h)
            if band:
                taken[band].append(l)
        text_lines = [l for l in text_lines if not any(l is t for ts in taken.values() for t in ts)]
    if not turn:
        runs_on = lambda l, lines: any(m is not l and 0 < l.base - m.base <= 1.8 * l.size and abs(m.x0 - l.x0) <= 0.4 * l.size and abs(m.size - l.size) <= 0.1 * l.size for m in lines)
        low, body = [], []
        for l in sorted((l for l in text_lines if l not in framed), key=lambda l: l.base):
            (low if l.y0 >= 0.9 * P.h and owner(l) is None and not runs_on(l, body) else body).append(l)
        above = [l.y1 for l in body] + [e.bbox[3] for e in elements if not getattr(e, "floating", False)]
        # a footer sits at the foot of the sheet whatever the text above grows to, so it is placed, not set after a long gap
        # a line set lower than 30 pt from the foot also counts: Word may keep the printer's least margin there, and would move it to a new sheet
        if low and (not above or min(l.y0 for l in low) - max(above) >= 24 or any(l.y1 > P.h - 30 for l in low)):
            framed += low
        else:
            # Word sets a full page a few percent taller than the PDF did, and the last line is the one that goes to a new sheet
            framed += [l for l in low if l.y1 > 0.95 * P.h and not runs_on(l, low)]
    text_lines = [l for l in text_lines if l not in framed and l not in spilled]
    top = min((l.y1 for l in text_lines), default=P.h)
    for r in rules:
        r.fixed = r.y0 >= top and any(b[0] < r.x1 and b[2] > r.x0 and b[1] - 3 <= r.y0 and r.y1 <= b[3] + 3 for b in [l.bbox for l in framed] + behind)
    within = lambda t, items: any(inside(i.bbox, t.bbox, 1.0) for i in items)
    for t in [t for t in tbls if t.y0 >= top and not any(c["fill"] for c in t.cells) and within(t, framed) and not within(t, text_lines + elements + boxes)]:
        tbls.remove(t)
        containers.remove(t)
        free += t.lines()
    pool = text_lines + elements + rules
    for it in pool:
        o = None if getattr(it, "under_table", False) else owner(it)
        if o is None:
            top_items.append(it)
        elif o[0] == "cell":
            o[2]["items"].append(it)
        else:
            o[1].children.append(it)
    if os.environ.get("POMELO_DEBUG") and not (scan or turn):
        light_text_check(P, text_lines, containers, elements, owner)
    for b in P.over:
        t = max(tbls, key=lambda t: overlap(t.bbox, b.bbox))
        day = next((c for c in t.cells if b.bar and inside((b.x0, b.y0, b.x0, b.y0), c["bbox"], 0)), None)
        (t.over if day is None else day.setdefault("over", [])).append(b)
    # a box inside a box goes inside; a box inside a table cell goes in the cell
    for b in sorted([b for b in boxes if b not in P.over] + tbls, key=lambda b: area(b.bbox)):
        placed = False
        for c in containers:
            if c is b:
                continue
            if c.kind == "tbl" and not (b.x0 < c.x0 - 4 and b.x1 > c.x1 + 4):     # the middle of a panel lies in a cell of the table that stands on it
                for cell in c.cells:
                    if inside(b.bbox, cell["bbox"], 1.0):
                        cell["items"].append(b)
                        placed = True
                        break
            elif c.kind == "box" and inside(b.bbox, c.bbox, 1.0) and area(c.bbox) > area(b.bbox) * 1.02:
                c.children.append(b)
                placed = True
            if placed:
                break
        if not placed:
            top_items.append(b)
    for c in boxes:
        c.children = [i for i in c.children if i is not c]

    flow = [i for i in top_items if not (i.kind == "img" and i.floating)]
    end = max((i.y1 for i in flow if i.kind != "rule"), default=0.0)
    for rule in [i for i in flow if i.kind == "rule" and i.y0 >= end]:             # a rule below everything else would sit after a long gap that a taller page cannot give it, and push a sheet
        free.append(("h", (rule.y0 + rule.y1) / 2, rule.x0, rule.x1, rule.width, rule.color, rule.dash))
        flow.remove(rule)
    for i in top_items:
        if i.kind == "img" and i.floating:
            P.floaters.append(i)
    # rotated text: a text box, rotated
    B = Builder(out, P, meter, lists)
    B.turn = 0 if framed else turn
    B.columns_ok = not (safe or scan or turn)
    if flow:
        x0 = max(0.0, min(getattr(i, "left", i.x0) for i in flow))
        x1 = max(i.x1 for i in flow)
    else:
        x0, x1 = 0.0, P.w
    B.page_x0, B.page_x1 = x0, x1
    B.slack = max(0.0, min(10.0, P.w - x1 - 0.5))
    xml, cursor = B.emit(flow, x0, x1, None)
    # Word keeps the rows of a table clear of a frame, so a label with text at its side is a text box. It wraps the text of a box at the width of the column or cell that the box hangs from
    fits = not xml.startswith("<w:tbl>") and all(l.x1 - l.x0 < x1 - x0 for l in framed)
    beside = [l for l in framed if fits and any(l.y0 < m.y1 and l.y1 > m.y0 for m in text_lines)]
    framed = [l for l in framed if l not in beside]
    # Word puts a frame on the sheet where its paragraph falls, so frames written after a flow that fills the sheet land on the next one
    lead = (B.frames(framed) if framed else "") + "".join(B.frames([l]) for l in spilled)
    if notes and not scan and "<w:cols" in xml:
        del lists.notes[first_note:]                                   # Word lays a footnote out badly under columns: the page is written again with its notes as text
        return convert_page(doc, work_all, work_keep, out, page, pno, meter, lists, body_pt, n_pages, log, furniture, safe, turn, source, notes_ok=False)
    furn = tuple("".join(ONE_POINT % B.picture_xml(Img(r, b"", "png", floating=True), floating=True, name="Logo", rid=f"\x02{xref}", pid=furniture.pictures[xref][1]) for band, r, xref in logos if band == k)
                 + "".join(B.frames([l], 1.2 * l.size if any(sp.get("field") for sp in l.spans) else 0.0) for l in taken[k]) for k in ("header", "footer"))
    top_margin = max(0.0, B.first_top if B.first_top is not None else 0.0)
    room = P.h - (cursor if cursor is not None else top_margin)
    bottom_margin = 0.0 if room < 70 else min(room - 14, 30.0)
    feet = [l.y0 for l in framed + beside + taken["footer"] if l.y0 > 0.8 * P.h]
    if notes and not scan and feet:
        bottom_margin = max(bottom_margin, P.h - min(feet) + 2)       # Word stands a footnote at the foot of the text area, which must end above the page's own footer
    floats = ""
    B.placed = True
    # larger pictures go underneath; pictures of about the same size are stacked as the PDF painted them
    for it in sorted(P.floaters, key=lambda i: (-round(math.log(max(area(i.bbox), 1.0)) / 0.1), getattr(i, "order", 0))):
        floats += B.picture_xml(it, floating=True, name="Picture")
    floats += "".join(B.float_xml(g) for g in B.apart) + (B.text_boxes(beside)[1] if beside else "") + "".join(B.turned_text_box(l) for l in P.rotated)
    if os.environ.get("POMELO_DEBUG"):
        lost = [l for l in P.upright if id(l) not in B.emitted]
        if lost:
            sys.stderr.write("page %d: %d lines never written: %s\n" % (pno + 1, len(lost), " | ".join(l.text for l in lost)[:300]))
    for o, pos, a, b, width, color, dash in free:
        floats += B.shape_xml(*((a, pos, b - a, 0) if o == "h" else (pos, a, 0, b - a)), "line", None, (width, color, dash))
    for box, fill, border in P.field_boxes:
        if (box, fill, border) not in P.homed:
            floats += B.shape_xml(box[0], box[1], box[2] - box[0], box[3] - box[1], "rect", fill, border and (*border, None))
    for shape in reversed(B.on_sheet):                                 # a box is written after what stands in it
        floats += B.shape_xml(*shape)
    # the pictures are anchored in the page's first paragraph: when the text runs a line over, the closing paragraph moves
    # to the next sheet, and the background would go with it. A page that starts with something else keeps them in the closing one.
    if floats and not B.turn and xml.startswith("<w:p><w:pPr>") and not re.match(r"<w:p><w:pPr>(<w:pStyle [^>]*/>)?<w:framePr", xml):
        cut = xml.index("</w:pPr>") + len("</w:pPr>")
        xml, floats = xml[:cut] + floats + xml[cut:], ""
    elif floats and not B.turn and xml.startswith("<w:tbl>"):
        # a shaded cell would hide pictures that sit behind the text in the same cell, so only a plain first cell is used
        cell = re.search(r"<w:tc><w:tcPr>(.*?)</w:tcPr><w:p><w:pPr>.*?</w:pPr>", xml)
        if cell and cell.start() == xml.index("<w:tc>") and "<w:shd" not in cell.group(1):
            xml, floats = xml[:cell.end()] + floats.replace('layoutInCell="1"', 'layoutInCell="0"') + xml[cell.end():], ""
    xml += B.hidden(P.hidden_lines)          # after the pictures are anchored: a paragraph of hidden text would hide them in LibreOffice
    margins = (top_margin, max(0.0, P.w - x1 - B.slack), bottom_margin, x0)
    if B.turn:
        xml = B.turned_page(xml, margins)
        sheet_w, sheet_h, margins = (P.w, P.h, (0.0,) * 4) if turn == 180 else (P.h, P.w, (0.0,) * 4)
    else:
        sheet_w, sheet_h = P.w, P.h
    props = page_props(sheet_w, sheet_h, margins)
    columns_end = bool(re.search("\x01SECT:[^\x01]*\x01</w:pPr></w:p>$", lead + xml))
    xml, count = end_sections(lead + xml, props)
    closing, sect = close_page(props, floats, pno, n_pages, count, columns_end)
    return xml + closing, sect, [furn] * (count + 1), cursor


def page_props(sheet_w, sheet_h, margins):
    return (f'<w:pgSz w:w="{tw(sheet_w)}" w:h="{tw(sheet_h)}"{' w:orient="landscape"' if sheet_w > sheet_h else ''}/>'
            f'<w:pgMar w:top="{tw(margins[0])}" w:right="{tw(margins[1])}" w:bottom="{tw(margins[2])}" w:left="{tw(margins[3])}" w:header="0" w:footer="0" w:gutter="0"/>')


def end_sections(xml, props):
    """The marks that columns leave in the page's XML become the sections they end: the first section of a page starts on a new sheet, the others follow on the same one."""
    count = 0

    def section(m):
        nonlocal count
        count += 1
        return f'<w:sectPr><w:type w:val="{"nextPage" if count == 1 else "continuous"}"/>{props}{m.group(1)}</w:sectPr>'
    return re.sub("\x01SECT:(.*?)\x01", section, xml), count


def close_page(props, floats, pno, n_pages, count, columns_end=False):
    """The closing paragraph of a page, which carries its pictures and ends its last section, and the section's properties."""
    mark = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>'
    inner = f'<w:type w:val="{"continuous" if count else "nextPage"}"/>{props}'
    sect = f'<w:sectPr {nsdecls("w")}>{inner}</w:sectPr>'
    if pno < n_pages - 1:
        return f'<w:p><w:pPr>{mark}<w:sectPr>{inner}</w:sectPr></w:pPr>{floats}</w:p>', sect
    if columns_end:
        return f'<w:p><w:pPr>{mark}</w:pPr>{floats}</w:p>', sect          # after columns that fill the sheet, a line of body height would be a sheet of its own
    return f'<w:p>{floats}</w:p>', sect


def design_page(P, out, meter, lists, pno, n_pages, turn=0):
    """A page set freely over pictures and colour: the page without its text is one picture behind everything, and each
    paragraph of text is a text box at its place on the sheet. Nothing flows, so the page cannot spill onto a second sheet.
    A line turned at any angle is a turned text box. A page the PDF stores sideways (`turn`) is read upright and shown turned: its picture is turned, and each line is a
    turned text box of its own; its tables stay in the picture."""
    redact_text(P.work_all, text_rects(P.upright + P.rotated))
    for t in P.tbls:
        for l in P.upright:
            cell = next((c for c in t.cells if inside(l.bbox, c["bbox"], 1.0)), None)
            if cell and not P.box_under(l):
                cell["items"].append(l)
    tables = [] if turn else P.tbls + P.aligned_tables()
    for t in [] if turn else P.tbls:
        art = P.table_art(t)
        if art is None:
            for c in t.cells:
                c["fill"], c["borders"] = None, {}
        for rect in art or []:
            P.work_all.add_redact_annot(pymupdf.Rect(rect), fill=False)
    if P.work_all.first_annot:
        P.work_all.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED, text=pymupdf.PDF_REDACT_TEXT_NONE)
    B = Builder(out, P, meter, lists)
    B.placed = True
    B.turn = turn
    floats = ""
    dpi = min(HI_DPI, int(72 * math.sqrt(25e6 / (P.w * P.h))))           # a poster-sized sheet stays under about 25 megapixels
    data = P.render_clip((0.0, 0.0, P.w, P.h), dpi=dpi, work=P.work_all)
    if data:
        floats = B.picture_xml(Fig((0.0, 0.0, P.w, P.h), data[0], data[1], floating=True), floating=True, name="Picture")
    held = {id(l) for t in tables for c in t.cells for l in c["items"]}
    if turn:
        body, boxes = "", "".join(B.turned_text_box(l) for l in P.upright)
    else:
        body, boxes = B.text_boxes([l for l in P.upright if id(l) not in held], tables)
    floats += boxes + "".join(B.turned_text_box(l) for l in P.rotated)
    sheet = (P.w, P.h) if turn in (0, 180) else (P.h, P.w)
    closing, sect = close_page(page_props(*sheet, (0.0, 0.0, 0.0, 0.0)), floats, pno, n_pages, 0)
    return body + B.hidden(P.hidden_lines) + closing, sect
