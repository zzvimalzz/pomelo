# SPDX-License-Identifier: AGPL-3.0-or-later
"""Words into rows and columns: the lines of a page, the pieces a line is cut into at wide gaps, and the columns that a run of lines shares.

A word is (x0, y0, x1, y1, text). A line is a list of words from left to right."""
import re
from bisect import bisect
from itertools import groupby
from statistics import median

import pymupdf

from pdf_spans import RTL

LEADER = re.compile(r"([.·…]{4,})")
SUPERSCRIPT = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")
FIGURE = re.compile(r"[^\W\d_]*\W*\d[\d\W]*")          # no letters but a currency's before its digits
CURRENCY = {"$", "€", "£", "¥", "RM"}


def note_marks(text, looks):
    """`24.91` with note 2 is one word to PyMuPDF, 24.912: digits set small and high beside a number are written as superscripts."""
    digits = [look for c, look in zip(text, looks) if c.isdigit()]
    if not digits:
        return text
    size, base = max(digits)
    return "".join(c.translate(SUPERSCRIPT) if s < 0.8 * size and y < base - 0.1 * size else c for c, (s, y) in zip(text, looks))


def without_leader(word):
    """The parts of a word before and after a row of dots (`Introduction.....5`), placed by their share of its characters."""
    x0, y0, x1, y1, text = word
    step, at, out = (x1 - x0) / len(text), x0, []
    for part in LEADER.split(text):
        if part and not LEADER.match(part):
            out.append((at, y0, at + step * len(part), y1, part))
        at += step * len(part)
    return out


def read_words(page):
    """The words of a page, and its sideways lines as one word each."""
    textpage = page.get_textpage(flags=pymupdf.TEXTFLAGS_WORDS)
    looks, sideways = {}, {}
    for block in page.get_text("dict", textpage=textpage)["blocks"]:
        for n, line in enumerate(block.get("lines", [])):
            key = (block["number"], n)
            if abs(line["dir"][1]) > 0.7:
                text = " ".join("".join(s["text"] for s in line["spans"]).split())
                if text:
                    sideways[key] = (*line["bbox"], text)
            looks[key] = iter([(s["size"], s["origin"][1]) for s in line["spans"] for c in s["text"] if not c.isspace()])
    words, seen = [], {}
    for x0, y0, x1, y1, text, block, line, _ in page.get_text("words", textpage=textpage):
        text = " ".join(note_marks(text, [(0, 0) if c.isspace() else next(looks[block, line]) for c in text]).split())
        spots = seen.setdefault(text, [])
        if not text or (block, line) in sideways or any(abs(x - x0) < 1.5 and abs(y - y0) < 1.5 for x, y in spots):
            continue
        spots.append((x0, y0))
        # the text layer of a scan holds a soft hyphen where the page shows a hyphen
        words += without_leader((x0, y0, x1, y1, re.sub(r"(?<=.)\u00ad(?=.)", "-", text)))
    return words, list(sideways.values())


def shared_height(a, b):
    return (min(a[3], b[3]) - max(a[1], b[1])) / max(0.1, min(a[3] - a[1], b[3] - b[1]))


def lines_of(words):
    """Words chained into lines from left to right, top line first. A word is compared with the last word of a line, not with the whole
    line, so a row of a scan that leans stays one row."""
    lines, band, bottom = [], [], None
    for word in sorted(words, key=lambda w: w[1]):
        if band and word[1] >= bottom:
            lines += chained(band)
            band = []
        bottom = max(bottom, word[3]) if band else word[3]
        band.append(word)
    return sorted(filter(None, map(without_dots, lines + chained(band))), key=middle)


def chained(band):
    """The lines of a part of the page that no empty strip crosses: a long page read as a whole would take minutes."""
    lines = []
    for word in sorted(band):
        best = max(lines, key=lambda line: shared_height(line[-1], word), default=None)
        if best and shared_height(best[-1], word) >= 0.5:
            best.append(word)
        else:
            lines.append([word])
    return lines


def without_dots(line):
    """A leader drawn as single dots (`. . . . 5`) goes too."""
    out = []
    for dots, group in groupby(line, key=lambda w: not w[4].strip(".·…")):
        group = list(group)
        if not dots or sum(len(w[4]) for w in group) + (bool(out) and out[-1][4].endswith(".")) < 4:
            out += group
    return out


def middle(line):
    return sum(w[1] + w[3] for w in line) / (2 * len(line))


def height(line):
    return median(w[3] - w[1] for w in line)


def join(words):
    """The words of a cell as text, line after line; a right-to-left line is read from its right end."""
    out = []
    for line in lines_of(words):
        texts = [w[4] for w in line]
        out += reversed(texts) if 2 * sum(1 for t in texts if RTL.search(t)) > len(texts) else texts
    return " ".join(out)


def pieces_of(line):
    """The line cut at gaps of half its height or more. A currency sign on its own stays with the amount to its right."""
    gap, pieces = 0.5 * height(line), []
    for word in line:
        last = pieces[-1] if pieces else None
        if last and (word[0] - max(w[2] for w in last) < gap or len(last) == 1 and last[0][4] in CURRENCY):
            last.append(word)
        else:
            pieces.append([word])
    return pieces


def span(piece):
    return piece[0][0], max(w[2] for w in piece)


def centre(piece):
    return sum(span(piece)) / 2


