# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: writes a smaller copy of a PDF without changing how its pages look (PyMuPDF and Pillow, run as a separate process).

usage: python compress_pdf.py <in.pdf> <out.pdf> <quality> <dpi> [plain]    the password, if the file has one, is the first line of standard input
The copy drops unused objects, keeps only the letters of each font that the file uses and compresses every stream. A picture stored as
a plain JPEG in grey or RGB is also saved again at the given quality (1 to 95) when that makes it smaller, and when the pages show it at
more than dpi (0 for never) it is scaled down to dpi first. Every other picture is left byte for byte as it is. A file that needs a password is saved asking for the same one. A file that only limits printing
or editing is refused, since its owner's password is not known. A signed or PDF/A file is refused (stderr says POMELO_SEALED, which
kind, then the sentence), unless "plain" is given: the copy then has no signature, and no PDF/A label.
Exit codes: 0 done, 1 failed or refused (one line on stderr), 2 a component is not installed.
"""
import io
import math
import re
import secrets
import sys

import helper

helper.require("The PDF engine", "pymupdf", "PIL")
import pymupdf  # noqa: E402
from PIL import Image, JpegImagePlugin  # noqa: E402

from pdf_ops import signatures  # noqa: E402

MIN_BYTES = 20000
# A picture is scaled down only when that takes off at least this much of its width, since a small change costs sharpness for little.
WORTH_SCALING = 0.85
# The sum of the standard JPEG luminance table at quality 50, which libjpeg scales to make every other quality.
STANDARD_SUM = 3688
PROFILES = {b"GRAY": "L", b"RGB ": "RGB"}


def refuse(message):
    sys.stderr.write(message + "\n")
    sys.exit(1)


def colour_mode(doc, xref):
    """The Pillow mode ('L' or 'RGB') that the picture's own colour space asks for, or None for any other colour space."""
    kind, value = doc.xref_get_key(xref, "ColorSpace")
    if kind == "xref":
        value = doc.xref_object(int(value.split()[0]), compressed=True)
    value = value.strip()
    if value in ("/DeviceGray", "/DeviceRGB"):
        return "L" if value == "/DeviceGray" else "RGB"
    profile = re.fullmatch(r"\[\s*/ICCBased\s+(\d+)\s+0\s+R\s*\]", value)
    return PROFILES.get((doc.xref_stream(int(profile.group(1))) or b"")[16:20]) if profile else None


def stored_quality(picture):
    """The quality the picture was saved at, estimated from its first quantisation table the way libjpeg scales its standard one."""
    scale = 100 * sum(picture.quantization[0]) / STANDARD_SUM
    return (200 - scale) / 2 if scale <= 100 else 5000 / scale


def needed_pixels(doc, dpi):
    """Per picture xref, the width and height in pixels that the pages need at dpi: the largest of the places it is shown."""
    need = {}
    if not dpi:
        return need
    for page in doc:
        try:
            shown = page.get_image_info(xrefs=True)
        except Exception:
            continue                                                  # a page whose pictures cannot be listed keeps them as they are
        for item in shown:
            a, b, c, d = item["transform"][:4]
            wide, high = need.get(item["xref"], (0, 0))
            need[item["xref"]] = (max(wide, math.hypot(a, b) / 72 * dpi), max(high, math.hypot(c, d) / 72 * dpi))
    return need


