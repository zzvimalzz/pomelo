# SPDX-License-Identifier: AGPL-3.0-or-later
"""Makes one Word table of a table that runs over page breaks, once every page is written: the pages it stands on become one section, whose bottom margin makes Word
break the table after the rows the PDF breaks it after. Where that cannot be sure, the pages stay as they are and the log says why."""

from types import SimpleNamespace

from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, nsmap, qn

from .columns import Columns, edges_of, same_columns, same_sides
from .masthead import alike, box_of, drawings, masthead, same_masthead, sheet_art, twin, with_masthead
from .shapes import SIDES
from .written import CELL, PARA, ROW, SECT, SHOWN, TBL, VAL, cells_of, foot_of, is_table, last_table, look_of, number, row_height, text_height

TOPS = 60                                 # twips: how far apart the tops of the pages of one table may stand, where one starts with text, which is measured less closely than a rule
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
            page, margins = pages[-1], sect.find(qn("w:pgMar"))
            page.sections += 1
            page.items += held
            page.left, page.right = (int(margins.get(qn("w:" + k))) for k in ("left", "right"))
            page.columns = number(sect, "w:cols", "w:num")
        else:
            size = sect.find(qn("w:pgSz"))
            margins = sect.find(qn("w:pgMar"))
            pages.append(SimpleNamespace(items=held, sect=sect, sections=1, columns=0, no=len(pages), at=count, size=(int(size.get(qn("w:w"))), int(size.get(qn("w:h")))), margins=margins,
                                         **{k: int(margins.get(qn("w:" + k))) for k in ("top", "left", "right")}, end=round((ends[len(pages)] or 0) * 20)))
        held = []
        count += 1
    return pages


def given(look, r, k):
    """The (fill, colour, bold) that the table's style gives the cell in row r and column k."""
    _, _, head, stripes, first = look
    by = [part for part in (head if r == 0 else None, first if k == 0 else None) if part]
    start = 1 if head else 0
    fill = next((part[0] for part in by if part[0]), None) or (stripes[(r - start) % 2] if stripes and r >= start else None)
    return fill, next((part[1] for part in by if part[1]), None), any(part[2] for part in by)


def in_cell(el):
    """False for text in a text box that only hangs in the cell."""
    return next(el.iterancestors(qn("w:drawing")), None) is None


def runs_of(cell):
    return [run for para in cell.iterfind(PARA) for run in para.iter(qn("w:r")) if run.find(qn("w:t")) is not None and in_cell(run)]


def words(row):
    return [" ".join("".join(t.text or "" for t in cell.iter(qn("w:t")) if in_cell(t)).split()) for cell in row.iterfind(CELL)]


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


def cell_looks(cells):
    """The looks of whole cells, so that a heading in two languages, one of them in the type of the rows, still differs from them."""
    return {(fill, frozenset(inks)) for text, fill, inks in cells if text}


def is_header(row):
    return row.find("w:trPr/w:tblHeader", nsmap) is not None


def repeated(table, part, looks):
    """How many rows at the top of a later part are the header of the table again. A row after the first counts only when a cell of the header reaches into it or it looks
    like the first, for a row of data can be the same twice."""
    rows, again = table.findall(ROW), part.findall(ROW)
    old, new = look_of(table, looks), look_of(part, looks)
    if not is_header(rows[0]) and cell_looks(shown(rows[0], old, 0)) & cell_looks(shown(rows[-1], old, len(rows) - 1)):
        return 0
    n = 0
    for r, (a, b) in enumerate(zip(rows, again)):
        cells = shown(a, old, r)
        if cells != shown(b, new, r) or not any(text for text, *_ in cells):
            break
        if r and dress(cells) != dress(shown(rows[0], old, 0)) and not any(m.get(VAL) != "restart" for m in a.iterfind(".//w:vMerge", nsmap)):
            break
        n += 1
    return n


def next_part(before, page, table, tail, columns, state, looks, count):
    """Where a page goes on with `table`, whose part on the page before is `tail`, or None: its part on the page, the rows there that are the header of the table again, the
    room under a header that is a row of columns of its own, for the rules of some PDFs do not make one grid of the two, and the masthead above."""
    tables = [el for el in page.items if is_table(el)]
    own = edges_of(tail, before)
    part = next((t for same in (same_columns, same_sides) for t in tables if same(own, edges_of(t, page))), tables[0] if tables else None)
    if part is None:
        return None
    above, again, gap = page.items[:page.items.index(part)], part.findall(ROW)[:repeated(table, part, looks)], 0
    last = next((k for k in reversed(range(len(above))) if above[k].tag != PARA), None)
    first = table.find(ROW)
    if not again and last is not None and is_header(first):
        rows, under = above[last].findall(ROW), above[last + 1:]
        gap = sum(number(p, "w:pPr/w:spacing", "w:line") for p in under)
        if len(rows) == 1 and words(rows[0]) == words(first) and gap <= TOUCH and not any(next(p.iter(*SHOWN, qn("w:drawing")), None) is not None for p in under):
            above, again = above[:last], rows
        else:
            gap = 0
    head = masthead(page, above, before, state, count)
    return head and SimpleNamespace(table=table, part=part, again=again, gap=gap, above=above, head=head, forced=False, columns=columns)


