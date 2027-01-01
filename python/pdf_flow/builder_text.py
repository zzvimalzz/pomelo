# SPDX-License-Identifier: AGPL-3.0-or-later
"""Writes the paragraphs."""

import os
import re
import sys
from types import SimpleNamespace

from pdf_fonts import latin

from .bidi import kind, reading_order
from .builder_columns import NUMBERED
from .common import NUMBER, esc, inside, tw
from .lines import HEADINGS, is_letter, mostly_rtl, para_tag
from .markers import rtl_item
from .maths import mark_scripts
from .runs import Para, runs_xml

CAPTION = re.compile(r"(?:Figure|Fig\.?|Table|Chart|Exhibit|Diagram)\s+[A-Z]?\d+(?:\.\d+)*[a-z]?\s*[.:–—-]\s*\S")


class Paragraphs:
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

    def heading_ok(self, l, text):
        """Headings are few: not in a table, not without a letter, and not in a look (font, size, weight, colour) that the page uses more than eight times or three times on one row, as a grid of cards, a list of products or the days of a calendar do."""
        if not re.search(r"[^\W\d_]", text) or any(inside(l.bbox, t.bbox, 0.5) for t in self.P.tbls):
            return False
        look = lambda m: (m.spans[0]["font"], round(m.size, 1), m.bold_all, m.spans[0]["color"])
        same = [m for m in self.P.upright if look(m) == look(l)]
        return len(same) <= 8 and sum(abs(m.base - l.base) <= 0.3 * l.size for m in same) < 3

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
