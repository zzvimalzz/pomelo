# SPDX-License-Identifier: AGPL-3.0-or-later
"""What pdf_edit.py and pdf_info.py share: the one line of secrets on standard input, opening a document with its password, the table
of operations with the way each is saved, and the one place that writes a file.

A password never comes in an argument, the environment or a file, and every reason printed has it replaced by ***.
"""
import inspect
import json
import mmap
import sys

import pymupdf

import helper
from . import annots, forms, meta, pages, secure, signatures

SECRET_KEYS = ("password",)
MAX_SECRETS = 64 * 1024
INCREMENTAL = ("fill", "annotate", "direct", "new")
# What the signatures of a file may have to say that a person must agree to before the change is made.
ASKED = ("changed", "forbidden", "rewrite")

OPS = {
    "form.fill": ("fill", forms.fill),
    "meta.set": ("direct", meta.set_info),
    "pages.rotate": ("direct", pages.rotate),
    "pages.delete": ("rewrite", pages.delete),
    "pages.move": ("direct", pages.move),
    "pages.insert": ("new", pages.insert),
    "pages.blank": ("new", pages.blank),
    "pages.extract": ("output", pages.extract),
    "annot.add": ("annotate", annots.add),
    "annot.update": ("annotate", annots.update),
    "annot.delete": ("annotate", annots.delete),
    "annot.flatten": ("rewrite", annots.flatten),
    "sanitise": ("rewrite", secure.sanitise),
    "repair": ("rewrite", pages.repair),
}


def read_secrets():
    """The first line of standard input as a dict, unless a person is typing at it. A caller that has no secret sends {} or nothing."""
    if sys.stdin is None or sys.stdin.isatty():
        return {}
    line = sys.stdin.buffer.readline(MAX_SECRETS + 1)
    if len(line) > MAX_SECRETS:
        raise ValueError("the request is too large")
    if not line.strip():
        return {}
    try:
        secrets = json.loads(line.decode("utf-8"))
    except ValueError:
        raise ValueError("the request is not valid")
    if not isinstance(secrets, dict) or any(k not in SECRET_KEYS or not isinstance(v, str) for k, v in secrets.items() if k != "sources"):
        raise ValueError("the request is not valid")
    if "sources" in secrets and (not isinstance(secrets["sources"], dict) or any(not isinstance(v, str) for v in secrets["sources"].values())):
        raise ValueError("the request is not valid")
    return secrets


def fail(exc, secrets):
    # the refusals of these modules are plain ValueErrors in words for the person
    reason = helper.reason(exc, str(exc)[:200] if type(exc) is ValueError else "The PDF could not be changed")
    for value in [v for k, v in secrets.items() if k != "sources"] + list(secrets.get("sources", {}).values()):
        if value:
            reason = reason.replace(value, "***")
    sys.stderr.write(reason + "\n")
    sys.exit(1)


def open_doc(path, password, mapped=False):
    """mapped: for a document that is written whole to another file. MuPDF reads a file 4 KB at a time, and copies one that is mapped into
    memory in about 60 % of the time. Such a document cannot be saved in place."""
    if mapped:
        with open(path, "rb") as f:
            doc = pymupdf.open(stream=memoryview(mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)))
    else:
        doc = pymupdf.open(path)
    if doc.needs_pass and not (password and doc.authenticate(password)):
        doc.close()
        raise ValueError("this PDF is password-protected")
    if not doc.is_pdf:
        doc.close()
        raise ValueError("this file is not a PDF")
    if doc.page_count == 0:
        doc.close()
        raise ValueError("this PDF has no pages")
    return doc


def load(path):
    """The operations of an ops.json file, checked: known names, only the keys each takes, all of them present. Also what the person
    has agreed to, from its optional "accept"."""
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if (not isinstance(data, dict) or not {"version", "ops"} <= set(data) <= {"version", "ops", "accept"} or data["version"] != 1
            or not isinstance(data["ops"], list) or not data["ops"]
            or not isinstance(data.get("accept", []), list) or any(a not in ASKED for a in data.get("accept", []))):
        raise ValueError("the list of changes is not valid")
    for op in data["ops"]:
        name = op.get("op") if isinstance(op, dict) else None
        if name not in OPS:
            raise ValueError("unknown change %s" % json.dumps(name)[:40])
        parameters = {k: v for k, v in inspect.signature(OPS[name][1]).parameters.items() if k not in ("doc", "secrets")}
        needs = {k for k, v in parameters.items() if v.default is inspect.Parameter.empty}
        if not needs <= set(op) - {"op"} <= set(parameters):
            raise ValueError("%s takes %s" % (name, ", ".join(sorted(parameters))))
    return data["ops"], data.get("accept", [])


def incremental(ops):
    return all(OPS[op["op"]][0] in INCREMENTAL for op in ops)


def signed_rule(doc, ops):
    return signatures.rule(doc, [(OPS[op["op"]][0], op) for op in ops])


def apply(doc, ops, progress, secrets):
    """Makes each change in turn and returns how many pages each one added."""
    added = []
    for i, op in enumerate(ops):
        run = OPS[op["op"]][1]
        arguments = {k: v for k, v in op.items() if k != "op"}
        if "secrets" in inspect.signature(run).parameters:
            arguments["secrets"] = secrets
        added.append(run(doc, **arguments) or 0)
        progress((i + 1) / len(ops))
    return added


def read_every_page(path, password):
    """Raises when a page of the file cannot be loaded, or when no page has anything on it. MuPDF's repair of a badly cut file can
    be saved with a page tree that loops, and an encrypted file cut before its encryption dictionary repairs into pages whose
    streams are still encrypted, so they draw nothing. The error is raised after the file is let go: an exception that carried the
    document would keep Windows from deleting the file."""
    loaded = drawn = False
    try:
        with open_doc(path, password) as doc:
            for number in range(doc.page_count):
                page = doc.load_page(number)
                drawn = drawn or bool(page.get_text().strip() or page.get_images() or page.get_drawings() or page.first_annot or page.first_widget)
            loaded = True
    except Exception:
        pass
    if not (loaded and drawn):
        raise ValueError("format error: the repaired file has no page that can be read")


def save(doc, dst, in_place, garbage=1):
    """in_place: `doc` was opened from `dst` and its changes are appended. Otherwise the whole file is written to `dst`. PyMuPDF's
    save() decrypts unless told to keep the encryption, so a protected file would come out open; this refuses to leave one like that.
    garbage=1 drops what nothing refers to any more, which is what a deleted page needs, and leaves every other page alone. A repair keeps
    everything (garbage=0): dropping the objects of a repaired file can leave a page tree that loops."""
    was_encrypted = doc.is_encrypted
    if in_place:
        doc.saveIncr()
    else:
        doc.save(dst, garbage=garbage, encryption=pymupdf.PDF_ENCRYPT_KEEP)
    doc.close()
    if was_encrypted:
        with pymupdf.open(dst) as saved:
            if not saved.is_encrypted:
                raise ValueError("the changed file would have lost its password")
