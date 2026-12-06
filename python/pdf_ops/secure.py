# SPDX-License-Identifier: AGPL-3.0-or-later
"""Takes information kept inside a PDF out of it: the document information, attachments, scripts, thumbnails, comments and invisible
text, each on its own. What the pages show stays, apart from the comments and hidden text a person asks to lose.

The file is written whole afterwards (the operation is a rewrite), so what is taken out is not left behind in an earlier part of it.
"""
import pymupdf

# Actions that start something outside the document or run code; a link to a page, a web address or a file is not one.
RUNS = ("/JavaScript", "/Launch", "/ImportData")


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


def drop_scripts(doc):
    catalog = doc.pdf_catalog()
    if doc.xref_get_key(catalog, "OpenAction/S")[1] in RUNS:
        drop(doc, catalog, "OpenAction")
    drop(doc, catalog, "Names/JavaScript")
    drop_everywhere(doc, "AA")
    for page in doc:
        for xref, *_ in page.annot_xrefs():
            if doc.xref_get_key(xref, "A/S")[1] in RUNS:
                drop(doc, xref, "A")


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
    # Every flag is given: scrub removes or resets what its defaults say, and the defaults include the recognised text of a scan, the
    # links, the values of form fields and a rewrite of every page.
    doc.scrub(attached_files=False, clean_pages=False, embedded_files=attachments, hidden_text=hidden_text, javascript=scripts,
              metadata=information, redactions=False, redact_images=0, remove_links=False, reset_fields=False, reset_responses=False,
              thumbnails=thumbnails, xml_metadata=information)
