# SPDX-License-Identifier: AGPL-3.0-or-later
"""Ledgers: tables with rules across them and none down them, as on a bank statement or in a paper. A rule under the heading row and a rule that closes the table say
where it is, and the heading where its columns are."""

import re
from bisect import bisect, bisect_left
from statistics import median

from pdf_spans import FIGURE

from .common import cluster, inside, overlap
from .cell_cuts import cut_at_cells
from .lines import base_rows
from .shapes import Tbl

YEAR = re.compile(r"(19|20)\d\d")


def is_figure(text):
    """An amount, a date in digits, or the dash that stands for nothing."""
    text = text.strip()
    return bool(FIGURE.fullmatch(text)) or not any(c.isalpha() for c in text)


def has_figure(row):
    """Whether a row of text holds a figure other than a year, which can head a column."""
    return any(is_figure(l.text) and not YEAR.fullmatch(l.text.strip()) for l in row)


def split_figures(t, lines):
    """Where only every other column is shaded row by row, the cells between are found as tall as the rows from one rule to the next. One with only figures, on every row, is a row of cells."""
    cells = []
    for c in t.cells:
        rows = range(c["r0"], c["r1"])
        held = [l for l in lines if inside(l.bbox, c["bbox"], 1.0)] if len(rows) > 1 else []
        home = [bisect(t.ys, (l.y0 + l.y1) / 2) - 1 for l in held]
        if sorted(set(home)) == list(rows) and all(is_figure(l.text) for l in held):
            across = lambda b, r: (b[0], t.ys[r], b[2], t.ys[r + 1])
            cells += [dict(c, r0=r, r1=r + 1, bbox=across(c["bbox"], r), raw=across(c["raw"], r), items=[], borders={}) for r in rows]
        else:
            cells.append(c)
    t.cells = cells


def span(lines):
    return min((l.left for l in lines), default=float("inf")), max((l.x1 for l in lines), default=float("-inf"))


# where the letters of a row of text begin and end; the boxes of some fonts reach far into the lines above and below
def top(row):
    return min(l.base - 0.75 * l.size for l in row)


def foot(row):
    return max(l.base + 0.25 * l.size for l in row)


def rule_groups(P):
    """The rules across the page that begin and end at the same places, as (left, right, their heights). The cells of a row can draw their rule piece by piece. A shaded
    heading has an edge above and below, as if it were ruled."""
    rules = []
    for pos, a, b in sorted((round(pos, 1), a, b) for o, pos, a, b, *_ in P.segments if o == "h"):
        near = next((r for r in reversed(rules[-40:]) if pos - r[0] <= 1 and a <= r[2] + 3 and b >= r[1] - 3), None)
        if near:
            near[1:] = min(near[1], a), max(near[2], b)
        else:
            rules.append([pos, a, b])
    bands = {}
    for r, fill, border, _ in P.shapes:
        if fill and not border and r.height <= 4 * P.body:
            bands.setdefault((round(r.y0), round(r.y1)), []).append(r)
    for shaded in bands.values():
        rules += [[y, min(r.x0 for r in shaded), max(r.x1 for r in shaded)] for y in (shaded[0].y0, shaded[0].y1)]
    groups = []
    for y, a, b in sorted(r for r in rules if r[2] - r[1] >= 0.25 * P.w):
        same = next((g for g in groups if abs(g[0] - a) <= 3 and abs(g[1] - b) <= 3), None)
        if same:
            same[2].append(y)
        else:
            groups.append((a, b, [y]))
    return [(a, b, cluster(ys, 3.0)) for a, b, ys in groups]


