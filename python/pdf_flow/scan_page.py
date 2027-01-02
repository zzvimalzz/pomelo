# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reads a scan: what of its picture goes, and the text that stands there instead."""

import math
import re

import pymupdf

from pdf_ocr import lean
from pdf_spans import fit_dpi

from .common import HI_DPI
from .grounds import flat_colour
from .lines import even_sizes, merge_rows
from .markers import attach_markers
from .shapes import Fig
from .typeface import set_typeface, typeface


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
    thick, long = l.thick, l.along(l.bbox)
    cx, cy = (l.x0 + l.x1) / 2 - centre[0], (l.y0 + l.y1) / 2 - centre[1]
    t = math.radians(-tilt)
    cx, cy = centre[0] + cx * math.cos(t) - cy * math.sin(t), centre[1] + cx * math.sin(t) + cy * math.cos(t)
    parts = [l.along(sp["bbox"]) for sp in l.spans]
    x = cx - long / 2
    for sp, w in zip(l.spans, parts):
        w = w * long / (sum(parts) or 1)
        sp["bbox"] = (x, cy - thick / 2, x + w, cy + thick / 2)
        x += w
    l.x0, l.y0, l.x1, l.y1 = cx - long / 2, cy - thick / 2, cx + long / 2, cy + thick / 2
    l.base, l.rot, l.dir = l.y0 + l.asc * l.size, False, (1.0, 0.0)


def spots(pix, box):
    """The colours of the pixels on a grid over a box: a hundred by a hundred of them at most, and every second one of a small box."""
    step = max(2, int(math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / 10000)))
    return [pix.pixel(x, y) for y in range(max(0, box[1]), min(pix.height, box[3]), step) for x in range(max(0, box[0]), min(pix.width, box[2]), step)]


def inked(pix, box):
    """The spots of a box that are clearly darker than the paper."""
    ground = sum(paper(pix, box))
    return [c for c in spots(pix, box) if ground - sum(c) > 150]


def ink_colour(pix, box):
    """The colour a line of a scan is inked in: the middle of the pixels in its box that are clearly darker than the paper, as a colour number; None when there are none."""
    seen = sorted(inked(pix, box), key=sum)
    if len(seen) < 8:
        return None
    r, g, b = seen[len(seen) // 10][:3]                                # the darkest tenth, where the stroke's own colour is, not its antialiased edge
    return r << 16 | g << 8 | b


def inked_in_colour(pix, box):
    """True when a tenth or more of the ink in a box is a clear colour: a stamp across a line, which cannot be painted out without taking the stamp, or a pen's writing, which
    is not print and is not to be typed."""
    seen = inked(pix, box)
    return len(seen) >= 8 and sum(max(c) - min(c) > 30 for c in seen) >= 0.1 * len(seen)


def on_dark(pix, box):
    """True when most of a line's box is dark: light letters on a dark ground, which typing them black on paper cannot show."""
    seen = sorted(sum(c[:3]) for c in spots(pix, box))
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
    dpi = fit_dpi(P.w, P.h, HI_DPI, 25e6)
    k = dpi / 72
    fit = k * P.w / source.rect.width                              # the source of a sheet that was made smaller for Word still has its own size
    pix = source.get_pixmap(matrix=pymupdf.Matrix(fit, fit), alpha=False)
    pix.set_dpi(dpi, dpi)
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
            thick, long = l.thick, l.along(l.bbox)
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
