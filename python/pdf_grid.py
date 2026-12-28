# SPDX-License-Identifier: AGPL-3.0-or-later
"""Words into rows and columns: the lines of a page, the pieces a line is cut into at wide gaps, and the columns that a run of lines shares.

A word is (x0, y0, x1, y1, text). A line is a list of words from left to right."""
import re
from bisect import bisect
from collections import Counter
from itertools import groupby
from statistics import median

import pymupdf

from pdf_flow.letters import name_dingbats, recover_symbols
from pdf_spans import FIGURE, RTL

LEADER = re.compile(r"([.·…]{4,})")
SUPERSCRIPT = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")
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


def page_lines(page, textpage):
    """{(block, line): line} of a page, the signs of a symbol font read as the characters they show."""
    blocks = page.get_text("dict", textpage=textpage)["blocks"]
    spans = lambda blocks: [s for b in blocks for line in b.get("lines", ()) for s in line["spans"]]
    if any(s["font"] == "ZapfDingbats" or "\ufffd" in s["text"] for s in spans(blocks)):
        letters = page.get_text("rawdict", textpage=textpage)["blocks"]
        recover_symbols(page, letters)
        name_dingbats(page, letters)
        for s, named in zip(spans(blocks), spans(letters)):
            # rawdict gives half of a character beyond U+FFFF
            s["text"] = "".join(c if "\ud800" <= n["c"] <= "\udfff" else n["c"] for c, n in zip(s["text"], named["chars"]))
    return {(b["number"], n): line for b in blocks for n, line in enumerate(b.get("lines", ()))}


def turn_of(lines):
    """By how many degrees a page is to be turned for most of its letters to stand upright."""
    letters = Counter()
    for line in lines:
        letters[tuple(map(round, line["dir"]))] += sum(len(s["text"]) for s in line["spans"])
    return {(0, -1): 90, (-1, 0): 180, (0, 1): 270}.get(letters.most_common(1)[0][0], 0) if letters else 0


def set_apart(lines):
    """The lines that belong to no row, as words with their keys: slanted ones (a stamp, a watermark), and the letters of a text round a seal, each a line of its own."""
    slanted = lambda line: min(map(abs, line["dir"])) > 0.1
    out, ring, last = [], [], None
    for key, line in [*lines.items(), (None, None)]:
        text = "".join(s["text"] for s in line["spans"]) if line else ""
        near = last and line and pymupdf.Rect(line["bbox"]).intersects(pymupdf.Rect(last) + (-3, -3, 3, 3))
        if ring and not (len(text) == 1 and near):
            if len(ring) > 2 and any(slanted(l) for _, _, l in ring):
                out.append(([k for k, _, _ in ring], ring))
            ring = []
        if len(text) == 1:
            ring.append((key, text, line))
            last = line["bbox"]
        elif line and slanted(line) and text.strip():
            out.append(([key], [(key, text, line)]))
    word = lambda part: (*map(min, zip(*(l["bbox"][:2] for _, _, l in part))), *map(max, zip(*(l["bbox"][2:] for _, _, l in part))), " ".join("".join(t for _, t, _ in part).split()))
    return {key for keys, _ in out for key in keys}, [word(part) for _, part in out]


def read_words(page):
    """The words of a page, its sideways lines as one word each, and so what belongs to no row."""
    textpage = page.get_textpage(flags=pymupdf.TEXTFLAGS_WORDS)
    lines = page_lines(page, textpage)
    turn = turn_of(lines.values())
    if turn:
        page.set_rotation(turn)
        page.remove_rotation()
        return read_words(page)
    apart, slanted = set_apart(lines)
    text_of = lambda line: " ".join("".join(s["text"] for s in line["spans"]).split())
    sideways = {key: (*line["bbox"], text_of(line)) for key, line in lines.items() if key not in apart and abs(line["dir"][1]) > 0.7 and text_of(line)}
    looks = {key: iter([(s["size"], s["origin"][1], c) for s in line["spans"] for c in s["text"] if not c.isspace()]) for key, line in lines.items()}
    words, seen = [], {}
    for x0, y0, x1, y1, text, block, line, _ in page.get_text("words", textpage=textpage):
        looked = [(0, 0, c) if c.isspace() else next(looks[block, line]) for c in text]
        if any(c == "\ufffd" or s["font"] == "ZapfDingbats" for c in text for s in lines[block, line]["spans"]):
            text = "".join(c for _, _, c in looked)
        text = " ".join(note_marks(text, [(size, y) for size, y, _ in looked]).split())
        spots = seen.setdefault(text, [])
        if not text or (block, line) in sideways or (block, line) in apart or any(abs(x - x0) < 1.5 and abs(y - y0) < 1.5 for x, y in spots):
            continue
        spots.append((x0, y0))
        # the text layer of a scan holds a soft hyphen where the page shows a hyphen
        words += without_leader((x0, y0, x1, y1, re.sub(r"(?<=.)\u00ad(?=.)", "-", text)))
    return words, list(sideways.values()), slanted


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
