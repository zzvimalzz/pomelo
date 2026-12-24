# SPDX-License-Identifier: AGPL-3.0-or-later
"""Makes one Word table of a table that runs over page breaks, once every page is written: the pages it stands on become one section, whose bottom margin makes Word
break the table after the rows the PDF breaks it after. Where that cannot be sure, the pages stay as they are and the log says why."""

import re
from types import SimpleNamespace

from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, nsmap, qn

from .shapes import SIDES
from .written import CELL, PARA, ROW, SECT, SHOWN, TBL, VAL, cells_of, foot_of, grid_of, is_table, last_table, look_of, number, row_height

SAME = 40                                 # twips: how far apart the edges of two parts of one table may stand
TOPS = 60                                 # twips: the same for the tops of their pages, where one starts with text, which is measured less closely than a rule
TOUCH = 100                               # twips: the most room between a header and its table when they were read as two
SLACK = 40                                # twips: the least range of bottom margins that is safe against the rounding of row heights
SPARE = 280                               # twips the text of a page keeps free above the bottom margin, as convert_page leaves them


def pages_of(body, ends):
    """The pages of the document, each with the elements of its body, the last of which closes it, and its first section."""
    pages, held, count = [], [], 0
    for el in body:
        sect = el if el.tag == SECT else el.find(f"{qn('w:pPr')}/{SECT}")
        if el.tag != SECT:
            held.append(el)
        if sect is None:
            continue
        if sect.find(qn("w:type")).get(VAL) == "continuous":
            pages[-1].sections += 1
            pages[-1].items += held
        else:
            size = sect.find(qn("w:pgSz"))
            margins = sect.find(qn("w:pgMar"))
            pages.append(SimpleNamespace(items=held, sect=sect, sections=1, at=count, size=(int(size.get(qn("w:w"))), int(size.get(qn("w:h")))), margins=margins,
                                         **{k: int(margins.get(qn("w:" + k))) for k in ("top", "left", "right")}, end=round((ends[len(pages)] or 0) * 20)))
        held = []
        count += 1
    return pages


def edges_of(table, page):
    """Where the edges of the columns stand on the sheet."""
    edges = [page.left + number(table, "w:tblPr/w:tblInd", "w:w") - number(table, "w:tblPr/w:tblCellMar/w:left", "w:w")]
    for width in grid_of(table):
        edges.append(edges[-1] + width)
    return edges


def given(look, r, k):
    """The (fill, colour, bold) that the table's style gives the cell in row r and column k."""
    _, _, head, stripes, first = look
    by = [part for part in (head if r == 0 else None, first if k == 0 else None) if part]
    start = 1 if head else 0
    fill = next((part[0] for part in by if part[0]), None) or (stripes[(r - start) % 2] if stripes and r >= start else None)
    return fill, next((part[1] for part in by if part[1]), None), any(part[2] for part in by)


def runs_of(cell):
    return [run for para in cell.iterfind(PARA) for run in para.iter(qn("w:r")) if run.find(qn("w:t")) is not None]


def words(row):
    return [" ".join("".join(t.text or "" for t in cell.iter(qn("w:t"))).split()) for cell in row.iterfind(CELL)]


def shown(row, look, r):
    """The text of a row's cells with their fill, colour and weight as they show, whether the cell or the table's style gives them."""
    out = []
    for (cell, k, _), text in zip(cells_of(row), words(row)):
        fill, color, bold = given(look, r, k)
        shd = cell.find("w:tcPr/w:shd", nsmap)
        out.append((text, shd.get(qn("w:fill")) if shd is not None else fill or "auto",
                    {(run.rPr.color.get(VAL) if run.rPr.color is not None else color, bool(run.rPr.b is not None or bold)) for run in runs_of(cell)}))
    return out


def dress(cells):
    """The looks among the cells of a row, as `shown` gives them, that have text."""
    return {(fill, *ink) for text, fill, inks in cells if text for ink in inks}


def is_header(row):
    return row.find("w:trPr/w:tblHeader", nsmap) is not None


