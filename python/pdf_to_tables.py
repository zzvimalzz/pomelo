# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: read every page of a PDF as one grid of rows and cells, and write them as JSON for the Excel writer.

usage: python pdf_to_tables.py <input.pdf> <output.json>
Output: [{"page": 1, "rows": [["cell", ...], ...], "merges": [[first row, first column, last row, last column], ...]}, ...]

A page's text is all there, from top to bottom: ruled tables as they are drawn, lines that share columns as a table, any other line as one
cell. Pages without text are left out. Prints POMELO_PROGRESS lines while it works.
"""
import json
import sys
from bisect import bisect, bisect_left, insort
from itertools import groupby
from statistics import median

import helper

helper.require("PyMuPDF", "pymupdf", "docx")
import pymupdf  # noqa: E402
import pymupdf.table  # noqa: E402

from pdf_flow.common import area, cluster, inside, nearest, overlap  # noqa: E402
from pdf_flow.strokes import segments_of  # noqa: E402
from pdf_flow.upright import trim  # noqa: E402
from pdf_grid import between_figures, centre, column_edges, height, join, lines_of, pieces_of, read_words, span  # noqa: E402
from pdf_rows import column_of, page_blocks, with_signs  # noqa: E402
from pdf_spans import FIGURE  # noqa: E402

MAX_ROWS, MAX_COLUMNS = 1048576, 16384          # of an Excel sheet
MAX_CELLS = 2000000                             # of the whole document: Excel is unusable long before that


def ruled(rules, y, left, right):
    """Whether a rule is drawn at height `y` along at least half of the table."""
    drawn, at = 0, left
    for a, b in sorted((a, b) for pos, a, b in rules if abs(pos - y) <= 2):
        drawn += max(0, min(b, right) - max(a, at))
        at = max(at, b)
    return drawn >= 0.5 * (right - left)


def figure_rows(words):
    """The lines, cut into pieces, that hold a figure after another piece: before one it is the number of a list item. Fewer than three such
    lines say nothing about columns."""
    rows = [pieces_of(line) for line in lines_of(words)]
    rows = [row for row in rows if any(FIGURE.fullmatch(join(p)) for p in row[1:])]
    return rows if len(rows) > 2 else []


def unruled_edges(words):
    """The column edges inside one ruled column that holds several columns of figures. No other line counts: the fragments of a heading would
    hide the edges or add some."""
    rows = figure_rows(words)
    return column_edges(rows, median(height(p) for row in rows for p in row)) if rows else []


def table_rows(cells, words, rules):
    """A ruled table as its columns (left, right), its rows of {column: text}, and its merged cells [row, first column, row, last column]."""
    xs = cluster([x for c in cells for x in (c[0], c[2])])
    ys = cluster([y for c in cells for y in (c[1], c[3])])
    ruled_columns = {}
    for w in words:
        ruled_columns.setdefault(bisect(xs[1:-1], centre([w])), []).append(w)
    added = [x for column in ruled_columns.values() for x in unruled_edges(column)]
    xs = sorted(xs + added)
    wide = {}
    for x0, y0, x1, y1 in cells:
        first, last = nearest(xs, x0), nearest(xs, x1) - 1
        if last > first:
            wide.update({(r, c): (first, last) for r in range(nearest(ys, y0), nearest(ys, y1)) for c in range(first, last + 1)})

    # `held` gives each part of the table between two rules its words, with the first and last column of the cell they are in
    bands = [y for y in ys[1:-1] if ruled(rules, y, xs[0], xs[-1])]
    held, reach, cell_words = {}, set(), {}
    for w in words:
        y, c = (w[1] + w[3]) / 2, bisect(xs[1:-1], centre([w]))
        first, last = wide.get((bisect(ys, y) - 1, c), (c, c))
        held.setdefault(bisect(bands, y), {})[w] = (first, last)
        reach.add((last - first, first, last, c))
        cell_words.setdefault((first, last), []).append(w)
    for (first, last), group in cell_words.items():
        if last > first:
            reach.update((0, c, c, c) for row in figure_rows(group) for c in (bisect(xs[1:-1], centre(p)) for p in row))
    # Word draws three edges to a column, so a column counts only when a cell needs it: the narrow cells choose first
    used = [c for c in range(len(xs) - 1) if xs[c] in added or xs[c + 1] in added]
    for _, first, last, c in sorted(reach):
        if bisect(used, last) == bisect_left(used, first):
            insort(used, c)
    columns = [(xs[c], xs[c + 1]) for c in used]

    rows, merges = [], []
    for _, band in sorted(held.items()):
        spans = {w: (bisect_left(used, first), bisect(used, last) - 1) for w, (first, last) in band.items()}
        lines = lines_of(band)
        filled = [{spans[w][0] for w in line} for line in lines]
        most = len(set().union(*filled)) / 2
        # two lines that each begin a row: the table has no rules between its rows here, so every line is one
        unruled = sum(1 for cols in filled if 0 in cols or len(cols) > most) > 1
        for line in lines if unruled else [list(band)]:
            row = {}
            for (a, b), group in groupby(sorted(line, key=lambda w: (spans[w], w)), key=spans.get):
                parts = [list(group)]
                if b > a and (unruled or len(lines_of(parts[0])) == 1):
                    parts = [part for piece in pieces_of(parts[0]) for part in between_figures(piece, xs)]
                # Excel hides the text of a cell that a merged one covers
                if b > a and not unruled and len(parts) == 1 and all(s == (a, b) or s[1] < a or s[0] > b for s in spans.values()):
                    merges.append([len(rows), a, len(rows), b])
                    b = a
                for part in parts:
                    x = centre(part)
                    c = min(range(a, b + 1), key=lambda c: max(columns[c][0] - x, x - columns[c][1]))
                    row.setdefault(c, []).extend(part)
            rows.append({c: join(ws) for c, ws in row.items()})
    return with_signs(columns, rows, merges)


def level(words, bbox):
    return [w for w in words if bbox[1] <= (w[1] + w[3]) / 2 <= bbox[3]]


def continued(tables, words, read):
    """Tables with the same columns, one row apart, as one table: only every other row of it is shaded."""
    out = []
    for bbox, cells in sorted(tables, key=lambda t: t[0][1]):
        for n, (above, more) in enumerate(out):
            both = (min(above[0], bbox[0]), above[1], max(above[2], bbox[2]), bbox[3])
            between = [w for w in words if inside(w, (both[0], above[3], both[2], bbox[1]), 0)]
            others, columns = sorted((read(above, more)[0], read(bbox, cells)[0]), key=len)
            # a column of an empty or narrow cell can be missing from one of them
            same = len(columns) - len(others) < 2 and all(any(a < (c + d) / 2 < b for a, b in columns) for c, d in others)
            row = max(c[3] - c[1] for c in cells + more)
            filled = [{column_of(piece, columns) for piece in pieces_of(line)} for line in lines_of(between)]
            missing = any(None in line for line in filled)
            if same and 0 < bbox[1] - above[3] <= 1.5 * row and not missing and max(map(len, filled), default=0) > max(2, len(columns) / 2):
                out[n] = both, more + cells
                break
        else:
            out.append((bbox, cells))
    return out


def with_sides(bbox, cells, words, free):
    """A table of figures with the columns that stand beside its rules, such as the names of its rows. A paragraph beside it has lines of one width."""
    lines = lines_of(words + level(free, bbox))
    rows = [line for line in lines if any(FIGURE.fullmatch(w[4]) for w in line if inside(w, bbox, 0))]
    for beside in (lambda w: centre([w]) < bbox[0], lambda w: centre([w]) > bbox[2]):
        sides = [side for side in ([w for w in line if beside(w)] for line in lines) if side]
        level_with = sum(1 for line in rows if any(map(beside, line)))
        if len(rows) < 3 or level_with < 0.75 * len(rows) or len(sides) > 1.5 * level_with:
            continue
        widths = [b - a for a, b in map(span, sides)]
        if median(widths) > max(0.8 * max(widths), 15 * height(sides[0])):
            continue
        edges = column_edges([pieces_of(side) for side in sides], median(map(height, sides)))
        left, right = min(w[0] for side in sides for w in side), max(w[2] for side in sides for w in side)
        ends = [left, *edges, bbox[0]] if left < bbox[0] else [bbox[2], *edges, right]
        # row numbers set across the left rule belong to the narrow column inside it
        if len(ends) == 2 and left < bbox[0] < right:
            cells = [(left if abs(c[0] - bbox[0]) < 2 else c[0], *c[1:]) for c in cells]
        else:
            cells = cells + [(a, bbox[1], b, bbox[3]) for a, b in zip(ends, ends[1:])]
        bbox = (min(bbox[0], left), bbox[1], max(bbox[2], right), bbox[3])
    return bbox, cells


def ruled_tables(page, words):
    """The ruled tables of a page as (box, columns, rows, merges), and the words outside them."""
    drawings = page.get_drawings()
    if len(drawings) < 4:
        return [], words
    try:
        found = [(t.bbox, t.cells) for t in page.find_tables(paths=drawings).tables]
    except Exception:
        return [], words
    rules = [(pos, a, b) for way, pos, a, b, *_ in segments_of(drawings) if way == "h"]
    read = lambda bbox, cells: table_rows(cells, [w for w in words if inside(w, bbox, 0)], rules)
    # of a table and the box drawn round it, or a sample inside it, the one that holds more is read
    found.sort(key=lambda t: -sum(map(len, read(*t)[1])))
    grids = []
    for bbox, cells in found:
        if not any(overlap(bbox, other) > 0.5 * min(area(bbox), area(other)) for other, _ in grids) and len(read(bbox, cells)[0]) > 1:
            grids.append((bbox, cells))
    free = [w for w in words if not any(inside(w, bbox, 0) for bbox, _ in grids)]
    tables = []
    for bbox, cells in continued(grids, free, read):
        own = [w for w in words if inside(w, bbox, 0)]
        words = [w for w in words if w not in own]
        bbox, cells = with_sides(bbox, cells, own, [w for w in free if w in words])
        own += [w for w in words if inside(w, bbox, 0)]
        words = [w for w in words if w not in own]
        tables.append((bbox, *table_rows(cells, own, rules)))
    return sorted(tables, key=lambda t: t[1][0]), words


def read_page(page):
    trim(page)
    page.remove_rotation()
    words, sideways, slanted = read_words(page)
    tables, words = ruled_tables(page, words + sideways)
    blocks = page_blocks([w for w in words if w not in sideways], tables)
    blocks += [(w[1], [{0: w[4]}], []) for w in words + slanted if w in sideways or w in slanted]
    rows, merges = [], []
    for _, more, spans in sorted(blocks, key=lambda b: round(b[0])):
        merges += [[r0 + len(rows), c0, r1 + len(rows), c1] for r0, c0, r1, c1 in spans]
        rows += more
    return rows, merges


def read_pages(path, progress):
    # find_tables draws the page for each table to guess at its heading, and a damaged page crashes MuPDF there
    pymupdf.table.Table._get_header = lambda table: None
    pages, cells = [], 0
    with pymupdf.open(path) as doc:
        doc.bake()                                                     # PyMuPDF puts form fields and notes elsewhere when it turns a page
        for n, page in enumerate(doc):
            progress(0.95 * n / len(doc))
            rows, merges = read_page(page)
            if not rows:
                continue
            widths = [max(row) + 1 for row in rows]
            cells += sum(widths)
            if cells > MAX_CELLS or len(rows) > MAX_ROWS or max(widths) > MAX_COLUMNS:
                helper.refuse("This PDF is too large to put in a spreadsheet")
            pages.append({"page": n + 1, "rows": [[row.get(c, "") for c in range(w)] for row, w in zip(rows, widths)], "merges": merges})
    return pages


def is_damaged(path):
    with pymupdf.open(path) as doc:
        return not any(page.get_text() for page in doc) and doc.is_repaired


def main(src, dst):
    pages = helper.run_pdf_job(src, read_pages)
    if not pages and is_damaged(src):
        helper.refuse("This file is damaged and its text cannot be read")
    if not pages:
        helper.exit_no_text("This PDF has no text to put in a spreadsheet")
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(pages, f, ensure_ascii=False)
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
