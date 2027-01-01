# SPDX-License-Identifier: AGPL-3.0-or-later
"""List markers, leaders and closing figures, split off the lines that carry them."""

import re

from pdf_fonts import math_font

from .cell_cuts import cut_span, letter_x
from .common import BULLETS, NUMBER
from .lines import DASHES, FIGURE, LEADER, LEADERS, NOTHING, RTL_NUMBER, Line, base_rows, in_separate_cells, mostly_rtl


def split_leader(line):
    """A text, a run of leader characters and a short end piece (a contents entry, a price on a menu) becomes the text, a tab that carries the leader, and the end piece:
    Word's tab leader fills the gap at any width, where literal dots would wrap a line that is a little wider in Word."""
    text = line.text
    m = LEADER.search(text) if len(text) <= 400 else None
    if not m or not text[:m.start()].strip() or line.marker:
        return
    a, b, pos = m.start(), m.start("tail"), 0
    head, tail = [], []
    for s in line.spans:
        t = s["text"]
        lo, hi, pos = pos, pos + len(t), pos + len(t)
        cut = lambda i, j: dict(s, text=t[i:j], bbox=(letter_x(s, i), s["bbox"][1], letter_x(s, j), s["bbox"][3]))
        if lo < a:
            head.append(cut(0, min(len(t), a - lo)))
        if hi > b:
            tail.append(cut(max(0, b - lo), len(t)))
    if not head or not tail or tail[0]["bbox"][0] - head[-1]["bbox"][2] < 2.5 * line.size:
        return
    tab = {k: v for k, v in head[-1].items() if k not in ("ul", "st", "hl", "link", "field")}
    tab.update(text="\t", bbox=(head[-1]["bbox"][2], head[-1]["bbox"][1], tail[0]["bbox"][0], head[-1]["bbox"][3]))        # the gap it stands for, so the dots leave the picture
    line.spans = head + [tab] + tail
    line.leader = (LEADERS[m.group("run").strip()[0]], line.x1)


def end_figures(items):
    """Rows made only of texts that each have a figure after them (an index with page numbers, a price list set in columns): the text, a tab and the figure are one line,
    with the tab at the figure's right edge, so that a column of figures keeps its edge whatever the text before it is set in. Three such pairs are needed: a table
    has figures after figures or text after text on its rows and is left to the table code."""
    pairs = []
    for r in base_rows([i for i in items if i.kind == "line" and not (i.leader or i.marker)]):
        figure = [len(l.text.strip()) <= 12 and bool(FIGURE.fullmatch(l.text.strip())) for l in r]
        if len(r) % 2 == 0 and figure[1::2] == [True] * (len(r) // 2) and not any(figure[0::2]) and not any(l.lead_in for l in r) and all(re.search(r"[^\W\d_]", l.text) for l in r[0::2]) and all(
                b.x0 - a.x1 >= 2.5 * a.size for a, b in zip(r[0::2], r[1::2])):
            pairs += zip(r[0::2], r[1::2])
    if len(pairs) < 3:
        return items
    joined, gone = {}, set()
    for text, fig in pairs:
        tab = {k: v for k, v in text.spans[-1].items() if k not in ("ul", "st", "hl", "link", "field")}
        tab.update(text="	", bbox=(text.x1, text.y0, fig.x0, text.y1))
        line = Line(text.spans + [tab] + fig.spans, (text.x0, min(text.y0, fig.y0), fig.x1, max(text.y1, fig.y1)), text.base, max(text.size, fig.size))
        line.tags = text.tags
        line.block, line.block_x1, line.seq = text.block, text.block_x1, min(text.seq, fig.seq)
        line.leader = ("none", fig.x1)
        line.parts = (text, fig)
        joined[id(text)] = line
        gone.add(id(fig))
    return [joined.get(id(i), i) for i in items if id(i) not in gone]


def bullet(token):
    """A bullet is made only of bullet characters, so a flag such as "-sU" is not one. The letter "o" counts only on its own."""
    return all(c in BULLETS for c in token) and (token == "o" or "o" not in token)


