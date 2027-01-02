# SPDX-License-Identifier: AGPL-3.0-or-later
"""The sections of the Word file: sheet sizes, margins and columns."""

import re

from docx.oxml.ns import nsdecls
import pymupdf

from .common import tw

SHEET_MAX = 1584.0            # the longest side of a page Word can hold, 22 inches


def fit_sheets(doc):
    """A page longer than Word's largest sheet is placed, scaled to fit with its proportions, on a new page of that size, so its text is still text and its links stay."""
    big = [p.number for p in doc if max(p.rect.width, p.rect.height) > SHEET_MAX]
    if not big:
        return
    src = pymupdf.open("pdf", doc.tobytes())
    for n in big:
        sheet = doc[n].rect
        k = SHEET_MAX / max(sheet.width, sheet.height)
        links = doc[n].get_links()
        page = doc.new_page(n, width=sheet.width * k, height=sheet.height * k)
        page.show_pdf_page(page.rect, src, n)
        for link in links:
            page.insert_link(dict(link, **{"from": link["from"] * pymupdf.Matrix(k, k)}))
        doc.delete_page(n + 1)


def page_props(sheet_w, sheet_h, margins):
    return (f'<w:pgSz w:w="{tw(sheet_w)}" w:h="{tw(sheet_h)}"{' w:orient="landscape"' if sheet_w > sheet_h else ''}/>'
            f'<w:pgMar w:top="{tw(margins[0])}" w:right="{tw(margins[1])}" w:bottom="{tw(margins[2])}" w:left="{tw(margins[3])}" w:header="0" w:footer="0" w:gutter="0"/>')


def end_sections(xml, props):
    """The marks that columns leave in the page's XML become the sections they end: the first section of a page starts on a new sheet, the others follow on the same one."""
    count = 0

    def section(m):
        nonlocal count
        count += 1
        return f'<w:sectPr><w:type w:val="{"nextPage" if count == 1 else "continuous"}"/>{props}{m.group(1)}</w:sectPr>'
    return re.sub("\x01SECT:(.*?)\x01", section, xml), count


def close_page(props, floats, pno, n_pages, count, columns_end=False):
    """The closing paragraph of a page, which carries its pictures and ends its last section, and the section's properties."""
    mark = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>'
    inner = f'<w:type w:val="{"continuous" if count else "nextPage"}"/>{props}'
    sect = f'<w:sectPr {nsdecls("w")}>{inner}</w:sectPr>'
    if pno < n_pages - 1:
        return f'<w:p><w:pPr>{mark}<w:sectPr>{inner}</w:sectPr></w:pPr>{floats}</w:p>', sect
    if columns_end:
        return f'<w:p><w:pPr>{mark}</w:pPr>{floats}</w:p>', sect          # after columns that fill the sheet, a line of body height would be a sheet of its own
    return f'<w:p>{floats}</w:p>', sect
