# SPDX-License-Identifier: AGPL-3.0-or-later
"""The strokes of a page: rules, thin rectangles and the edges of rectangles, how they are dashed, and which of them a picture hides."""

import re

import pymupdf

from .common import is_white, rgb_hex


def dash_style(d, width):
    """Word's name for the dashes of a stroke, or None when it is solid."""
    dashes = re.findall(r"[\d.]+", str(d.get("dashes") or "").split("]")[0])
    if not dashes:
        return None
    return "sysDot" if float(dashes[0]) <= 1.5 * width else "dash"


def dotted(segs):
    """The segments, with each row of ten or more small squares, as a browser draws a dotted border, as one dotted stroke."""
    out, rows = [], {}
    for s in segs:
        o, pos, a, b, width, color, _ = s
        if o == "h" and b - a <= 2.6 and width <= 2.6:
            rows.setdefault((round(pos, 1), color), []).append(s)
        else:
            out.append(s)
    for row in rows.values():
        row.sort(key=lambda s: s[2])
        starts = [0] + [k for k in range(1, len(row)) if row[k][2] - row[k - 1][3] > 3 * row[k][4]] + [len(row)]
        for i, j in zip(starts, starts[1:]):
            (_, pos, a, _, width, color, dot), b = row[i], row[j - 1][3]
            if j - i < 10:
                out += row[i:j]
            else:
                out.append(("h", pos, a, b, width, color, {**dot, "rect": pymupdf.Rect(a, pos - width / 2, b, pos + width / 2), "dashes": f"[ {width} {width} ] 0", "items": []}))
    return out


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
    return dotted(segs)


def uncovered(page, drawings):
    """The drawings without the rules that a later picture hides: each would split the row of a table that the picture stands in."""
    pictures = [(at, pymupdf.Rect(box)) for at, (kind, box) in enumerate(page.get_bboxlog()) if kind == "fill-image"]
    seen, k = None, min(3.0, 3000 / max(page.rect.width, page.rect.height))
    out = []
    for d in drawings:
        r, color = d["rect"], d.get("fill") or d.get("color")
        if color and min(r.width, r.height) <= 2 and max(r.width, r.height) > 8 and any(at > d.get("seqno", at) and r in box for at, box in pictures):
            seen = seen or page.get_pixmap(matrix=pymupdf.Matrix(k, k), alpha=False)
            points = [(r.x0 + r.width * (i + 0.5) / 9, r.y0 + r.height * (0.5 if r.width > r.height else (i + 0.5) / 9)) for i in range(9)]
            shown = [seen.pixel(min(max(int(k * x), 0), seen.width - 1), min(max(int(k * y), 0), seen.height - 1)) for x, y in points]
            if sum(all(abs(a - 255 * b) <= 48 for a, b in zip(px, color)) for px in shown) < 5:
                continue
        out.append(d)
    return out
