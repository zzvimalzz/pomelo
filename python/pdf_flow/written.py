# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reads back the pages the converter wrote: the tables on them, and how tall Word sets them. Lengths are in twips."""

import re

from docx.oxml.ns import nsmap, qn

from pdf_fonts import line_height

VAL, TBL, ROW, CELL, PARA, SECT = (qn("w:" + n) for n in ("val", "tbl", "tr", "tc", "p", "sectPr"))
SHOWN = [qn("w:" + n) for n in ("t", "br", "pBdr", "footnoteReference")]


def number(el, path, attr="w:val"):
    found = el.find(path, nsmap)
    return int(found.get(qn(attr)) or 0) if found is not None else 0


def is_table(el):
    """True for a table of the PDF that stands in the flow; a box or a row of columns is a Word table too, but has no style."""
    return el.tag == TBL and el.find("w:tblPr/w:tblStyle", nsmap) is not None and el.find("w:tblPr/w:tblpPr", nsmap) is None


def last_table(page):
    """The table that the text of a page ends with."""
    for el in reversed(page.items):
        if el.tag == TBL:
            return el if is_table(el) else None
        if next(el.iter(*SHOWN), None) is not None:
            return None


def row_height(row):
    return number(row, "w:trPr/w:trHeight")


def grid_of(table):
    return [int(c.get(qn("w:w"))) for c in table.iterfind("w:tblGrid/w:gridCol", nsmap)]


def look_of(table, looks):
    return looks[int(table.find("w:tblPr/w:tblStyle", nsmap).get(VAL).removeprefix("PDFTable")) - 1]


def cells_of(row):
    """(cell, its first column, the columns it takes) for the cells of a row."""
    k = 0
    for cell in row.iterfind(CELL):
        span = number(cell, "w:tcPr/w:gridSpan") or 1
        yield cell, k, span
        k += span


def lines_in(para, room, meter):
    """The lines Word breaks a paragraph into in `room` points, the height of the tallest font in it, and how wide its widest line is."""
    hanging = 0 if para.find("w:pPr/w:numPr", nsmap) is not None else number(para, "w:pPr/w:ind", "w:hanging")     # the mark of a list item fills it
    lines, done, word, tall, widest = 1, (number(para, "w:pPr/w:ind", "w:firstLine") - hanging) / 20, 0.0, 0.0, 0.0
    base, half = meter.base
    for run in [r for el in para for r in (el if el.tag == qn("w:hyperlink") else (el,)) if r.tag == qn("w:r")]:
        pr = run.rPr
        fonts = pr.find(qn("w:rFonts")) if pr is not None else None
        family = fonts.get(qn("w:ascii")) if fonts is not None else base or "Arial"
        size = (number(run, "w:rPr/w:sz") or half) / 2
        bold, italic = (pr is not None and pr.find(qn("w:" + n)) is not None for n in "bi")
        span = {"font": family, "flags": 16 * bold + 2 * italic, "size": size}
        spread, scale = number(run, "w:rPr/w:spacing") / 20, (number(run, "w:rPr/w:w") or 100) / 100
        if "".join(run.itertext()).strip():                          # Word does not count the font of a blank
            tall = max(tall, (line_height(family, bold, italic) or 1.2) * size)
        for el in run:
            if el.tag == qn("w:br"):
                lines, done, word = lines + 1, 0.0, 0.0
            elif el.tag == qn("w:tab"):
                done, word = done + word + size, 0.0
            elif el.tag == qn("w:t"):
                for piece in re.findall(r"\s+|[^\s-]*-|[^\s-]+", el.text or ""):
                    wide = (meter.width(dict(span, text=piece), piece, size) or 0.5 * size * len(piece)) * scale + spread * len(piece)
                    if piece.isspace():
                        done, word = done + word + wide, 0.0
                        continue
                    word += wide
                    if done + word > room + 1 and done > 0:                # a point more than the cell has: the converter fits a line to its cell more closely than text can be measured
                        lines, done = lines + 1, 0.0
                    widest = max(widest, done + word)
                    if piece.endswith("-"):
                        done, word = done + word, 0.0
    if not tall:                                                      # the mark of a paragraph without text has a font too
        tall = (line_height(base or "Arial", False, False) or 1.2) * (number(para, "w:pPr/w:rPr/w:sz") or half) / 2
    return lines, tall, widest


def widest_line(para, room, meter):
    return lines_in(para, room, meter)[2]


def para_height(para, width, meter):
    """How tall Word sets a paragraph with the space before it, in twips."""
    spacing = para.find("w:pPr/w:spacing", nsmap)
    line, rule = number(para, "w:pPr/w:spacing", "w:line") or 240, spacing.get(qn("w:lineRule")) if spacing is not None else None
    room = width - number(para, "w:pPr/w:ind", "w:left") - number(para, "w:pPr/w:ind", "w:right")
    count, tall, _ = lines_in(para, room / 20, meter)
    pitch = {"exact": line, "atLeast": max(line, tall * 20)}.get(rule, tall * 20 * line / 240)
    pictures = sum(int(e.get("cy")) / 635 for e in para.iterfind("w:r/w:drawing/wp:inline/wp:extent", nsmap))
    return number(para, "w:pPr/w:spacing", "w:before") + max(count * pitch, pictures)


def rule_size(cell, side, rule):
    """The size of the rule at a side of a cell, in eighths of a point: its own, or that of the table's style."""
    own = cell.find("w:tcPr/w:tcBorders/w:" + side, nsmap)
    return int(own.get(qn("w:sz")) or 0) if own is not None else rule[0] if rule else 0


def table_height(table, looks, meter):
    """How tall Word sets a table, in twips: a row grows with its text, and stands between the middles of the rules above and below it, whichever row they belong to."""
    grid, pad = grid_of(table), number(table, "w:tblPr/w:tblCellMar/w:left", "w:w")
    rule = look_of(table, looks)[0] if is_table(table) else None
    total, edge = 0, 0
    for row in table.iterfind(ROW):
        height, above, below = row_height(row), 0, 0
        for cell, k, span in cells_of(row):
            above, below = max(above, rule_size(cell, "top", rule)), max(below, rule_size(cell, "bottom", rule))
            if cell.find("w:tcPr/w:vMerge", nsmap) is None and cell.find(TBL) is None:
                height = max(height, sum(para_height(p, sum(grid[k:k + span]) - 2 * pad, meter) for p in cell.iterfind(PARA)))
        total += height + max(edge, above) / 8 * 20
        edge = below
    return total + edge / 8 * 20


def text_height(items, width, looks, meter):
    """How tall Word sets paragraphs and tables one under another, in twips. What is placed on the sheet takes no room."""
    total = 0
    for el in items:
        if el.tag == TBL and el.find("w:tblPr/w:tblpPr", nsmap) is None:
            total += table_height(el, looks, meter)
        elif el.tag == PARA and el.find("w:pPr/w:framePr", nsmap) is None:
            total += para_height(el, width, meter)
    return total


def foot_of(page, looks, meter):
    """How far down the sheet Word sets the text of a page, or its last table when the page ends with one, in twips."""
    tail = last_table(page)
    items = page.items if tail is None else page.items[:page.items.index(tail) + 1]
    return round(page.top + text_height(items, page.size[0] - page.left - page.right, looks, meter))