def column_edges(rows, size):
    """Where a run of lines, each cut into pieces, has a column edge: a gap at least half a line high that three quarters of the lines leave empty."""
    spans = [span(p) for row in rows for p in row]
    steps = sorted([(a, 1) for a, _ in spans] + [(b, -1) for _, b in spans])
    gaps, cover, start = [], 0, None
    for x, step in steps:
        cover += step
        if cover <= len(rows) / 4:
            start = x if start is None else start
        elif start is not None:
            if start > steps[0][0]:
                gaps += [gap for gap in around_columns(rows, start, x) if gap[1] - gap[0] >= 0.5 * size]
            start = None
    while gaps:
        edges = [(a + b) / 2 for a, b in gaps]
        lines = [{n for n, row in enumerate(rows) for p in row if bisect(edges, centre(p)) == c} for c in range(len(gaps) + 1)]
        thin = next((c for c, found in enumerate(lines) if len(found) < 2), None)
        if thin is None:
            return edges
        gaps.remove(min(gaps[max(0, thin - 1):thin + 1], key=lambda g: g[1] - g[0]))
    return []


def between_figures(piece, edges):
    """A piece cut between two figures that stand in different columns: wide ones can be one word space apart."""
    parts = [[piece[0]]]
    for a, b in zip(piece, piece[1:]):
        if FIGURE.fullmatch(a[4]) and FIGURE.fullmatch(b[4]) and bisect(edges, centre([a])) != bisect(edges, centre([b])):
            parts.append([])
        parts[-1].append(b)
    return parts


def around_columns(rows, start, end):
    """The gap from `start` to `end`, cut in two at each column inside it that few lines fill ("Paid in" on a bank statement)."""
    found = []
    for (a, b), n in sorted((span(p), n) for n, row in enumerate(rows) for p in row if start <= span(p)[0] and span(p)[1] <= end):
        if found and a < found[-1][1]:
            found[-1][1] = max(found[-1][1], b)
            found[-1][2].add(n)
        else:
            found.append([a, b, {n}])
    gaps = []
    for a, b, lines in found:
        if len(lines) >= 2:
            gaps.append((start, a))
            start = b
    return gaps + [(start, end)]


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
    return out, list(zip([min(ends), *edges], [*edges, max(ends)]))


def between_captions(run):
    """A run cut at its unbroken lines that are wider than half of it: a caption or a sentence, not a row of the table beside it."""
    widths = [(line[0][0], max(w[2] for w in line)) for line in run]
    half = (max(b for _, b in widths) - min(a for a, _ in widths)) / 2
    for alone, part in groupby(zip(run, widths), key=lambda l: len(pieces_of(l[0])) == 1 and l[1][1] - l[1][0] > half):
        yield [line for line, _ in part]


def between_tables(run):
    """A run cut at its widest space, again and again, while that shows columns which the lines above and below it hide from each other."""
    columns = lambda lines: len(column_edges([pieces_of(line) for line in lines], median(map(height, lines))))
    todo, done = [run], []
    while todo:
        run = todo.pop()
        if len(run) >= 6:
            spaces = [min(w[1] for w in b) - max(w[3] for w in a) for a, b in zip(run, run[1:])]
            at = max(range(2, len(spaces) - 2), key=lambda i: spaces[i]) + 1
            if max(columns(run[:at]), columns(run[at:])) > columns(run):
                todo += [run[at:], run[:at]]
                continue
        done.append(run)
    return done


def heading_rows(lines, columns):
    """Lines that stand right above a table as rows of its columns, or None when they are not its headings: every piece has a column of its own,
    and one line has three. A title on the left with a date on the right has two."""
    rows = []
    for line in lines:
        row = {}
        for piece in pieces_of(line):
            (left, right), x = span(piece), centre(piece)
            over = [c for c, (a, b) in enumerate(columns) if a <= x <= b] or [c for c, (a, b) in enumerate(columns) if left < b and a < right]
            if not over or over[0] in row or not columns[0][0] <= x <= columns[-1][1]:
                return None
            row[over[0]] = join(piece)
        rows.append(row)
    return rows if max(map(len, rows), default=0) > 2 else None


def page_blocks(words, tables):
    """A page as (top, rows, merges) blocks: its ruled tables, given as (top, columns, rows, merges), the runs of lines that share columns, each
    table with the headings above it, and every other line as a row of one cell."""
    runs = []
    for line in lines_of(words):
        top, last = min(w[1] for w in line), runs[-1][-1] if runs else None
        if last and top - max(w[3] for w in last) <= 2 * height(line) and not any(middle(last) < t[0] < middle(line) for t in tables):
            runs[-1].append(line)
        else:
            runs.append([line])
    runs = [part for run in runs for block in between_captions(run) for part in between_tables(block)]
    parts = sorted([(t[0], None, t) for t in tables] + [(middle(run[0]), run, None) for run in runs], key=lambda part: round(part[0]))
    blocks = []
    while parts:
        top, run, table = parts.pop()
        before = 0
        if run:
            cut = [n for n, line in enumerate(run) if len(pieces_of(line)) > 1]
            before, after = (cut[0], cut[-1] + 1) if len(cut) > 1 else (0, 0)
            rows, columns = run_rows(run[before:after]) if after else ([], [])
            blocks += [(middle(line), [{0: join(line)}], []) for n, line in enumerate(run) if not rows or not before <= n < after]
            top, merges = middle(run[before]), []
        else:
            top, columns, rows, merges = table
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
    return blocks[::-1]
