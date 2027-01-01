# SPDX-License-Identifier: AGPL-3.0-or-later
"""The boxes, bars and chips that lie over the tables of a page."""

import math
from bisect import bisect_left, bisect_right

import pymupdf

from .common import area, inside, is_white, overlap, rgb_hex
from .grounds import same_colour
from .lines import merge_rows
from .markers import attach_markers
from .shapes import Box, rect_shapes


class PageCovers:
    def boxes_over_grids(self):
        """The filled boxes with text that are drawn over a grid: a rule of it runs on under an edge of the box where no other rule meets that edge, as one would at the edge
        of a cell. A box as high as its one line of text is a bar, such as an event over the days of a calendar, when the page shows both its ends: a chip that is cut off
        at the edge of its cell only reaches under the next one. The boxes of the same height and corners inside a cell are bars as well."""
        place = lambda s: s[1]
        rules = {o: sorted((s for s in self.segments if s[0] == o), key=place) for o in "hv"}
        between = lambda o, lo, hi: rules[o][bisect_left(rules[o], lo, key=place):bisect_right(rules[o], hi, key=place)]

        def over_grid(r, drawn):
            for o, cross, lo, hi, *ends in (("v", "h", r.x0, r.x1, r.y0, r.y1), ("h", "v", r.y0, r.y1, r.x0, r.x1)):
                for _, at, a, b, _, _, d in between(o, lo + 3, hi - 3):
                    under = [e for e in ends if a < e - 3 and e + 3 < b]
                    if under and d["seqno"] < drawn:
                        met = [pos for _, pos, c0, c1, _, _, by in between(cross, a - 2, b + 2) if by["seqno"] < drawn and c0 - 2 <= at <= c1 + 2]
                        if len(met) >= 2 and any(all(abs(e - pos) > 3 for pos in met) for e in under):
                            return True
            return False

        middle = lambda l: (l.y0 + l.y1) / 2
        lines = sorted(self.upright, key=middle)

        def boxes(drawings):
            for d in drawings:
                for r, fill, border, dashed in rect_shapes([d]):
                    box = Box(tuple(r), fill, border, dashed)
                    box.radius, box.drawn = self.radii.get(tuple(round(v) for v in r), 0.0), d["seqno"]
                    held = [l.size for l in lines[bisect_left(lines, r.y0, key=middle):bisect_right(lines, r.y1, key=middle)] if box.carries(l)]
                    box.bar = len(held) == 1 and r.height <= 1.9 * held[0]
                    if box.bar or held and r.height > 1.9 * max(held):
                        yield box

        def whole(b):
            w, h, n, pixels = self.render72()
            at = [(int((b.y0 + b.y1) / 2) * w + int(x)) * n for x in (b.x0 + 1.5, b.x1 - 1.5) if 0 <= x < w and 0 <= (b.y0 + b.y1) / 2 < h]
            return b.fill and len(at) == 2 and all(same_colour(pixels[i:i + 3], int(b.fill, 16)) for i in at)

        def in_cell(r, drawn):
            for o, lo, hi, a, z in (("v", r.y0, r.y1, r.x0, r.x1), ("h", r.x0, r.x1, r.y0, r.y1)):
                ruled = lambda found: any(s[2] <= lo and hi <= s[3] and s[6]["seqno"] < drawn for s in found)
                if ruled(between(o, a - 1, a + 1)) or ruled(between(o, z - 1, z + 1)) or not ruled(reversed(between(o, -math.inf, a))) or not ruled(between(o, z, math.inf)):
                    return False
            return True
        like = lambda b: (round(b.y1 - b.y0), round(b.radius))
        filled = [d for d in self.drawings if "f" in d["type"] and (d.get("fill_opacity") if d.get("fill_opacity") is not None else 1) >= 0.85]
        over = [d for d in filled if over_grid(d["rect"], d["seqno"])]
        self.find_chips(in_cell)
        out = [b for b in boxes(over) if not b.bar or whole(b)]
        bars, crossing = {like(b) for b in out if b.bar}, {id(d) for d in over}
        inner = [d for d in filled if id(d) not in crossing and in_cell(d["rect"], d["seqno"])] if bars else []
        return out + [b for b in boxes(inner) if b.bar and like(b) in bars]

    def find_chips(self, in_cell):
        """The fills that end right beside a word or two inside a cell, as the ground of code does on a web page. Where such words wrap, the whole ground is drawn on each of their
        lines and cut to the piece that belongs there: the shape becomes that piece."""
        top = lambda s: s["bbox"][1]
        spans = sorted((s for l in self.upright for s in l.spans if s["text"].strip()), key=top)
        held = lambda r: [s for s in spans[bisect_left(spans, r.y0 - 0.5 * r.height, key=top):bisect_left(spans, r.y1, key=top)] if inside(s["bbox"], r, 0)]
        cuts, seen = None, {}
        for d in self.drawings:
            r = d["rect"]
            words = held(r) if d["type"] == "f" else []
            if not words or r.height > 1.9 * max(s["size"] for s in words):
                continue
            cuts = cuts or self.cuts()
            part = pymupdf.Rect(r)
            for cut in cuts.get(d["seqno"], []):
                part &= cut
            words = held(part)
            if words and max(min(s["bbox"][0] for s in words) - part.x0, part.x1 - max(s["bbox"][2] for s in words)) <= 0.6 * words[0]["size"] and in_cell(part, d["seqno"]):
                seen[id(r)] = part
        self.chips = {**seen, **{id(part): part for part in seen.values()}}
        self.shapes = [(seen.get(id(r), r), *look) for r, *look in self.shapes]

    def box_under(self, it):
        """The box over a table that a line or a picture stands on, or None."""
        return next((b for b in reversed(self.over) if b.carries(it)), None)

    def tables_under_boxes(self):
        """The tables of the page. A box that lies over one, with all that is drawn on it, is set aside meanwhile: the finder would take its edges for edges of cells."""
        self.over = self.boxes_over_grids()
        if not self.over:
            return self.tables()
        drawings, segments, shapes, upright, used = self.drawings, self.segments, self.shapes, self.upright, self.used_segments
        within = lambda r, b: r.x0 >= b.x0 - 1 and r.y0 >= b.y0 - 1 and r.x1 <= b.x1 + 1 and r.y1 <= b.y1 + 1
        aside = {id(d["rect"]) for d in drawings if any(d["seqno"] >= b.drawn and within(d["rect"], b) for b in self.over)}
        kept = [i for i, s in enumerate(segments) if id(s[6]["rect"]) not in aside]
        self.drawings = [d for d in drawings if id(d["rect"]) not in aside]
        self.segments, self.used_segments = [segments[i] for i in kept], set()
        self.shapes = [sh for sh in shapes if id(sh[0]) not in aside]
        self.upright = [l for l in upright if not self.box_under(l)]
        self.tables()
        self.upright += [l for l in upright if self.box_under(l)]
        self.over = [b for b in self.over if any(overlap(b.bbox, t.bbox) > 0 for t in self.tbls)]
        boxes, left = [b.bbox for b in self.over], {id(sh) for sh in self.shapes}
        self.shapes = [sh for sh in shapes if id(sh) in left or id(sh[0]) in aside and tuple(sh[0]) not in boxes]
        self.drawings, self.segments, self.used_segments = drawings, segments, used | {kept[i] for i in self.used_segments}

    def uncover(self):
        """The text that a box over a table hides goes back to the cells of the table, where it shows once the box is moved."""
        cells = [c["bbox"] for t in self.tbls for c in t.cells]
        covered = lambda l, b: overlap(l.bbox, b.bbox) >= 0.9 * area(l.bbox) and all(s.get("alpha", 255) and s.get("drawn", b.drawn) < b.drawn for s in l.spans if s["text"].strip())
        under = [l for l in self.hidden_lines if any(covered(l, b) for b in self.over) and any(inside(l.bbox, c, 0) for c in cells)]
        for s in [s for l in under for s in l.spans]:
            s.pop("hidden", None)
        self.hidden_lines = [l for l in self.hidden_lines if l not in under]
        self.upright += attach_markers(merge_rows(under, self.shapes))

    def edge_bars(self):
        """A filled bar at most 6 pt thick along the whole of one edge of a box, such as the coloured side of a callout, is that side's border."""
        self.bar_rects = []
        for d in self.drawings:
            f, r = d.get("fill"), d["rect"]
            opacity = d.get("fill_opacity") if d.get("fill_opacity") is not None else 1
            if not f or is_white(f) or "f" not in d["type"] or opacity < 0.85 or [it[0] for it in d["items"]] != ["re"]:
                continue
            thick = min(r.width, r.height)
            if not 0.5 <= thick <= 6 or max(r.width, r.height) < 14:
                continue
            for bx in self.box_items:
                across = (r.y0 - bx.y0, r.y1 - bx.y1), (r.x0 - bx.x0, r.x1 - bx.x1)
                sides = (("left", r.width <= 6, r.x0 - bx.x0, r.x1 - bx.x0, across[0], "x0", r.x0), ("right", r.width <= 6, r.x1 - bx.x1, r.x0 - bx.x1, across[0], "x1", r.x1),
                         ("top", r.height <= 6, r.y0 - bx.y0, r.y1 - bx.y0, across[1], "y0", r.y0), ("bottom", r.height <= 6, r.y1 - bx.y1, r.y0 - bx.y1, across[1], "y1", r.y1))
                for side, thin, inner, outer, ends, edge, at in sides:
                    if thin and side not in bx.edges and max(abs(v) for v in ends) <= 1.5 and min(abs(inner), abs(outer)) <= 1:
                        if abs(inner) > 1:
                            setattr(bx, edge, at)                     # the bar stands just outside the box, which then reaches out to it
                        bx.edges[side] = (thick, rgb_hex(f))
                        self.bar_rects.append(tuple(r))
                        break
                else:
                    continue
                break