def ledgers(P):
    """The ledgers of a page that has its other tables already."""
    out = []
    for x0, x1, ys in rule_groups(P):
        lines = [l for l in P.upright if x0 - 3 <= (l.x0 + l.x1) / 2 <= x1 + 3]
        i = 0
        while i < len(ys) - 1:
            head = heading_above(lines, ys[i])
            j = i
            while head and j + 1 < len(ys):
                band = base_rows([l for l in lines if ys[j] < (l.y0 + l.y1) / 2 < ys[j + 1]])
                if not band or j > i and not has_figure(band[-1]) and len(band[-1]) >= 2 and (len(band[-1]) >= len(head[-1]) - 1 or band[-1][0].text == head[-1][0].text):
                    break                                              # the next table's heading
                j += 1
            found = None
            if j > i:
                found = ledger(P, x0, x1, ys[:i], ys[i:j + 1], head, lines)
            if found and not any(overlap(found.bbox, t.bbox) > 0 for t in P.tbls + out):
                out.append(found)
                i = j
            else:
                i += 1
    return out


def heading_above(lines, y):
    """The rows of text of one size that stand close together right above a rule and name columns; [] when there are none."""
    rows, floor = [], y
    for row in reversed(base_rows([l for l in lines if y - 60 <= l.y0 and l.y1 <= y + 2])):
        size = max(l.size for l in row)
        if floor - foot(row) > (0.8 if rows else 1.7) * size or has_figure(row) or rows and abs(size - rows[0][0].size) > 0.15 * size:
            break
        rows.insert(0, row)
        floor = top(row)
    return rows if any(len(row) >= 2 for row in rows) else []


def ledger(P, x0, x1, above, ys, head, lines):
    """The table under the heading rows `head`, from the rule below them, ys[0], to the rule that closes it, or None when what stands there is no ledger."""
    box = (x0 - 3, top(head[0]), x1 + 3, ys[-1])
    held = [l for l in lines if ys[0] < (l.y0 + l.y1) / 2 < ys[-1]]
    body = base_rows(held)
    shaded = {round(r.y0) for r, fill, _, _ in P.shapes if fill and overlap(tuple(r), box) > 0}
    if len(shaded) > 1 or len(body) < 2 or any(o == "v" and x0 + 3 < pos < x1 - 3 and min(b, box[3]) - max(a, box[1]) > 5 for o, pos, a, b, *_ in P.segments):
        return None                                                    # shaded rows and partly drawn grids are read elsewhere
    outside = [l for l in P.upright if not x0 - 3 <= (l.x0 + l.x1) / 2 <= x1 + 3]
    if 2 * sum(any(abs(o.base - row[0].base) <= 0.1 * row[0].size for o in outside) for row in body) >= len(body):
        return None                                                    # the rules are those of the figures only, and the labels stand beside them
    while len(head) > 1 and len(head[0]) == 1 and head[0][0].x0 < head[-1][0].x1:
        head = head[1:]                                                # a title
    columns = headed(head, body)
    n = len(columns)
    if n < 3:
        return None
    reach = [list(c) for c in columns]
    for l in held:
        met = meets(l, columns)
        if len(met) == 1:
            reach[met[0]] = [min(reach[met[0]][0], l.left), max(reach[met[0]][1], l.x1)]
    heads, body = [in_columns(row, columns, reach) for row in head], [in_columns(row, columns, reach) for row in body]
    if not all(heads) or not all(body) or any(b - a > 1 for row in heads for a, b, _ in row) or sum(b - a > 1 for row in body for a, b, _ in row) > len(body) / 4:
        return None
    amounts = {k for k in range(1, n) for f in [[is_figure(l.text) for row in body for a, _, l in row if a == k]] if f and sum(f) >= 0.6 * len(f)}
    if not amounts:
        return None                                                    # columns of running text
    starts = [row for row in body if len(row) > 1]
    steps = [b[0][2].base - a[0][2].base for a, b in zip(starts, starts[1:])]
    if not steps:
        return None
    for row in base_rows([l for l in lines if ys[-1] <= (l.y0 + l.y1) / 2 <= ys[-1] + 60]):
        total = in_columns(row, columns, reach)
        if not total or len(total) < 2 and total[0][0] not in amounts or not any(c.isdigit() for l in row for c in l.text) or row[0].base - body[-1][0][2].base > 1.5 * median(steps):
            break
        body.append(total)                                             # a total stands below the last rule, and so does the last row when each row has a rule above it
    last = max(k for k, row in enumerate(body) if len(row) > 1)
    for k in range(last + 1, len(body)):
        if body[k][0][2].base - body[k - 1][0][2].base > 1.5 * min(steps):
            body = body[:k]                                            # the title of what follows, or a note
            break
    joined = [[p for row in heads for p in row]]
    ceiling = max((foot([l]) for l in lines if foot([l]) < top([l for _, _, l in joined[0]])), default=0.0)
    bands = [bisect(ys, row[0][2].base) for row in body]
    for k, row in enumerate(body):
        alone = sum(b == bands[k] and len(r) > 1 for b, r in zip(bands, body)) == 1
        if k and bands[k] == bands[k - 1] and carries_on(joined[-1], row, amounts, 1.8 * row[0][2].size if alone else 0.9 * min(steps)):
            joined[-1] += row
        else:
            joined.append(list(row))
    return table(x0, x1, [y for y in above if y > ceiling - 1] + ys, joined, amounts, n)


