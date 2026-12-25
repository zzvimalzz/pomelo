# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: applies a list of changes to a PDF and writes the next version (PyMuPDF, run as a separate process).

usage: python pdf_edit.py <in.pdf> <out.pdf> <ops.json>
The first line of standard input, when there is one, is a JSON object with the password of <in.pdf> ({"password": "..."}) and the
passwords of PDFs to insert, by the id each is given in the list ({"sources": {"<id>": "..."}}).
<in.pdf> is never changed. When every change only adds to the file or edits an object in place, <out.pdf> is <in.pdf> with the
changes appended; otherwise it is written whole. Prints {"saved": "incremental"} or {"saved": "full"}, then {"pages": n} with the
number of pages <in.pdf> has, then {"added": [...]} with the number of pages each change added, then OK.
When <in.pdf> is signed it prints {"signed": rule} first. A rule that needs agreement ("changed", "forbidden" or "rewrite") and is
not in the list's "accept" prints {"ask": rule} and OK instead, and writes nothing. A signed file that cannot take an update fails
unless "rewrite" is accepted. Nothing is left at <out.pdf> when it fails. Exit codes: 0 done, 1 failed (one line on stderr),
2 the PDF engine is not installed.
"""
import json
import os
import shutil
import sys

import helper

helper.require("The PDF engine", "pymupdf")
import pdf_ops  # noqa: E402

CANNOT_APPEND = "this signed PDF was damaged and had to be repaired, so it cannot be changed without breaking its signatures"


def edit(src, dst, ops, accept, secrets, append=True):
    """The lines to print."""
    password = secrets.get("password")
    doc = pdf_ops.open_doc(src, password)
    try:
        rule = pdf_ops.signed_rule(doc, ops)
        appends = pdf_ops.incremental(ops)
        in_place = append and appends and "rewrite" not in accept and doc.can_save_incrementally()
        if rule and appends and not in_place and "rewrite" not in accept:
            raise ValueError(CANNOT_APPEND)
        if rule in pdf_ops.ASKED and rule not in accept:
            return [{"ask": rule}]
        if in_place:
            doc.close()
            shutil.copyfile(src, dst)
            doc = pdf_ops.open_doc(dst, password)
        pages = doc.page_count
        added = pdf_ops.apply(doc, ops, helper.progress, secrets)
        # MuPDF repairs a damaged file only when a change reaches the damage, and a repaired file cannot take an update.
        if in_place and doc.is_repaired:
            doc.close()
            return edit(src, dst, ops, accept, secrets, append=False)
        repairing = any(op["op"] == "repair" for op in ops)
        pdf_ops.save(doc, dst, in_place, garbage=0 if repairing else 1)
        if repairing:
            pdf_ops.read_every_page(dst, password)
        said = [{"saved": "incremental" if in_place else "full"}, {"pages": pages}, {"added": added}]
        return [{"signed": rule}] + said if rule else said
    finally:
        if not doc.is_closed:
            doc.close()


def main(src, dst, ops_file):
    secrets = {}
    try:
        secrets = pdf_ops.read_secrets()
        ops, accept = pdf_ops.load(ops_file)
        said = edit(src, dst, ops, accept, secrets)
    except SystemExit:
        raise
    except Exception as e:
        if os.path.exists(dst):
            helper._remove(dst)
        pdf_ops.fail(e, secrets)
    for line in said:
        print(json.dumps(line))
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
