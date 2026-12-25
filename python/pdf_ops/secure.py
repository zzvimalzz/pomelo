# SPDX-License-Identifier: AGPL-3.0-or-later
"""Takes information kept inside a PDF out of it: the document information, attachments, scripts, thumbnails, comments and invisible
text, each on its own. What the pages show stays, apart from the comments and hidden text a person asks to lose.

The file is written whole afterwards (the operation is a rewrite), so what is taken out is not left behind in an earlier part of it.
"""
import re

import pymupdf
from pymupdf import mupdf

from .signatures import entry, items

# Actions that start something outside the document or run code; a link to a page, a web address or a file is not one.
RUNS = ("JavaScript", "Launch", "ImportData")
# The parts of a JPEG that say how its pixels are shown: its density, its colour profile and how its colours are stored.
SHOWN = (b"JFIF\0", b"ICC_PROFILE\0", b"Adobe")
# In the picture data itself, FF 00 is a byte of data and FF D0 to FF D7 are restart marks.
NEXT_PART = re.compile(rb"\xff+[\x01-\xcf\xd8-\xfe]")


def drop(doc, xref, key):
    # Setting a key that is not there to null would write it, onto every page.
    if doc.xref_get_key(xref, key)[0] != "null":
        doc.xref_set_key(xref, key, "null")


def drop_everywhere(doc, key, annotations=True):
    """Takes `key` out of the catalog, every page and, unless told not to, every annotation that has it."""
    drop(doc, doc.pdf_catalog(), key)
    for page in doc:
        drop(doc, page.xref, key)
        if annotations:
            for xref, *_ in page.annot_xrefs():
                drop(doc, xref, key)


def runs(action):
    """Whether an action, or one that follows it, is one of RUNS."""
    waiting, seen = [action], set()
    while waiting:
        action = waiting.pop()
        xref = mupdf.pdf_to_num(action)
        if xref in seen or not mupdf.pdf_is_dict(action):
            continue
        if xref:
            seen.add(xref)
        if mupdf.pdf_to_name(mupdf.pdf_dict_gets(action, "S")) in RUNS:
            return True
        following = mupdf.pdf_dict_gets(action, "Next")
        waiting.extend(items(following) if mupdf.pdf_is_array(following) else [following])
    return False


def drop_scripts(doc):
    catalog = doc.pdf_catalog()
    if runs(entry(doc, catalog, "OpenAction")):
        drop(doc, catalog, "OpenAction")
    drop(doc, catalog, "Names/JavaScript")
    drop_everywhere(doc, "AA")
    # Links, form fields and bookmarks each hold their action under /A.
    for xref in range(1, doc.xref_length()):
        if runs(entry(doc, xref, "A")):
            drop(doc, xref, "A")


def bare_jpeg(data):
    """The JPEG without the details a camera or an editor put in it (EXIF, XMP, comments, small copies), its picture data unchanged."""
    if data[:2] != b"\xff\xd8":
        return data
    out, at = bytearray(data[:2]), 2
    while at + 4 <= len(data) and data[at] == 0xFF:
        kind = data[at + 1]
        if kind == 0xFF:
            at += 1
            continue
        if kind == 0xD9:
            break
        body = at + 4
        end = at + 2 + int.from_bytes(data[at + 2:body], "big")
        if kind == 0xDA:
            found = NEXT_PART.search(data, end)
            end = found.start() if found else len(data)
        if not (0xE0 <= kind <= 0xEF or kind == 0xFE) or data[body:end].startswith(SHOWN):
            out += data[at:end]
        at = end
    return bytes(out) + b"\xff\xd9"


def drop_picture_details(doc):
    for xref in range(1, doc.xref_length()):
        if "/DCTDecode" not in doc.xref_get_key(xref, "Filter")[1]:
            continue
        found = doc.extract_image(xref)
        bare = bare_jpeg(found["image"]) if found and found["ext"] == "jpeg" else None
        if bare is None or len(bare) >= len(found["image"]):
            continue
        picture = mupdf.pdf_new_indirect(pymupdf._as_pdf_document(doc), xref, 0)
        options = mupdf.pdf_dict_gets(picture, "DecodeParms")
        if mupdf.pdf_is_array(options):
            options = items(options)[-1]
        # update_stream drops both keys.
        doc.update_stream(xref, bare, compress=False)
        doc.xref_set_key(xref, "Filter", "/DCTDecode")
        if mupdf.pdf_is_dict(options):
            mupdf.pdf_dict_puts(picture, "DecodeParms", options)


def drop_attached(doc):
    """Takes away what lists a file for the document, besides the file names that scrub removes: the same files can also be listed as associated files (/AF)."""
    drop_everywhere(doc, "AF")
    if doc.xref_get_key(doc.pdf_catalog(), "PageMode")[1] == "/UseAttachments":
        drop(doc, doc.pdf_catalog(), "PageMode")


def drop_comments(doc, attachments_only=False):
    """Takes away every annotation but form fields and links, or, with `attachments_only`, only the ones that carry a file."""
    for page in doc:
        found = [(a.xref, a.type[0]) for a in page.annots()]
        for xref, kind in found:
            if attachments_only and kind != pymupdf.PDF_ANNOT_FILE_ATTACHMENT:
                continue
            held = page.load_annot(xref)
            if held:
                page.delete_annot(held)


def sanitise(doc, information, attachments, scripts, thumbnails, comments, hidden_text):
    for name, value in (("information", information), ("attachments", attachments), ("scripts", scripts), ("thumbnails", thumbnails),
                        ("comments", comments), ("hidden_text", hidden_text)):
        if not isinstance(value, bool):
            raise ValueError("%s is true or false" % name)
    if not (information or attachments or scripts or thumbnails or comments or hidden_text):
        raise ValueError("nothing was chosen")
    if comments:
        drop_comments(doc)
    elif attachments:
        drop_comments(doc, attachments_only=True)
    if scripts:
        drop_scripts(doc)
    if attachments:
        drop_attached(doc)
    if information:
        drop_everywhere(doc, "PieceInfo", annotations=False)
        drop_picture_details(doc)
    # Every flag is given: scrub removes or resets what its defaults say, and the defaults include the recognised text of a scan, the
    # links, the values of form fields and a rewrite of every page.
    doc.scrub(attached_files=False, clean_pages=False, embedded_files=attachments, hidden_text=hidden_text, javascript=scripts,
              metadata=information, redactions=False, redact_images=0, remove_links=False, reset_fields=False, reset_responses=False,
              thumbnails=thumbnails, xml_metadata=information)
