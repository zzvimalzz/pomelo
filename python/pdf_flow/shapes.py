# SPDX-License-Identifier: AGPL-3.0-or-later
"""The things on a page that are not text: pictures, rules, shaded boxes, tables and figures, and the drawings they come from."""

from collections import Counter

import pymupdf

from pdf_spans import hexcolor

from .common import inside, is_white, rgb_hex, tw
from .lines import is_bold, listing_cuts

SIDES = ("top", "left", "bottom", "right")


class Img:
    kind = "img"

    def __init__(self, bbox, data, ext, floating=False, crop=None, ellipse=False, order=0):
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.data, self.ext, self.floating = data, ext, floating
        self.crop, self.ellipse = crop, ellipse       # crop: fractions of the picture cut off at the left, top, right and bottom
        self.order = order                            # the picture's place in the PDF's painting order

    @property
    def bbox(self):
        return (self.x0, self.y0, self.x1, self.y1)


class Rule:
    kind = "rule"

    def __init__(self, bbox, width, color):
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.width, self.color = width, color
        self.fixed = False

    @property
    def bbox(self):
        return (self.x0, self.y0, self.x1, self.y1)


class Box:
    """A shaded or outlined box that holds things: a one-cell table."""
    kind = "box"

    def __init__(self, bbox, fill, border, dashed=False):
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.fill, self.border, self.dashed = fill, border, dashed      # border: (width, hex) or None
        self.children = []
        self.edges = {}               # a side that is a bar drawn along it, as a border: {side: (width, hex)}
        self.radius = 0
        self.drawn = None             # for a box that lies over a table: its place in the painting order
        self.bar = False              # it is as high as its one line of text

    @property
    def bbox(self):
        return (self.x0, self.y0, self.x1, self.y1)

    def carries(self, it):
        """True for what stands on this box, not for the text the box was drawn over."""
        return inside(it.bbox, self.bbox, 0) and all(s.get("drawn", self.drawn) >= self.drawn for s in getattr(it, "spans", ()))


class Tbl:
    kind = "tbl"

    def __init__(self, bbox, xs, ys, cells):
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.xs, self.ys, self.cells = xs, ys, cells     # cells: dicts with c0 c1 r0 r1 bbox fill borders items
        self.over = []                                   # the boxes that lie over the table

    @property
    def bbox(self):
        return (self.x0, self.y0, self.x1, self.y1)

    @property
    def seq(self):
        return min((l.seq for c in self.cells for l in c["items"] if l.kind == "line"), default=0)

    def lines(self):
        out = set()
        for c in self.cells:
            x0, y0, x1, y1 = c["bbox"]
            for side, b in c["borders"].items():
                if b:
                    out.add(("h", y0 if side == "top" else y1, x0, x1, *b, None) if side in ("top", "bottom") else ("v", x0 if side == "left" else x1, y0, y1, *b, None))
        return sorted(out)

    def split_listing(self, lines):
        """A row that holds the line numbers of a program in one cell and its code in the next becomes a row for each number: as two paragraphs side by side they part at the first edit.
        Each new cell has the `pitch` of the listing and a `pen`, a span of its column, for a line with no code."""
        for r in reversed(range(len(self.ys) - 1)):
            row = sorted((c for c in self.cells if c["r0"] <= r < c["r1"]), key=lambda c: c["c0"])
            if len(row) != 2 or any(c["r1"] - c["r0"] > 1 for c in row):
                continue
            held = [[l for l in lines if inside(l.bbox, c["bbox"], 0)] for c in row]
            cuts = listing_cuts(*held)
            if not cuts:
                continue
            for c in self.cells:
                if c["r0"] > r:
                    c["r0"], c["r1"] = c["r0"] + len(cuts), c["r1"] + len(cuts)
            self.ys[r + 1:r + 1] = cuts
            pitch = min(b - a for a, b in zip(cuts, cuts[1:]))
            self.cells = [c for c in self.cells if c not in row]
            for c, mine in zip(row, held):
                for k in range(r, r + len(cuts) + 1):
                    across = lambda b: (b[0], self.ys[k], b[2], self.ys[k + 1])
                    self.cells.append(dict(c, r0=k, r1=k + 1, bbox=across(c["bbox"]), raw=across(c["raw"]), items=[], borders={}, pitch=pitch, pen=mine[0].spans[0]))


def rule_key(b):
    return (round(b[0] * 8), b[1]) if b else None


def traits(c):
    spans = [s for i in c["items"] if i.kind == "line" for s in i.spans if s["text"].strip()]
    colors = {hexcolor(s["color"]) for s in spans}
    return c["fill"], colors.pop() if len(colors) == 1 else None, bool(spans) and all(is_bold(s) for s in spans), bool(spans)