def headed(head, body):
    """The columns that the heading names, as [left, right] of their headings, with one in front when text stands to the left of them all: labels often have no heading."""
    out = []
    for a, b in sorted((l.left, l.x1) for row in head for l in row):
        if out and a < out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    labels = [l for row in body for l in row if l.x1 <= out[0][0]]
    return ([list(span(labels))] if labels else []) + out


def meets(l, columns):
    return [k for k, (a, b) in enumerate(columns) if l.left < b and l.x1 > a]


def in_columns(row, columns, reach):
    """The pieces of a row of text as (first column, last column + 1, line); None when one stands under no heading or two share a column. `reach`: from where to where the
    text below each heading goes, for a piece that is not right under one."""
    edges = [float("-inf")] + [(a[1] + b[0]) / 2 for a, b in zip(columns, columns[1:])] + [float("inf")]
    cells = [dict(bbox=(a, 0, b, float("inf"))) for a, b in zip(edges, edges[1:])]
    out = []
    for l in row:
        parts = cut_at_cells(l, cells)
        if any(b.x0 - a.x1 < 0.5 * l.size for a, b in zip(parts, parts[1:])):
            parts = [l]                                                # it reads on across the edge, with a word space there
        for p in parts:
            met = meets(p, columns) or meets(p, reach)
            if not met:
                return None
            out.append((met[0], met[-1] + 1, p))
    return out if all(a[1] <= b[0] for a, b in zip(out, out[1:])) else None


def carries_on(above, row, amounts, tight):
    """True when a row of text is the next line of the cells above it: it stands only in columns of words that the row above fills, and leaves the first column empty or
    follows closer than `tight`."""
    filled = {a: l for a, b, l in above if b - a == 1}
    if any(a not in filled or a in amounts or b - a > 1 or l.bold_all and not filled[a].bold_all for a, b, l in row):
        return False
    step = row[0][2].base - max(l.base for _, _, l in above)
    return step <= 2.5 * row[0][2].size and (row[0][0] > 0 or step <= tight)


