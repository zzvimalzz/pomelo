# SPDX-License-Identifier: AGPL-3.0-or-later
"""The change that gives a form field a value. A field is named by its page, counted from 1, and the object number of one of its
widgets. A check box or radio button takes true or false, a text field a string, and a choice the value it exports, or a list of
them where several may be chosen.
"""
import re

import pymupdf
from pymupdf import mupdf

from .pages import pick
from .signatures import entry, items

MAX_TEXT = 100000
EDITABLE = pymupdf.PDF_CH_FIELD_IS_EDIT
MANY = pymupdf.PDF_CH_FIELD_IS_MULTI_SELECT
# The text matrix MuPDF writes when it cannot size Arabic, Hebrew, Thai or emoji to a field with an automatic size; nothing shows.
NO_SIZE = re.compile(rb"(?<![\d.])0 0 0 0 -?[\d.]+ -?[\d.]+ Tm")
LINES = re.compile(rb"BT\n.*?(-?[\d.]+) (-?[\d.]+) Td\n(-?[\d.]+) (-?[\d.]+) Td\n", re.S)


def fill(doc, page, xref, value):
    sheet = doc[pick(doc, [page])[0]]
    if (xref, pymupdf.PDF_ANNOT_WIDGET) not in [(found[0], found[1]) for found in sheet.annot_xrefs()]:
        raise ValueError("page %d has no form field %s" % (page, xref))
    widget = sheet.load_widget(xref)
    if widget.field_flags & pymupdf.PDF_FIELD_IS_READ_ONLY:
        raise ValueError("this field is read only")
    kind = widget.field_type
    if kind in (pymupdf.PDF_WIDGET_TYPE_CHECKBOX, pymupdf.PDF_WIDGET_TYPE_RADIOBUTTON):
        if not isinstance(value, bool):
            raise ValueError("a button is on or off")
        press(doc, widget, value)
    elif kind == pymupdf.PDF_WIDGET_TYPE_TEXT:
        if not isinstance(value, str) or len(value) > MAX_TEXT or "\0" in value:
            raise ValueError("a text field takes text")
        draw(doc, widget, value)
    elif kind in (pymupdf.PDF_WIDGET_TYPE_COMBOBOX, pymupdf.PDF_WIDGET_TYPE_LISTBOX):
        choose(doc, widget, value)
    else:
        raise ValueError("this field cannot be filled in")


def field_of(doc, xref):
    """The object that holds the value: the widget itself, or the field above a widget that has no name of its own."""
    seen = set()
    while doc.xref_get_key(xref, "T")[0] == "null" and doc.xref_get_key(xref, "Parent")[0] == "xref" and xref not in seen:
        seen.add(xref)
        xref = int(doc.xref_get_key(xref, "Parent")[1].split()[0])
    return xref


def states(doc, xref):
    """The names of the pictures a button widget has, as the file writes them."""
    kind, raw = doc.xref_get_key(xref, "AP/N")
    if kind == "xref":
        return doc.xref_get_keys(int(raw.split()[0]))
    return re.findall(r"/([^\s/<>\[\]()]+)", raw)


def press(doc, widget, on):
    """Sets the value and which picture each widget of the field shows. The pictures are the file's own and stay as they are."""
    own = next((s for s in states(doc, widget.xref) if s != "Off"), None)
    if own is None:
        widget.field_value = on
        widget.update()
        return
    field = field_of(doc, widget.xref)
    if not on and doc.xref_get_key(field, "V")[1] != "/" + own:
        return
    doc.xref_set_key(field, "V", "/" + own if on else "/Off")
    group = [mupdf.pdf_to_num(kid) for kid in items(entry(doc, field, "Kids"))] if field != widget.xref else [widget.xref]
    for xref in group:
        doc.xref_set_key(xref, "AS", "/" + own if on and own in states(doc, xref) else "/Off")


def set_value(doc, widget, text):
    annot = widget._annot
    mupdf.pdf_set_field_value(pymupdf._as_pdf_document(doc), mupdf.pdf_annot_obj(annot), text, 1)
    mupdf.pdf_update_annot(annot)


def appearance(doc, xref):
    kind, raw = doc.xref_get_key(xref, "AP/N")
    return int(raw.split()[0]) if kind == "xref" else None


def draw(doc, widget, text):
    """MuPDF's own setter changes only the value and the appearance, where Widget.update() rewrites the rest of the dictionary too."""
    set_value(doc, widget, text)
    drawn = appearance(doc, widget.xref)
    if drawn is None or not NO_SIZE.search(doc.xref_stream(drawn) or b""):
        return
    kind, given = doc.xref_get_key(widget.xref, "DA")
    doc.xref_set_key(widget.xref, "DA", pymupdf.get_pdf_str("/Helv %g Tf 0 g" % min(12.0, widget.rect.height * 0.65)))
    set_value(doc, widget, "")
    set_value(doc, widget, text)
    doc.xref_set_key(widget.xref, "DA", pymupdf.get_pdf_str(given) if kind == "string" else "null")


def choose(doc, widget, value):
    several = isinstance(value, list)
    chosen = value if several else [value] if value != "" else []
    if (several and not widget.field_flags & MANY) or any(not isinstance(v, str) or len(v) > MAX_TEXT or "\0" in v for v in chosen):
        raise ValueError("a choice takes one of its values, or a list where several may be chosen")
    options = [tuple(o) if isinstance(o, (list, tuple)) else (o, o) for o in widget.choice_values or []]
    exports = [export for export, _ in options]
    combo = widget.field_type == pymupdf.PDF_WIDGET_TYPE_COMBOBOX
    if not (combo and widget.field_flags & EDITABLE) and any(v not in exports for v in chosen):
        raise ValueError("that is not one of the choices")
    field = field_of(doc, widget.xref)
    first = chosen[0] if chosen else ""
    # MuPDF draws a combo box with the value it is given, so it is given the label and the exported value is stored afterwards.
    draw(doc, widget, dict(options).get(first, first) if combo else first)
    indices = sorted(exports.index(v) for v in chosen if v in exports)
    if len(chosen) > 1:
        doc.xref_set_key(field, "V", "[%s]" % "".join(pymupdf.get_pdf_str(v) for v in chosen))
    else:
        doc.xref_set_key(field, "V", pymupdf.get_pdf_str(first))
    if not combo:
        doc.xref_set_key(field, "I", "[%s]" % " ".join(map(str, indices)) if indices else "null")
        mark(doc, widget, indices)


def mark(doc, widget, indices):
    """Shades the chosen lines of a list box, which MuPDF draws without any."""
    drawn = appearance(doc, widget.xref)
    stream = doc.xref_stream(drawn) if drawn else None
    found = LINES.search(stream or b"")
    if not found or not indices:
        return
    top, step = float(found[2]), float(found[4])
    width = widget.rect.width - 2
    bars = b"".join(b"0.6 0.757 0.855 rg 1 %g %g %g re f\n" % (top + step * (i + 1) + step * 0.22, width, -step) for i in indices)
    doc.update_stream(drawn, stream[:found.start()] + bars + stream[found.start():])
