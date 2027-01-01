# SPDX-License-Identifier: AGPL-3.0-or-later
"""Tables whose cells are drawn as coloured tiles that touch, the white ones too, as in the reports that companies file: the tiles are the grid."""

import re

from .common import cluster, overlap
from .cell_cuts import cut_at_cells
from .shapes import Tbl

TAIL = re.compile(r"[)%\s\u200b]*")


def tiled_tables(P):
    """The tables of a page of which three or more rows, one right under the other, are laid with three or more tiles from the same left edge to the same right edge."""
    rows = {}
    for d in P.drawings:
        if d["type"] == "f" and len(d["items"]) == 1 and d["items"][0][0] == "re" and 0.8 * P.body <= d["rect"].height <= 8 * P.body:
            rows.setdefault(round(d["rect"].y1), []).append(tuple(d["rect"]))
    strips = [s for _, tiles in sorted(rows.items()) for s in chains(sorted(set(tiles))) if len(s) >= 3]
    stacks = []
    for s in strips:
        for stack in stacks:
            last = stack[-1]
            if abs(last[0][0] - s[0][0]) <= 1 and abs(last[-1][2] - s[-1][2]) <= 1 and abs(last[0][3] - min(t[1] for t in s)) <= 1:
                stack.append(s)
                break
        else:
            stacks.append([s])
    return [t for stack in stacks if len(stack) >= 3 for t in [tiled(P, stack)] if t]


def chains(tiles):
    out = []
    for t in tiles:
        if out and abs(out[-1][-1][2] - t[0]) <= 0.6:
            out[-1].append(t)
        else:
            out.append([t])
    return out


def tiled(P, strips):
    ys = [min(t[1] for t in strips[0])] + [s[0][3] for s in strips]
    edges = cluster([x for s in strips for t in s for x in (t[0], t[2])], 1.0)
    box = (edges[0], ys[0], edges[-1], ys[-1])
    held = [l for l in P.upright if overlap(l.bbox, box) > 0.5 * (l.x1 - l.x0) * (l.y1 - l.y0)]
    columns = [dict(bbox=(a, ys[0], b, ys[-1])) for a, b in zip(edges, edges[1:])]
    said = [""] * len(columns)
    for l in held:
        for piece in cut_at_cells(l, columns):
            k = max(range(len(columns)), key=lambda k: overlap(piece.bbox, columns[k]["bbox"]))
            said[k] += piece.text
    xs = [edges[0]] + [e for e, text in zip(edges[1:], said[1:]) if not TAIL.fullmatch(text)] + [edges[-1]]
    if len(xs) < 3:
        return None
    cells = []
    for r, s in enumerate(strips):
        at = [k for k, x in enumerate(xs) if k in (0, len(xs) - 1) or any(abs(t[0] - x) <= 1 for t in s)]
        for a, b in zip(at, at[1:]):
            bbox = (xs[a], ys[r], xs[b], ys[r + 1])
            cells.append(dict(c0=a, c1=b, r0=r, r1=r + 1, bbox=bbox, raw=max(s, key=lambda t: overlap(t, bbox)), items=[], fill=None, borders={}))
    return Tbl(box, xs, ys, cells)
