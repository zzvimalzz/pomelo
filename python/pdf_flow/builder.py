# SPDX-License-Identifier: AGPL-3.0-or-later
"""Laying out a region of a page as Word content: columns, bands, paragraphs, tables and pictures."""

import io
import itertools
import math
import os
import re
import sys
from types import SimpleNamespace

from pdf_fonts import latin
from pdf_spans import hexcolor

from .bidi import kind, reading_order
from .common import NUMBER, TW, cluster, esc, inside, tw
from .lines import HEADINGS, base_rows, end_figures, is_bold, is_letter, mostly_rtl, over_gutter, para_tag, rtl_item
from .maths import mark_scripts
from .page import Para, runs_xml, tracking
from .shapes import Box, SIDES, Tbl, rule_key, table_look

QUOTES = "“”\"‘’«»"
CLOSINGS = {"yours sincerely", "yours faithfully", "sincerely", "regards", "best regards", "kind regards", "warm regards"}
CAPTION = re.compile(r"(?:Figure|Fig\.?|Table|Chart|Exhibit|Diagram)\s+[A-Z]?\d+(?:\.\d+)*[a-z]?\s*[.:–—-]\s*\S")
NUMBERED = re.compile(r"\(\d{1,3}\)")
BORDER = {None: "single", "sysDot": "dotted", "dash": "dashed"}
WRAP_SQUARE = '<wp:wrapSquare wrapText="bothSides"/>'
BREAK = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>'


def late(cursor, top):
    """How far below its place in the PDF Word sets what should start at `top`: what stands above it reached further down. The next gap takes it back."""
    return 0.0 if cursor is None else max(0.0, cursor - top)