def why_apart(run, links, link, tail, page, states, looks, meter, floor):
    """Why the table `tail` at the foot of the last page of `run` does not go on as `link` says on the next page, or None. `floor`: how far down the sheet the text of a page
    of this size reaches in this document. Marks the link when Word has to be told to break the table there."""
    before, table, part, again, head = run[-1], link.table, link.part, link.again, link.head
    loose = [row for row in tail.iterfind(ROW) if not (links and row in links[-1].again)]
    if page.sections > 1 or before.columns > 1:
        return "a page has text in columns"
    if page.size != before.size:
        return "the pages have other sizes"
    if links and not all(map(alike, states[page.at], states[run[1].at])):
        return "the pages have other headers or footers"
    link.columns = link.columns.add(part, page, looks, meter)
    if not link.columns:
        return "the columns differ"
    if links and (abs(page.top - run[1].top) > TOPS or not same_masthead(head, links[0].head)):
        return "the pages start in other ways"
    if head.first not in (None, 1) and any(" PAGE " in part for state in (states[run[0].at], states[page.at]) for part in state):
        return "the page numbers count in two ways"
    after = before.items[before.items.index(tail) + 1:]
    if any(sum(1 for _ in el.iter(qn("w:drawing"))) != len(sheet_art(el)) for el in after):
        return "a picture stands at the end of the page"
    if any(next(el.iter(qn("w:footnoteReference")), None) is not None for el in before.items + page.items):
        return "a page has footnotes"
    first, rows = part.find(ROW), table.findall(ROW)
    if not again and is_header(first) and words(first) not in map(words, rows):
        dressed = dress(shown(first, look_of(part, looks), 0))
        others = [dress(shown(row, look_of(table, looks), r)) for r, row in enumerate(rows)]
        if dressed == others[0] if is_header(rows[0]) else dressed not in others:
            return "the second table has a header of its own"
    carried = link.carried = [r for r in part.iterfind(ROW) if r not in again]
    if not carried:
        return "nothing but the header is on the next page"
    if before.end + row_height(carried[0]) < floor:
        if not (again and head.titled):
            return "the next row had room on the page"
        link.forced = True                                                   # both the masthead and the header come again, so the table goes on: an advert or the like took the room
    if any(sum(1 for _ in r.iter(qn("w:drawing"))) != len(sheet_art(r)) for r in again):
        return "a picture stands in the repeated header"
    link.art, link.cell = drawings(link.above + [part]), stand_for_art(carried, part, looks)
    if any(map(sheet_art, after)) and stand_for_art(loose, tail, looks) is None:
        return "a picture has no cell to stand in"
    if before.sections > 1 and not link.forced:
        return "a page has text in columns"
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


def hang(runs, rows, part, looks):
    """Moves drawings placed on the sheet to a cell of the rows, so that they stay on the page of those rows."""
    for run in runs:
        run.find("w:drawing/wp:anchor", nsmap).set("layoutInCell", "0")
        stand_for_art(rows, part, looks).addnext(run)


def move_rows(table, count, link, looks):
    """Puts the rows of a later part, less those that repeat the header, at the end of the table, which has `count` rows. Gives the rows it has then."""
    part, carried = link.part, link.carried
    look, new, rows = look_of(part, looks), look_of(table, looks), part.findall(ROW)
    hang([run for el in link.above + link.again for run in sheet_art(el)], carried, part, looks)
    if link.forced:
        carried[0].find("w:tc/w:p", nsmap).get_or_add_pPr().get_or_add_pageBreakBefore()
    for at, row in enumerate(carried, count):
        for cell, k, _ in cells_of(row):
            restyle(cell, look, rows.index(row), k, new, at)
        pr = row.find(qn("w:trPr"))
        if at == count and pr.find(qn("w:cantSplit")) is None:              # or Word would begin the row in what is left of the page before
            pr.insert(0, OxmlElement("w:cantSplit"))
        mark = pr.find(qn("w:tblHeader"))
        if mark is not None:
            pr.remove(mark)
        table.append(row)
    return count + len(carried)