def table(x0, x1, rules, rows, amounts, n):
    column = [[l for row in rows for a, b, l in row if (a, b) == (k, k + 1)] for k in range(n)]
    left, right = zip(*map(span, column))
    pad = min(14.0, max(0.0, left[0] - x0))
    xs = [min(x0, left[0])]
    for k in range(1, n):
        room = left[k] - right[k - 1]
        if room < -1:
            return None
        # an edge near the end of a column of amounts lets Word set it flush right, and one near the start of a column of words needs no indent
        if room >= 2 * pad and k - 1 in amounts and 2 * sum(abs(l.x1 - right[k - 1]) <= 1.5 for l in column[k - 1]) >= len(column[k - 1]):
            xs.append(right[k - 1] + pad)
        elif room >= 2 * pad and 2 * sum(abs(l.left - left[k]) <= 1.5 for l in column[k]) >= len(column[k]):
            xs.append(left[k] - pad)
        else:
            xs.append((right[k - 1] + left[k]) / 2)
    xs.append(max(x1, right[-1] + pad))
    tops, feet = [top([l for _, _, l in row]) for row in rows], [foot([l for _, _, l in row]) for row in rows]
    bases = cluster([l.base for row in rows for _, _, l in row], 2.0)
    if len(bases) < len(rows) or any(b - a < -1 for a, b in zip(feet, tops[1:])):
        return None                                                    # print too small to tell its rows apart, or a label set in the middle of several rows
    ys = [max((y for y in rules if tops[0] - 20 <= y <= tops[0] + 1), default=tops[0] - 2)]
    for low, high in zip(feet, tops[1:] + [feet[-1] + 20]):
        ys.append(next((y for y in rules if low - 1 <= y <= high + 1), min((low + high) / 2, low + 4)))
    pitch = min(b - a for a, b in zip(bases, bases[1:]))
    cells = []
    for r, row in enumerate(rows):
        wide = {a: max(b, min(bisect_left(xs, l.x1 - 1), after)) for (a, b, l), after in zip(row, [a for a, _, _ in row[1:]] + [n]) if b - a > 1}
        k = 0
        while k < n:
            end = wide.get(k, k + 1)
            bbox = (xs[k], ys[r], xs[end], ys[r + 1])
            cells.append(dict(c0=k, c1=end, r0=r, r1=r + 1, bbox=bbox, raw=bbox, items=[], fill=None, borders={}, pitch=pitch))
            k = end
    return Tbl((xs[0], ys[0], xs[-1], ys[-1]), xs, ys, cells)


def boxed_amounts(P):
    """The lines of a form that each end in a box for an amount, three or more boxes that touch in one column, as tables with a row for each box."""
    columns, out = {}, []
    for r, _, border, _ in sorted(P.shapes, key=lambda s: s[0].y0):
        if border and r.height <= 3 * P.body:
            columns.setdefault((round(r.x0), round(r.x1)), []).append(r)
    for boxes in columns.values():
        runs = [[boxes[0]]]
        for r in boxes[1:]:
            if abs(r.y0 - runs[-1][-1].y1) <= 1:
                runs[-1].append(r)
            elif r.y0 > runs[-1][-1].y1:
                runs.append([r])
        out += [t for run in runs if len(run) >= 3 for t in [boxed_lines(P, run)] if t]
    return out


def boxed_lines(P, boxes):
    x0, x1 = boxes[0].x0, boxes[0].x1
    beside = [[l for l in P.upright if r.y0 < (l.y0 + l.y1) / 2 < r.y1 and not x0 - 1 <= l.x0 <= x1] for r in boxes]
    if any(len(base_rows(row)) != 1 or max(l.x1 for l in row) > x0 + 1 for row in beside):
        return None                                                    # boxes with no line of their own, or with text after them
    columns = []
    for a, b in sorted((l.left, l.x1) for row in beside for l in row):
        if columns and a - columns[-1][1] < 0.5 * P.body:
            columns[-1][1] = max(columns[-1][1], b)
        else:
            columns.append([a, b])
    if sum(abs(row[0].left - columns[0][0]) <= 2 for row in beside) < 0.8 * len(beside):
        return None
    xs = [columns[0][0] - 1] + [(a[1] + b[0]) / 2 for a, b in zip(columns, columns[1:])] + [x0, x1]
    ys = [r.y0 for r in boxes] + [boxes[-1].y1]
    cells = [dict(c0=k, c1=k + 1, r0=r, r1=r + 1, bbox=box, raw=box, items=[], fill=None, borders={}) for r in range(len(boxes)) for k in range(len(xs) - 1) for box in [(xs[k], ys[r], xs[k + 1], ys[r + 1])]]
    return Tbl((xs[0], ys[0], x1, ys[-1]), xs, ys, cells)
