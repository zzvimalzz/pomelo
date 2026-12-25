# SPDX-License-Identifier: AGPL-3.0-or-later
"""Takes out what pages leave in the rest of a PDF when they go: their form fields, bookmarks and tags. The tags of a tagged PDF, the
opening page and named places also point at the page itself, which would keep its words in the saved file."""
from pymupdf import mupdf

from .signatures import entry, items


def cut(array, gone):
    for i in reversed(range(mupdf.pdf_array_len(array))):
        if mupdf.pdf_to_num(mupdf.pdf_array_get(array, i)) in gone:
            mupdf.pdf_array_delete(array, i)


def drop_fields(doc, widgets):
    """Takes these widgets out of the form, and every field that has no widget left."""
    gone, waiting = set(), set(widgets)
    while waiting:
        gone |= waiting
        parents = {mupdf.pdf_to_num(entry(doc, xref, "Parent")) for xref in waiting} - gone - {0}
        for parent in parents:
            cut(entry(doc, parent, "Kids"), waiting)
        waiting = {parent for parent in parents if not items(entry(doc, parent, "Kids"))}
    for key in ("AcroForm/Fields", "AcroForm/CO"):
        cut(entry(doc, doc.pdf_catalog(), key), gone)


def drop_bookmarks(doc, bookmarks, gone):
    """`bookmarks` is the table of contents from before the pages went. A bookmark to one of them stays only when one below it does."""
    kept = []
    for level, _, page, details in reversed(bookmarks):
        if page - 1 not in gone or (kept and kept[-1][0] > level):
            kept.append((level, details["xref"]))
    if len(kept) == len(bookmarks):
        return
    catalog = doc.pdf_catalog()
    if not kept:
        doc.xref_set_key(catalog, "Outlines", "null")
        return
    root = mupdf.pdf_to_num(entry(doc, catalog, "Outlines"))
    below, path = {root: []}, [(0, root)]
    for level, xref in reversed(kept):
        while path[-1][0] >= level:
            path.pop()
        below[path[-1][1]].append(xref)
        below[xref] = []
        path.append((level, xref))
    shown = {}
    for parent, children in reversed(below.items()):
        ends = {"First": children[0], "Last": children[-1]} if children else {}
        for key in ("First", "Last"):
            doc.xref_set_key(parent, key, "%d 0 R" % ends[key] if ends else "null")
        for before, xref, after in zip([None] + children, children, children[1:] + [None]):
            doc.xref_set_key(xref, "Prev", "%d 0 R" % before if before else "null")
            doc.xref_set_key(xref, "Next", "%d 0 R" % after if after else "null")
        count = sum(1 + shown[xref] for xref in children)
        closed = doc.xref_get_key(parent, "Count")[1].startswith("-")
        doc.xref_set_key(parent, "Count", str(-count if closed else count) if count else "null")
        shown[parent] = 0 if closed else count


def drop_tags(doc, pages):
    """Takes out the tags whose content is all on these pages, given as object numbers: a tag can hold the words of its content again."""
    root = entry(doc, doc.pdf_catalog(), "StructTreeRoot")
    found, seen = [], set()

    def inside(tag, at, page):
        held = mupdf.pdf_dict_gets(tag, "K")
        return [(item, at, page) for item in (items(held) if mupdf.pdf_is_array(held) else [held])]

    waiting = inside(root, None, 0)
    while waiting:
        item, parent, page = waiting.pop()
        xref = mupdf.pdf_to_num(item)
        if mupdf.pdf_is_dict(item):
            page = mupdf.pdf_to_num(mupdf.pdf_dict_gets(item, "Pg")) or page
            if mupdf.pdf_is_name(mupdf.pdf_dict_gets(item, "S")):
                if xref not in seen:
                    seen.add(xref)
                    found.append((xref, item, parent, set()))
                    waiting.extend(inside(item, len(found) - 1, page))
                continue
        elif not mupdf.pdf_is_int(item):
            continue
        if parent is not None:
            found[parent][3].add(page in pages)
    gone, holders = set(), set()
    for xref, item, parent, on_gone in reversed(found):
        if parent is not None:
            found[parent][3].update(on_gone)
        if on_gone == {True} and xref:
            gone.add(xref)
            holders.add(parent)
    for holder in holders:
        cut(mupdf.pdf_dict_gets(root if holder is None else found[holder][1], "K"), gone)
    for xref in gone:
        doc.update_object(xref, "null")
    lists = entry(doc, doc.pdf_catalog(), "StructTreeRoot/ParentTree")
    for page in pages:
        kind, number = doc.xref_get_key(page, "StructParents")
        if kind == "int":
            tags = mupdf.pdf_lookup_number(lists, int(number))          # some tags hang on this list of the page only
            for i in reversed(range(mupdf.pdf_array_len(tags))):
                mupdf.pdf_array_delete(tags, i)


def take_out(doc, gone, remove):
    """Calls remove(), which takes the pages with these indices out of the document, and clears their tags and what they held."""
    pages = {doc.page_xref(i) for i in gone}
    drop_tags(doc, pages)
    remove()
    for xref in pages:
        doc.update_object(xref, "null")