def repeated(table, part, looks):
    """How many rows at the top of a later part are the header of the table again. A row after the first counts only when a cell of the header reaches into it or it looks
    like the first, for a row of data can be the same twice."""
    rows, again = table.findall(ROW), part.findall(ROW)
    if not is_header(rows[0]):
        return 0
    old, new = look_of(table, looks), look_of(part, looks)
    n = 0
    for r, (a, b) in enumerate(zip(rows, again)):
        cells = shown(a, old, r)
        if cells != shown(b, new, r) or not any(text for text, *_ in cells):
            break
        if r and dress(cells) != dress(shown(rows[0], old, 0)) and not any(m.get(VAL) != "restart" for m in a.iterfind(".//w:vMerge", nsmap)):
            break
        n += 1
    return n


def next_part(page, table, looks):
    """The table that a page starts with and the rows there that are the header of `table` again, or None. The header can also be a row of columns that touches the table, for
    the rules of some PDFs do not make one grid of the two."""
    head = page.items[0]
    if is_table(head):
        return head, head.findall(ROW)[:repeated(table, head, looks)]
    rows, first, part = head.findall(ROW), table.find(ROW), next((el for el in page.items[1:] if el.tag != PARA), None)
    if len(rows) == 1 and is_header(first) and words(rows[0]) == words(first) and part is not None and is_table(part) and 0 <= gap_above(page, part) <= TOUCH:
        return part, rows
    return None


def gap_above(page, part):
    """The room between a row at the top of the page and the table under it, or -1 when something stands there."""
    between = page.items[1:page.items.index(part)]
    return -1 if any(next(p.iter(*SHOWN, qn("w:drawing")), None) is not None for p in between) else sum(number(p, "w:pPr/w:spacing", "w:line") for p in between)


def same_furniture(a, b):
    """True for the same header and footer; a page number moves a little to the left where it gets a digit more."""
    place = re.compile(r'(?<= w:[xw]=")\d+')
    return all(place.sub("", x) == place.sub("", y) and all(abs(int(v) - int(w)) <= 120 for v, w in zip(place.findall(x), place.findall(y))) for x, y in zip(a, b))


def page_art(row):
    """The runs in a row that hold drawings placed on the sheet, which only hang there because the table starts the page."""
    return [d.getparent().getparent() for d in row.iterfind(".//wp:anchor[@layoutInCell='0']", nsmap)]


def why_apart(run, table, tail, page, part, again, states, looks, floor):
    """Why the table `tail` at the foot of the last page of `run` does not go on as `part` on the next page, or None. `table` is where it began, `again` the rows that
    repeat its header, `floor` how far down the sheet the text of a page of this size reaches in this document."""
    before = run[-1]
    if before.sections > 1 or page.sections > 1:
        return "a page has text in columns"
    if page.size != before.size:
        return "the pages have other sizes"
    if not same_furniture(states[page.at], states[run[0].at]):
        return "the pages have other headers or footers"
    a, b = edges_of(tail, before), edges_of(part, page)
    if len(a) != len(b) or any(abs(x - y) > SAME for x, y in zip(a, b)):
        return "the columns differ"
    if page.top - run[0].top > TOPS or len(run) > 1 and abs(page.top - run[1].top) > TOPS:
        return "the pages have other margins"
    if any(next(p.iter(qn("w:drawing")), None) is not None for p in before.items[before.items.index(tail) + 1:]):
        return "a picture stands at the end of the page"
    if any(next(el.iter(qn("w:footnoteReference")), None) is not None for el in before.items + page.items):
        return "a page has footnotes"
    first, rows = part.find(ROW), table.findall(ROW)
    if not again and is_header(first) and words(first) not in map(words, rows):
        dressed = dress(shown(first, look_of(part, looks), 0))
        others = [dress(shown(row, look_of(table, looks), r)) for r, row in enumerate(rows)]
        if dressed == others[0] if is_header(rows[0]) else dressed not in others:
            return "the second table has a header of its own"
    carried = [r for r in part.iterfind(ROW) if r not in again]
    if not carried:
        return "nothing but the header is on the next page"
    if before.end + row_height(carried[0]) < floor:
        return "the next row had room on the page"
    if any(sum(1 for _ in r.iter(qn("w:drawing"))) != len(page_art(r)) for r in again):
        return "a picture stands in the repeated header"
    if any(map(page_art, again)) and stand_for_art(carried, part, looks) is None:
        return "a picture has no cell to stand in"
    return None