def region(cells, rest):
    """(fill, colour, bold) that all of the cells share and the rest of the table does not usually have; None when there is no such look."""
    out = []
    for i in range(3):
        mine = Counter(traits(c)[i] for c in cells if i == 0 or traits(c)[3])
        usual = Counter(traits(c)[i] for c in rest if i == 0 or traits(c)[3]).most_common(1)
        v = next(iter(mine)) if len(mine) == 1 else None
        out.append(v if v and (not usual or v != usual[0][0]) else None)
    return tuple(out) if any(out) else None


def table_look(t):
    """What the cells of a table share, so that a Word table style can give it and the cells need not repeat it: (rule as `rule_key`, cell padding in twips, header row,
    stripes, first column), each None where the table has none; a header and a first column are (fill, colour, bold)."""
    cells = t.cells
    nrow = max(c["r1"] for c in cells)
    count = Counter(rule_key(c["borders"].get(s)) for c in cells for s in SIDES)
    top = [(k, n) for k, n in count.most_common() if k]
    rule = top[0][0] if top and top[0][1] >= 0.6 * 4 * len(cells) else None
    gaps = [min(i.left for i in lines) - c["bbox"][0] for c in cells for lines in [[i for i in c["items"] if i.kind == "line"]] if lines]
    pad = tw(round(min(14.0, max(0.0, min(gaps))) * 2) / 2) if gaps else 0
    head = region([c for c in cells if c["r0"] == 0], [c for c in cells if c["r0"] > 0]) if nrow >= 2 else None
    body = [c for c in cells if c["r0"] >= (1 if head else 0)]
    first = region([c for c in body if c["c0"] == 0], [c for c in body if c["c0"] > 0])
    rows = sorted({c["r0"] for c in body})
    fills = []
    for r in rows:
        seen = {c["fill"] for c in body if c["r0"] == r}
        fills.append(next(iter(seen)) if len(seen) == 1 else "?")
    full = rows == list(range(1 if head else 0, nrow)) and "?" not in fills
    stripes = (fills[0], fills[1]) if full and len(fills) >= 3 and len(set(fills[0::2])) == 1 and len(set(fills[1::2])) == 1 and fills[0] != fills[1] else None
    return rule, pad, head, stripes, first


class Fig:
    kind = "img"

    def __init__(self, bbox, data, ext, floating=False):
        self.x0, self.y0, self.x1, self.y1 = bbox
        self.data, self.ext, self.floating = data, ext, floating

    @property
    def bbox(self):
        return (self.x0, self.y0, self.x1, self.y1)


def segments_of(drawings):
    """Horizontal and vertical strokes (lines, thin rectangles, rectangle edges) with their width and colour."""
    segs = []
    for d in drawings:
        color, fill, width = d.get("color"), d.get("fill"), d.get("width") or 1.0
        for it in d["items"]:
            op = it[0]
            if op == "l" and color:
                p, q = it[1], it[2]
                if abs(p.y - q.y) <= 0.8:
                    segs.append(("h", (p.y + q.y) / 2, min(p.x, q.x), max(p.x, q.x), width, rgb_hex(color), d))
                elif abs(p.x - q.x) <= 0.8:
                    segs.append(("v", (p.x + q.x) / 2, min(p.y, q.y), max(p.y, q.y), width, rgb_hex(color), d))
            elif op == "re":
                r = it[1]
                if fill and not is_white(fill) and (r.height <= 2.6 or r.width <= 2.6):
                    if r.width >= r.height:
                        segs.append(("h", (r.y0 + r.y1) / 2, r.x0, r.x1, max(r.height, 0.5), rgb_hex(fill), d))
                    else:
                        segs.append(("v", (r.x0 + r.x1) / 2, r.y0, r.y1, max(r.width, 0.5), rgb_hex(fill), d))
                elif color and not (fill and not is_white(fill) and False):
                    for o, pos, a, b in (("h", r.y0, r.x0, r.x1), ("h", r.y1, r.x0, r.x1), ("v", r.x0, r.y0, r.y1), ("v", r.x1, r.y0, r.y1)):
                        segs.append((o, pos, a, b, width, rgb_hex(color), d))
    return segs


def polygon_area(items):
    pts = []
    for it in items:
        if it[0] == "l":
            pts += [(it[1].x, it[1].y)]
        elif it[0] == "c":
            pts += [(it[1].x, it[1].y)]
        elif it[0] == "re":
            r = it[1]
            pts += [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)]
        elif it[0] == "qu":
            q = it[1]
            pts += [(q.ul.x, q.ul.y), (q.ur.x, q.ur.y), (q.lr.x, q.lr.y), (q.ll.x, q.ll.y)]
    if len(pts) < 3:
        return 0.0
    a = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
        a += x1 * y2 - x2 * y1
    return abs(a) / 2


