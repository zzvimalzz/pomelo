# SPDX-License-Identifier: AGPL-3.0-or-later
"""The tables of a page, and what each of their cells holds."""

from bisect import bisect_left, bisect_right

import pymupdf

from .cell_cuts import cut_at_cells
from .common import area, cluster, inside, is_white, nearest, overlap, rgb_hex
from .ledger import boxed_amounts, ledgers, split_figures
from .lines import base_rows, join_pieces
from .shapes import Tbl, bar_codes, bent, piece_areas
from .tiles import tiled_tables


def without_foot(row):
    """The lines of each cell of the last row of a tagged table, without those far below the rest: MuPDF gives the foot of the page the tag of the text before it."""
    end = None
    for l in sorted((l for ls in row for l in ls), key=lambda l: l.y0):
        if end is not None and l.y0 - end > 4 * l.size:
            break
        end = max(end or l.y1, l.y1)
    return [near for near in ([l for l in ls if l.y0 < end] for ls in row) if near]


class PageTables:
    def tables(self):
        self.tbls = []
        bars = bar_codes(self.drawings)
        paths = None
        if bars or self.chips or self.field_boxes or self.field_lines or self.over or self.diagrams or self.covered:  # it would take the bars, the chips, the covered rules and the tints, combs and boxes of fields for edges of cells
            paths = [dict(d, items=list(d["items"])) for d in self.drawings if id(d) not in bars and id(d["rect"]) not in self.chips]
        try:
            found = self.page.find_tables(paths=paths).tables if len(self.drawings) >= 4 or len(self.segments) > 4 else []     # a grid can be one drawing of many lines
        except Exception:
            found = []
        shaded = self.shaded_cells() if found else []
        for t in found:
            try:
                cells = [c for c in t.cells if c]
                for whole in shaded:
                    parts = [c for c in cells if inside(c, whole, 1.0)]
                    if parts:
                        cells = [c for c in cells if c not in parts] + [whole]
                cells = [c for c in cells if c[2] - c[0] >= 8 and c[3] - c[1] >= 8]   # a cell drawn as an outer colour with an inset tint leaves thin strips between the two: they are no cells
            except Exception:
                continue
            if len(cells) < 2:
                continue
            xs = cluster([c[0] for c in cells] + [c[2] for c in cells])
            ys = cluster([c[1] for c in cells] + [c[3] for c in cells])
            if len(xs) >= 2 and len(ys) >= 2:
                xs, ys = self.rule_edges(xs, "v", (xs[0], ys[0], xs[-1], ys[-1])), self.rule_edges(ys, "h", (xs[0], ys[0], xs[-1], ys[-1]))
            lead, end = self.open_columns(xs, ys) if len(xs) >= 2 and len(ys) >= 2 else (None, None)
            if lead is not None:
                xs = [lead] + xs
            if end is not None:
                xs = xs + [end]
            if len(xs) >= 2 and len(ys) >= 2 and lead is None and not any(o == "v" and abs(pos - xs[0]) <= 1.8 for o, pos, *_ in self.segments):
                # with no rule at its left edge, the table starts where the text of its first column does, numbers and indents included
                xs[0] = min([xs[0]] + [m.left for m in self.upright if not m.rot and ys[0] <= m.y0 and m.y1 <= ys[-1] and m.x1 > xs[0]])
            if len(xs) < 3 and len(ys) < 3 or len(xs) < 2 or len(ys) < 2:
                continue
            if len(xs) == 2 and len(ys) == 2:
                continue
            grid = []
            for c in cells:
                c0, c1, r0, r1 = nearest(xs, c[0]), nearest(xs, c[2]), nearest(ys, c[1]), nearest(ys, c[3])
                grid.append(dict(c0=c0, c1=c1, r0=r0, r1=r1, bbox=(xs[c0], ys[r0], xs[c1], ys[r1]), raw=tuple(c), items=[], fill=None, borders={}))
            empty = [g for g in grid if not self.page.get_text("text", clip=pymupdf.Rect(g["raw"])).strip()]
            tagged = any(t[1] == "Table" for l in self.upright if inside(l.bbox, (xs[0], ys[0], xs[-1], ys[-1]), 0) for t in l.tags)
            if len(ys) - 1 >= 6 and len(empty) > 0.4 * len(grid) and not tagged and not self.to_fill_in(grid, empty):
                continue                                   # a grid read into unrelated parts of the page, not a table; a form the PDF tags as a table has empty rows to fill in
            for c in [0] * (lead is not None) + [len(xs) - 2] * (end is not None):
                grid += [dict(c0=c, c1=c + 1, r0=r, r1=r + 1, bbox=(xs[c], ys[r], xs[c + 1], ys[r + 1]), raw=(xs[c], ys[r], xs[c + 1], ys[r + 1]), items=[], fill=None, borders={}) for r in range(len(ys) - 1)]
            bbox = (min(xs), min(ys), max(xs), max(ys))
            if area(bbox) > 0.92 * self.w * self.h:
                continue
            cells_ok = [g for g in grid if g["c1"] > g["c0"] and g["r1"] > g["r0"]]
            span = lambda g: (g["c0"], g["c1"], g["r0"], g["r1"])
            cells_ok = [g for g in cells_ok if not any(span(o) != span(g) and g["c0"] <= o["c0"] and o["c1"] <= g["c1"] and g["r0"] <= o["r0"] and o["r1"] <= g["r1"] for o in cells_ok)]    # a cell drawn twice, as one tall cell and as the shorter cells inside it, is the shorter ones
            # the finder sometimes reads a part of a grid: believe it only if no drawn box sticks out of it (the shading of one of its rows or columns may run on) and every line of
            # text inside it belongs to one of its cells
            on = lambda edges, a, b: any(abs(a - e) <= 3 for e in edges) and any(abs(b - e) <= 3 for e in edges)
            band = lambda r: (on(ys, r.y0, r.y1) and r.x0 <= bbox[0] + 4 and r.x1 >= bbox[2] - 4) or (on(xs, r.x0, r.x1) and r.y0 <= bbox[1] + 4 and r.y1 >= bbox[3] - 4)
            panel = lambda r: r.x0 < bbox[0] - 4 and r.x1 > bbox[2] + 4 and r.y0 <= bbox[1] and r.y1 >= bbox[3]       # the table stands on it
            sticks = any(overlap(tuple(r), bbox) > 0 and (r.x0 < bbox[0] - 4 or r.x1 > bbox[2] + 4 or r.y0 < bbox[1] - 4 or r.y1 > bbox[3] + 4) and area(tuple(r)) < 0.5 * self.w * self.h and not band(r) and not panel(r)
                         for r, fill, border, dashed in self.shapes)
            inside_lines = [l for l in self.upright if inside(l.bbox, bbox, 0.5)]
            stray = [l for l in inside_lines if not any(inside(l.bbox, g["bbox"], 1.0) for g in cells_ok)]
            through = len(ys) == 2 and any(min(l.x1, bbox[2]) - max(l.x0, bbox[0]) > l.size and (l.x0 < bbox[0] - l.size or l.x1 > bbox[2] + l.size) for l in self.upright if bbox[1] <= (l.y0 + l.y1) / 2 <= bbox[3])
            if sticks or stray or through or any(bent(d["items"]) >= 10 and overlap(bbox, tuple(d["rect"])) >= 0.2 * area(bbox) for d in self.drawings):
                continue                                   # the frame and gridlines of a plot, read as a grid
            self.tbls.append(Tbl(bbox, xs, ys, cells_ok))
        self.tagged_tables()
        tiled = [t for t in tiled_tables(self) if not any(overlap(t.bbox, o.bbox) >= 0.9 * area(t.bbox) for o in self.tbls)]
        self.tbls = [t for t in self.tbls if not any(overlap(t.bbox, o.bbox) > 0 for o in tiled)] + tiled
        self.ledgers = ledgers(self)
        self.tbls += self.ledgers + boxed_amounts(self)
        # nested or overlapping finds: keep the larger
        keep = []
        for t in sorted(self.tbls, key=lambda t: -area(t.bbox)):
            if not any(overlap(t.bbox, k.bbox) > 0.5 * area(t.bbox) for k in keep):
                keep.append(t)
        self.tbls = keep
        for t in self.tbls:
            split_figures(t, self.upright)
            t.cells = self.split_cells(t)
            self.upright = [p for l in self.upright for p in (cut_at_cells(l, t.cells) if inside(l.bbox, t.bbox, 1) else [l])]
            t.split_listing(self.upright)
        for t in self.tbls:
            in_table = lambda r: r[0] >= t.x0 - 2 and r[1] >= t.y0 - 2 and r[2] <= t.x1 + 2 and r[3] <= t.y1 + 2
            grounds = [(tuple(r), fill) for r, fill, *_ in self.shapes if fill and in_table(r)]
            # a frame filled as one outline round both its edges covers the cell's bounds, not the cell
            framed = lambda d: all(it[0] == "l" for it in d["items"]) and sum(piece_areas(d["items"])) < 0.86 * d["rect"].get_area()
            opaque = lambda d: (d.get("fill_opacity") if d.get("fill_opacity") is not None else 1) >= 0.85
            painted = [(tuple(d["rect"]), d["fill"]) for d in self.drawings if d.get("fill") and not is_white(d["fill"]) and opaque(d) and in_table(d["rect"]) and not framed(d)]
            for c in t.cells:
                b = c["bbox"]
                best, f0 = None, c["raw"]                       # the fill is looked for under the cell as the finder drew it: the edges moved onto the rules can lie further out than the fill
                for r, fill in grounds:                         # drawn in order, so the last one that covers the cell is the one on top; one rectangle may span a row, a column or the table
                    if r[1] < f0[3] and r[3] > f0[1] and overlap(f0, r) >= 0.8 * area(f0):
                        best = fill
                if best is None:
                    # a fill rectangle drawn as a thin-bordered one is already in shapes; also try the raw drawings
                    for r, f in painted:
                        if r[1] < f0[3] and r[3] > f0[1] and overlap(f0, r) >= 0.85 * area(f0):
                            best = rgb_hex(f)
                c["fill"] = best
                for side, (o, pos) in {"top": ("h", b[1]), "bottom": ("h", b[3]), "left": ("v", b[0]), "right": ("v", b[2])}.items():
                    lo, hi = (b[0], b[2]) if o == "h" else (b[1], b[3])
                    along = self.rules_along(o, pos, lo, hi)
                    if along:
                        rule = max((s for _, s in along), key=lambda s: min(s[3], hi) - max(s[2], lo))
                        second = [i for i, s in enumerate(self.segments) if s[0] == o and s[4:6] == rule[4:6] and 1.5 * rule[4] <= abs(s[1] - rule[1]) <= 3 and min(s[3], rule[3]) - max(s[2], rule[2]) >= 0.9 * (rule[3] - rule[2])]
                        c["borders"][side] = rule[4:6] + ("double",) * bool(second)
                        # a border drawn twice, as a stroke and as a thin rectangle, is one border: the copy left over would be a rule inside the cell
                        self.used_segments.update([i for i, _ in along] + second)
            self.shapes = [sh for sh in self.shapes if id(sh[0]) in self.chips or not (overlap(tuple(sh[0]), t.bbox) >= 0.6 * area(tuple(sh[0])))]
        self.tick_boxes()
        self.fields_in_cells()

    def rules_along(self, o, pos, lo, hi):
        """The rules, with their index, that draw the side of a cell from lo to hi; [] when they leave much of it open. A cell wider than its neighbours has its border drawn in their pieces."""
        along = [(i, s) for i, s in enumerate(self.segments) if s[0] == o and abs(s[1] - pos) <= 1.8 and min(s[3], hi) > max(s[2], lo)]
        reach, drawn = lo, 0.0
        for a, end in sorted((s[2], min(s[3], hi)) for _, s in along):
            drawn += max(0.0, end - max(a, reach))
            reach = max(reach, end)
        return along if drawn >= 0.6 * (hi - lo) else []

    def to_fill_in(self, grid, empty):
        """Whether a grid of mostly empty cells is a form or a log to write in, and not the gridlines of a chart: a heading stands in every cell of a row from side to side (the corner
        above a column of labels can be empty) and every cell is ruled all round."""
        blank, rows = {id(c) for c in empty}, {}
        for c in grid:
            rows.setdefault(c["r0"], []).append(c)
        labelled = sum(c["c0"] == 0 for c in empty) == 1
        headed = lambda row: len(row) >= 2 and sum(c["c1"] - c["c0"] for c in row) == max(c["c1"] for c in grid) and not any(id(c) in blank and not (labelled and c["c0"] == 0 and len(row) >= 3) for c in row)
        ruled = lambda x0, y0, x1, y1: all(self.rules_along(*side) for side in (("h", y0, x0, x1), ("h", y1, x0, x1), ("v", x0, y0, y1), ("v", x1, y0, y1)))
        return any(map(headed, rows.values())) and all(ruled(*c["bbox"]) for c in grid)

    def tick_boxes(self):
        """A small empty rectangle in a table cell, a box to tick, goes to the cell's `behind` to be a shape that moves with the cell's text. As part of the picture behind
        the table it stays on the sheet, and Word setting the table a few points lower puts its edge through the words."""
        across = [(pos, a, b, i) for i, (o, pos, a, b, *_) in enumerate(self.segments) if o == "h" and b - a >= 6]
        upright = sorted((pos, a, b, i) for i, (o, pos, a, b, *_) in enumerate(self.segments) if o == "v" and 6 <= b - a <= 24)
        for n, (x0, y0, y1, left) in enumerate(upright):
            for x1, top, bottom, right in upright[n + 1:]:
                if x1 - x0 > 30:
                    break
                if x1 - x0 < 6 or abs(top - y0) > 1 or abs(bottom - y1) > 1:
                    continue
                ends = [[i for pos, a, b, i in across if abs(pos - y) <= 1.2 and a <= x0 + 1.2 and b >= x1 - 1.2] for y in (y0, y1)]
                box = (x0, y0, x1, y1)
                cell = next((c for t in self.tbls for c in t.cells if inside(box, c["bbox"], 1.5) and (x0 - c["bbox"][0] > 2.5 or c["bbox"][2] - x1 > 2.5)), None)
                hollow = (x0 + 2, y0 + 2, x1 - 2, y1 - 2)
                if (cell is None or not all(ends) or any(overlap(l.bbox, hollow) > 0 for l in self.upright + self.field_lines) or any(overlap(box, b) >= 0.8 * area(box) for b in self.ticks)
                        or min(self.work_all.get_pixmap(dpi=144, clip=pymupdf.Rect(hollow), alpha=False).samples) < 238):
                    continue
                width, color = self.segments[left][4:6]
                self.ticks.append(box)
                cell.setdefault("behind", []).append((box, None, (width, color)))
                self.used_segments.update([left, right] + [i for side in ends for i in side if self.segments[i][3] - self.segments[i][2] <= x1 - x0 + 3])

    def fields_in_cells(self):
        """The grounds of the form fields in table cells go to their cells: left on the sheet, they part from the text when Word sets a row taller."""
        cells = [c for t in self.tbls for c in t.cells]
        home = lambda b: next((c for c in cells if inside(b, c["bbox"], 0)), None)
        for field in self.field_boxes:
            box, fill, border = field
            cell = home(box)
            if cell:
                self.homed.append(field)
                if fill and not border and overlap(box, cell["bbox"]) >= 0.8 * area(cell["bbox"]):
                    cell["fill"] = fill
                else:
                    cell.setdefault("behind", []).append(field)

    def place_marks(self):
        """Puts the check marks among the text; on a design page they are in its picture. A mark and the words right after it, or right before it when none follow, become one line."""
        self.upright += self.field_lines
        frames = [b.bbox for b in self.box_items] + [c["bbox"] for t in self.tbls for c in t.cells]
        for m in self.field_lines:
            row = [l for l in self.upright if abs(l.base - m.base) <= 0.3 * m.size and l not in self.field_lines and not l.leader
                   and all(inside(m.bbox, b, 0) == inside(l.bbox, b, 0) for b in frames)]
            after = [l for l in row if 0 < l.x0 - m.x1 <= 3.2 * l.size]
            before = [l for l in row if 0 < m.x0 - l.x1 <= 3.2 * l.size]
            if after or before:
                pair = (m, min(after, key=lambda l: l.x0)) if after else (max(before, key=lambda l: l.x1), m)
                self.upright = [l for l in self.upright if l not in pair] + [join_pieces(*pair)]

    def shaded_cells(self):
        """The ruled cells that Word shaded: a fill the size of the cell, a second one of the same colour inside it behind each line of text, a rule at a side of the outer one and
        none between the two. The table finder takes the edges of the inner fills for cell edges. With no rule at all, the inner fills are what sets such cells apart."""
        upright = [(pos, a, b) for o, pos, a, b, *_ in self.segments if o == "v"]
        colours = {}
        for r, fill, border, _ in self.shapes:
            if fill and not border:
                colours.setdefault(fill, []).append(tuple(r))
        out = set()
        for fills in colours.values():
            fills.sort()
            lefts = [r[0] for r in fills]
            for r in fills:
                for o in fills[bisect_left(lefts, r[0] - 8):bisect_right(lefts, r[0] - 2)]:
                    if (2 <= o[2] - r[2] <= 8 and o[1] - 0.5 <= r[1] and r[3] <= o[3] + 0.5
                            and any(min(abs(pos - o[0]), abs(pos - o[2])) <= 1.8 and min(b, o[3]) - max(a, o[1]) > 2 for pos, a, b in upright)
                            and not any(min(b, hi) - max(a, lo) > 2 and edge + 2 < pos < far - 2
                                        for so, pos, a, b, *_ in self.segments
                                        for edge, far, lo, hi in [(o[0], o[2], o[1], o[3]) if so == "v" else (o[1], o[3], o[0], o[2])])):
                        out.add(o)
        return sorted(out)

    def tagged_tables(self):
        """The tables a tagged PDF marks (a Table of rows TR of cells TD or TH): a table with no rules, or with only its cells shaded, and one the grid finder read wrong. A grid
        found where the tags put a table is kept when all the text in it is that table's, but for a heading without tags, as LibreOffice repeats one after a page break. It
        gives way when it takes in other text. The k-th cell of a row with the most cells is the k-th column, after a column of labels that such rows leave empty; an edge lies halfway between the text on either side of it, or on a
        rule drawn near it."""
        found = {}
        for l in self.upright:
            k = max((k for k, t in enumerate(l.tags) if t[1] == "Table"), default=None)
            row = next((t for t in l.tags[k:] if t[1] == "TR"), None) if k is not None else None
            cell = next((t for t in l.tags[k:] if t[1] in ("TD", "TH")), None) if row else None
            if cell:
                found.setdefault(l.tags[k], {}).setdefault(row, {}).setdefault(cell, []).append(l)
        box = lambda ls: (min(l.x0 for l in ls), min(l.y0 for l in ls), max(l.x1 for l in ls), max(l.y1 for l in ls))
        out = []
        for rows in found.values():
            mine = {id(l) for r in rows.values() for ls in r.values() for l in ls}
            rows = sorted((list(r.values()) for r in rows.values()), key=lambda r: min(l.y0 for ls in r for l in ls))
            rows[-1] = without_foot(rows[-1])
            bbox = box([l for r in rows for ls in r for l in ls])
            rows = [sorted(map(box, r)) for r in rows]
            n = max(len(r) for r in rows)
            agrees = lambda t: overlap(bbox, t.bbox) > 0 and all(id(l) in mine or not l.tags and l.y1 <= bbox[1] for l in self.upright if inside(l.bbox, t.bbox, 0.5))     # its empty cells have no tagged text
            if len(rows) < 2 or n < 2 or any(map(agrees, self.tbls)) or any(id(l) not in mine and overlap(l.bbox, bbox) > 0 for l in self.upright):
                continue
            full = [r for r in rows if len(r) == n]
            lo = [min(r[k][0] for r in full) for k in range(n)]
            hi = [max(r[k][2] for r in full) for k in range(n)]
            labels = [c for r in rows for c in r if c[2] < lo[0]]
            if labels:
                n, lo, hi = n + 1, [min(c[0] for c in labels)] + lo, [max(c[2] for c in labels)] + hi
            xs = [lo[0] - 4] + [(hi[k - 1] + lo[k]) / 2 if hi[k - 1] < lo[k] else lo[k] - 1 for k in range(1, n)] + [hi[-1] + 4]
            tops, bottoms = [min(c[1] for c in r) for r in rows], [max(c[3] for c in r) for r in rows]
            ys = [tops[0] - 3] + [(b + t) / 2 for b, t in zip(bottoms, tops[1:])] + [bottoms[-1] + 3]
            if any(b <= a for a, b in zip(xs, xs[1:])) or any(b <= a for a, b in zip(ys, ys[1:])):
                continue                                   # rows that overlap or columns out of order: the tags do not describe a grid
            across = [(a, b) for o, pos, a, b, *_ in self.segments if o == "h" and ys[0] - 4 <= pos <= ys[-1] + 4 and a < xs[-1] and b > xs[0]]
            across += [(r.x0, r.x1) for r, *_ in self.shapes if r.y0 < ys[-1] and r.y1 > ys[0] and r.x0 < xs[-1] and r.x1 > xs[0] and r.width < 0.95 * self.w]
            if across:                                     # the rules and fills drawn across the rows are the table's width, wider than its text
                xs[0], xs[-1] = min([xs[0]] + [a for a, _ in across]), max([xs[-1]] + [b for _, b in across])
            frame = (xs[0], ys[0], xs[-1], ys[-1])
            xs, ys = self.rule_edges(xs, "v", frame), self.rule_edges(ys, "h", frame)
            if len(xs) != n + 1 or len(ys) != len(rows) + 1:
                continue
            cells = []
            for i, r in enumerate(rows):
                for c in r:
                    c0 = min(n - 1, max(0, sum(e <= c[0] + 1 for e in xs) - 1))
                    c1 = min(n, max(c0 + 1, sum(e < c[2] - 1 for e in xs)))
                    cells.append(dict(c0=c0, c1=c1, r0=i, r1=i + 1, bbox=(xs[c0], ys[i], xs[c1], ys[i + 1]), raw=(xs[c0], ys[i], xs[c1], ys[i + 1]), items=[], fill=None, borders={}))
            if any(a["r0"] == b["r0"] and b["c0"] < a["c1"] for a, b in zip(cells, cells[1:])):
                continue                                   # the PDF holds nothing for an empty cell, so the texts of a row can land in one column
            out.append(Tbl((xs[0], ys[0], xs[-1], ys[-1]), xs, ys, cells))
        self.tbls = [t for t in self.tbls if not any(overlap(t.bbox, o.bbox) > 0 for o in out)] + out

    def open_columns(self, xs, ys):
        """Where the rules above and below a table begin and end when they run past its first or last vertical rule with text there: a column of labels or figures that has no
        rule at its side, as in a LaTeX table set l|cc. None for a side that has no such column."""
        ruled = [(a, b) for o, pos, a, b, *_ in self.segments if o == "h" and (abs(pos - ys[0]) <= 2 or abs(pos - ys[-1]) <= 2)]
        lines = [l for l in self.upright if ys[0] <= l.y0 and l.y1 <= ys[-1]]
        lefts, rights = [a for a, b in ruled if a < xs[0] - 8 and b >= xs[0]], [b for a, b in ruled if b > xs[-1] + 8 and a <= xs[-1]]
        lead, end = min(lefts, default=0), max(rights, default=0)
        labels = [l for l in lines if lead - 2 <= l.x0 and l.x1 <= xs[0] + 2]
        figures = [l for l in lines if xs[-1] + 2 < l.x1 <= end + 2]
        return lead if len(lefts) >= 2 and len(labels) >= 2 else None, end if len(rights) >= 2 and len(figures) >= 2 else None

    def split_cells(self, t):
        """A cell that spans several columns only because one fill ran across them, as the shading of a row does, is a cell for each column when its text stands in two or more of them
        and none of it crosses a column edge. A heading that reads on across an edge, with no more than a word space there, crosses it."""
        out = []
        for c in t.cells:
            cols = range(c["c0"], c["c1"])
            if len(cols) > 1 and c["r1"] - c["r0"] == 1:
                cut = [cut_at_cells(l, [dict(bbox=(t.xs[k], c["bbox"][1], t.xs[k + 1], c["bbox"][3])) for k in cols])
                       for l in self.upright if inside(l.bbox, c["bbox"], 1.0)]
                runs_on = any(b.x0 - a.x1 < 0.6 * a.size and not (a.text.endswith(" ") or b.text.startswith(" ")) for parts in cut for a, b in zip(parts, parts[1:]))
                home = [{k for k in cols if t.xs[k] - 0.5 <= p.x0 and p.x1 <= t.xs[k + 1] + 2} for parts in cut for p in parts]
                if not runs_on and all(home) and len(set().union(*home)) >= 2:
                    out += [dict(c, c0=k, c1=k + 1, bbox=(t.xs[k], c["bbox"][1], t.xs[k + 1], c["bbox"][3]), raw=(t.xs[k], c["raw"][1], t.xs[k + 1], c["raw"][3]), items=[], borders={}) for k in cols]
                    continue
            out.append(c)
        return out

    def rule_edges(self, edges, o, box):
        """Cell edges moved onto the rules drawn within 8 pt of them. Word draws a shaded cell as a fill the size of the cell and another inset by the cell's padding, so the
        fills alone give a column on each side of every rule; edges that end up closer than 3 pt are one, and a column narrower than 12 pt with no text in it is not a column."""
        x0, y0, x1, y1 = box
        lo, hi, a0, a1 = (x0, x1, y0, y1) if o == "v" else (y0, y1, x0, x1)
        rules = cluster([pos for so, pos, a, b, w, color, d in self.segments if so == o and lo - 2 <= pos <= hi + 2 and b - a >= 8 and min(b, a1) - max(a, a0) >= 8], 1.0)
        out = cluster([min((r for r in rules if abs(r - e) <= 8), key=lambda r: abs(r - e), default=e) for e in edges], 3.0)
        if o == "h":
            return out
        texts = [(l.x0 + l.x1) / 2 for l in self.upright if y0 <= l.y0 and l.y1 <= y1]
        kept = out[:1]
        for e in out[1:]:
            if e - kept[-1] >= 12 or any(kept[-1] <= t <= e for t in texts):
                kept.append(e)
            elif e is out[-1]:
                kept[-1] = e
        return kept

    def aligned_tables(self):
        """Tables drawn with no grid: three or more rows of text that stand at the same left edges and that the PDF wrote as one block."""
        grid = [t.bbox for t in self.tbls]
        blocks = {}
        for l in self.upright:
            if l.block is not None and not l.marker and not any(inside(l.bbox, g, 1.0) for g in grid):
                blocks.setdefault(l.block, []).append(l)
        return [t for lines in blocks.values() for t in self.table_runs(lines)]

    def table_runs(self, lines):
        columns = [x for x in cluster([l.x0 for l in lines], 2.0) if sum(abs(l.x0 - x) <= 2.0 for l in lines) >= 3]
        col = lambda l: next((i for i, x in enumerate(columns) if abs(l.x0 - x) <= 2.0), None)
        others = [o for o in self.upright if o not in lines]
        runs, run = [], []
        for r in base_rows(lines):
            if len(r) >= 2 and all(col(l) is not None for l in r) and all(b.x0 - a.x1 > 2 for a, b in zip(r, r[1:])):
                if run and r[0].y0 - max(l.y1 for l in run[-1]) > 0.7 * r[0].size:
                    runs.append(run)
                    run = []
                run.append(r)
            elif (run and len(r) == 1 and col(r[0]) and r[0].y0 - max(l.y1 for l in run[-1]) <= 0.4 * r[0].size
                  and not any(o.x1 < r[0].x0 and abs(o.base - r[0].base) <= 0.3 * r[0].size for o in others)):
                run[-1].append(r[0])                              # the second line of a cell
            else:
                runs.append(run)
                run = []
        runs.append(run)
        tables = []
        while runs:
            run = runs.pop()
            used = sorted({col(l) for r in run for l in r})
            if len(run) < 3 or len(used) < 2:
                continue
            xs = [columns[i] for i in used]
            over = next((i for i, r in enumerate(run) if any(k + 1 < len(used) and l.x1 > xs[k + 1] + 1 for l in r for k in [used.index(col(l))])), None)
            if over is not None:                                  # a line that runs into the next column cannot be a cell of this table
                runs += [run[:over], run[over + 1:]]
                continue
            end = max(l.x1 for r in run for l in r if col(l) == used[-1])
            edges = xs + [min(self.w - 2, end + 0.1 * (end - xs[-1]) + 4.0)]               # a stand-in font wider than the PDF's must not wrap the last column
            bases = [r[0].base for r in run]
            pitch = [b - a for a, b in zip(bases, bases[1:])]
            pitch.append(pitch[-1])
            line = min(pitch)
            ys = [min(l.base - line - l.desc * l.size for l in r if abs(l.base - r[0].base) <= 0.3 * l.size) for r in run]
            ys.append(ys[-1] + pitch[-1])
            cells = [dict(c0=k, c1=k + 1, r0=i, r1=i + 1, bbox=(edges[k], ys[i], edges[k + 1], ys[i + 1]), items=[l for l in r if col(l) == c], fill=None, borders={})
                     for i, r in enumerate(run) for k, c in enumerate(used)]
            tables.append(Tbl((edges[0], ys[0], edges[-1], ys[-1]), edges, ys, cells))
        return tables

    def table_art(self, t):
        """The drawings that a Word table paints for itself (its rules and cell colours), or None when they cannot be taken out of the page picture: a picture or
        figure under the table, a shape that runs out of it, or a colour the table does not paint. A shape that holds the whole table, such as a panel or the colour of
        the page, is not part of the table and stays."""
        if any(overlap(r, t.bbox) > 0 for r in [r for r, _ in self.imgs] + self.figs):
            return None
        painted = {c["fill"] for c in t.cells} | {b[1] for c in t.cells for b in c["borders"].values()}
        art = []
        for d in self.drawings:
            r = tuple(d["rect"])
            if overlap(r, t.bbox) <= 0 or (r[0] <= t.x0 + 2 and r[1] <= t.y0 + 2 and r[2] >= t.x1 - 2 and r[3] >= t.y1 - 2):
                continue
            shown = {rgb_hex(d[k]) for k, kind in (("fill", "f"), ("color", "s")) if kind in d["type"] and d.get(k)}
            if not (r[0] >= t.x0 - 2 and r[1] >= t.y0 - 2 and r[2] <= t.x1 + 2 and r[3] <= t.y1 + 2) or not shown <= painted or not {it[0] for it in d["items"]} <= {"re", "l", "qu"}:
                return None
            art.append(r)
        return art
