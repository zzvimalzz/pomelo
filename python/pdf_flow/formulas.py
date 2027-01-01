# SPDX-License-Identifier: AGPL-3.0-or-later
"""Which pieces of a page make one formula: a fraction with its bar, a root, a sum with its limits, the cases beside a brace. `maths.py` makes a picture of each."""

import re
from bisect import bisect_left, bisect_right

import pymupdf

from pdf_fonts import math_font
from pdf_spans import TEXT_FLAGS

from .common import inside
from .cell_cuts import cut_at_rects
from .lines import Line, base_rows

MATH_NAME = re.compile(r"CMMI|CMSY|CMEX|MSAM|MSBM|LMMath|Math|^[tp]x(?:sy|ex|mi)", re.I)
EXTENSION = re.compile(r"(?:CM|[tp]x)ex|MathExtensions", re.I)          # the big signs of TeX and STIX
WORD = re.compile(r"(?!(?:arg|max|min|sup|inf|lim|log|exp|sin|cos|tan|det|dim|mod|gcd|ker)(?![^\W\d_]))(?<![^\W\d_])[^\W\d_]{3}")
SMALL_WORD = re.compile(r"\s*(?:a|(?!ln)[a-z]{2})[,.;:]?\s*")
ROOT = "\u221a"
TAG = re.compile(r"\(\s*[\w.\-]{1,8}\s*\)")


def math_span(s):
    return math_font(s["font"], s["text"]) or bool(MATH_NAME.search(re.sub(r"^[A-Z]{6}\+", "", s["font"])))


def prose_span(s, size):
    """Words of running text; those in a script (Q with "running" above it) are part of the formula, and so are the names of functions."""
    return not math_span(s) and s["size"] > 0.85 * size and bool(WORD.search(s["text"]))


def ends_formula(s, size):
    """Also the shortest words, which stand beside a formula in running text but are letters of it inside one, and another formula that is a picture already."""
    return bool(s.get("pic")) or prose_span(s, size) or not math_span(s) and s["size"] > 0.85 * size and bool(SMALL_WORD.fullmatch(s["text"]))


def is_prose(l):
    return any(prose_span(s, l.size) for s in l.spans)


def sign(s):
    """A big sign without a text map (a sum, a union, a large bracket) as a piece of an equation."""
    return Line([dict(s, text="")], s["bbox"], s["origin"][1], s["size"])


def fit_signs(page, signs):
    """Gives the big signs the height they are drawn with: the box of their font says nothing about it."""
    if not signs:
        return
    drawn = [(c["origin"], c["bbox"]) for block in page.get_text("rawdict", flags=TEXT_FLAGS | pymupdf.TEXT_ACCURATE_BBOXES)["blocks"] for line in block.get("lines", ())
             for s in line["spans"] if EXTENSION.search(s["font"]) for c in s["chars"] if c["bbox"][3] - c["bbox"][1] > 1]
    for l in signs:
        boxes = [box for (x, y), box in drawn if abs(y - l.base) < 0.1 and l.x0 - 0.5 <= x < l.x1]
        if boxes:
            l.y0, l.y1 = min(b[1] for b in boxes), max(b[3] for b in boxes)


def tall(l):
    return any(EXTENSION.search(s["font"]) for s in l.spans)


class Bar:
    """A fraction bar or the top of a root: a short horizontal stroke."""
    def __init__(self, a, b, pos):
        self.x0, self.x1, self.y0, self.y1, self.base = a, b, pos - 0.5, pos + 0.5, pos


def linked(a, b, gap):
    """Two things that belong together: two pieces side by side or one over the other that overlap in height, or a bar and a piece that overlaps it in width and has it
    within a third of its size of its top or bottom edge. Two pieces of one size a line apart are rows of a table or lines of text."""
    if isinstance(a, Bar) or isinstance(b, Bar):
        bar, piece = (a, b) if isinstance(a, Bar) else (b, a)
        return isinstance(piece, Line) and min(bar.x1, piece.x1) > max(bar.x0, piece.x0) and piece.y0 - 0.33 * piece.size <= bar.base <= piece.y1 + 0.33 * piece.size
    across = min(a.y1, b.y1) - max(a.y0, b.y0)
    if not (tall(a) or tall(b)) and abs(a.base - b.base) >= 0.97 * max(a.size, b.size) and min(a.size, b.size) > 0.85 * max(a.size, b.size):
        return False
    aside = gap * (1.7 if tall(a) or tall(b) else 1)                  # a sum stands further from the text beside it when its limits are wider than the sign
    return max(a.x0, b.x0) - min(a.x1, b.x1) <= aside and across > -0.35 * min(a.size, b.size)


