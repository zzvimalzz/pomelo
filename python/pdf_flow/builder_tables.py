# SPDX-License-Identifier: AGPL-3.0-or-later
"""Writes the tables and the boxes."""

from pdf_spans import hexcolor

from .builder_columns import late
from .common import cluster, tw
from .lines import base_rows, is_bold
from .shapes import SIDES, Box, Tbl, rule_key, table_look


class Tables:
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