def smaller_jpeg(doc, xref, quality, need):
    """The picture's JPEG saved again at `quality`, scaled to the pixels the pages need if that is much fewer, as (bytes, (width, height)),
    or None when the picture must stay as it is or would not get smaller."""
    if (doc.xref_get_key(xref, "Subtype")[1] != "/Image" or doc.xref_get_key(xref, "Filter") != ("name", "/DCTDecode")
            or any(doc.xref_get_key(xref, key)[0] != "null" for key in ("Decode", "DecodeParms", "SMaskInData"))):
        return None
    mode = colour_mode(doc, xref)
    original = doc.xref_stream_raw(xref)
    if not mode or len(original) < MIN_BYTES:
        return None
    with Image.open(io.BytesIO(original)) as picture:
        wide, high = (int(doc.xref_get_key(xref, key)[1]) for key in ("Width", "Height"))
        if picture.format != "JPEG" or picture.mode != mode or picture.size != (wide, high):
            return None
        # A mask is scaled by the viewer on its own, but the picture and its mask are kept at the size the file made them.
        masked = any(doc.xref_get_key(xref, key)[0] != "null" for key in ("SMask", "Mask"))
        scale = max(need[0] / wide, need[1] / high) if need and not masked else 1
        if scale > WORTH_SCALING:
            scale = 1
            if stored_quality(picture) <= quality:
                return None
        shown = picture if scale == 1 else picture.resize((max(1, math.ceil(wide * scale)), max(1, math.ceil(high * scale))), Image.LANCZOS)
        # Progressive saves about 8% over baseline, which every PDF viewer reads. Keeping the sampling keeps the colour detail; a scaled
        # picture is no longer a JPEG for Pillow, so the sampling is read before it is scaled.
        sampling = JpegImagePlugin.get_sampling(picture)
        out = io.BytesIO()
        shown.save(out, "JPEG", quality=quality, optimize=True, progressive=True, **({"subsampling": sampling} if sampling >= 0 else {}))
    return (out.getvalue(), shown.size) if out.tell() < len(original) else None


def shrink_pictures(doc, quality, dpi):
    total = doc.xref_length()
    need = needed_pixels(doc, dpi)
    for xref in range(1, total):
        try:
            found = smaller_jpeg(doc, xref, quality, need.get(xref))
        except Exception:
            continue                                                  # a picture that cannot be read or checked is left as it is
        if found:
            data, (wide, high) = found
            doc.update_stream(xref, data, compress=False)
            doc.xref_set_key(xref, "Filter", "/DCTDecode")           # update_stream drops the filter, and without it the bytes are read as raw pixels
            doc.xref_set_key(xref, "Width", str(wide))
            doc.xref_set_key(xref, "Height", str(high))
            helper.progress(0.7 * xref / total)


def unseal(doc, signed, archive):
    """Takes the signatures out of the fields (an empty field is what is left) and the PDF/A label out of the metadata."""
    for xref in signed:
        for key in ("V", "AP"):
            doc.xref_set_key(xref, key, "null")
    if signed:
        doc.xref_set_key(doc.pdf_catalog(), "Perms", "null")
    if archive:
        doc.del_xml_metadata()


def compress(src, dst, password, plain, quality, dpi):
    with pymupdf.open(src) as doc:
        if not doc.is_pdf:
            refuse("This file is not really a PDF")
        locked = doc.needs_pass
        rights = doc.authenticate(password) if locked else 0
        if locked and not rights:
            refuse("Wrong password")
        if not locked and doc.metadata["encryption"]:
            refuse("This PDF limits printing or editing, and Pomelo does not compress such files")
        signed = signatures.signed(doc)
        archive = "pdfaid:" in doc.get_xml_metadata()
        if not plain and signed:
            refuse("POMELO_SEALED signed This PDF is signed, and compressing it would break the signature")
        if not plain and archive:
            refuse("POMELO_SEALED pdfa This PDF is an archive copy (PDF/A), which compressing would change")
        unseal(doc, signed, archive)
        shrink_pictures(doc, quality, dpi)
        helper.progress(0.7)
        # Cutting a font down removes the letters a form field would need when someone types into it.
        if not doc.is_form_pdf:
            doc.subset_fonts()
        helper.progress(0.8)
        # A save does not keep the protection of its own accord. The copy asks for the password it was opened with, and allows what that
        # password allowed; when it was only the user's, the owner's password is not known and is made up.
        keep = dict(encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw=password, owner_pw=password if rights & 4 else secrets.token_urlsafe(24), permissions=doc.permissions) if locked else {}
        doc.save(dst, garbage=3, deflate=True, deflate_images=True, deflate_fonts=True, use_objstms=1, **keep)


def main(src, dst, quality, dpi, plain):
    password = sys.stdin.buffer.readline().decode("utf-8", "replace").rstrip("\r\n")
    try:
        compress(src, dst, password, plain, min(95, max(1, int(quality))), max(0, int(dpi)))
    except SystemExit:
        raise
    except Exception as e:
        sys.stderr.write(helper.reason(e) + "\n")
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:] == ["plain"])
