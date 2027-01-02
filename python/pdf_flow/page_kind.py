# SPDX-License-Identifier: AGPL-3.0-or-later
"""Whether a page is a design, whose text is placed, or a document, whose text flows."""

import re

from .common import area, cluster, inside

LETTERS = re.compile(r"[^\W\d_]{3}")


def stacked(lines):
    """The lines that stand one under another, left-aligned, of one size and weight, three to twelve: a paragraph or an address, whatever its line spacing. A longer column is a list or an index."""
    chains = []
    for l in sorted(lines, key=lambda l: l.base):
        for c in chains:
            if abs(l.x0 - c[-1].x0) <= 3 and abs(l.size - c[-1].size) <= 1.6 and l.bold_all == c[-1].bold_all and 0.7 * max(l.size, c[-1].size) <= l.base - c[-1].base <= 2.1 * max(l.size, c[-1].size):
                c.append(l)
                break
        else:
            chains.append([l])
    return {id(l) for c in chains if 3 <= len(c) <= 12 for l in c}


def striped(boxes):
    """The boxes that are the shaded rows of a table drawn without grid lines: three or more of one width, none taller than a row."""
    rows = [b for b in boxes if b.y1 - b.y0 <= 40]
    return {id(b) for b in rows if sum(abs(c.x0 - b.x0) <= 2 and abs(c.x1 - b.x1) <= 2 for c in rows) >= 3}


def page_kind(P):
    """("design" or "document", why). A design page (a slide, a menu, a brochure, a cheat sheet) has pictures or colour over
    much of the sheet, a coloured background, a colour panel or several sections of text of its own, or many short pieces
    of text scattered among pictures or boxes outside a table; everything else is a document page."""
    if not P.upright:
        return "document", "no text to place"
    cell = 8.0
    cols, rows = int(P.w // cell) + 1, int(P.h // cell) + 1
    covered = bytearray(cols * rows)
    shaded = striped(P.box_items)
    rects = [r for r, _ in P.imgs] + [bb for bb, _ in P.page_fills]
    rects += [b.bbox for b in P.box_items if b.fill and id(b) not in shaded and sum(1 for l in P.upright if inside(l.bbox, b.bbox)) < 3]
    for r in rects:
        for y in range(max(0, int(r[1] // cell)), min(rows, int(r[3] // cell) + 1)):
            for x in range(max(0, int(r[0] // cell)), min(cols, int(r[2] // cell) + 1)):
                covered[y * cols + x] = 1
    ink = sum(P.fig_ink.get(f, area(f)) for f in P.figs if not any(inside(f, t.bbox, 0) for t in P.tbls))
    share = sum(covered) / len(covered) + ink / (P.w * P.h)       # what is painted, not the boxes round it: a grid of rules or a shaded row of a table is not a design
    if P.page_fills:
        return "design", "a coloured background"
    if share > 0.4:
        return "design", "pictures and colour cover %d%% of the sheet" % round(share * 100)
    for f in P.figs:
        if area(f) > 0.4 * P.w * P.h and not any(inside(f, t.bbox, 0) for t in P.tbls):
            marks = [l for l in P.upright if inside(l.bbox, f, 1.0)]
            if marks and sum(len(l.text.split()) for l in marks if len(l.text.strip()) <= 25) > 0.5 * sum(len(l.text.split()) for l in marks):
                return "design", "labels on a drawing that covers %d%% of the sheet" % round(100 * area(f) / (P.w * P.h))     # ruled paper under running text has long lines, a plan or a chart short ones
    held = [(b, sum(1 for l in P.upright if inside(l.bbox, b.bbox))) for b in P.box_items]
    for b, n in held:
        if b.fill and n >= 8 and area(b.bbox) >= 0.15 * P.w * P.h:
            return "design", "a colour panel holding %d lines" % n
    sections = [n for b, n in held if n >= 8]
    if len(sections) >= 2:
        return "design", "%d boxes holding text of their own" % len(sections)
    loose = [l for l in P.upright if not any(inside(l.bbox, t.bbox, 0.5) for t in P.tbls)]
    runs = stacked(loose)
    short = [l for l in loose if len(l.text.strip()) <= 25 and not l.leader and id(l) not in runs]     # a leader line reaches across the page, whatever is left of its text
    words = lambda ls: sum(len(l.text.split()) for l in ls)
    art = P.imgs or sum(P.fig_ink.get(f, area(f)) for f in P.figs) >= 0.01 * P.w * P.h or [b for b in P.box_items if id(b) not in shaded]       # shaded rows and ruled lines are a table, not art
    panel = lambda l: any(inside(l.bbox, b.bbox, 1.0) and area(b.bbox) <= 0.15 * P.w * P.h for b in P.box_items if b.border)
    bits = [l for l in loose if not LETTERS.search(l.text) and not panel(l)]       # pieces of mathematics and labels that are no word, placed at points: only a text box keeps them where they are; those in a small outlined panel (a chart, an infobox) are the panel's
    drawn = P.imgs or P.figs or P.box_items                         # fraction bars and roots are rules too
    if drawn and len(loose) >= 15 and len(cluster([l.x0 for l in loose], 6)) >= 6:
        if art and all(t in P.ledgers for t in P.tbls) and words(short) > 0.5 * words(loose):
            return "design", "%d short pieces of text at %d left edges" % (len(short), len(cluster([l.x0 for l in loose], 6)))
        if not P.tbls and len(bits) >= 0.4 * len(loose) and len(cluster([l.x0 for l in bits], 6)) >= 6:
            return "design", "%d pieces that are no word at %d left edges" % (len(bits), len(cluster([l.x0 for l in bits], 6)))
    return "document", "pictures and colour cover %d%% of the sheet" % round(share * 100)
