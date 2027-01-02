# SPDX-License-Identifier: AGPL-3.0-or-later
"""Laying out a region of a page as Word content: columns, bands, paragraphs, tables and pictures."""

import itertools

from .builder_columns import Columns, late
from .builder_drawing import Drawings
from .builder_tables import Tables
from .builder_text import Paragraphs
from .common import inside, tw
from .markers import end_figures
from .shapes import Tbl

BORDER = {None: "single", "sysDot": "dotted", "dash": "dashed"}


class Builder(Columns, Paragraphs, Drawings, Tables):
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