def components(items, gap, rules=()):
    """The pieces and bars joined into groups by `linked`, but never across one of the `rules` of a table."""
    items = sorted(items, key=lambda i: i.y0)
    parent = list(range(len(items)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for i, a in enumerate(items):
        for j in range(i + 1, len(items)):
            if items[j].y0 > a.y1 + gap:
                break
            if linked(a, items[j], gap) and not any(r.x0 < min(a.x1, items[j].x1) and r.x1 > max(a.x0, items[j].x0) and a.base < r.base < items[j].base for r in rules):
                parent[root(j)] = root(i)
    groups = {}
    for i, l in enumerate(items):
        groups.setdefault(root(i), []).append(l)
    return list(groups.values())


def between(rows, top, bottom):
    """The lines whose baseline lies between two heights; `rows` is sorted by baseline."""
    return rows[bisect_left(rows, top, key=lambda l: l.base):bisect_right(rows, bottom, key=lambda l: l.base)]


def fills(bar, pieces):
    """A fraction bar or the top of a root is as wide as what stands over or under it, down to the foot of the brackets there. The rule under the heads of a table is wider
    than their words."""
    near = [p for p in pieces if linked(bar, p, 0)]
    signs = [p for p in near if tall(p)]
    if signs:
        top, bottom = min(p.y0 for p in signs), max(p.y1 for p in signs)
        near = [p for p in pieces if linked(bar, p, 0) or p.y0 < bottom and p.y1 > top and min(p.x1, bar.x1) > max(p.x0, bar.x0)]
    sides = [[p for p in near if p.base <= bar.base], [p for p in near if p.base > bar.base]]
    if all(sides) and bar.x1 - bar.x0 <= 2.5 * max(p.size for p in near):
        return True
    return any(sum(min(p.x1, bar.x1) - max(p.x0, bar.x0) for p in side) >= 0.7 * (bar.x1 - bar.x0) for side in sides)


def built_up(group, body):
    """More than one baseline, and a font of mathematical symbols among them."""
    lines = [i for i in group if isinstance(i, Line)]
    bases = sorted(l.base for l in lines)
    return any(l.text.strip() for l in lines) and len(bases) > 1 and bases[-1] - bases[0] > 0.15 * body and any(math_span(s) for l in lines for s in l.spans)


def small_fraction(group, size):
    """A fraction in a line of text, whose letters have this size. Amounts over and under the rule of a sum have it too."""
    over = lambda b: [l for l in group if l is not b and l.x0 < b.x1 and l.x1 > b.x0]
    return any(isinstance(b, Bar) and len({l.base < b.base for l in over(b)}) == 2 and all(isinstance(l, Bar) or l.size <= 0.85 * size for l in over(b)) for b in group)


def part_of(h, spans, base, size):
    """The `spans` of the line `h` as a line of their own."""
    x0, y0, x1, y1 = (f(s["bbox"][i] for s in spans) for i, f in enumerate((min, min, max, max)))
    part = Line(spans, (x0, y0, x1, y1), base, size)
    part.seq, part.block, part.block_x1 = h.seq, h.block, h.block_x1
    return part


def take_out(h, spans, taken):
    """Leaves in the line `h` the `spans` that are not `taken`."""
    h.spans = [s for s in spans if not any(s is t for t in taken)]
    h.x0, h.x1 = min(s["bbox"][0] for s in h.spans), max(s["bbox"][2] for s in h.spans)


def roots(hosts, marks, bars):
    """The roots in lines of running text, taken out of them. -> [[the bar, the sign, what stands under the bar]]"""
    out = []
    rows, largest = sorted(hosts, key=lambda l: l.base), max((h.size for h in hosts), default=0)
    for bar in bars:
        for h in between(rows, bar.base, bar.base + 1.5 * largest):
            if not (h.x0 - 1.5 <= bar.x0 < h.x1 and 0.4 * h.size < h.base - bar.base < 1.5 * h.size):
                continue
            spans = cut_at_rects(h.spans, [pymupdf.Rect(bar.x0, h.y0, bar.x1, h.y1)])
            under = [s for s in spans if bar.x0 <= middle(s) <= bar.x1]
            drawn = [l for l in marks if abs(l.x1 - bar.x0) <= 1.5 and l.y0 < h.base < l.y1 + h.size]
            typed = [s for s in spans if s["text"].strip() == ROOT and abs(s["bbox"][2] - bar.x0) <= 1.5]
            if under and (drawn or typed) and len(under) + len(typed) < len(spans):
                out.append([bar, *drawn, *(part_of(h, [s], h.base, h.size) for s in typed), part_of(h, under, h.base, h.size)])
                take_out(h, spans, under + typed)
    return out


def middle(s):
    return (s["bbox"][0] + s["bbox"][2]) / 2


def stacked(hosts, pieces, bars):
    """The numerators and denominators of the fractions set small in running text; they may be words. Those that the PDF stores in a line of the text are taken out of it. What
    has nothing on the other side of the bar is underlined text. -> (the whole lines among the hosts, the parts taken out)"""
    whole, parts = [], []
    rows, text = sorted(hosts + pieces, key=lambda l: l.base), {id(h) for h in hosts}
    largest = max((l.size for l in rows), default=0)
    for bar in bars:
        close = between(rows, bar.base - largest, bar.base + 1.5 * largest)
        on = lambda s: s["text"].strip() and bar.x0 - 1 <= middle(s) <= bar.x1 + 1
        near = [l for l in close if bar.x0 - 1 <= l.x0 and l.x1 <= bar.x1 + 1 and abs(l.base - 0.3 * l.size - bar.base) < l.size]
        beside = [h for h in close if h not in near and 0 < h.base - bar.base < 0.6 * h.size and h.x0 < bar.x1 + h.size and h.x1 > bar.x0 - h.size]
        cut = [(h, cut_at_rects(h.spans, [pymupdf.Rect(bar.x0 - 1, h.y0, bar.x1 + 1, h.y1)])) for h in beside if id(h) in text]
        cut = [(h, spans) for h, spans in cut if any(map(on, spans)) and all(s["size"] <= 0.85 * h.size for s in spans if on(s))]
        over = [s["origin"][1] < bar.base for _, spans in cut for s in spans if on(s)] + [l.base < bar.base for l in near]
        if all(over) or not any(over) or not any(h.size * 0.85 >= max((l.size for l in near), default=0) for h in beside):
            continue
        whole += [l for l in near if id(l) in text and l not in whole]
        for h, spans in cut:
            for above in (True, False):
                part = [s for s in spans if on(s) and (s["origin"][1] < bar.base) == above]
                if part:
                    big = max(part, key=lambda s: s["size"])
                    parts.append(part_of(h, part, big["origin"][1], big["size"]))
            take_out(h, spans, [s for s in spans if on(s)])
    return whole, parts


def cases(signs, lines):
    """What stands beside each large brace that is not closed, words included. -> [[the brace, the lines]]"""
    out, braces = [], []
    for l in sorted(signs, key=lambda l: l.y0):                        # TeX draws a tall one in three pieces
        on = next((b for b in braces if abs(b[-1].x0 - l.x0) <= 1 and l.y0 - b[-1].y1 <= 0.2 * l.size), None)
        braces = braces if on else braces + [[]]
        (on or braces[-1]).append(l)
    for brace in braces:
        x, x1, y0, y1, size = brace[0].x0, max(l.x1 for l in brace), min(l.y0 for l in brace), max(l.y1 for l in brace), brace[0].size
        level = lambda l: y0 < l.base - 0.3 * l.size < y1
        if y1 - y0 < max(1.8 * size, 2 * (x1 - x)) or any(b[0].x0 > x1 and b[-1].y1 - b[0].y0 >= 0.8 * (y1 - y0) and b[0].y0 < y1 and b[-1].y1 > y0 for b in braces):
            continue
        edge = max((h.x1 for h in lines if h.x0 <= x and h.x1 > x1 and not level(h) and y0 - 6 * size < h.base < y1 + 6 * size), default=0) + 2
        beside, end = [], x1
        for l in sorted((l for l in lines if l.x0 >= x1 - 1 and l.x1 <= edge and level(l) and not TAG.fullmatch(l.text.strip())), key=lambda l: l.x0):
            if l.x0 - end > 3 * size:
                break
            beside, end = beside + [l], max(end, l.x1)
        if len(base_rows([l for l in beside if l.size > 0.85 * size])) > 1:
            out.append(brace + beside)
    return out


def together(groups, sets):
    """The groups with those joined that share one of the `sets` of pieces."""
    for some in sets:
        shared = [g for g in groups if any(i in some for i in g)]
        if shared:
            groups = [g for g in groups if g not in shared] + [sum(shared, [])]
    return groups


def in_fraction(l, group):
    """Whether the line stands over or under a bar of the group."""
    return any(isinstance(b, Bar) and b.x0 - 1 <= l.x0 and l.x1 <= b.x1 + 1 and linked(b, l, 0) for b in group)


def by_row(group, hosts, body):
    """A group that reaches over several rows of running text, or from one into an equation that stands by itself, cut into the pieces of each. -> [(pieces, a line of the row,
    or None when there is no text beside)]"""
    a, b, y0, y1 = min(i.x0 for i in group), max(i.x1 for i in group), min(i.y0 for i in group), max(i.y1 for i in group)
    level = [h for h in hosts if y0 - 2 * body < h.base < y1 + 2 * body]
    over = [h for h in level if h.x0 < b and h.x1 > a]
    around = over or [h for h in level if h.x0 < b + 2 * body and h.x1 > a - 2 * body]
    if not around:
        return [(group, None)]
    left, right = min(h.x0 for h in around) - 2, max(h.x1 for h in around) + 2
    rows = [r[0] for r in base_rows([h for h in hosts if h.x0 >= left and h.x1 <= right and y0 + 0.5 * body < h.base < y1 + 0.2 * body])]
    if len(rows) < (1 if over else 2):
        return [(group, None)]
    size = max(h.size for h in rows)
    alone = [i for i in group if isinstance(i, Line) and not tall(i) and not in_fraction(i, group) and i.size > 0.85 * size and all(abs(i.base - h.base) > 0.3 * size for h in rows)]
    parts = {}
    for i in group:
        at = i.base if isinstance(i, Bar) else (i.y0 + i.y1) / 2 if tall(i) else i.base - 0.3 * i.size
        own = min(rows + alone, key=lambda l: abs(l.base - 0.25 * size - at))
        parts.setdefault(rows.index(own) if own in rows else None, []).append(i)
    return [(part, None if k is None else rows[k]) for k, part in parts.items()]


def main_baseline(group, body):
    """The baseline that carries most of the equation's width: where the text before and after it stands, and where its number is."""
    rows = []
    for l in sorted(group, key=lambda l: l.base):
        if rows and l.base - rows[-1][-1].base <= 0.15 * body:
            rows[-1].append(l)
        else:
            rows.append([l])
    best = max(rows, key=lambda r: (sum(l.x1 - l.x0 for l in r), max(l.size for l in r)))
    return sum(l.base for l in best) / len(best), max(l.size for l in best)


def find_formulas(P, candidates):
    """-> ([(the pieces of a formula, the line of text it stands in or None)], the lines of running text, the rules that belong to none)"""
    body = P.body
    pieces = [l for l in candidates if not is_prose(l)] + [l for l in P.signs if not any(inside(l.bbox, t.bbox, 0.5) for t in P.tbls)]
    hosts = [l for l in candidates if is_prose(l)]
    bars = [Bar(a, b, pos) for o, pos, a, b, width, *_ in P.segments if o == "h" and width <= 1.5 and 3 <= b - a <= 0.5 * P.w]
    worded, loose = stacked(hosts, pieces, bars)
    hosts, pieces = [h for h in hosts if h not in worded], pieces + worded + loose
    hooks = [l for l in pieces if l.text.strip() == ROOT]
    for l in hooks:
        l.base = next((m.base for m in hosts + pieces if abs(m.x0 - l.x1) <= 1.5 and l.y0 < m.base < l.y1 + m.size), l.base)
    rooted = roots(hosts, P.signs + hooks, bars)
    loose += [l for some in rooted for l in some[1:] if l not in pieces]
    pieces += [l for l in loose if l not in pieces]
    P.upright += [l for l in loose if l.text.strip()]
    signs = [l for l in pieces if all(EXTENSION.search(s["font"]) for s in l.spans)]
    fit_signs(P.page, signs)
    braced = cases(signs, hosts + pieces)
    worded = [l for some in braced for l in some if l in hosts]
    hosts, pieces = [h for h in hosts if h not in worded], pieces + worded
    rows, tallest = sorted(pieces, key=lambda l: l.base), max((l.y1 - l.y0 + l.size for l in pieces), default=0)
    fractions = [b for b in bars if any(b in some for some in rooted) or fills(b, between(rows, b.base - tallest, b.base + tallest))]
    rules = [Bar(a, b, pos) for o, pos, a, b, *_ in P.segments if o == "h" and not any(f.base == pos and f.x0 == a for f in fractions)]
    grouped = lambda items: together(components(items, 0.6 * body, rules), braced + rooted)
    groups = [(part, h) for group in grouped(pieces + fractions) for some, h in by_row(group, hosts, body) for part in grouped(some)]
    drawn = lambda group, own_row: built_up(group, body) or any(i in some for some in rooted for i in group) or own_row and small_fraction(group, own_row.size)
    return [g for g in groups if drawn(*g)], hosts, rules
