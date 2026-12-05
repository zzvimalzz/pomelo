# SPDX-License-Identifier: AGPL-3.0-or-later
"""The signature fields of a PDF, and what its signatures allow a change to do. Nothing is checked cryptographically."""
import pymupdf
from pymupdf import mupdf

MAX_FIELDS = 100000
# What each level of certification says to each kind of change. None is a file that is signed but not certified.
FORBIDDEN = {"fill": (1,), "annotate": (1, 2), "direct": (1, 2), "new": (1, 2)}
PERMITTED = {"fill": "info", "annotate": "info", "direct": "changed", "new": "changed"}
RANK = ("info", "changed", "forbidden")


def entry(doc, xref, path):
    """The object at a path of keys under object `xref`, followed through every reference on the way."""
    return mupdf.pdf_dict_getp(mupdf.pdf_new_indirect(pymupdf._as_pdf_document(doc), xref, 0), path)


def items(array):
    return [mupdf.pdf_array_get(array, i) for i in range(mupdf.pdf_array_len(array))]


def fields(doc):
    """The terminal signature fields of the form, found by walking the field tree; a file with no form has none."""
    found, seen = [], set()
    # A stack of its own: a field tree can be nested deeper than Python lets a function call itself.
    waiting = [(item, "null") for item in reversed(items(entry(doc, doc.pdf_catalog(), "AcroForm/Fields")))]
    while waiting and len(seen) < MAX_FIELDS:
        item, inherited = waiting.pop()
        xref = mupdf.pdf_to_num(item)
        if not xref or xref in seen:
            continue
        seen.add(xref)
        own = doc.xref_get_key(xref, "FT")[1]
        kids = doc.xref_get_key(xref, "Kids")[0] != "null"
        fieldtype = inherited if own == "null" else own
        if fieldtype == "/Sig" and (own != "null" or not kids):
            found.append(xref)
        elif kids:
            waiting.extend((kid, fieldtype) for kid in reversed(items(entry(doc, xref, "Kids"))))
    return found


def signed(doc):
    return [xref for xref in fields(doc) if doc.xref_get_key(xref, "V")[0] == "xref"]


def lock(doc, xref):
    """The fields a signature field closes once it is signed, as {"action": "All", "Include" or "Exclude", "fields": [...]}, or None."""
    action = doc.xref_get_key(xref, "Lock/Action")[1]
    if action == "null":
        return None
    return {"action": action.lstrip("/"), "fields": [mupdf.pdf_to_text_string(item) for item in items(entry(doc, xref, "Lock/Fields"))]}


def certification(doc):
    """The DocMDP level of a certified file (1, 2 or 3), or None."""
    if doc.xref_get_key(doc.pdf_catalog(), "Perms/DocMDP")[0] != "xref":
        return None
    for reference in items(entry(doc, doc.pdf_catalog(), "Perms/DocMDP/Reference")):
        level = mupdf.pdf_dict_getp(reference, "TransformParams/P")
        if mupdf.pdf_is_int(level):
            return mupdf.pdf_to_int(level)
    return 2


def closed(locks, name):
    for found in locks:
        listed = any(name == f or name.startswith(f + ".") for f in found["fields"])
        if found["action"] == "All" or listed == (found["action"] == "Include"):
            return True
    return False


def rule(doc, changes):
    """What the signatures say to a list of (kind, op): None for a file that is not signed or a list that only makes new files,
    otherwise "rewrite", or the strictest of "info", "changed" and "forbidden"."""
    sealed = signed(doc)
    changes = [(kind, op) for kind, op in changes if kind != "output"]
    if not sealed or not changes:
        return None
    if any(kind == "rewrite" for kind, _ in changes):
        return "rewrite"
    level = certification(doc)
    locks = [found for found in (lock(doc, xref) for xref in sealed) if found]

    def said(kind, op):
        if level in FORBIDDEN[kind]:
            return "forbidden"
        if kind == "fill" and closed(locks, mupdf.pdf_load_field_name(mupdf.pdf_new_indirect(pymupdf._as_pdf_document(doc), op["xref"], 0))):
            return "forbidden"
        return PERMITTED[kind]

    return max((said(kind, op) for kind, op in changes), key=RANK.index)