def restyle(cell, look, r, k, new, at):
    """Gives a cell of row r and column k the look its own table's style gave it, where the style of the table it moves to, in row `at`, gives another."""
    pr = cell.find(qn("w:tcPr"))
    (fill, color, bold), (new_fill, new_color, new_bold) = given(look, r, k), given(new, at, k)
    borders, shd = pr.find(qn("w:tcBorders")), pr.find(qn("w:shd"))
    if look[0] != new[0]:
        if borders is None:
            borders = OxmlElement("w:tcBorders")
        for side in SIDES:
            edge = borders.find(qn("w:" + side))
            if edge is None:
                edge = OxmlElement("w:" + side, {VAL: "single", qn("w:sz"): str(look[0][0]), qn("w:space"): "0", qn("w:color"): look[0][1]} if look[0] else {VAL: "nil"})
            borders.append(edge)
        pr.append(borders)
    if shd is None and fill != new_fill:
        shd = OxmlElement("w:shd", {VAL: "clear", qn("w:color"): "auto", qn("w:fill"): fill or "auto"})
    if shd is not None:
        pr.append(shd)
    if look[1] != new[1]:
        margins = OxmlElement("w:tcMar")
        margins.extend(OxmlElement("w:" + side, {qn("w:w"): str(look[1]), qn("w:type"): "dxa"}) for side in ("left", "right"))
        pr.append(margins)
    for run in runs_of(cell):
        if run.rPr.b is None and bold != new_bold:
            run.rPr.get_or_add_b().val = bold
        if run.rPr.color is None and color != new_color:
            run.rPr.get_or_add_color().set(VAL, color or "auto")


def stand_for_art(rows, part, looks):
    """The properties of the first paragraph among the rows that drawings of the page can hang from: a filled cell would hide those that stand behind the text."""
    for r, row in enumerate(part.iterfind(ROW)):
        if row in rows and shown(row, look_of(part, looks), r)[0][1] == "auto":
            return row.find("w:tc/w:p/w:pPr", nsmap)
    return None


def move_rows(table, count, part, again, looks):
    """Puts the rows of a later part, less those that repeat the header, at the end of the table, which has `count` rows. Gives the rows it has then."""
    look, new, grid = look_of(part, looks), look_of(table, looks), grid_of(table)
    rows = part.findall(ROW)
    carried = [row for row in rows if row not in again]
    for run in [run for row in again for run in page_art(row)]:
        stand_for_art(carried, part, looks).addnext(run)
    for at, row in enumerate(carried, count):
        for cell, k, span in cells_of(row):
            cell.find("w:tcPr/w:tcW", nsmap).set(qn("w:w"), str(sum(grid[k:k + span])))
            restyle(cell, look, rows.index(row), k, new, at)
        pr = row.find(qn("w:trPr"))
        if at == count and pr.find(qn("w:cantSplit")) is None:              # or Word would begin the row in what is left of the page before
            pr.insert(0, OxmlElement("w:cantSplit"))
        mark = pr.find(qn("w:tblHeader"))
        if mark is not None:
            pr.remove(mark)
        table.append(row)
    return count + len(carried)


def shift(page, left, right):
    """Keeps the text of a page where it stood on the sheet when its section takes margins `left` and `right` twips narrower."""
    for el in page.items if abs(left) > 1 or abs(right) > 1 else ():
        if el.tag == TBL:
            ind = el.find("w:tblPr/w:tblInd", nsmap)
            ind.set(qn("w:w"), str(int(ind.get(qn("w:w"))) + left))
        elif el.tag == PARA and el.pPr is not None and el.pPr.find(qn("w:framePr")) is None:
            ind = el.pPr.get_or_add_ind()
            for side, more in (("left", left), ("right", right)):
                ind.set(qn("w:" + side), str(int(ind.get(qn("w:" + side)) or 0) + more))
            for tab in el.pPr.iterfind("w:tabs/w:tab", nsmap):
                tab.set(qn("w:pos"), str(int(tab.get(qn("w:pos"))) + left))


