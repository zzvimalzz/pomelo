# SPDX-License-Identifier: AGPL-3.0-or-later
"""The columns of the parts of one table on several pages. Where no rule stands between two columns the converter sets the edge somewhere in the room between their texts, so
the parts can differ there and still be one table: then they share an edge that suits them all, and the text stays where it is. Lengths are in twips."""

from docx.oxml.ns import nsmap, qn

from .written import PARA, ROW, VAL, cells_of, grid_of, look_of, number, widest_line

SAME = 40                                 # how far apart the edges of two parts of one table may stand


def edges_of(table, page):
    """Where the edges of the columns stand on the sheet."""
    edges = [page.left + number(table, "w:tblPr/w:tblInd", "w:w") - padding(table)]
    for width in grid_of(table):
        edges.append(edges[-1] + width)
    return edges


def padding(table):
    return number(table, "w:tblPr/w:tblCellMar/w:left", "w:w")


def near(a, b):
    return abs(a - b) <= SAME


def same_columns(a, b):
    return len(a) == len(b) and all(map(near, a, b))


def same_sides(a, b):
    return len(a) == len(b) and near(a[0], b[0]) and near(a[-1], b[-1])


def alignment(para):
    jc = para.find("w:pPr/w:jc", nsmap)
    return jc.get(VAL) if jc is not None else "left"


def free_room(table, edges, looks, meter):
    """For each edge between two columns the room in which it could stand, from the end of the text on its left to the start of that on its right, or None where a rule stands."""
    pad, last = padding(table), len(edges) - 1
    room = [None if look_of(table, looks)[0] else [edges[0], edges[-1]] for _ in edges]
    for row in table.iterfind(ROW):
        for cell, k, span in cells_of(row):
            for side, edge in (("left", k), ("right", k + span)):
                rule = cell.find("w:tcPr/w:tcBorders/w:" + side, nsmap)
                if rule is not None and rule.get(VAL) != "nil":
                    room[edge] = None
            a, b = edges[k] + pad, edges[k + span] - pad
            for para in cell.iterfind(PARA):
                wide = widest_line(para, (b - a - number(para, "w:pPr/w:ind", "w:left") - number(para, "w:pPr/w:ind", "w:right")) / 20, meter) * 20
                if not wide:
                    continue
                left = a + number(para, "w:pPr/w:ind", "w:left")
                right = b - number(para, "w:pPr/w:ind", "w:right")
                if alignment(para) == "right":
                    left = right - wide
                elif alignment(para) == "center":
                    left, right = (left + right - wide) / 2, (left + right + wide) / 2
                else:
                    right, left = left + wide, left - number(para, "w:pPr/w:ind", "w:hanging")
                if room[k]:
                    room[k][1] = min(room[k][1], left - pad)
                if room[k + span]:
                    room[k + span][0] = max(room[k + span][0], right + pad)
    room[0] = room[last] = None
    return room


class Columns:
    """The edges that suit a part of a table and those before it, which `above` holds in the same way."""

    def __init__(self, table, own, above=None, edges=None, room=None):
        self.table, self.own, self.above, self.edges, self.room = table, own, above, edges or own, room

    def parts(self):
        part = self
        while part:
            yield part
            part = part.above

    def add(self, table, page, looks, meter):
        """The same with one more part, or None when no edges suit it as well."""
        new = Columns(table, edges_of(table, page), self, self.edges, self.room)
        if not self.room and same_columns(self.edges, new.own):
            return new
        if not same_sides(self.edges, new.own):
            return None
        rooms = [self.room] if self.room else [free_room(part.table, part.own, looks, meter) for part in self.parts()]
        rooms.append(free_room(table, new.own, looks, meter))
        new.room = [None if None in at else (max(a for a, _ in at), min(b for _, b in at)) for at in zip(*rooms)]
        new.edges = [e if room is None else round(min(max(e, room[0]), room[1])) for e, room in zip(self.edges, new.room)]
        fit = all(near(e, own) if room is None else room[0] <= room[1] + SAME for e, own, room in zip(new.edges, new.own, new.room))
        return new if fit else None

    def settle(self):
        """Gives every part the edges that suit them all."""
        for part in self.parts():
            moved = not same_columns(part.own, self.edges)
            for col, a, b in zip(part.table.iterfind("w:tblGrid/w:gridCol", nsmap), self.edges, self.edges[1:]):
                col.set(qn("w:w"), str(b - a))
            for cell, k, span in (at for row in part.table.iterfind(ROW) for at in cells_of(row)):
                cell.find("w:tcPr/w:tcW", nsmap).set(qn("w:w"), str(self.edges[k + span] - self.edges[k]))
                for para in cell.iterfind(PARA) if moved else ():
                    keep_place(para, self.edges[k] - part.own[k], part.own[k + span] - self.edges[k + span])


def keep_place(para, left, right):
    """Keeps the text of a cell where it stood on the sheet when the left edge of the cell moves in by `left` and its right edge by `right`."""
    ind = para.get_or_add_pPr().get_or_add_ind()
    a, b = int(ind.get(qn("w:left")) or 0) - left, int(ind.get(qn("w:right")) or 0) - right
    if alignment(para) == "center" and min(a, b) < 0:
        a, b = a - min(a, b), b - min(a, b)
    for side, value in (("left", a), ("right", b)):
        ind.set(qn("w:" + side), str(max(0, value)))