def shift(items, left, right):
    """Keeps text where it stood on the sheet when its section takes margins `left` and `right` twips narrower."""
    for el in items if abs(left) > 1 or abs(right) > 1 else ():
        if el.tag == TBL:
            ind = el.find("w:tblPr/w:tblInd", nsmap)
            ind.set(qn("w:w"), str(int(ind.get(qn("w:w"))) + left))
        elif el.tag == PARA and el.pPr is not None and el.pPr.find(qn("w:framePr")) is None:
            ind = el.pPr.get_or_add_ind()
            for side, more in (("left", left), ("right", right)):
                ind.set(qn("w:" + side), str(int(ind.get(qn("w:" + side)) or 0) + more))
            for tab in el.pPr.iterfind("w:tabs/w:tab", nsmap):
                tab.set(qn("w:pos"), str(int(tab.get(qn("w:pos"))) + left))


def hidden(run, link, page, looks):
    """True when filled cells would cover more than a tenth of a drawing in the header, which Word shows behind the text."""
    left, top, right, bottom = box_of(run)
    edges, look, y, covered = edges_of(link.part, page), look_of(link.part, looks), link.start, 0
    if right <= edges[0] or left >= edges[-1]:
        return False
    for r, row in enumerate(link.part.iterfind(ROW)):
        if any(fill != "auto" for _, fill, _ in shown(row, look, r)):
            covered += max(0, min(bottom, y + row_height(row)) - max(top, y))
        y += row_height(row)
    return covered > 0.1 * (bottom - top)


def shared_art(run, links, looks):
    """Takes the drawings that stand at the same place on every page of a run after the first out of those pages, for the header. When there is only one such page, the first
    page has to show them too."""
    out = []
    for own, parts in links[0].art:
        same = [twin(parts, link.art) for link in links[1:]] or [twin(parts, drawings(run[0].items))]
        if None in same or hidden(own, links[0], run[1], looks):
            continue
        out.append(own)
        for gone in [own] + (same if links[1:] else []):
            gone.getparent().remove(gone)
    return out


def merge(run, links, bottom, states, looks):
    """Makes one section of the pages of a run. `links`: for each page after the first, how the table goes on there."""
    first, last, second, head = run[0], run[-1], run[1], links[0].head
    dropped = [row for link in links for row in link.again]
    for page, before, link in zip(run[1:], run, links):
        for items in (page.items, link.head.items):
            shift(items, page.left - first.left, page.right - first.right)
        tail = last_table(before)
        for el in before.items[before.items.index(tail) + 1:]:
            hang(sheet_art(el), [row for row in tail.iterfind(ROW) if row not in dropped], tail, looks)
            el.getparent().remove(el)
    pushed = links[0].start > second.top or second.top - first.top > TOPS
    split = first.sections > 1
    top = second.top if split or not pushed else min(first.top, links[0].start)
    art = shared_art(run, links, looks)
    if pushed or art or head.items or head.low or not all(map(alike, states[first.at], states[second.at])):
        repeats = with_masthead(states[second.at], head, art, second.top if pushed else 0)
        states[first.at] = (*repeats, *states[first.at])
        for at in range(first.at + 1, first.at + first.sections):            # Word takes the header of the next page from the last section of this one, LibreOffice from the first
            states[at] = repeats
    for columns in {id(link.table): link.columns for link in links}.values():
        columns.settle()
    grown = None
    for page, link in zip(run[1:], links):
        table, again = link.table, link.again
        if table is not grown:
            grown, rows = table, table.findall(ROW)
            count = len(rows)
            for r, row in enumerate(rows):
                pr, mark = row.find(qn("w:trPr")), row.find("w:trPr/w:tblHeader", nsmap)
                if r < len(again) and mark is None:
                    pr.append(OxmlElement("w:tblHeader"))
                elif r >= len(again) and mark is not None:
                    pr.remove(mark)
        count = move_rows(table, count, link, looks)
        for el in page.items[:page.items.index(link.part) + 1]:
            el.getparent().remove(el)
    if split:
        last.sect.find(qn("w:type")).set(VAL, "continuous")
        first.margins.set(qn("w:bottom"), str(bottom))                       # LibreOffice keeps the margins of the first section
    elif first.top - top >= 20:
        first.items[0].addprevious(parse_xml(f'<w:p {nsdecls("w")}><w:pPr><w:spacing w:before="0" w:after="0" w:line="{first.top - top}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>'))
    for key, value in (("top", top), ("left", first.left), ("right", first.right), ("bottom", bottom)):
        last.margins.set(qn("w:" + key), str(value))