class Builder:
    """Writes one page's body XML."""

    def __init__(self, doc, page_obj, meter, lists):
        self.doc, self.P, self.meter, self.lists = doc, page_obj, meter, lists
        self.first_top = None
        self.flow = None
        self.page_x0 = 0.0
        self.page_x1 = None
        self.slack = 0.0
        self.turn = 0
        self.on_sheet = []                # shapes that stand on the sheet and not in the text, as arguments of shape_xml
        self.placed = False               # text boxes at fixed places: a line ends where the PDF's does, unless the paragraph is justified
        self.depth = 0
        self.apart = []
        self.nested = False               # what is written now stands right in a table cell, not in a Word column or a text box
        self.pad = 0.0                    # the padding of the table cell being written, in points
        self.titled = False
        self.columns_ok = False           # running text in columns may be written as Word columns (the page is flowed, not placed or turned)
        self.cap = None                   # the height of the row, in a placed table of the shortest one, that is being written: the font's own line height may be taller than the PDF's rows
        self.emitted = set()

    def room(self, x1):
        """The slack the page's right margin leaves to a paragraph that reaches the right edge; a table is only as wide as its columns, so a cell gets none."""
        return self.slack if not self.depth and self.page_x1 is not None and abs(x1 - self.page_x1) < 0.01 else 0.0

    def keep(self, height):
        """A row stays whole on a sheet unless it is tall: Word clips a row that cannot split and is taller than what is left of the sheet."""
        return "<w:cantSplit/>" if height < 0.5 * self.P.h else ""

    def in_cell(self, items, x0, x1, cursor, nested=True, pad=0.0):
        outer, self.nested, self.pad = (self.nested, self.pad), nested, pad
        self.depth += 1
        try:
            return self.emit(items, x0, x1, cursor)
        finally:
            self.depth -= 1
            self.nested, self.pad = outer

    def v_cut(self, items, g=None):
        g = g or max(9.0, 0.85 * self.P.body)
        spans = [(it.x0, it.x1, it) for it in sorted(items, key=lambda i: (i.x0, i.x1))]
        cols = []
        for x0, x1, it in spans:
            gap_needed = -0.5 if (cols and it.kind == "box" and all(i.kind == "box" for i in cols[-1][2])) else g / 2 if it.kind == "tbl" else g
            if cols and getattr(it, "leader", None) and all(getattr(i, "leader", None) for i in cols[-1][2]):
                gap_needed = 2.0                                  # an entry ends at its figure, so the next entry that starts a little after it is the next column
            elif cols and it.kind == "line" and cols[-1][1] + 3.0 <= x0 < cols[-1][1] + g:
                left = max(cols[-1][2], key=lambda i: i.x1)
                if left.kind == "line" and over_gutter(left, it, self.P.upright):
                    gap_needed = 3.0
            if cols and x0 < cols[-1][1] + gap_needed:
                cols[-1][1] = max(cols[-1][1], x1)
                cols[-1][2].append(it)
            else:
                cols.append([x0, x1, [it]])
        if len(cols) < 2:
            return None
        # a cut needs both sides to share rows (a lone right-aligned date under the text is a paragraph, not a column)
        good = [cols[0]]
        for c in cols[1:]:
            prev = good[-1]
            ya = (min(i.y0 for i in prev[2]), max(i.y1 for i in prev[2]))
            yb = (min(i.y0 for i in c[2]), max(i.y1 for i in c[2]))
            share = min(ya[1], yb[1]) - max(ya[0], yb[0])
            if share >= 0.3 * min(ya[1] - ya[0], yb[1] - yb[0]) and share > 2:
                good.append(c)
            else:
                prev[1] = max(prev[1], c[1])
                prev[2].extend(c[2])
        if len(good) < 2 or self.scattered(good, items):
            return None
        return good

    def scattered(self, cols, items):
        """True when a column has no item on a row of any other column: pieces that stand each on a row of their own, like the marks at the right of each question of a worksheet, are paragraphs in the order of the page and not a column."""
        bands = self.h_bands(items)
        if len(bands) < 2:
            return False
        home = {id(i): k for k, c in enumerate(cols) for i in c[2]}
        alone = [all(len({home[id(i)] for i in its}) == 1 for _, _, its in bands if any(home[id(i)] == k for i in its)) for k in range(len(cols))]
        return any(alone)

    def h_bands(self, items, tight=False):
        """`tight`: what reaches only into the top or bottom quarter of a line, where its letters leave room, is of another band: the next of tightly set lines, a rule under them."""
        edge = lambda i: 0.25 * (i.y1 - i.y0) if tight and i.kind == "line" else 0.0
        spans = sorted(((i.y0 + edge(i), i.x0, i.y1 - edge(i), i) for i in items), key=lambda s: s[:2])
        bands = []
        for y0, _, y1, it in spans:
            touches = bands and it.kind == "box" and all(i.kind == "img" for i in bands[-1][2]) and bands[-1][1] - y0 < 0.03 * (y1 - y0)      # a row of boxes that only touches the connectors above it is a band of its own
            if bands and y0 < bands[-1][1] - 0.5 and not touches:
                bands[-1][1] = max(bands[-1][1], y1)
                bands[-1][2].append(it)
            else:
                bands.append([y0, y1, [it]])
        return bands

    def column_runs(self, bands, x0, x1):
        """Runs of consecutive bands that are running text in two or three columns: [(first band, last band + 1, [(left, right) of each gutter])]. A line that is alone in
        its band belongs to the column it stands in."""
        info = []
        for _, _, its in bands:
            if not all(i.kind in ("line", "img", "tbl", "box") for i in its):
                info.append("x")
                continue
            cols = self.v_cut(self.numbered(its))
            info.append("s" if not cols else [(a[1], b[0]) for a, b in zip(cols, cols[1:])] if len(cols) <= 3 else "x")
        runs, k = [], 0
        while k < len(bands):
            if info[k] == "x":
                k += 1
                continue
            j, gaps = k, None
            while j < len(bands) and info[j] != "x":
                if isinstance(info[j], list):
                    gaps = info[j] if gaps is None else self.shared(gaps, info[j])
                    if gaps is None:
                        break
                j += 1
            runs += self.settle(bands, info, k, j, x0, x1)
            k = max(j, k + 1)
        return runs

    def numbered(self, its):
        """The items of a band with an equation number counted as part of the line it stands beside, so that the gap between them is not taken for a gutter."""
        for n in [l for l in its if l.kind == "line" and NUMBERED.fullmatch(l.text.strip())]:
            beside = [o for o in its if o.kind == "line" and o is not n and o.x1 <= n.x0 and abs(o.base - n.base) <= 0.3 * n.size]
            if beside:
                o = max(beside, key=lambda o: o.x1)
                joined = SimpleNamespace(kind="line", text=o.text, base=o.base, size=o.size, x0=o.x0, x1=n.x1, y0=min(o.y0, n.y0), y1=max(o.y1, n.y1))
                its = [joined if i is o else i for i in its if i is not n]
        return its

    def shared(self, a, b):
        """The gutters two bands have in common, or None when they do not line up."""
        if len(a) != len(b):
            return None
        out = [(max(p[0], q[0]), min(p[1], q[1])) for p, q in zip(a, b)]
        return out if all(r - l >= 3.0 for l, r in out) else None

    def settle(self, bands, info, k, j, x0, x1):
        """The runs inside bands k to j. A band that does not belong (a line across a gutter, a contents line with its page number) splits the run, and what is left must
        be columns of text: several lines in each, about as wide as each other, close together and filled by their lines."""
        gaps = None
        for m in range(k, j):
            if isinstance(info[m], list):
                gaps = info[m] if gaps is None else self.shared(gaps, info[m])
                if gaps is None:
                    return []
        if gaps is None:
            return []
        mids = [(a + b) / 2 for a, b in gaps]
        while k < j and not isinstance(info[k], list) and all((i.x0 + i.x1) / 2 < mids[0] for i in bands[k][2]):
            k += 1                                                   # a short line over the first column is the end of the paragraph above, not a column
        edges = [x0] + mids + [x1]
        wide = [b - a for a, b in zip(edges, edges[1:])]
        for m in range(k, j):
            if not self.belongs(bands[m][2], gaps, mids, edges, wide):
                return self.settle(bands, info, k, m, x0, x1) + self.settle(bands, info, m + 1, j, x0, x1)
        items = [i for b in bands[k:j] for i in b[2]]
        per = [[i for i in items if sum(1 for m in mids if (i.x0 + i.x1) / 2 > m) == n] for n in range(len(wide))]
        text = [[i for i in p if i.kind == "line"] for p in per]
        if not all(len(t) >= 5 for t in text):
            return []
        gaps = [(max(i.x1 for i in per[n]), min(i.x0 for i in per[n + 1])) for n in range(len(mids))]
        ok = (all(r - l >= 3.0 for l, r in gaps) and max(wide) <= 1.7 * min(wide) and max(r - l for l, r in gaps) <= 0.35 * min(wide)
              and all(max(l.x1 for l in t) - min(l.x0 for l in t) >= 0.7 * w for t, w in zip(text, wide)))
        return [(k, j, gaps)] if ok else []

    def belongs(self, its, gaps, mids, edges, wide):
        if any(l.x0 < m < l.x1 for l in its for m in mids):
            return False
        per = [[l for l in its if l.kind == "line" and sum(1 for m in mids if (l.x0 + l.x1) / 2 > m) == n] for n in range(len(wide))]
        if sum(1 for p in per if p) < 2:
            return True
        return all(min(l.x0 for l in p) - (gaps[n - 1][1] if n else edges[0]) <= 0.3 * wide[n]
                   or all(abs((l.x0 + l.x1) / 2 - (edges[n] + edges[n + 1]) / 2) <= 0.06 * wide[n] for l in p) for n, p in enumerate(per) if p)

    def with_columns(self, bands, runs, x0, x1, cursor):
        xml, at = "", 0
        for first, last, gaps in runs:
            before = [i for b in bands[at:first] for i in b[2]]
            if before:
                part, cursor = self.laid(before, x0, x1, cursor, False)
                xml += part
            part, cursor = self.columns([i for b in bands[first:last] for i in b[2]], gaps, x0, x1, cursor, bool(xml))
            xml += part
            at = last
        rest = [i for b in bands[at:] for i in b[2]]
        if rest:
            part, cursor = self.laid(rest, x0, x1, cursor, False)
            xml += part
        return xml, cursor

    def columns(self, items, gaps, x0, x1, cursor, lead):
        """Running text in columns as a continuous section with Word columns: the text of each column in turn, a column break where a column ends. The section's own
        properties are filled in once the page's margins are known, where the marks made of the control character \x01 stand (text can never hold one)."""
        P = self.P
        mids = [(a + b) / 2 for a, b in gaps]
        n = len(mids) + 1
        space = max(1.0, min(r - l for l, r in gaps))
        total = P.w - x0 - max(0.0, P.w - x1 - self.slack)
        lo = [x0] + [m + space / 2 for m in mids]
        hi = [m - space / 2 for m in mids] + [x0 + total]
        top = min(i.y0 for i in items)
        if cursor is None and self.first_top is None:
            self.first_top = top
        start = top if cursor is None else cursor + 1
        xml = f'<w:p><w:pPr>{BREAK}\x01SECT:\x01</w:pPr></w:p>' if lead else ""
        ends, parts = [], []
        for k in range(n):
            inner, end = self.in_cell([i for i in items if sum(1 for m in mids if (i.x0 + i.x1) / 2 > m) == k], lo[k], hi[k], start, nested=False)
            if not inner.rstrip().endswith("</w:p>"):
                inner += self.spacer(1)
            parts.append(inner)
            ends.append(end)
        # Word balances the columns of a section that ends in a continuous break, so each ends in a break. It is a paragraph of its own: inside
        # the last one of a column it stretches that paragraph's last line and takes a full line at the top of the next column.
        parts = [p + f'<w:p><w:pPr>{BREAK}</w:pPr><w:r><w:br w:type="column"/></w:r></w:p>' for p in parts[:-1]] + parts[-1:]
        xml += "".join(parts)
        widths = [tw(hi[k] - lo[k]) for k in range(n)]
        widths[-1] = tw(total) - sum(widths[:-1]) - (n - 1) * tw(space)
        cols = (f'<w:cols w:num="{n}" w:space="{tw(space)}" w:equalWidth="0">'
                + "".join(f'<w:col w:w="{w}"{f' w:space="{tw(space)}"' if k < n - 1 else ""}/>' for k, w in enumerate(widths)) + "</w:cols>")
        return xml + f'<w:p><w:pPr>{BREAK}\x01SECT:{cols}\x01</w:pPr></w:p>', max(ends) + 1

    def group(self, lines, x0, x1):
        paras = []
        cur = None
        width = max(1.0, x1 - x0)
        ordered = sorted(lines, key=lambda l: (l.base, l.x0))
        for i, l in enumerate(ordered):
            if cur is not None and self.joins(cur, l, x0, width, ordered[i + 1] if i + 1 < len(ordered) else None):
                cur.lines.append(l)
            else:
                cur = Para([l])
                paras.append(cur)
        return paras

    def joins(self, cur, l, rx0, width, nxt=None):
        prev = cur.lines[-1]
        if l.marker or l.leader or prev.leader or rtl_item(l):
            return False
        a, b = para_tag(prev), para_tag(l)
        if a and b:
            return a == b and 0 < l.base - prev.base <= 3 * max(prev.size, l.size) and min(l.x1, prev.x1) > max(l.x0, prev.x0)     # a browser tags boxes set side by side as one element
        lead = lambda m: NUMBER.match((m.text.split(None, 1) or [""])[0])
        if lead(l) and any(lead(m) or m.marker and m.marker[0] == "number" for m in cur.lines):
            return False                                             # the next item of a list whose lines wrap back under the number
        if all(m.spans[0]["text"].strip().isdigit() and m.spans[0]["size"] <= 0.85 * m.size for m in (cur.lines[0], l)):
            return False
        s = max(prev.size, l.size)
        dy = l.base - prev.base
        if abs(l.size - prev.size) > 1.6 or (prev.bold_all != l.bold_all and (prev.bold_all or l.bold_all)):
            return False
        # lines set further apart than two lines still run on when a third keeps the same rhythm under the same left edge and the one above reached the right edge: double spacing, ruled paper
        spaced = dy > 2.1 * s and nxt is not None and abs(nxt.base - l.base - dy) <= 0.1 * dy and abs(nxt.x0 - l.x0) <= 3 and prev.x1 >= rx0 + 0.85 * width and width > 0
        if len(cur.lines) >= 2:
            spaced = width > 0 and dy > 2.1 * s and abs(dy - (cur.lines[-1].base - cur.lines[0].base) / (len(cur.lines) - 1)) <= 0.1 * dy and prev.x1 >= rx0 + 0.85 * width
        if not (0.7 * s <= dy <= 2.1 * s or spaced) or (prev.bold_all and l.bold_all and dy > 1.5 * s):
            return False
        if len(cur.lines) >= 2:
            pitch = (cur.lines[-1].base - cur.lines[0].base) / (len(cur.lines) - 1)
            if abs(dy - pitch) > 0.3 * pitch:
                return False
        if mostly_rtl([prev, l]) and (abs(l.x1 - prev.x1) <= 2 + 0.3 * s or rtl_item(prev) and 0 < prev.x1 - l.x1 <= 4.5 * s):
            return True                                              # a right-to-left paragraph is flush at its right edge, or at the text after its bullet, and its last line is short
        cx_prev, cx = (prev.x0 + prev.x1) / 2, (l.x0 + l.x1) / 2
        wide, narrow = max(prev.x1 - prev.x0, l.x1 - l.x0), min(prev.x1 - prev.x0, l.x1 - l.x0)
        if abs(cx - cx_prev) <= 2.5 and abs(l.x0 - prev.x0) > 3 and not (wide >= 0.92 * width and narrow <= 0.8 * width):
            return True                                              # centred lines, not a centred formula over a line that fills the width
        ref = cur.lines[1].x0 if len(cur.lines) >= 2 else prev.x0
        if len(cur.lines) == 1:
            if prev.marker:
                return abs(l.x0 - prev.x0) <= 2 + 0.35 * s
            return abs(l.x0 - prev.x0) <= 4.2 * s
        return abs(l.x0 - ref) <= 2 + 0.3 * s

    def metrics(self, p):
        """(line pitch, where the first line box starts, where the last ends) for a paragraph."""
        lines = p.lines
        first = lines[0]
        size = max(l.size for l in lines)
        nat = (first.asc - first.desc) * first.size
        if len(lines) >= 2:
            ds = sorted(b.base - a.base for a, b in zip(lines, lines[1:]))
            pitch = ds[len(ds) // 2]
        else:
            pitch = max(nat, size)
            if self.cap:
                pitch = max(size, min(pitch, self.cap))
        T = first.base - pitch + (-first.desc * first.size)
        tall = [l for l in lines if any(s.get("pic") for s in l.spans)]
        if len(lines) == 1 and tall:
            return first.y1 - first.y0, first.y0, first.y1                  # Word sets the line as tall as the equation's picture, lowered part included
        return pitch, T, T + len(lines) * pitch + sum(max(0.0, l.y1 - l.y0 - pitch) for l in tall)

    def para_xml(self, p, x0, x1, cursor, before_extra=0.0, border_top=None, border_bottom=None, right_to=None):
        """-> (xml, T, B): the paragraph's XML, where its first line box starts and where its last ends."""
        lines = p.lines
        self.emitted.update(id(p) for l in lines for p in (l, *l.parts))
        n = len(lines)
        first = lines[0]
        size = max(l.size for l in lines)
        pitch, T, B = self.metrics(p)
        rule, line = self.line_rule(lines, pitch, size)
        # alignment
        w = max(1.0, x1 - x0)
        L = x0
        xs0 = [l.x0 for l in lines]
        xs1 = [l.x1 for l in lines]
        cxs = [(l.x0 + l.x1) / 2 for l in lines]
        jc = "left"
        spare = self.pad or self.room(x1)             # what a line that fills the width may take beyond it, for Word wraps it on any rounding
        tol = 2.2
        marker = first.marker
        ref = lines[1].x0 if n >= 2 else lines[0].x0
        right_edge = max(xs1)
        spread = max(xs0) - min(xs0)
        at_edge = self.depth and not marker and x1 - right_edge <= 2.5 and min(xs0) - L > x1 - right_edge + 1      # held at the left, a line that ends at its cell's edge wraps on any rounding in Word
        if n >= 2:
            left_flush = all(abs(x - ref) <= tol for x in xs0[1:])
            right_all = all(abs(x - right_edge) <= tol for x in xs1)
            # a column of single words, or of one line again and again, is as wide in every row and not justified text
            spaced = any(" " in l.text.strip() for l in lines) and len({l.text.strip() for l in lines}) > 1
            if all(abs(c - cxs[0]) <= tol for c in cxs) and spread > tol and max(cxs) - min(cxs) <= max(xs1) - min(xs1):
                jc = "center"
            elif right_all and at_edge and not spaced:
                jc = "right"
            elif right_all and spread > tol and not (left_flush and (n >= 3 or any(l.justified for l in lines))):
                jc = "right"
            elif spaced and left_flush and all(abs(x - right_edge) <= tol for x in xs1[:-1]) and abs(lines[0].x0 - ref) <= 4.5 * lines[0].size                     and xs1[0] >= x1 - 0.12 * w and (right_edge - ref) > 0.4 * w and n >= 3:
                jc = "both"
            elif spaced and left_flush and any(l.justified for l in lines[:-1]) and all(abs(x - right_edge) <= tol for x in xs1[:-1]):
                jc = "both"
        else:
            if abs(cxs[0] - (L + w / 2)) <= max(2.5, 0.012 * w) and (lines[0].left - L) > 0.08 * w and (x1 - lines[0].x1) > 0.08 * w:
                jc = "center"
            elif at_edge or x1 - lines[0].x1 <= max(2.5, 0.012 * w) and (lines[0].left - L) > 0.12 * w:
                jc = "right"
        rtl = not marker and mostly_rtl(lines)
        if rtl and jc == "left" and (n >= 2 or x1 - right_edge < ref - L):
            jc = "right"                      # held at its farther end, the indent leaves the line no room to spare and Word breaks it inside a word
        elif rtl and n == 1 and jc == "left" and ref - L < first.size < x1 - right_edge and any(kind(c) == "L" for c in first.text):
            rtl = False                       # a word beside its translation, at the left of a page that is read from the left
        if (first.leader or any(s.get("pic") for s in first.spans) and any(s["text"] == "\t" for s in first.spans)) and n == 1:
            jc = "left"
        # which line ends are the text wrapping (it may reflow) and which are the author's own line breaks
        word = lambda l: (l.text.split() or [""])[0]
        breaks = []
        for a_, b_ in zip(lines, lines[1:]):
            width_next = (b_.x1 - b_.x0) * len(word(b_)) / max(1, len(b_.text.strip()))
            room = right_edge - a_.x1
            natural = (jc == "both" or a_.wrapped or ((right_edge - ref) >= 0.8 * w and room < width_next + 0.25 * b_.size)) and not b_.text.startswith("  ")      # wrapped text never starts with blanks: an indented line of code is the author's own
            breaks.append(not natural)
            if natural:
                spare = min(spare, max(0.0, right_edge + 0.5 * (width_next - room) - x1))        # not so much that the next word fits on the line too
        if self.placed and jc != "both":
            breaks = [True] * len(breaks)
        reflow = n >= 2 and not all(breaks)
        ind_left = ind_right = 0.0
        first_line = (marker[3] if marker else lines[0].x0) - ref if n >= 2 and jc != "center" else 0.0
        if jc == "right":
            ind_left = 0.0
            ind_right = x1 - right_edge
        elif jc == "center":
            slack = 0.04 * (right_edge - min(xs0)) + 3.0                 # a wider substitute font must not wrap the line
            ind_left = min(xs0) - L - slack
            ind_right = x1 - right_edge - slack
        else:
            ind_left = ((marker[3] if marker else ref) if n == 1 else ref) - L
            if reflow or jc == "both":
                ind_right = max(-spare, x1 - right_edge - (2.5 + 0.01 * (right_edge - ref))) if jc != "both" else max(0.0, x1 - right_edge)
            elif right_edge > x1 - 1.5:
                ind_right = -self.pad
        if right_to is not None and n == 1:
            ind_right = max(0.0, x1 - right_to)
        if jc != "center" or self.depth or self.placed:       # a centred paragraph in the flow may reach past the margins by its slack on both sides, which keeps its centre
            ind_left = max(0.0, ind_left)
            ind_right = max(-spare, ind_right)
        if jc == "right" and min(xs0) < x0 + 1.5:
            ind_left = -self.pad
        jc_word = jc
        if rtl:
            jc_word = {"left": "right", "right": "left"}.get(jc, jc)          # in a right-to-left paragraph Word's left is the start of the line, which is the right
            hang = right_edge - xs1[1] if n >= 2 and jc == "right" else 0.0   # the first line of a list item reaches further right, by its bullet
            ind_left, ind_right, first_line = ind_right + hang, ind_left, -hang
        if ind_right > 0 or jc != "left" or reflow:
            ind_right += self.room(x1)
        gap = x1 - right_edge if self.depth else None                 # a line that fills its cell wraps on any rounding in Word, and a cell clips what overhangs it, so it is set 1 twip a character narrower
        # first line / hanging indent, or a list
        num_pr = ""
        if marker:
            num_id = self.lists.item(self.doc, marker, lines[0], self.placed)         # each text box is a story of its own, whose numbering does not continue from the box before
            hang = max(0.0, marker[3] - marker[2])
            ind_attr = f'<w:ind w:left="{tw(ind_left)}" w:hanging="{tw(hang)}"' + (f' w:right="{tw(ind_right)}"' if ind_right else "") + "/>"
            num_pr = f'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr>'
        else:
            if first_line >= 0.5 and n >= 2:
                ind_attr = f'<w:ind w:left="{tw(ind_left)}" w:firstLine="{tw(first_line)}"'
            elif first_line <= -0.5 and n >= 2:
                ind_attr = f'<w:ind w:left="{tw(ind_left)}" w:hanging="{tw(-first_line)}"'
            else:
                ind_attr = f'<w:ind w:left="{tw(ind_left)}"'
            ind_attr += (f' w:right="{tw(ind_right)}"' if ind_right else "") + "/>"
        if os.environ.get("POMELO_DEBUG"):
            sys.stderr.write("para %s n=%d jc=%s breaks=%s ind=%s | %s\n" % (self.P.pno + 1, n, jc, breaks, ind_attr, " / ".join(l.text for l in lines)[:90]))
        # space before: the gap between where the previous block ended and where this one starts
        if cursor is None:
            before = 0.0
            if self.first_top is None:
                self.first_top = T
        else:
            before = max(0.0, T - cursor)
        bt = bb = ""
        if border_top:
            bw, col, sp = border_top
            before = max(0.0, before - bw - sp)
            bt = f'<w:top w:val="single" w:sz="{max(2, int(round(bw * 8)))}" w:space="{int(max(0, min(31, round(sp))))}" w:color="{col}"/>'
            B += 0
        if border_bottom:
            bw, col, sp = border_bottom
            bb = f'<w:bottom w:val="single" w:sz="{max(2, int(round(bw * 8)))}" w:space="{int(max(0, min(31, round(sp))))}" w:color="{col}"/>'
            B += bw + sp
        borders = f"<w:pBdr>{bt}{bb}</w:pBdr>" if (bt or bb) else ""
        # tabs for rows of cells joined into one paragraph
        stops = [f'<w:tab w:val="left" w:pos="{tw(s["bbox"][2] - x0)}"/>' for l in lines for s in l.spans if s["text"] == "\t"]
        if first.leader:
            stops[-1:] = [f'<w:tab w:val="right" w:leader="{first.leader[0]}" w:pos="{tw(min(first.leader[1], x1) - x0)}"/>']
        tabs = f'<w:tabs>{"".join(stops)}</w:tabs>' if stops else ""
        above = ""
        if p.cap:                                # Word stands a drop capital at the top of the space before its paragraph, so that space goes ahead of the capital
            above, before = self.spacer(before), 0.0
        spacing = f'<w:spacing w:before="{tw(before)}" w:after="0" w:line="{line}" w:lineRule="{rule}"/>'
        style = heading = ""
        text = " ".join(l.text for l in lines).strip()
        tag = para_tag(first)
        if tag and tag[1] in HEADINGS and text and not marker:
            lvl = HEADINGS[tag[1]]
            style, heading = ("Title", '<w:outlineLvl w:val="0"/>') if lvl == 0 else (f"Heading{lvl}", "")
        elif marker:
            style = "ListParagraph"
        elif tag and self.meter.headed:
            style = "Caption" if tag[1] == "Caption" else ""
        elif text and size >= self.P.body * 1.25 and n <= 3 and len(text) <= 140:
            lvl = 0 if size >= self.P.body * 1.7 else 1 if size >= self.P.body * 1.4 else 2
            style = f"Heading{lvl + 1}"
            if lvl == 0 and not self.titled and self.P.pno == 0 and size >= 2 * self.P.body and size >= max(l.size for l in self.P.upright):
                style, heading, self.titled = "Title", '<w:outlineLvl w:val="0"/>', True
            elif self.said(lines, text):
                style = ""
        elif n <= 2 and len(text) <= 140 and CAPTION.match(text):
            style = "Caption"
        elif n == 1 and not self.placed and self.labels(lines[0], text):
            style = "Heading3"
        if style.startswith("Heading") and not tag and not self.heading_ok(first, text):
            style = ""
        hyphens = '<w:suppressAutoHyphens w:val="0"/>' if jc == "both" and self.meter.hyphenating else ""
        ppr = f'<w:pPr>{f'<w:pStyle w:val="{style}"/>' if style else ""}{num_pr}{borders}{tabs}{hyphens}{"<w:bidi/>" if rtl else ""}{spacing}{ind_attr}<w:jc w:val="{jc_word}"/>{heading}</w:pPr>'
        # runs
        justified = jc == "both"
        body = ""
        for i, l in enumerate(lines):
            spans = [dict(s) for s in reading_order(l.spans, rtl)]
            last_line = i == n - 1
            if not last_line and not breaks[i] and spans:
                last = spans[-1]
                t = last["text"]
                nxt = lines[i + 1].text.lstrip()
                if t.rstrip().endswith("-") and len(t.rstrip()) > 2 and t.rstrip()[-2].isalpha() and nxt[:1].islower():
                    last["text"] = t.rstrip() if self.meter.hyphens.kept(t, nxt) or right_edge - l.x1 > 0.35 * l.size else t.rstrip()[:-1]
                elif last.get("rtl", False) != rtl:
                    spans.append(dict(last, text=" ", rtl=rtl))       # in a run of the other direction the blank would stand on the wrong side of it
                elif not t.endswith(" "):
                    last["text"] = t + " "
            cut_off = justified and last_line and n >= 2 and l.x1 >= right_edge - 1           # Word squeezes the blanks of every justified line but the last
            body += runs_xml(self.P, mark_scripts(spans, l), justified, self.doc.part, self.meter, 0.0 if cut_off else gap)
            if not last_line and breaks[i]:
                body += "<w:r><w:br/></w:r>"
        drawings = "".join(self.float_xml(g, T - before) for l in lines for g in l.floats)
        return f"{above}{self.drop_cap(p, pitch) if p.cap else ''}<w:p>{ppr}{drawings}{body}</w:p>", T, B

    def capped(self, items):
        """A large single letter standing at the left of the first two to four lines of a paragraph is that paragraph's drop capital: it leaves the lines, and the lines it
        stands beside start at the paragraph's left edge, where Word wraps them round it."""
        lines = [i for i in items if i.kind == "line"]
        for d in lines:
            if not is_letter(d) or d.size < 2 * self.P.body:
                continue
            beside = sorted((l for l in lines if l is not d and not l.marker and l.size < d.size / 2 and (d.x0 + d.x1) / 2 <= l.x0 <= d.x1 + 0.4 * d.size   # a narrow capital's box reaches well past its ink
                             and d.y0 - 2 <= (l.y0 + l.y1) / 2 <= d.y1 + 2), key=lambda l: l.base)
            if 2 <= len(beside) <= 4:
                flush = min(l.x0 for l in beside)
                for l in beside:
                    l.x0 += d.x0 - flush       # a line that opens the next paragraph keeps its indent
                beside[0].cap = d
                d.rows = len(beside)
                items = [i for i in items if i is not d]
        return items

    def drop_cap(self, p, pitch):
        d = p.cap
        self.emitted.add(id(d))
        lines = d.rows
        fit = ((lines - 1) * pitch + 0.7 * p.lines[0].size) / 0.66             # the size whose capital is as tall as those lines
        spans = []
        for s in d.spans:
            shrink = self.meter.shrink(s)
            size = fit / shrink if s["size"] * shrink > 1.25 * fit else s["size"]    # a display font can draw a small capital on a large body
            spans.append(dict(s, size=size))
        first = p.lines[0]
        foot = (d.base if spans[0]["size"] == d.spans[0]["size"] else first.base + (lines - 1) * pitch) - first.base + pitch - 0.22 * first.size
        low = max(0, round(2 * (foot - 0.8 * lines * pitch)))          # Word stands the text of an exact line at four fifths of its height
        return (f'<w:p><w:pPr><w:framePr w:dropCap="drop" w:lines="{lines}" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>'
                f'<w:spacing w:before="0" w:after="0" w:line="{tw(lines * pitch)}" w:lineRule="exact"/><w:textAlignment w:val="baseline"/></w:pPr>'
                f'{runs_xml(self.P, spans, False, self.doc.part, self.meter).replace("<w:sz ", f"""<w:position w:val="-{low}"/><w:sz """)}</w:p>')

    def wrapped(self, items, x0, x1):
        """A picture or a box at the left or right edge of the column, with its caption under it, that the lines of a paragraph run beside and that the same paragraph carries on
        past above or below it, is a drawing that Word wraps the paragraph round. The lines beside it are written at the full width of the column and Word breaks them where
        the drawing and its own font need; the drawing is anchored in the paragraph with square wrapping, and the text keeps the distance from it that the PDF has."""
        if self.depth or self.placed or self.turn:
            return items
        lines = [i for i in items if i.kind == "line" and not (i.marker or i.leader or i.rot)]
        groups = []
        for f in sorted((i for i in items if (i.kind == "img" and not i.floating) or i.kind == "box"), key=lambda i: i.x0):
            caps, y = [], f.y1
            for l in sorted((l for l in lines if f.x0 - 3 <= l.x0 and l.x1 <= f.x1 + 3 and l.y0 >= f.y1 - 1), key=lambda l: l.y0):
                if l.y0 - y > 0.6 * l.size or not (caps or l.size < 0.95 * self.P.body or CAPTION.match(l.text)):
                    break
                caps.append(l)
                y = l.y1
            g = SimpleNamespace(x0=f.x0, y0=f.y0, x1=f.x1, y1=max([f.y1] + [c.y1 for c in caps]), members=[f], caps=caps)
            prev = groups[-1] if groups else None
            if prev and 0 <= g.x0 - prev.x1 <= 2 * self.P.body and min(g.y1, prev.y1) - max(g.y0, prev.y0) >= 0.5 * min(g.y1 - g.y0, prev.y1 - prev.y0):
                prev.x1, prev.y0, prev.y1 = g.x1, min(prev.y0, g.y0), max(prev.y1, g.y1)
                prev.members, prev.caps = prev.members + g.members, prev.caps + g.caps
            else:
                groups.append(g)
        taken = {id(c) for g in groups for c in g.caps}
        found = []
        for g in groups:
            g.left = g.x0 <= x0 + 4
            if not (g.left or g.x1 >= x1 - 4) or g.x1 - g.x0 > 0.6 * (x1 - x0) or g.y1 - g.y0 < 2 * self.P.body:
                continue
            fits = lambda l: l.x0 >= g.x1 - 0.5 if g.left else l.x1 <= g.x0 + 0.5
            side = sorted((l for l in lines if id(l) not in taken and min(l.y1, g.y1) - max(l.y0, g.y0) >= 0.2 * (l.y1 - l.y0) and fits(l)), key=lambda l: l.y0)
            if len(side) < 2 or any(b.base - a.base <= 0.3 * a.size for a, b in zip(side, side[1:])):
                continue
            starts = sorted(l.x0 for l in side)
            if sum(abs(x - starts[len(starts) // 2]) <= 3 for x in starts) < 0.7 * len(side):
                continue
            edge = min(l.x0 for l in side) if g.left else max(l.x1 for l in side)
            for l in sorted((l for l in lines if id(l) not in taken and l not in side and l.y0 > side[-1].y0 and fits(l)), key=lambda l: l.y0):
                if -2 <= l.y0 - side[-1].y1 <= 0.6 * l.size and (abs(l.x0 - edge) <= 2.5 if g.left else l.x1 >= edge - 0.1 * (x1 - x0)):
                    side.append(l)
            size, top, bottom = side[0].size, side[0].y0, side[-1].y1
            reaches = (lambda l: l.x1 > edge) if g.left else (lambda l: l.x0 < edge)
            carries_on = any(id(l) not in taken and l not in side and abs(l.size - size) <= 1.6 and not fits(l) and reaches(l) and (-2 <= l.y0 - bottom <= 1.2 * size or -2 <= top - l.y1 <= 1.2 * size) for l in lines)
            g.gap = max(0.0, edge - g.x1 if g.left else g.x0 - edge)
            g.below = max(0.0, bottom - g.y1)
            found.append((g, side, carries_on))
        beside = {id(l) for _, side, on in found if on for l in side}
        found = [(g, side) for g, side, on in found if on or (len(side) >= 5 and g.members[0].kind == "box" and sum(len(l.text.split()) for l in side) >= 6 * len(side)) or 2 * sum(id(l) in beside for l in side) >= len(side)]
        gone = {id(m) for g, _ in found for m in g.members + g.caps}
        # Word moves a table that starts beside such a drawing down until it is clear of it, so there the drawing gets its place on the sheet
        self.apart += [g for g, _ in found if any(t.kind == "tbl" and g.y0 < t.y0 < g.y1 for t in items)]
        found = [(g, side) for g, side in found if g not in self.apart]
        beside = {id(l) for _, side in found for l in side}
        for g, side in found:
            rest = [l for l in lines if id(l) not in taken and id(l) not in beside and abs(l.size - side[0].size) <= 1.6]
            reach = min([m.x0 for m in rest if m.x0 < g.x1] or [x0]) if g.left else max([m.x1 for m in rest if m.x1 > g.x0] or [x1])
            for l in side:
                if g.left:
                    l.x0 = reach
                else:
                    l.x1 = reach
                l.wrapped = True
            side[0].floats += (g,)
        return [i for i in items if id(i) not in gone]

    def float_xml(self, g, T=None):
        """The drawing of a wrapped group: a picture alone, else a text box that holds the pictures, boxes and captions as they stand. x counts from the column and y from the top of the paragraph, where Word starts counting above the space before it."""
        x, y = g.x0 - self.page_x0, g.y0 - (T or 0.0)
        wrap = (x, y, (0.0, g.gap) if g.left else (g.gap, 0.0), g.below)
        if T is None:
            x, y, wrap = g.x0, g.y0, None
        if len(g.members) == 1 and g.members[0].kind == "img" and not g.caps:
            return self.picture_xml(g.members[0], floating=not wrap, wrap=wrap)
        inner, _ = self.in_cell(g.members + g.caps, g.x0, g.x1, g.y0, nested=False)
        if not inner.rstrip().endswith("</w:p>"):
            inner += self.spacer(1)
        return self.text_box_xml(inner, x, y, g.x1 - g.x0, g.y1 - g.y0, wraps=True, wrap=wrap)

    def line_rule(self, lines, pitch, size):
        """(rule, line) for a paragraph. Lines are "at least" the PDF's pitch where the font's own height in Word is no taller, so they grow with the text when it is edited
        and Word still sets them at the PDF's pitch; they are exact where the PDF sets them tighter than the font (a title, a drop cap), where sizes are mixed, where the font
        is not known and where the text is not Latin, which Word sets in a fallback font of its own height. Those exact lines, if their text is Latin, are a multiple of Word's
        own line height instead when the paragraph is not placed (a text box, a row of a placed table), so they follow a change of font size; a multiple of a fallback
        font's height, which is not known, would move every line below."""
        bullet = lines[0].bullet
        if bullet and (self.meter.height(bullet) or 1.2) * bullet["size"] > pitch:         # it would make the first line taller than the PDF's
            return "exact", tw(pitch)
        if pitch >= 1.32 * size or any(s.get("pic") for l in lines for s in l.spans):
            return "atLeast", tw(pitch)
        spans = [s for l in lines for s in l.spans if s["text"].strip()]
        heights = [self.meter.height(s) for s in spans]
        sizes = [s["size"] for s in spans]
        known = bool(spans) and None not in heights
        plain = all(latin(s["text"]) for s in spans)
        if known and plain and max(sizes) <= 1.08 * min(sizes) and pitch >= 1.003 * max(h * z for h, z in zip(heights, sizes)):
            return "atLeast", tw(pitch)
        if plain and not self.placed:
            natural = max(h * z for h, z in zip(heights, sizes)) if known else 1.2 * size
            return "auto", round(240 * pitch / natural)
        return "exact", tw(pitch)

    def said(self, lines, text):
        """Large text that is spoken or signed, not a title: a pull quote, a sentence, or a name under the closing of a letter."""
        words = text.split()
        if len(lines) > 2 or len(words) > 12 or text[0] in QUOTES or text[-1] in QUOTES or (text.endswith(".") and len(words) > 6):
            return True
        first = lines[0]
        return len(words) <= 3 and any(m.text.strip(" ,.").lower() in CLOSINGS and 0 <= first.y0 - m.y1 <= 2.5 * first.size and m.x0 < first.x1 and m.x1 > first.x0 - first.size
                                       for m in self.P.upright if m is not first)

    def heading_ok(self, l, text):
        """Headings are few: not in a table, not without a letter, and not in a look (font, size, weight, colour) that the page uses more than eight times or three times on one row, as a grid of cards, a list of products or the days of a calendar do."""
        if not re.search(r"[^\W\d_]", text) or any(inside(l.bbox, t.bbox, 0.5) for t in self.P.tbls):
            return False
        look = lambda m: (m.spans[0]["font"], round(m.size, 1), m.bold_all, m.spans[0]["color"])
        same = [m for m in self.P.upright if look(m) == look(l)]
        return len(same) <= 8 and sum(abs(m.base - l.base) <= 0.3 * l.size for m in same) < 3

    def labels(self, l, text):
        """A short bold line of body size standing alone above text that is not bold, and not a cell of a table: a heading Word should list."""
        if any(inside(l.bbox, t.bbox, 0.5) for t in self.P.tbls) or not (l.bold_all and self.P.body * 0.95 <= l.size < self.P.body * 1.25 and len(text) <= 60 and re.search(r"[^\W\d_]", text) and text[-1] not in ":.,;"):
            return False
        below = [m for m in self.P.upright if m is not l and 0 <= m.y0 - l.y1 <= 2.0 * l.size and m.x0 < l.x1 and m.x1 > l.x0]
        return bool(below) and not any(m.bold_all for m in below)

    def frames(self, lines, extra=0.0):
        """Text that sits on a picture: positioned paragraphs (frames), each one still real text that reflows inside its frame."""
        xml = ""
        paras = self.group(lines, min(l.x0 for l in lines), max(l.x1 for l in lines))
        for p in self.written_order(paras) or paras:
            pitch, T, B = self.metrics(p)
            fx0, fx1 = p.x0 - (p.lines[0].x0 - (p.lines[0].marker[2] if p.lines[0].marker else p.lines[0].x0)), p.x1 + 3.0 + extra + self.spacing_written(p.lines)
            part, T, B = self.para_xml(p, fx0, fx1, T)
            # Word sizes the frame of a single line to its text, which no substitute font or letter spacing can overflow, but only inside the text column: outside it the frame wraps at the margin
            outside = self.page_x1 is not None and (fx0 < self.page_x0 - 0.5 or fx1 > self.page_x1 + 0.5)
            single = len(p.lines) == 1
            width = "" if single and not outside else f' w:w="{tw((fx1 - fx0) * (1.1 if single else 1.0))}"'
            frame = (f'<w:framePr{width} w:h="{tw(B - T)}" w:hRule="atLeast" w:hSpace="0" w:vSpace="0" w:wrap="none" '
                     f'w:vAnchor="page" w:hAnchor="page" w:x="{tw(fx0)}" w:y="{tw(T)}"/>')
            xml += re.sub(r"<w:pPr>(<w:pStyle [^>]*/>)?", lambda m: m.group(0) + frame, part, 1)
        return xml

    def spacing_written(self, lines):
        """The letter spacing, in points, that the longest line adds to its text: a frame or a box that is only as wide as the PDF's line wraps once Word adds it."""
        return max(sum(max(0, tracking(s.get("whole") or s, False, self.meter)) * len(s["text"]) for s in l.spans) for l in lines) / TW

    def hidden(self, lines):
        """Text the PDF does not show, as paragraphs of hidden text whose marks are hidden too, so they take no room until Word is asked to show hidden text.
        The last mark is not hidden: LibreOffice joins a paragraph with a hidden mark to the next one, and then hides the drawings anchored there as well."""
        lines = sorted(lines, key=lambda l: l.seq)
        return "".join(f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>{"" if l is lines[-1] else "<w:rPr><w:vanish/></w:rPr>"}</w:pPr>'
                       f'{runs_xml(self.P, reading_order(l.spans, mostly_rtl([l])), False, self.doc.part, self.meter)}</w:p>' for l in lines)

    def text_boxes(self, lines, tables=()):
        """The text of a design page: every paragraph a text box anchored to the sheet at its PDF position, still real text. -> (the tables, each after the text boxes that
        come before it in reading order, which sit in a paragraph of their own; the text boxes after the last table). Word prints a table's text first whatever the order,
        but the file's own order is what the cursor, a screen reader and select all follow."""
        paras = []
        for l in sorted(lines, key=lambda l: (l.base, l.x0)):
            above = [p for p in paras if self.joins(p, l, 0.0, 0.0)]
            if above:
                max(above, key=lambda p: p.lines[-1].base).lines.append(l)
            else:
                paras.append(Para([l]))
        written = self.written_order(paras + list(tables))
        if written:
            order, mixed = [i for i in written if i.kind == "para"], written
        else:
            order, mixed = self.reading_order(paras), self.reading_order(paras + list(tables))
        if os.environ.get("POMELO_DEBUG"):
            sys.stderr.write("page %d: text boxes in %s order\n" % (self.P.pno + 1, "the PDF's" if written else "reading"))
        for t in [i for i in mixed if i.kind == "tbl"]:                       # the text boxes keep the order they have without the tables
            after = next((i for i in mixed[mixed.index(t):] if i.kind == "para"), None)
            order.insert(order.index(after) if after else len(order), t)
        xml = runs = ""
        for p in order:
            if p.kind == "tbl":
                xml += (f'<w:p><w:pPr>{BREAK}</w:pPr>{runs}</w:p>' if runs else "") + self.table(p, p.x0, p.x1, None, placed=True)[0]
                runs = ""
                continue
            first = p.lines[0]
            fx0 = p.x0 - (first.x0 - (first.marker[2] if first.marker else first.x0))
            fx1 = p.x1 + 3.0 + self.spacing_written(p.lines)
            part, T, B = self.para_xml(p, fx0, fx1, self.metrics(p)[1])
            if '<w:jc w:val="right"/>' in part and "<w:bidi/>" not in part:       # its right edge stays, and a font that is a little wider has room
                fx0 -= 0.1 * (fx1 - fx0)
            elif '<w:jc w:val="center"/>' in part:
                fx0, fx1 = fx0 - 0.05 * (fx1 - fx0), fx1 + 0.05 * (fx1 - fx0)
            runs += self.text_box_xml(part, fx0, T, fx1 - fx0, B - T, wraps='<w:jc w:val="left"/>' not in part)
        return xml, runs

    def written_order(self, items):
        """The items in the order the PDF wrote them, when that reads like a page (at least 80 % of the steps go down, along the row or on to the right), else None. Word prints
        text boxes in the order of the file, and the author's order is also the one Tab follows."""
        ordered = sorted(items, key=lambda i: i.seq)
        steps = list(zip(ordered, ordered[1:]))
        if steps and sum(b.y0 >= a.y0 - 2.5 or b.x0 >= a.x1 - 2 for a, b in steps) >= 0.8 * len(steps):
            return ordered
        return None

    def reading_order(self, items):
        """Columns of text one after the other, but the cells of a table row by row: the order Word reads text boxes in."""
        def rows(its):
            out = []
            for i in sorted(its, key=lambda i: i.y0):
                if out and i.y0 - out[-1][0].y0 <= 2.5:
                    out[-1].append(i)
                else:
                    out.append([i])
            return [i for r in out for i in sorted(r, key=lambda i: i.x0)]

        cols = self.v_cut(items)
        if cols:
            level = sum(any(abs(i.y0 - j.y0) <= 2.5 for d in cols if d is not c for j in d[2]) for c in cols for i in c[2])
            if level >= 0.6 * len(items):
                return rows(items)
            return [i for c in cols for i in self.reading_order(c[2])]
        bands = self.h_bands(items)
        if len(bands) > 1:
            return [i for b in bands for i in self.reading_order(b[2])]
        return rows(items)

    def turned_text_box(self, l):
        """A line at any angle: a text box as long as the line and as thick as a line of its font, turned about its middle. Word turns clockwise by the angle
        and the PDF's y axis points down, so the angle of the text's direction is the angle to give."""
        dx, dy = l.dir
        thick, long = l.thick, l.along(l.bbox)
        rtl = mostly_rtl([l])
        spans = reading_order([dict(s, bbox=(0.0, 0.0, l.along(s["bbox"]), thick)) for s in l.spans], rtl)
        content = (f'<w:p><w:pPr>{"<w:bidi/>" if rtl else ""}<w:spacing w:before="0" w:after="0" w:line="{tw(thick)}" w:lineRule="exact"/><w:jc w:val="left"/></w:pPr>'
                   f'{runs_xml(self.P, spans, False, self.doc.part, self.meter)}</w:p>')
        # the text's first letter is where the PDF's is, and a box two points taller than the text turns about a point one point off the middle of the text
        cx, cy = (l.x0 + l.x1) / 2 + 1.5 * dx - dy, (l.y0 + l.y1) / 2 + dx + 1.5 * dy
        angle = math.degrees(math.atan2(dy, dx)) % 360
        if self.turn:
            cx, cy, angle = *self.turned_centre(cx, cy), (angle + self.turn) % 360
        return self.text_box_xml(content, cx - (long + 3.0) / 2, cy - (thick + 2.0) / 2, long + 3.0, thick, wraps=long > self.P.w, turn=angle)      # Word breaks a line that may not wrap where it is as long as the sheet is wide

    def text_box_xml(self, content, x, y, w, h, wraps, turn=0, wrap=None):
        """A text box without fill or line and with no inset, anchored to the sheet. A left-aligned paragraph is not allowed to wrap, so a substitute font that is a little wider cannot break a line; Word places centred and right-aligned text inside a box that does not wrap as if the box were empty, so those keep a box as wide as the text."""
        pid = self.next_id()
        h, upright = h + 2.0, {90: ' vert="vert"', 270: ' vert="vert270"'}.get(round(turn, 1), "")
        if upright:                                       # Word makes a box that hangs from a table cell no wider than the cell, before it turns it
            x, y, w, h, turn = x + (w - h) / 2, y + (h - w) / 2, h, w, 0
        cx, cy = int(w * 12700), int(h * 12700)
        return (f'<w:r><w:drawing>{self.anchor(pid, x, y, wrap)}'
                f'<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{WRAP_SQUARE if wrap else "<wp:wrapNone/>"}'
                f'<wp:docPr id="{pid}" name="Text {pid}"/><wp:cNvGraphicFramePr/>'
                f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
                f'<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>'
                f'<wps:spPr><a:xfrm{f' rot="{round(turn * 60000)}"' if turn else ''}><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>'
                f'<wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx>'
                f'<wps:bodyPr{upright} wrap="{"square" if wraps else "none"}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:{"spAutoFit" if wrap else "noAutofit"}/></wps:bodyPr></wps:wsp>'
                f'</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>')

    def anchor(self, pid, x, y, wrap):
        """The start of a drawing anchored to the sheet at x, y; with `wrap` (x from the column, y from the paragraph, the distance text keeps at the left and right, and
        below) it moves with its paragraph and text wraps round it."""
        if not wrap:
            left, top = self.flow or (0, 0)
            return (f'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
                    f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="{"column" if self.flow else "page"}"><wp:posOffset>{int((x - left) * 12700)}</wp:posOffset></wp:positionH>'
                    f'<wp:positionV relativeFrom="{"paragraph" if self.flow else "page"}"><wp:posOffset>{int((y - top) * 12700)}</wp:posOffset></wp:positionV>')
        x, y, (left, right), below = wrap
        return (f'<wp:anchor distT="0" distB="{int(below * 12700)}" distL="{int(left * 12700)}" distR="{int(right * 12700)}" simplePos="0" relativeHeight="{pid}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>{int(x * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="paragraph"><wp:posOffset>{int(y * 12700)}</wp:posOffset></wp:positionV>')

    def shape_xml(self, x, y, w, h, prst, fill=None, line=None, adj=None, flow=None, text=""):
        """A shape behind the text, or in front when it holds `text` of its own: a rule (`line`, as wide or as tall as it is long) or a rounded box (`roundRect`, `adj` the corner radius as a share of the
        shorter side in 1/100000). It is anchored to the sheet, or with `flow` to the paragraph that holds it (`x` from the column, `y` from the paragraph's top), so that
        it moves with the text; `flow` is where that column and top are on the sheet. An outline that moves with its text lies in front, as the shading of a cell covers what is behind. fill: hex or None; line: (width in points, hex, dash name or None) or None."""
        if flow and (self.turn or text and self.depth):     # Word never finishes saving as PDF a document with a floating drawing inside a text box
            self.on_sheet.append((flow[0] + x, flow[1] + y, w, h, prst, fill, line, adj, None, text))
            return ""
        if self.turn:
            cx, cy = self.turned_centre(x + w / 2, y + h / 2)
            if self.turn != 180:
                w, h = h, w
            x, y = cx - w / 2, cy - h / 2
        pid = self.next_id()
        ln = '<a:ln><a:noFill/></a:ln>'
        if line:
            ln = (f'<a:ln w="{int(max(0.25, line[0]) * 12700)}"><a:solidFill><a:srgbClr val="{line[1]}"/></a:solidFill>'
                  f'{f"<a:prstDash val={chr(34)}{line[2]}{chr(34)}/>" if line[2] else ""}</a:ln>')
        paint = f'<a:solidFill><a:srgbClr val="{fill}"/></a:solidFill>' if fill else '<a:noFill/>'
        guide = f'<a:gd name="adj" fmla="val {adj}"/>' if adj is not None else ""
        cx, cy = int(w * 12700), int(h * 12700)
        held = (f'<wps:txbx><w:txbxContent>{text}</w:txbxContent></wps:txbx><wps:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr>'
                if text else "<wps:bodyPr/>")
        return (f'<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="{int(not (text or flow and fill is None))}" locked="0" layoutInCell="1" allowOverlap="1">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="{"column" if flow else "page"}"><wp:posOffset>{int(x * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="{"paragraph" if flow else "page"}"><wp:posOffset>{int(y * 12700)}</wp:posOffset></wp:positionV>'
                f'<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
                f'<wp:docPr id="{pid}" name="Shape {pid}"/><wp:cNvGraphicFramePr/>'
                f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
                f'<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr/>'
                f'<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="{prst}"><a:avLst>{guide}</a:avLst></a:prstGeom>{paint}{ln}</wps:spPr>'
                f'{held}</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>')

    def tabbed_para(self, lines, x0, x1, cursor):
        """Several single pieces on one row, as one paragraph with tab stops."""
        P = self.P
        lines = sorted(lines, key=lambda l: l.x0)
        self.emitted.update(id(p) for l in lines for p in (l, *l.parts))
        first = lines[0]
        size = max(l.size for l in lines)
        nat = (first.asc - first.desc) * first.size
        pitch = max(nat, size)
        d = -first.desc * first.size
        T = first.base - pitch + d
        tall = [l for l in lines if any(s.get("pic") for s in l.spans)]
        if tall:
            T, B = min([T] + [l.y0 for l in tall]), max([T + pitch] + [l.y1 for l in tall])
            pitch = B - T
        before = 0.0 if cursor is None else max(0.0, T - cursor)
        if cursor is None and self.first_top is None:
            self.first_top = T
        stops = ""
        body = ""
        for i, l in enumerate(lines):
            if i and l.x0 > lines[i - 1].x1 + 0.05 * l.size:           # pieces that touch are one word, cut at the edge of a table's column
                leader = f' w:leader="{l.lead_in}"' if l.lead_in else ""
                fills = l.x1 - l.x0 > 0.5 * (x1 - x0)          # running text ends at the edge because it is long: it starts where the PDF starts it
                if l.x1 >= x1 - max(3.0, 0.6 * l.size) and not l.leader and not fills and (l.x0 > first.x1 + 0.8 * l.size or NUMBERED.fullmatch(l.text.strip())):
                    stops += f'<w:tab w:val="right"{leader} w:pos="{tw(l.x1 - x0)}"/>'
                else:
                    stops += f'<w:tab w:val="left"{leader} w:pos="{tw(l.x0 - x0)}"/>'
                body += "<w:r><w:tab/></w:r>"
            if l.leader:
                stops += f'<w:tab w:val="right" w:leader="{l.leader[0]}" w:pos="{tw(min(l.leader[1], x1) - x0)}"/>'
            body += runs_xml(P, mark_scripts(reading_order(l.spans, False), l), False, self.doc.part, self.meter)
        rule, line = self.line_rule(lines, pitch, size)
        tabs = f"<w:tabs>{stops}</w:tabs>" if stops else ""
        ppr = (f'<w:pPr>{tabs}<w:spacing w:before="{tw(before)}" w:after="0" w:line="{line}" w:lineRule="{rule}"/>'
               f'<w:ind w:left="{tw(first.x0 - x0)}"/></w:pPr>')
        return f"<w:p>{ppr}{body}</w:p>", T, T + pitch

    def blank(self, height):
        """The paragraph of a cell with nothing in it. A cell tall enough for a line of text gets an ordinary empty paragraph, so that text typed into it shows and the row grows."""
        if height < 1.6 * self.P.body:
            return self.spacer(1)
        return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:p>'

    def blank_code(self, c):
        """The empty line of a listing, in the font and size of its code, for what is typed there."""
        font, half = esc(self.meter.family(c["pen"])), max(2, round(c["pen"]["size"] * 2))
        return (f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="{tw(c["pitch"])}" w:lineRule="exact"/>'
                f'<w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:eastAsia="{font}" w:cs="{font}"/><w:sz w:val="{half}"/><w:szCs w:val="{half}"/></w:rPr></w:pPr></w:p>')

    def spacer(self, h, shapes=""):
        if h < 1.0:
            return ""
        return f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="{tw(h)}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>{shapes}</w:p>'

    def next_id(self):
        return next(self.lists.drawing_ids)

    def picture_xml(self, it, floating=False, name="Picture", rid=None, pid=None, wrap=None):
        rid = rid or self.doc.part.get_or_add_image(io.BytesIO(it.data))[0]
        cx, cy = int((it.x1 - it.x0) * 12700), int((it.y1 - it.y0) * 12700)
        pid = pid or self.next_id()
        x, y, turn = it.x0, it.y0, ""
        if floating and self.turn:
            x, y = self.turned_corner(it)
            turn = f' rot="{self.turn * 60000}"'
        crop = getattr(it, "crop", None)
        src = "<a:srcRect " + " ".join(f'{k}="{int(round(v * 100000))}"' for k, v in zip("ltrb", crop)) + "/>" if crop else ""
        pic = (f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{pid}" name="{name} {pid}"/>'
               f'<pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/>{src}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
               f'<pic:spPr><a:xfrm{turn}><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="{"ellipse" if getattr(it, "ellipse", False) else "rect"}"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>')
        if wrap:
            return (f'<w:r><w:drawing>{self.anchor(pid, 0, 0, wrap)}<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{WRAP_SQUARE}'
                    f'<wp:docPr id="{pid}" name="{name} {pid}"/><wp:cNvGraphicFramePr/>{pic}</wp:anchor></w:drawing></w:r>')
        if not floating:
            return (f'<w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'
                    f'<wp:docPr id="{pid}" name="{name} {pid}"/><wp:cNvGraphicFramePr/>{pic}</wp:inline></w:drawing></w:r>')
        return (f'<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="{int(not getattr(it, "in_front", False))}" locked="1" layoutInCell="1" allowOverlap="1">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{int(x * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="page"><wp:posOffset>{int(y * 12700)}</wp:posOffset></wp:positionV><wp:extent cx="{cx}" cy="{cy}"/>'
                f'<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="{pid}" name="{name} {pid}"/><wp:cNvGraphicFramePr/>{pic}</wp:anchor></w:drawing></w:r>')

    def turned_corner(self, it):
        """Top left corner, on the sheet as it is shown, of a picture that is placed upright and then turned about its centre."""
        w, h = it.x1 - it.x0, it.y1 - it.y0
        nx, ny = self.turned_centre(it.x0 + w / 2, it.y0 + h / 2)
        return nx - w / 2, ny - h / 2

    def turned_centre(self, cx, cy):
        sw, sh = self.P.w, self.P.h
        return {90: (sh - cy, cx), 180: (sw - cx, sh - cy), 270: (cy, sw - cx)}[self.turn]

    def turned_page(self, xml, margins):
        """The page, built upright, as one text box the size of the upright sheet turned about its centre, so the shown sheet
        keeps the PDF's orientation and the text stays text. It lies behind the labels, which its shaded cells would cover."""
        sw, sh = self.P.w, self.P.h
        pid = self.next_id()
        ox, oy = ((sh - sw) / 2, (sw - sh) / 2) if self.turn != 180 else (0.0, 0.0)
        top, right, bottom, left = (int(m * 12700) for m in margins)
        return (f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr><w:r><w:drawing>'
                f'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{int(ox * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="page"><wp:posOffset>{int(oy * 12700)}</wp:posOffset></wp:positionV>'
                f'<wp:extent cx="{int(sw * 12700)}" cy="{int(sh * 12700)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
                f'<wp:docPr id="{pid}" name="Page {pid}"/><wp:cNvGraphicFramePr/>'
                f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
                f'<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>'
                f'<wps:spPr><a:xfrm rot="{self.turn * 60000}"><a:off x="0" y="0"/><a:ext cx="{int(sw * 12700)}" cy="{int(sh * 12700)}"/></a:xfrm>'
                f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>'
                f'<wps:txbx><w:txbxContent>{xml}<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p></w:txbxContent></wps:txbx>'
                f'<wps:bodyPr lIns="{left}" tIns="{top}" rIns="{right}" bIns="{bottom}" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp>'
                f'</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>')

    def image_para(self, it, x0, x1, cursor):
        before = 0.0 if cursor is None else max(0.0, it.y0 - cursor)
        if cursor is None and self.first_top is None:
            self.first_top = it.y0
        left, labels, lead = max(0.0, it.x0 - x0), "", ""
        if getattr(it, "labels", None):
            lead, before, self.flow = self.spacer(before), 0.0, (x0, it.y0)
            labels = "".join(self.text_boxes([l])[1] for l in it.labels)
            self.flow = None
        ppr = (f'<w:pPr><w:spacing w:before="{tw(before)}" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="{tw(left)}"/>'
               f'<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>')
        return f"{lead}<w:p>{ppr}{labels}{self.picture_xml(it)}</w:p>", it.y0, it.y1

    def stripes(self, items):
        """Boxes of the same width stacked one above another (the shaded rows of a table drawn without grid lines) are one
        table; so are the rows between them that have no shading."""
        boxes = sorted([i for i in items if i.kind == "box" and (i.fill or i.border) and not i.edges], key=lambda b: (b.y0, b.x0))
        if len(boxes) < 2:
            return items
        items = list(items)
        # boxes of one height standing side by side (the shaded cells of a header row) are one row of cells
        rowsets = []
        for b in boxes:
            for r in rowsets:
                if abs(r[0].y0 - b.y0) <= 1.5 and abs(r[0].y1 - b.y1) <= 1.5 and -1 <= b.x0 - r[-1].x1 <= 3:
                    r.append(b)
                    break
            else:
                rowsets.append([b])
        boxes = []
        composites = {}
        for r in rowsets:
            if len(r) == 1:
                boxes.append(r[0])
                continue
            comp = Box((min(b.x0 for b in r), min(b.y0 for b in r), max(b.x1 for b in r), max(b.y1 for b in r)), None, None)
            comp.children = [c for b in r for c in b.children]
            comp.parts = [(b.x0, b.x1, b.fill) for b in r]
            composites[id(comp)] = r
            boxes.append(comp)
            for b in r:
                items.remove(b)
            items.append(comp)
        boxes.sort(key=lambda b: (b.y0, b.x0))
        groups = []
        for b in boxes:
            for g in groups:
                last = g[-1]
                reach = 2.2 * max(self.P.body, 10) if b.fill or last.fill else 2.2           # outlined boxes with a gap between them are boxes, not the rows of one table
                gap = b.y0 - last.y1
                zebra = (b.fill and last.fill and 0 < gap <= 1.15 * max(last.y1 - last.y0, b.y1 - b.y0)       # a band every other row: the gap is a row of the same height with its text in it
                         and any(i.kind == "line" and last.y1 <= (i.y0 + i.y1) / 2 <= b.y0 and b.x0 <= i.x0 and i.x1 <= b.x1 for i in items))
                if abs(last.x0 - b.x0) <= 2.5 and abs(last.x1 - b.x1) <= 2.5 and -2 <= gap and (gap <= reach or zebra):
                    g.append(b)
                    break
            else:
                groups.append([b])
        out = list(items)
        for g in groups:
            if len(g) < 2:
                if g and id(g[0]) in composites:
                    out.remove(g[0])
                    out.extend(composites[id(g[0])])
                continue
            x0, x1 = g[0].x0, g[0].x1
            rows = []
            taken = []
            for k, b in enumerate(g):
                if k:
                    prev = g[k - 1]
                    gap = b.y0 - prev.y1
                    if gap > 2:
                        between = [i for i in out if i.kind in ("line", "img", "rule") and i not in taken and x0 - 1 <= (i.x0 + i.x1) / 2 <= x1 + 1 and prev.y1 - 1 <= (i.y0 + i.y1) / 2 <= b.y0 + 1]
                        taken += between
                        rows.append({"y0": prev.y1, "y1": b.y0, "fill": None, "border": None, "items": between})
                rows.append({"y0": b.y0, "y1": b.y1, "fill": b.fill, "border": b.border, "items": list(b.children), "parts": getattr(b, "parts", None)})
            gaps = [r["y1"] - r["y0"] for r in rows if r["fill"] is None and r["border"] is None]
            if gaps:
                tail = [i for i in out if i.kind in ("line", "img", "rule") and i not in taken and x0 - 1 <= (i.x0 + i.x1) / 2 <= x1 + 1 and g[-1].y1 - 1 <= (i.y0 + i.y1) / 2 <= g[-1].y1 + max(gaps) + 1]
                if any(i.kind == "line" for i in tail):
                    taken += tail
                    rows.append({"y0": g[-1].y1, "y1": g[-1].y1 + max(gaps), "fill": None, "border": None, "items": tail})
            pieces = lambda its: [i for i in its if i.kind in ("line", "img")]
            content = [i for r in rows if len(pieces(r["items"])) > 1 for i in pieces(r["items"])] or [i for r in rows for i in pieces(r["items"])]       # a heading that runs across the columns does not join them
            cols = self.v_cut(content) if content else None
            inner = []
            if cols:
                for a, c in zip(cols, cols[1:]):
                    inner.append((a[1] + c[0]) / 2)
            for r in rows:
                for px0, px1, pf in r.get("parts") or []:
                    inner += [px0, px1]
            edges = [x0] + [v for v in cluster([v for v in inner if x0 + 1 < v < x1 - 1], 3.0)] + [x1]
            ys = [rows[0]["y0"]] + [r["y1"] for r in rows]
            cells = []
            for ri, r in enumerate(rows):
                borders = {}
                keep = []
                for it in r["items"]:
                    if it.kind == "rule" and abs(it.y0 + (it.y1 - it.y0) / 2 - r["y1"]) <= 2.5:
                        borders["bottom"] = (max(0.5, it.width), it.color)
                    elif it.kind == "rule" and abs(it.y0 + (it.y1 - it.y0) / 2 - r["y0"]) <= 2.5:
                        borders["top"] = (max(0.5, it.width), it.color)
                    else:
                        keep.append(it)
                if r["border"]:
                    borders.setdefault("bottom", r["border"])
                    borders.setdefault("top", r["border"])
                across = pieces(keep)
                if len(across) == 1 and across[0].kind == "line" and any(across[0].x0 < e < across[0].x1 for e in edges[1:-1]):
                    cells.append(dict(c0=0, c1=len(edges) - 1, r0=ri, r1=ri + 1, bbox=(edges[0], ys[ri], edges[-1], ys[ri + 1]), items=keep, fill=r["fill"], borders=dict(borders)))
                    continue
                for k in range(len(edges) - 1):
                    mine = [i for i in keep if edges[k] - 0.5 <= (i.x0 + i.x1) / 2 < edges[k + 1] + 0.5]
                    mid = (edges[k] + edges[k + 1]) / 2
                    fill = next((pf for px0, px1, pf in (r.get("parts") or []) if px0 - 0.5 <= mid <= px1 + 0.5), r["fill"])
                    cells.append(dict(c0=k, c1=k + 1, r0=ri, r1=ri + 1, bbox=(edges[k], ys[ri], edges[k + 1], ys[ri + 1]), items=mine, fill=fill, borders=dict(borders)))
            for b in g:
                out.remove(b)
            for i in taken:
                if i in out:
                    out.remove(i)
            out.append(Tbl((x0, ys[0], x1, ys[-1]), edges, ys, cells))
        return out

    def emit(self, items, x0, x1, cursor):
        """XML for `items` laid out between x0 and x1; cursor is where the previous block ended (None: top of the page)."""
        items = [i for i in items if i is not None]
        if not items:
            return "", cursor
        items = end_figures(self.stripes(self.capped(self.wrapped(items, x0, x1))))
        if self.columns_ok and not self.depth:
            bands = self.h_bands(items)
            runs = self.column_runs(bands, x0, x1)
            if runs:
                return self.with_columns(bands, runs, x0, x1, cursor)
        return self.laid(items, x0, x1, cursor)

    def laid(self, items, x0, x1, cursor, whole=True):
        """`whole` is False for what lies between two runs of columns: a cut through all of it is then not a column structure of its own, and it is laid out band by band."""
        cols = self.v_cut(items) if whole else None
        if cols and not self.across(items):
            return self.row(cols, x0, x1, cursor)
        bands = self.h_bands(items)
        if len(bands) > 1 or not whole:
            grouped = []
            for y0, y1, its in bands:
                sig = self.v_cut(its)
                key = None if not sig else [(round(c[0]), round(c[1])) for c in sig]
                if grouped and (key is None and grouped[-1]["key"] is None or key and grouped[-1]["key"] and len(key) == len(grouped[-1]["key"])
                                and all(abs(a[0] - b[0]) < 8 for a, b in zip(grouped[-1]["key"], key)) and not self.across(grouped[-1]["items"] + its)):
                    grouped[-1]["items"].extend(its)
                else:
                    grouped.append({"key": key, "items": list(its)})
            if len(grouped) > 1 or not whole:
                xml = ""
                for g in grouped:
                    part, cursor = self.leaf_or_row(g["items"], x0, x1, cursor)
                    xml += part
                return xml, cursor
        return self.leaf(items, x0, x1, cursor)

    def across(self, items, tight=False):
        """True when the PDF wrote these columns across, a label and then its value, and not down one column and then down the next: Word reads a column of a table down before it goes on to the next."""
        cols = self.v_cut(items)
        if not cols or any(i.kind != "line" for i in items) or len(self.h_bands(items, tight)) < 2:
            return False
        home = {id(i): k for k, c in enumerate(cols) for i in c[2]}
        written = sorted(items, key=lambda l: l.seq)
        steps = list(zip(written, written[1:]))
        return sum(home[id(a)] != home[id(b)] for a, b in steps) >= 0.8 * len(steps)

    def leaf_or_row(self, items, x0, x1, cursor):
        cols = self.v_cut(items)
        if cols:
            return self.row(cols, x0, x1, cursor)
        return self.leaf(items, x0, x1, cursor)

    def above_foot(self, y):
        """The paragraphs Word must put after a table, and the section break in the last of them, go to a new sheet when the table reaches the foot of this one."""
        return min(y, self.P.h - 4.0)

    def row(self, cols, x0, x1, cursor):
        cells = [(c[0], c[1], c[2]) for c in cols]
        # one line per cell, all on one baseline: a paragraph with tab stops
        if all(len(c[2]) == 1 and c[2][0].kind == "line" and not c[2][0].marker for c in cells):
            ls = [c[2][0] for c in cells]
            if max(l.base for l in ls) - min(l.base for l in ls) <= 0.3 * min(l.size for l in ls):
                xml, T, B = self.tabbed_para(ls, x0, x1, cursor)
                return xml, B + late(cursor, T)
        top = min(i.y0 for c in cells for i in c[2])
        bottom = max(i.y1 for c in cells for i in c[2])
        edges = [x0]
        for a, b in zip(cells, cells[1:]):
            edges.append((a[1] + b[0]) / 2)
        edges.append(x1)
        if len(cells) == 2 and all(i.kind == "line" for c in cells for i in c[2]):
            boxes = [(a, top, b, bottom) for a, b in zip(edges, edges[1:])]
            t = Tbl((x0, top, x1, bottom), edges, [top, bottom], [dict(c0=k, c1=k + 1, r0=0, r1=1, bbox=b, raw=b, items=c[2], fill=None, borders={}) for k, (b, c) in enumerate(zip(boxes, cells))])
            t.split_listing([i for c in cells for i in c[2]])
            if len(t.cells) > 2:
                for c in t.cells:
                    c["items"] = [i for its in cells for i in its[2] if inside(i.bbox, c["bbox"], 0)]
                return self.table(t, x0, x1, cursor)
        tcs = ""
        ends = [bottom]
        for k, (cx0, cx1, its) in enumerate(cells):
            lo, hi = edges[k], edges[k + 1]
            inner, end = self.in_cell(its, lo, hi, top)
            ends.append(end)
            if not inner:
                inner = self.spacer(1)
            if not inner.rstrip().endswith("</w:p>"):
                inner += self.spacer(1)
            tcs += (f'<w:tc><w:tcPr><w:tcW w:w="{tw(hi - lo)}" w:type="dxa"/><w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/>'
                    f'<w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar></w:tcPr>{inner}</w:tc>')
        grid = "".join(f'<w:gridCol w:w="{tw(edges[k + 1] - edges[k])}"/>' for k in range(len(cells)))
        before = 0.0 if cursor is None else max(0.0, top - cursor)
        if cursor is None and self.first_top is None:
            self.first_top = top
        xml = self.spacer(before)
        xml += (f'<w:tbl><w:tblPr><w:tblW w:w="{tw(x1 - x0)}" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/>'
                f'<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>'
                f'<w:tblGrid>{grid}</w:tblGrid><w:tr><w:trPr><w:trHeight w:val="{tw(self.above_foot(bottom) - top)}" w:hRule="atLeast"/></w:trPr>{tcs}</w:tr></w:tbl>')
        xml += self.spacer(1)
        return xml, max(ends) + 1 + late(cursor, top)

    def leaf(self, items, x0, x1, cursor):
        xml = ""
        items = sorted(items, key=lambda i: (i.y0, i.x0))
        for it in items:
            beside = [l for l in items if l.kind == "line" and l.y1 > it.y0 + 2 and l.y0 < it.y1 - 2]
            if it.kind == "img" and not it.floating and (len(beside) >= 2 or beside and it.y1 - it.y0 >= 2 * (beside[0].y1 - beside[0].y0)):      # a logo with its name beside it, taller than two lines, is placed
                it.floating = True
        bands = self.h_bands([i for i in items if not (i.kind == "img" and i.floating)], tight=True)
        cuts = [self.v_cut(its, -0.5) for _, _, its in bands]         # less room than columns have: tiles that touch, a label close to its value
        if any(cuts):
            self.P.floaters += [i for i in items if i.kind == "img" and i.floating]
            for cut, group in itertools.groupby(zip(cuts, bands), key=lambda pair: bool(pair[0])):
                rows, group = zip(*group)
                its = [i for band in group for i in band[2]]
                whole = cut and self.v_cut(its)
                if whole and not self.across(its, tight=True):
                    rows = [whole]
                for cols in rows if cut else [None]:
                    part, cursor = self.row(cols, x0, x1, cursor) if cols else self.leaf(its, x0, x1, cursor)
                    xml += part
            return xml, cursor
        blocks = []
        run = []
        for it in items:
            if it.kind == "line":
                run.append(it)
                continue
            if run:
                blocks += self.group(run, x0, x1)
                run = []
            blocks.append(it)
        if run:
            blocks += self.group(run, x0, x1)
        last_rule = (None, 0.0, 0)
        for bi, blk in enumerate(blocks):
            if blk.kind != "rule":
                last_rule = (None, 0.0, 0)
            if blk.kind == "rule" and blk.fixed:
                self.on_sheet.append((blk.x0, (blk.y0 + blk.y1) / 2, blk.x1 - blk.x0, 0, "line", None, (blk.width, blk.color, blk.dash)))
            elif blk.kind == "rule":
                cy = (blk.y0 + blk.y1) / 2
                bw = max(0.5, blk.width)
                left, right = tw(max(0.0, blk.x0 - x0)), tw(max(0.0, x1 - blk.x1) + self.room(x1))
                key = (bw, blk.color, left, right)
                if key == last_rule[0] and abs(cy - last_rule[1]) < 1.5:
                    continue                                                    # the same rule drawn twice
                bump = 1 - last_rule[2] if key == last_rule[0] else 0
                right += bump                                                   # Word draws paragraphs with the same border and indents as one block, which has a bottom border only once
                last_rule = (key, cy, bump)
                before = 0.0 if cursor is None else max(0.0, cy - bw / 2 - 1.0 - cursor)
                if cursor is None and self.first_top is None:
                    self.first_top = cy - bw / 2 - 1.0
                xml += (f'<w:p><w:pPr><w:pBdr><w:bottom w:val="{BORDER[blk.dash]}" w:sz="{max(2, int(round(bw * 8)))}" w:space="0" w:color="{blk.color}"/></w:pBdr>'
                        f'<w:spacing w:before="{tw(before)}" w:after="0" w:line="20" w:lineRule="exact"/>'
                        f'<w:ind w:left="{left}" w:right="{right}"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>')
                cursor = cy + bw / 2 + late(cursor, cy - bw / 2 - 1.0)
            elif blk.kind == "para":
                part, T, B = self.para_xml(blk, x0, x1, cursor)
                xml += part
                cursor = B + late(cursor, T)
            elif blk.kind == "img":
                if blk.floating:
                    self.P.floaters.append(blk)
                    continue
                part, T, B = self.image_para(blk, x0, x1, cursor)
                xml += part
                cursor = B + late(cursor, T)
            elif blk.kind == "tbl":
                part, cursor = self.table(blk, x0, x1, cursor)
                xml += part
            elif blk.kind == "box":
                part, cursor = self.box(blk, x0, x1, cursor)
                xml += part
        return xml, cursor

    def border_xml(self, borders, dashed=False, styled=False, rule=None):
        out = ""
        for side in SIDES:
            b = borders.get(side)
            if styled and rule_key(b) == rule:
                continue
            if b:
                w, color, *double = b
                out += f'<w:{side} w:val="{"dashed" if dashed else "double" if double else "single"}" w:sz="{max(2, min(96, int(round(w * 8))))}" w:space="0" w:color="{color}"/>'
            else:
                out += f'<w:{side} w:val="nil"/>'
        return f"<w:tcBorders>{out}</w:tcBorders>" if out else ""

    def box(self, bx, x0, x1, cursor):
        before = 0.0 if cursor is None else max(0.0, bx.y0 - cursor)
        if cursor is None and self.first_top is None:
            self.first_top = bx.y0
        inner, end = self.in_cell(bx.children, bx.x0, bx.x1, bx.y0)
        if not inner or not inner.rstrip().endswith("</w:p>"):
            inner += self.spacer(1)
        sides = {s: bx.border for s in ("top", "left", "bottom", "right")} if bx.border else {}
        sides.update(bx.edges)
        shd = f'<w:shd w:val="clear" w:color="auto" w:fill="{bx.fill}"/>' if bx.fill else ""
        xml = self.spacer(before)
        if bx.radius >= 2:
            # the shape sits in a paragraph just above the box, a point or more tall, and reaches down to the box's top, so it moves with the box's text
            xml = self.spacer(max(before, 1.0), self.box_shape(bx, bx.fill, (x0, bx.y0 - before)))
            sides, shd = {}, ""
        height = max(0.0, self.above_foot(bx.y1) - bx.y0)
        xml += (f'<w:tbl><w:tblPr><w:tblW w:w="{tw(bx.x1 - bx.x0)}" w:type="dxa"/><w:tblInd w:w="{tw(max(0.0, bx.x0 - x0))}" w:type="dxa"/><w:tblLayout w:type="fixed"/>'
                f'<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>'
                f'<w:tblGrid><w:gridCol w:w="{tw(bx.x1 - bx.x0)}"/></w:tblGrid><w:tr><w:trPr>{self.keep(height)}<w:trHeight w:val="{tw(height)}" w:hRule="atLeast"/></w:trPr>'
                f'<w:tc><w:tcPr><w:tcW w:w="{tw(bx.x1 - bx.x0)}" w:type="dxa"/>{self.border_xml(sides, bx.dashed)}{shd}</w:tcPr>{inner}</w:tc></w:tr></w:tbl>')
        xml += self.spacer(1)
        return xml, max(end, bx.y1) + 1 + late(cursor, bx.y0)

    def box_shape(self, bx, fill, flow, text=""):
        """A box as a shape anchored to a paragraph; `flow` is where that one's column and top are on the sheet."""
        w, h = bx.x1 - bx.x0, bx.y1 - bx.y0
        prst, adj = ("roundRect", min(50000, round(bx.radius / min(w, h) * 100000))) if bx.radius >= 2 else ("rect", None)
        line = (bx.border[0], bx.border[1], "dash" if bx.dashed else None) if bx.border else None
        return self.shape_xml(bx.x0 - flow[0], bx.y0 - flow[1], w, h, prst, fill, line, adj, flow, text)

    def box_over(self, bx, flow):
        """A box that lies over a table: one shape in front of it, filled also where it is white, for it hides the rows it covers."""
        corner = 0.29 * bx.radius if bx.radius >= 2 else 0            # Word keeps text out of round corners: it starts where the arc is halfway
        text, _ = self.in_cell([bx] if bx.edges else bx.children, bx.x0 + corner, bx.x1 - corner, bx.y0 + corner, nested=False)
        if not text.endswith("</w:p>"):
            text += self.spacer(1)
        return self.box_shape(bx, bx.fill or "FFFFFF", flow, text)

    def table(self, t, x0, x1, cursor, placed=False):
        before = 0.0 if cursor is None else max(0.0, t.y0 - cursor)
        if cursor is None and self.first_top is None:
            self.first_top = t.y0
        xs, ys = t.xs, t.ys
        ncol, nrow = len(xs) - 1, len(ys) - 1
        look = table_look(t)
        rule, pad, head, stripes, first = look
        if placed:
            pad = 0                 # Word reads the position of a placed table as its edge and LibreOffice as where its text starts: only without padding are the two the same
        hr = 1 if head else 0
        grid = [[None] * ncol for _ in range(nrow)]
        for c in t.cells:
            for r in range(c["r0"], c["r1"]):
                for k in range(c["c0"], c["c1"]):
                    if 0 <= r < nrow and 0 <= k < ncol:
                        grid[r][k] = c
            give = (head if c["r0"] == 0 else None) or (first if c["c0"] == 0 else None)
            for l in [i for i in c["items"] if i.kind == "line"] if give else ():
                for s in l.spans:
                    s["by_style"] = (give[1] is not None and hexcolor(s["color"]) == give[1], bool(give[2]) and is_bold(s))
        for c in t.cells:
            reach = max((i.x1 for i in c["items"] if i.kind == "line" and i.left >= xs[c["c0"]] - 0.5), default=0.0)
            while c["c1"] < ncol and reach > xs[c["c1"]] + 0.5 and all(grid[r][c["c1"]] is None for r in range(c["r0"], c["r1"])):
                for r in range(c["r0"], c["r1"]):                      # a cell narrower than the line in it would wrap the line in Word, so it takes the empty cell beside it
                    grid[r][c["c1"]] = c
                c["c1"] += 1
                c["bbox"] = (c["bbox"][0], c["bbox"][1], xs[c["c1"]], c["bbox"][3])
        edge = [0.0] * (nrow + 1)                                     # the width of the rule on each edge between rows: Word adds half of it to each row beside it
        for c in t.cells:
            for side, k in (("top", c["r0"]), ("bottom", c["r1"])):
                if c["borders"].get(side) and 0 <= k <= nrow:
                    w, _, *double = c["borders"][side]
                    edge[k] = max(edge[k], max(2, round(w * 8)) / 8 * (3 if double else 1))
        rows = ""
        grown = [0.0] * nrow
        for r in range(nrow):
            tcs = ""
            k = 0
            while k < ncol:
                c = grid[r][k]
                if c is None:
                    span = 1
                    while k + span < ncol and grid[r][k + span] is None:
                        span += 1
                    width = xs[k + span] - xs[k]
                    tcs += (f'<w:tc><w:tcPr><w:tcW w:w="{tw(width)}" w:type="dxa"/>' + (f'<w:gridSpan w:val="{span}"/>' if span > 1 else "")
                            + f'<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders></w:tcPr>{self.spacer(1)}</w:tc>')
                    k += span
                    continue
                span = c["c1"] - c["c0"]
                width = xs[c["c1"]] - xs[c["c0"]]
                vm = ""
                if c["r1"] - c["r0"] > 1:
                    vm = '<w:vMerge w:val="restart"/>' if r == c["r0"] else "<w:vMerge/>"
                if r == c["r0"]:
                    cx0, cy0, cx1, cy1 = c["bbox"]
                    one_line = all(i.kind == "line" for i in c["items"]) and len(base_rows(c["items"])) == 1
                    self.cap = min(b - a for a, b in zip(ys, ys[1:])) if placed else c.get("pitch") or (cy1 - cy0 if one_line else None)
                    inner, end = self.in_cell(c["items"], cx0 + pad / 20, cx1 - pad / 20, cy0, pad=pad / 20)
                    grown[c["r1"] - 1] = max(grown[c["r1"] - 1], end - cy1)
                    if not inner:
                        inner = self.blank_code(c) if "pen" in c else self.blank(cy1 - cy0)
                    elif not inner.rstrip().endswith("</w:p>"):
                        inner += self.spacer(1)
                    if (c.get("behind") or c.get("over")) and not placed:                # a placed table lies on the page picture, which has them
                        marks = "".join(self.shape_xml(box[0] - cx0 - pad / 20, box[1] - cy0, box[2] - box[0], box[3] - box[1], "rect", fill, line and (*line, None), flow=(cx0 + pad / 20, cy0))
                                        for box, fill, line in c.get("behind", ()))
                        marks += "".join(self.box_over(b, (cx0 + pad / 20, cy0)) for b in c.get("over", ()))
                        inner = inner.replace("</w:pPr>", "</w:pPr>" + marks, 1)
                else:
                    inner = self.spacer(1)
                given = (head[0] if head and r == 0 else None) or (first[0] if first and k == 0 else None) or (stripes[(r - hr) % 2] if stripes and r >= hr else None)
                shd = "" if c["fill"] == given else f'<w:shd w:val="clear" w:color="auto" w:fill="{c["fill"] or "auto"}"/>'
                tcs += (f'<w:tc><w:tcPr><w:tcW w:w="{tw(width)}" w:type="dxa"/>' + (f'<w:gridSpan w:val="{span}"/>' if span > 1 else "") + vm
                        + self.border_xml(c["borders"], styled=True, rule=rule) + shd + f'</w:tcPr>{inner}</w:tc>')
                k += span
            foot = ys[r + 1] if placed else self.above_foot(ys[r + 1])
            rows += (f'<w:tr><w:trPr>{self.keep(ys[r + 1] - ys[r])}<w:trHeight w:val="{tw(max(0.0, foot - ys[r] - (edge[r] + edge[r + 1]) / 2))}" w:hRule="atLeast"/>'
                     + ("<w:tblHeader/>" if head and r == 0 else "") + f'</w:trPr>{tcs}</w:tr>')
        self.cap = None
        tgrid = "".join(f'<w:gridCol w:w="{tw(xs[k + 1] - xs[k])}"/>' for k in range(ncol))
        lead = max(before, 1.0) if t.over else before                 # the boxes over the table hang from the paragraph above it and move with it
        xml = self.spacer(lead, "".join(self.box_over(b, (x0, t.y0 - lead)) for b in t.over))
        at = (f'<w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="0" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="{tw(xs[0]) + pad}" w:tblpY="{tw(ys[0])}"/>'
              '<w:tblOverlap w:val="overlap"/>') if placed else ""
        indent = 0 if self.nested else pad                            # Word measures the indent of a table to its text, but that of a table in a cell to its edge
        look_flags = (0x20 if head else 0) | (0x80 if first else 0) | (0 if stripes else 0x200) | 0x400
        xml += (f'<w:tbl><w:tblPr><w:tblStyle w:val="{self.lists.table_style(look)}"/>{at}<w:tblW w:w="{tw(xs[-1] - xs[0])}" w:type="dxa"/>'
                f'<w:tblInd w:w="{tw(max(0.0, xs[0] - x0)) + indent}" w:type="dxa"/><w:tblLayout w:type="fixed"/>'
                f'<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="{pad}" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="{pad}" w:type="dxa"/></w:tblCellMar>'
                f'<w:tblLook w:val="{look_flags:04X}" w:firstRow="{int(bool(head))}" w:lastRow="0" w:firstColumn="{int(bool(first))}" w:lastColumn="0" '
                f'w:noHBand="{int(not stripes)}" w:noVBand="1"/></w:tblPr>'
                f'<w:tblGrid>{tgrid}</w:tblGrid>{rows}</w:tbl>')
        xml += self.spacer(1)
        return xml, t.y1 + 1 + sum(grown) + late(cursor, t.y0)
