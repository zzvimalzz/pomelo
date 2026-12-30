# SPDX-License-Identifier: AGPL-3.0-or-later
"""The rows of a page for the Excel reader: runs of lines that share columns, the lines beside a table that belong to it, and every other line."""
import re
from bisect import bisect
from itertools import groupby
from statistics import median

from pdf_grid import between_figures, centre, column_edges, height, join, lines_of, middle, pieces_of, span
from pdf_spans import FIGURE

SIGNS = {"+", "-", "\u2212"}
SPACED_SIGN = re.compile(r"[+\-\u2212] [\d.,]+$")


def with_signs(columns, rows, merges):
    """The rows with the + or - of each figure right before it, where it stands apart from the figures or in a column of its own. Only a table that writes a + does so:
    elsewhere a lone - stands for nothing."""
    if sum(1 for row in rows for text in row.values() if text == "+" or SPACED_SIGN.match(text) and text[0] == "+") < 2:
        return columns, rows, merges
    rows = [{c: text[0] + text[2:] if SPACED_SIGN.match(text) else text for c, text in row.items()} for row in rows]
    for c in reversed(range(len(columns) - 1)):
        signs = [n for n, row in enumerate(rows) if row.get(c) in SIGNS]
        if len(signs) < 2 or any(c in row and (row[c] not in SIGNS or not re.match(r"[\d.,]+$", row.get(c + 1, ""))) for row in rows[signs[0]:]):
            continue
        for row in rows:
            if c in row:
                row[c + 1] = f"{row[c]}{'' if row[c] in SIGNS else ' '}{row.get(c + 1, '')}".strip()
        left = lambda n: n - (n > c)
        rows = [{left(n): text for n, text in row.items() if n != c} for row in rows]
        merges = [[r0, left(c0), r1, left(c1)] for r0, c0, r1, c1 in merges if left(c0) < left(c1) or r0 < r1]
        columns = columns[:c] + [(columns[c][0], columns[c + 1][1])] + columns[c + 2:]
    return columns, rows, merges


def run_rows(run):
    """A run of lines as rows of {column: text}, and its columns as (left, right); no rows when it has one column only."""
    rows = [pieces_of(line) for line in run]
    edges = column_edges(rows, median(map(height, run)))
    if not edges:
        return [], []
    out = []
    for row in rows:
        cells = {}
        for piece in row:
            for part in between_figures(piece, edges):
                cells.setdefault(bisect(edges, centre(part)), []).extend(part)
        out.append({c: join(words) for c, words in cells.items()})
    ends = [w[0] for line in run for w in line] + [w[2] for line in run for w in line]
    columns, rows, _ = with_signs(list(zip([min(ends), *edges], [*edges, max(ends)])), out, [])
    return rows, columns


def between_captions(run):
    """A run cut at its unbroken lines that are wider than half of it: a caption or a sentence, not a row of the table beside it."""
    widths = [(line[0][0], max(w[2] for w in line)) for line in run]
    half = (max(b for _, b in widths) - min(a for a, _ in widths)) / 2
    for alone, part in groupby(zip(run, widths), key=lambda l: len(pieces_of(l[0])) == 1 and l[1][1] - l[1][0] > half):
        yield [line for line, _ in part]


def columns_in(lines):
    return len(column_edges([pieces_of(line) for line in lines], median(map(height, lines))))


def round_figures(run):
    """A run cut round its lines of three figures or more, with the line above them, when they have more columns than the text round them shows."""
    figures = [sum(1 for piece in pieces_of(line) if FIGURE.fullmatch(join(piece))) > 2 for line in run]
    cuts = [0]
    for many, group in groupby(range(len(run)), key=lambda n: figures[n]):
        group = list(group)
        if many and len(group) > 2:
            start = max(cuts[-1], group[0] - 1)
            if columns_in(run[start:group[-1] + 1]) > columns_in(run):
                cuts += [start, group[-1] + 1]
    return [run[a:b] for a, b in zip(cuts, [*cuts[1:], len(run)]) if a < b]


def between_tables(run):
    """A run cut at its widest space, again and again, while that shows columns which the lines above and below it hide from each other."""
    todo, done = round_figures(run)[::-1], []
    while todo:
        run = todo.pop()
        if len(run) >= 6:
            spaces = [min(w[1] for w in b) - max(w[3] for w in a) for a, b in zip(run, run[1:])]
            at = max(range(2, len(spaces) - 2), key=lambda i: spaces[i]) + 1
            if max(columns_in(run[:at]), columns_in(run[at:])) > columns_in(run):
                todo += [run[at:], run[:at]]
                continue
        done.append(run)
    return done