def number_pages(page, start):
    """Makes the page numbers of a page's section count from `start`."""
    page.margins.addnext(OxmlElement("w:pgNumType", {qn("w:start"): str(start)}))


def fits(low, high):
    return high - low >= SLACK or low == 0 <= high


def longest_run(pages, i, apart, floors, states, looks, meter):
    """The pages from page i on that can be one section, its links as `merge` takes them and its bottom margin. Without links those pages stay as they are. Notes in `apart`
    why the page after them is not one of them."""
    run, links, good = [pages[i]], [], (0, 0)
    height = pages[i].size[1]
    shared, bare = [], 0                                                     # the drawings that every page shows, and the most on a page that cannot keep its own
    low, high = 0, height                                                    # the bottom margins that keep every break so far
    foot = None                                                              # where Word ends the table on the last page of the run
    for k in range(i + 1, len(pages)):
        before, page = run[-1], pages[k]
        tail = last_table(before)
        if tail is None:
            break
        goes_on = links and tail is links[-1].part
        table, columns = (links[-1].table, links[-1].columns) if goes_on else (tail, Columns(tail, edges_of(tail, before)))
        link = next_part(before, page, table, tail, columns, states[before.at], looks, len(pages))
        if not link:
            break
        apart[k] = why_apart(run, links, link, tail, page, states, looks, meter, floors[page.size])
        if goes_on and len(link.again) != len(links[-1].again):
            apart[k] = apart[k] or "the header is not repeated on every page"
        if apart[k]:
            break
        link.start = page.top + round(text_height(link.above, page.size[0] - page.left - page.right, looks, meter))
        top = (run[1] if links else page).top
        if foot is None:
            moved = max(0, top - before.top) if link.start == top and top - before.top <= TOPS else 0
            foot = before.end if before.sections > 1 else foot_of(before, looks, meter) + moved
        if not link.forced:
            low = max(low, height - foot - row_height(link.carried[0]))
        high = min(high, height - foot)
        if not fits(low, high) or foot - moved > before.end + SPARE:
            apart[k] = "the rows would not stay on their pages"
            break
        run.append(page)
        links.append(link)
        moved = top - page.top + sum(map(row_height, link.table.findall(ROW)[:len(link.again)])) - sum(map(row_height, link.again)) - link.gap
        foot = foot_of(page, looks, meter) + moved
        free = max(0, height - max(page.end + moved, foot) - SPARE)
        if links[1:]:
            shared = [parts for parts in shared if twin(parts, link.art) is not None]
        else:
            shared = [parts for own, parts in link.art if not hidden(own, link, page, looks)]
        if link.cell is None or link.above and any(top < link.start < bottom for _, top, _, bottom in (box_of(own) for own, _ in link.art)):
            bare = max(bare, len(link.art))                                  # one that reaches up behind the masthead would cover it from a cell, for Word shows headers lowest
        in_header = shared if links[1:] or not bare else [parts for parts in shared if twin(parts, drawings(run[0].items)) is not None]
        if bare > len(in_header):
            apart[k] = "a picture has no cell to stand in"
        elif fits(low, min(high, free)):
            good = len(run), (low + min(high, free)) // 2
        else:
            apart[k] = "the last page would run over"
    count, bottom = good
    return (run[:count], links[:count - 1], bottom) if count else (run, [], 0)


def join(body, states, ends, looks, meter, log):
    """Joins the tables of `body` that run over a page break. `states`, the header and footer of each section, loses those of the sections that go; a section whose first page
    has a header and footer of its own gets four: those of its other pages and those of its first. `ends`: how far down each page its text reaches, in points; `looks`: the
    looks of the table styles in the order of their numbers."""
    pages = pages_of(body, ends)
    floors = {}
    for page in pages:
        floors[page.size] = max(floors.get(page.size, 0), page.end)
    gone, i, renumbered = set(), 0, False
    while i < len(pages):
        apart = {}
        run, links, bottom = longest_run(pages, i, apart, floors, states, looks, meter)
        after = i + len(run)
        if links:
            merge(run, links, bottom, states, looks)
            gone.update(page.at for page in run[1:])
            log("pages %d to %d: tables joined" % (i + 1, after))
        number = links[0].head.first if links else None
        if number not in (None, 1) or renumbered:                             # the numbers of the sections after it go on from those of this one
            number_pages(run[-1] if links and run[0].sections == 1 else pages[i], i + (1 if number is None else number))
        renumbered = number not in (None, 1)
        for k, why in apart.items():
            if why and (k == after or not links):
                log("pages %d and %d: table not joined, %s" % (k, k + 1, why))
        i = after
    states[:] = [state for at, state in enumerate(states) if at not in gone]