def merge(run, links, bottom, looks):
    """Makes one section of the pages of a run. `links`: for each page after the first the table that goes on there, its part on the page and the rows that repeat its header."""
    first, last, top = run[0], run[-1], run[1].top
    for page, before in zip(run[1:], run):
        shift(page, page.left - first.left, page.right - first.right)
        for el in before.items[before.items.index(last_table(before)) + 1:]:
            el.getparent().remove(el)
    grown = None
    for page, (table, part, again) in zip(run[1:], links):
        if table is not grown:
            grown, rows = table, table.findall(ROW)
            count = len(rows)
            for r, row in enumerate(rows):
                pr, mark = row.find(qn("w:trPr")), row.find("w:trPr/w:tblHeader", nsmap)
                if r < len(again) and mark is None:
                    pr.append(OxmlElement("w:tblHeader"))
                elif r >= len(again) and mark is not None:
                    pr.remove(mark)
        count = move_rows(table, count, part, again, looks)
        for el in page.items[:page.items.index(part) + 1]:
            el.getparent().remove(el)
    if first.top - top >= 20:
        first.items[0].addprevious(parse_xml(f'<w:p {nsdecls("w")}><w:pPr><w:spacing w:before="0" w:after="0" w:line="{first.top - top}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>'))
    for key, value in (("top", top), ("left", first.left), ("right", first.right), ("bottom", bottom)):
        last.margins.set(qn("w:" + key), str(value))


def fits(low, high):
    return high - low >= SLACK or low == 0 <= high


def longest_run(pages, i, apart, floors, states, looks, meter):
    """The pages from page i on that can be one section, its links as `merge` takes them and its bottom margin. Without links those pages stay as they are. Notes in `apart`
    why the page after them is not one of them."""
    run, links, good = [pages[i]], [], (0, 0)
    height = pages[i].size[1]
    low, high = 0, height                                                    # the bottom margins that keep every break so far
    foot = None                                                              # where Word ends the table on the last page of the run
    for k in range(i + 1, len(pages)):
        before, page = run[-1], pages[k]
        tail = last_table(before)
        if tail is None:
            break
        goes_on = links and tail is links[-1][1]
        table = links[-1][0] if goes_on else tail
        found = next_part(page, table, looks)
        if not found:
            break
        part, again = found
        apart[k] = why_apart(run, table, tail, page, part, again, states, looks, floors[page.size])
        if goes_on and len(again) != len(links[-1][2]):
            apart[k] = apart[k] or "the header is not repeated on every page"
        if apart[k]:
            break
        top = (run[1] if links else page).top
        if foot is None:
            moved = max(0, top - before.top)
            foot = foot_of(before, looks, meter) + moved
        carried = next(row for row in part.iterfind(ROW) if row not in again)
        low, high = max(low, height - foot - row_height(carried)), min(high, height - foot)
        if not fits(low, high) or foot - moved > before.end + SPARE:
            apart[k] = "the rows would not stay on their pages"
            break
        run.append(page)
        links.append((table, part, again))
        moved = top - page.top + sum(map(row_height, table.findall(ROW)[:len(again)])) - sum(map(row_height, again)) - gap_above(page, part)
        foot = foot_of(page, looks, meter) + moved
        free = max(0, height - max(page.end + moved, foot) - SPARE)
        if fits(low, min(high, free)):
            good = len(run), (low + min(high, free)) // 2
        else:
            apart[k] = "the last page would run over"
    count, bottom = good
    return (run[:count], links[:count - 1], bottom) if count else (run, [], 0)


def join(body, states, ends, looks, meter, log):
    """Joins the tables of `body` that run over a page break, and drops from `states`, the header and footer of each section, those of the sections that go. `ends`: how
    far down each page its text reaches, in points; `looks`: the looks of the table styles in the order of their numbers."""
    pages = pages_of(body, ends)
    floors = {}
    for page in pages:
        floors[page.size] = max(floors.get(page.size, 0), page.end)
    gone, i = set(), 0
    while i < len(pages) - 1:
        apart = {}
        run, links, bottom = longest_run(pages, i, apart, floors, states, looks, meter)
        after = i + len(run)
        if links:
            merge(run, links, bottom, looks)
            gone.update(page.at for page in run[1:])
            log("pages %d to %d: tables joined" % (i + 1, after))
        if apart.get(after):
            log("pages %d and %d: table not joined, %s" % (after, after + 1, apart[after]))
        i = after
    states[:] = [state for at, state in enumerate(states) if at not in gone]