def column_of(piece, columns):
    """The column that a piece stands in, or None."""
    (left, right), x = span(piece), centre(piece)
    if not columns[0][0] <= x <= columns[-1][1]:
        return None
    over = [c for c, (a, b) in enumerate(columns) if a <= x <= b] or [c for c, (a, b) in enumerate(columns) if left < b and a < right]
    return over[0] if over else None


def row_in(line, columns):
    """A line as a row of a table with these columns, or None when a piece of it has no column of its own."""
    row = {column_of(piece, columns): join(piece) for piece in pieces_of(line)}
    return row if len(row) == len(pieces_of(line)) and None not in row else None


def amount_row(line):
    """A line on its own as one row of cells when it ends in a figure far from what it belongs to, as on a menu or a receipt; else as one cell."""
    parts, space = [], 1.5 * height(line)
    for piece in pieces_of(line):
        if parts and piece[0][0] - span(parts[-1])[1] < space:
            parts[-1] += piece
        else:
            parts.append(piece)
    if not any(FIGURE.fullmatch(join(part)) for part in parts[1:]):
        parts = [line]
    return {n: join(part) for n, part in enumerate(parts)}


def lone_rows(line, neighbours):
    """The rows of a line that shares columns with no other: a row of the table right above or below it when each of its pieces has a column there."""
    for columns, distance in neighbours:
        row = row_in(line, columns) if distance <= 2.5 * height(line) else None
        if row and len(row) > 1 and any(map(FIGURE.fullmatch, row.values())):
            return [row]
    return [amount_row(line)]


def heading_rows(lines, columns):
    """Lines that stand right above a table as rows of its columns, or None when they are not its headings: every piece has a column of its own,
    and one line has three. A title on the left with a date on the right has two."""
    rows = [row_in(line, columns) for line in lines]
    return rows if all(rows) and max(map(len, rows), default=0) > 2 else None


def page_blocks(words, tables):
    """A page as (top, rows, merges) blocks: its ruled tables, given as (box, columns, rows, merges), the runs of lines that share columns, each
    table with the headings above it, and every other line as a row of its own."""
    runs = []
    for line in lines_of(words):
        top, last = min(w[1] for w in line), runs[-1][-1] if runs else None
        if last and top - max(w[3] for w in last) <= 2 * height(line) and not any(middle(last) < t[0][1] < middle(line) for t in tables):
            runs[-1].append(line)
        else:
            runs.append([line])
    runs = [part for run in runs for block in between_captions(run) for part in between_tables(block)]
    parts = sorted([(t[0][1], None, t) for t in tables] + [(middle(run[0]), run, None) for run in runs], key=lambda part: round(part[0]))
    blocks, alone, grids = [], [], []
    while parts:
        top, run, table = parts.pop()
        before = 0
        if run:
            cut = [n for n, line in enumerate(run) if len(pieces_of(line)) > 1]
            before, after = (cut[0], cut[-1] + 1) if len(cut) > 1 else (0, 0)
            rows, columns = run_rows(run[before:after]) if after else ([], [])
            alone += [line for n, line in enumerate(run) if not rows or not before <= n < after]
            top, bottom, merges = middle(run[before]), middle(run[after - 1]), []
        else:
            (_, top, _, bottom), columns, rows, merges = table
        if not rows:
            continue
        while parts and parts[-1][1] and not before:
            above = parts[-1][1]
            first = next((n for n, line in enumerate(above) if len(pieces_of(line)) > 1), None)
            headings = first is not None and heading_rows(above[first:], columns)
            if not headings:
                break
            top = middle(above[first])
            merges = [[r0 + len(headings), c0, r1 + len(headings), c1] for r0, c0, r1, c1 in merges]
            rows = headings + rows
            del above[first:]
            if above:
                break
            parts.pop()
        blocks.append((top, rows, merges))
        grids.append((top, bottom, columns))
    for line in alone:
        y = middle(line)
        near = [(columns, max(top - y, y - bottom)) for top, bottom, columns in grids if not top < y < bottom]
        blocks.append((y, lone_rows(line, sorted(near, key=lambda n: n[1])[:2]), []))
    return sorted(blocks, key=lambda b: b[0])