def attach_markers(lines):
    """A bullet or a number the PDF drew as a line of its own joins the text on its row, but not one that ends where the text of its column ends: that is the number of an equation."""
    def marker_only(l):
        t = l.text.strip()
        return 0 < len(t) <= 3 and bullet(t) or bool(NUMBER.match(t))
    equation = lambda m: m.text.strip()[0] == "(" and any(abs(o.x1 - m.x1) <= 1 and o.x1 - o.x0 > 10 * m.size for o in lines)
    out = list(lines)
    for m in [l for l in lines if marker_only(l) and not equation(l) or RTL_NUMBER.fullmatch(l.text.strip())]:
        away = lambda o: max(o.x0 - m.x1 if marker_only(m) else 0, m.x0 - o.x1 if mostly_rtl([o]) else 0)
        mates = [o for o in out if o is not m and not marker_only(o) and abs(o.base - m.base) <= 0.35 * m.size + 1.0 and 0 < away(o) <= 4.5 * m.size and not in_separate_cells(o, m)
                 and (not NOTHING.fullmatch(m.text.strip()) or away(o) <= 0.5 * m.size or any(c.isalpha() for c in o.text))]
        if not mates:
            continue
        o = min(mates, key=away)
        a, b = (m, o) if m.x0 < o.x0 else (o, m)
        gap = dict(m.spans[-1], text=" ", raw=" ", org=[(a.x1, m.base)], bbox=(a.x1, m.y0, b.x0, m.y1))
        merged = Line(a.spans + [gap] + b.spans, (a.x0, min(m.y0, o.y0), b.x1, max(m.y1, o.y1)), o.base, max(m.size, o.size))
        merged.tags = o.tags
        merged.seq = min(m.seq, o.seq)
        out.remove(m)
        out[out.index(o)] = merged
    return out


def rtl_item(l):
    """True for a right-to-left line that opens, at its right end, with a bullet or a number."""
    token = (l.text.split() or [""])[-1]
    return mostly_rtl([l]) and (bullet(token) or bool(RTL_NUMBER.fullmatch(token)))


def hangs(line, lines):
    """False when the line below starts under the marker, not under the text, and is no marker line itself: a number that opens a running paragraph, as in "(1) The Supplier ...", is not a list item,
    and nor is a dash in the middle of a sentence. A round or square bullet always is one."""
    token = (line.text.split() or ["-"])[0]
    if bullet(token) and token not in DASHES:
        return True
    below = [m for m in lines if m is not line and -2 <= m.y0 - line.y1 <= 0.9 * line.size and m.x0 <= line.x1 and m.x1 >= line.x0 and m.text.strip()]
    if not below:
        return True
    nxt = min(below, key=lambda m: m.y0)
    first = nxt.text.split(None, 1)[0]
    return not (abs(nxt.x0 - line.x0) <= 2 and not (bullet(first) or NUMBER.match(first)))


def split_marker(line, body):
    """A leading bullet or number becomes a list marker of the line (headings never do)."""
    text = line.text
    stripped = text.lstrip()
    if not stripped or mostly_rtl([line]):
        return
    first = stripped.split(None, 1)[0]
    # a bullet can be larger than its text and stand lower, which must not make a heading of the item or raised letters of its text
    beside = [s for s in line.spans if s["text"].strip() not in ("", first)] if bullet(first) else []
    size = max((s["size"] for s in beside), default=line.size)
    if not (bullet(first) and first not in DASHES | {"\u00b7"}) and (size >= body * 1.22 or line.bold_all and size > body * 1.05):
        return
    rest = stripped[len(first):]
    if not rest.strip():
        return
    kind = None
    if first == "\u00b7" and math_font(next(s for s in line.spans if s["text"].strip())["font"], first):
        return                                                         # a product that goes on from the row above
    if len(first) <= 2 and bullet(first) and (first not in DASHES or any(c.isalpha() for c in rest)):
        kind = "bullet"
    elif NUMBER.match(first) and rest[:1].isspace() and len(rest.strip()) > 1:
        kind = "number"
    if not kind:
        return
    # take the token off the front of the spans
    spans, dropped = [], False
    marker_x0 = line.x0
    text_x0 = None
    for s in line.spans:
        if dropped:
            spans.append(s)
            continue
        t = s["text"]
        lead = len(t) - len(t.lstrip())
        if not t.strip():
            continue
        if t.lstrip().startswith(first):
            after = t[lead + len(first):]
            width = s["bbox"][2] - s["bbox"][0]
            n = max(1, len(t))
            keep = after.lstrip()
            symbol = s["font"].replace(" ", "") == "SegoeUISymbol"
            if kind == "bullet" and (symbol or size < line.size):
                line.bullet = dict(s, text=first, font="Segoe UI Symbol" if symbol else "Arial")
            elif kind == "number":
                line.number = s
            dropped = True
            if keep:
                text_x0 = s["bbox"][0] + width * (n - len(keep)) / n
                spans.append(dict(s, text=keep))
            else:
                text_x0 = None
        else:
            return
    while spans and not spans[0]["text"].strip():
        spans.pop(0)
    if not spans:
        return
    if text_x0 is None:
        t = spans[0]["text"]
        lead = len(t) - len(t.lstrip())
        text_x0 = letter_x(spans[0], lead)
        if lead and "org" in spans[0]:
            spans[0] = cut_span(spans[0], lead, len(t))
    line.marker_box = (marker_x0, line.y0, max(text_x0, marker_x0 + 1.0), line.y1)
    line.spans = spans
    if line.bullet:
        item = Line(spans, line.bbox, spans[0]["origin"][1], size)
        line.size, line.base, line.asc, line.desc = item.size, item.base, item.asc, item.desc
    line.marker = (kind, first, marker_x0, text_x0)
    line.x0 = text_x0
