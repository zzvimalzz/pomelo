# SPDX-License-Identifier: AGPL-3.0-or-later
"""Lines that run over the edge of a cell, a box or a listing, cut there."""

import copy
import re
from bisect import bisect_left

from pdf_fonts import kind_of


def letter_x(s, i):
    """Where the i-th letter of the span's text starts (the span's right edge for the end). A dot is far narrower than a letter, so a piece's share of the span's width cannot be read from how many characters it holds."""
    t, raw, org = s["text"], s.get("raw"), s.get("org")
    k = raw.find(t) if raw and org else -1
    x0, x1 = s["bbox"][0], s["bbox"][2]
    if k < 0:
        return x0 + (x1 - x0) * i / max(1, len(t))
    return org[k + i][0] if i < len(t) else x1


def cut_span(s, a, b):
    k0 = s["raw"].find(s["text"])
    return dict(s, text=s["text"][a:b], raw=s["raw"][k0 + a:k0 + b], org=s["org"][k0 + a:k0 + b], origin=s["org"][k0 + a],
                bbox=(letter_x(s, a), s["bbox"][1], letter_x(s, b), s["bbox"][3]))


def cut_at_rects(spans, rects):
    """The spans with the letters inside each rectangle (the drawn highlight of a few words) split off as spans of their own."""
    for r in rects:
        out = []
        for s in spans:
            if not (s.get("raw") and s.get("org") and s["raw"].find(s["text"]) >= 0):
                out.append(s)
                continue
            inside = [r.x0 - 0.5 <= (letter_x(s, i) + letter_x(s, i + 1)) / 2 <= r.x1 + 0.5 for i in range(len(s["text"]))]
            cuts = [0] + [i for i in range(1, len(inside)) if inside[i] != inside[i - 1]] + [len(inside)]
            out += [cut_span(s, a, b) for a, b in zip(cuts, cuts[1:])] if len(cuts) > 2 and any(inside) else [s]
        spans = out
    return spans


def listing_cuts(numbers, code):
    """Where a program's listing is cut so that each line number stands in a row with its code: between each number and what is above it. A wrapped line stays with the number it
    follows. Nothing when the numbers do not count up by one or most of the lines beside them are not in a fixed-width font."""
    numbers = sorted(numbers, key=lambda l: l.base)
    counts = [int(t) if re.fullmatch("[0-9]{1,6}", t) else None for t in (l.text.strip() for l in numbers)]
    fixed = sum(all(kind_of(s["font"], s["flags"]) == "mono" for s in l.spans) for l in code)
    if len(counts) < 3 or None in counts or any(b != a + 1 for a, b in zip(counts, counts[1:])) or not code or fixed < 0.8 * len(code):
        return []
    lines = sorted(numbers + code, key=lambda l: l.base)
    bases = [l.base for l in lines]
    first, *rest = (bisect_left(bases, n.base - 0.3 * n.size) for n in numbers)
    return [(lines[k - 1].y1 + lines[k].y0) / 2 for k in rest] if first == 0 else []


def cut_at_cells(line, cells):
    """A line that runs from one table cell into the next, because the PDF sets the two on one baseline, is cut where the next cell starts when that falls on a space or between two
    letters, so that each cell holds its own text and none is as wide as the line."""
    cy = (line.y0 + line.y1) / 2
    edges = sorted(c["bbox"][0] for c in cells if c["bbox"][1] <= cy <= c["bbox"][3] and line.x0 < c["bbox"][0] < line.x1)
    if not edges or any(not (s.get("raw") and s.get("org") and s["raw"].find(s["text"]) >= 0) for s in line.spans):
        return [line]
    flat = [(si, i, letter_x(s, i)) for si, s in enumerate(line.spans) for i in range(len(s["text"]))]
    starts, dropped = [], set()
    for x in edges:
        j = max((k for k, (_, _, left) in enumerate(flat) if left <= x + 0.5), default=None)
        if j is None:
            continue
        si, i, left = flat[j]
        if line.spans[si]["text"][i].isspace():
            starts.append(j + 1)
            dropped.add(j)
        elif left >= x - 0.5 and j > 0:
            starts.append(j)
        elif j + 1 < len(flat) and line.spans[flat[j + 1][0]]["text"][flat[j + 1][1]].isspace() and x >= left + 0.5 * line.size:
            starts.append(j + 2)
            dropped.add(j + 1)
        elif j + 1 < len(flat) and flat[j + 1][2] - left > line.size and x >= left + 0.7 * line.size:
            starts.append(j + 1)
    if not starts:
        return [line]
    group = lambda k: sum(1 for p in starts if p <= k)
    runs = {}
    for k, (si, i, _) in enumerate(flat):
        if k not in dropped:
            runs.setdefault((group(k), si), []).append(i)
    pieces = {}
    for (g, si), idx in sorted(runs.items()):
        pieces.setdefault(g, []).append(cut_span(line.spans[si], idx[0], idx[-1] + 1))
    out = []
    for g in sorted(pieces):
        spans = pieces[g]
        if not any(s["text"].strip() for s in spans):
            continue
        while g < max(pieces) and not spans[-1]["text"].strip():
            spans.pop()
        while not spans[0]["text"].strip():
            spans.pop(0)
        spans[0] = cut_span(spans[0], len(spans[0]["text"]) - len(spans[0]["text"].lstrip()), len(spans[0]["text"]))
        piece = copy.copy(line)
        piece.spans, piece.x0, piece.x1 = spans, spans[0]["bbox"][0], spans[-1]["bbox"][2]
        if out:
            piece.marker = piece.marker_box = piece.bullet = piece.cap = None
        out.append(piece)
    return out