def piece_areas(items):
    """The areas of the separate closed pieces a path of lines and rectangles draws: each rectangle, and each run of lines that comes back to where it began."""
    out, run = [], []
    for it in items:
        if it[0] == "re":
            out.append(it[1].get_area())
        elif it[0] == "l":
            if run and (abs(run[-1][2].x - it[1].x) > 0.5 or abs(run[-1][2].y - it[1].y) > 0.5):
                out.append(polygon_area(run))
                run = []
            run.append(it)
    if run:
        out.append(polygon_area(run))
    return out


def corner_radius(items):
    """The corner radius of a rounded rectangle path in points, 0 for anything else: four curves, one at each corner, each a quarter of a circle."""
    curves = [it for it in items if it[0] == "c"]
    if len(curves) != 4:
        return 0.0
    return min(max(abs(c[4].x - c[1].x), abs(c[4].y - c[1].y)) for c in curves)


def bent(items):
    """How many segments of a path are curves or run neither across nor up: the line of a plot, where the rules of a table and its rounded corners have few."""
    return sum(1 for it in items if it[0] == "c" or (it[0] == "l" and abs(it[1].x - it[2].x) > 1 and abs(it[1].y - it[2].y) > 1))


def rect_shapes(drawings, faint=None):
    """Filled or outlined rectangle-like shapes: (rect, fill hex or None, border (width, hex) or None, dashed). A fill that is not opaque is left out of the shape; with `faint`,
    a list, (the shape's index, the fill, its opacity) is added to it for the caller to blend."""
    shapes = []
    for d in drawings:
        items = d["items"]
        if not items or len(items) > 80:
            continue
        ops = {it[0] for it in items}
        if not ops <= {"re", "l", "c", "qu"}:
            continue
        if "l" in ops and any(it[0] == "l" and abs(it[1].x - it[2].x) > 0.8 and abs(it[1].y - it[2].y) > 0.8 for it in items):
            continue
        r = d["rect"]
        if r.width < 14 or r.height < 8:
            continue
        if "c" in ops and polygon_area(items) < 0.86 * r.width * r.height:
            continue                                                  # a circle or a blob, not a (rounded) rectangle
        pieces = piece_areas(items)
        if "c" not in ops and (len(pieces) > 1 or "s" not in d["type"]) and sum(pieces) < 0.86 * r.width * r.height:
            continue                                                  # the bars of a chart, or a frame traced round both edges, drawn as one path are not one box
        fill = d.get("fill")
        color = d.get("color")
        fill = None if (fill is None or is_white(fill, 0.012)) else rgb_hex(fill)
        opacity = d.get("fill_opacity") if d.get("fill_opacity") is not None else 1
        tint = None
        if opacity < 0.85:
            fill, tint = None, fill
        border = (d.get("width") or 1.0, rgb_hex(color)) if color else None
        if not fill and not border and not tint:
            continue
        if len(items) <= 2 and "l" in ops and not fill:
            continue                                              # an open line, not a box
        shapes.append((r, fill, border, bool(d.get("dashes")) and "[]" not in str(d.get("dashes"))))
        if tint and faint is not None:
            faint.append((len(shapes) - 1, tint, opacity))
    return shapes


def field_grounds(fields):
    """(box, fill or None, border (width, hex) or None) of the form fields for text and choices that have a colour or an outline of their own. Check boxes and radio buttons are characters, see `field_marks`."""
    out = []
    for w in fields:
        fill = rgb_hex(w.fill_color) if w.fill_color and not is_white(w.fill_color, 0.012) else None
        border = (w.border_width or 1.0, rgb_hex(w.border_color)) if w.border_color else None
        if w.field_type_string in ("Text", "ComboBox", "ListBox") and (fill or border) and w.rect.width >= 14 and w.rect.height >= 8:
            x0, y0, x1, y1 = w.rect
            n = w.text_maxlen if border and w.field_flags & pymupdf.PDF_TX_FIELD_IS_COMB and 0 < w.text_maxlen <= 60 else 1        # a comb: a box for each letter
            out += [((x0 + (x1 - x0) * i / n, y0, x0 + (x1 - x0) * (i + 1) / n, y1), fill, border) for i in range(n)]
    return out


def bar_codes(drawings):
    """The bars of the bar codes among the drawings, by id: twenty or more upright bars of one height, each within 6 pt of the next."""
    rows = {}
    for d in drawings:
        r = d["rect"]
        if "f" in d["type"] and r.width <= 6 and r.height >= 8:
            rows.setdefault((round(r.y0), round(r.y1)), []).append(d)
    out = set()
    for bars in rows.values():
        bars.sort(key=lambda d: d["rect"].x0)
        run = []
        for d in bars + [None]:
            if d and (not run or d["rect"].x0 - run[-1]["rect"].x1 <= 6):
                run.append(d)
                continue
            if len(run) >= 20:
                out.update(map(id, run))
            run = [d]
    return out
