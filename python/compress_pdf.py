# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: writes a smaller copy of a PDF without changing how its pages look (PyMuPDF and Pillow, run as a separate process).

usage: python compress_pdf.py <in.pdf> <out.pdf>
The copy drops unused objects, keeps only the letters of each font that the file uses and compresses every stream. A picture stored as
a plain JPEG in grey or RGB is also saved again at a high quality, with the same size in pixels, when that makes it smaller. Every other
picture is left byte for byte as it is. A protected, signed or PDF/A file is refused, because the copy would not keep what it promises.
Exit codes: 0 done, 1 failed or refused (one line on stderr), 2 a component is not installed.
"""
import io
import re
import sys

import helper

helper.require("The PDF engine", "pymupdf", "PIL")
import pymupdf  # noqa: E402
from PIL import Image  # noqa: E402

from pdf_ops import signatures  # noqa: E402

QUALITY = 88
MIN_BYTES = 20000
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


def smaller_jpeg(doc, xref):
    """The picture's JPEG saved again at QUALITY when that is smaller, or None when the picture must stay as it is."""
    if (doc.xref_get_key(xref, "Subtype")[1] != "/Image" or doc.xref_get_key(xref, "Filter") != ("name", "/DCTDecode")
            or any(doc.xref_get_key(xref, key)[0] != "null" for key in ("Decode", "DecodeParms", "SMaskInData"))):
        return None
    mode = colour_mode(doc, xref)
    original = doc.xref_stream_raw(xref)
    if not mode or len(original) < MIN_BYTES:
        return None
    with Image.open(io.BytesIO(original)) as picture:
        wide, high = (int(doc.xref_get_key(xref, key)[1]) for key in ("Width", "Height"))
        if picture.format != "JPEG" or picture.mode != mode or picture.size != (wide, high) or stored_quality(picture) <= QUALITY:
            return None
        # Progressive saves about 8% over baseline, which every PDF viewer reads. Keeping the sampling keeps the colour detail.
        out = io.BytesIO()
        picture.save(out, "JPEG", quality=QUALITY, optimize=True, progressive=True, subsampling="keep")
    return out.getvalue() if out.tell() < len(original) else None


def shrink_pictures(doc):
    total = doc.xref_length()
    for xref in range(1, total):
        try:
            data = smaller_jpeg(doc, xref)
        except Exception:
            continue                                                  # a picture that cannot be read or checked is left as it is
        if data:
            doc.update_stream(xref, data, compress=False)
            doc.xref_set_key(xref, "Filter", "/DCTDecode")           # update_stream drops the filter, and without it the bytes are read as raw pixels
            helper.progress(0.7 * xref / total)


def compress(src, dst):
    with pymupdf.open(src) as doc:
        if not doc.is_pdf:
            refuse("This file is not really a PDF")
        if doc.needs_pass or doc.metadata["encryption"]:
            refuse("This PDF is protected. Pomelo does not compress protected PDFs")
        if signatures.signed(doc):
            refuse("This PDF is signed, and compressing it would break the signature")
        if "pdfaid:" in doc.get_xml_metadata():
            refuse("This PDF is an archive copy (PDF/A), which compressing would change")
        shrink_pictures(doc)
        helper.progress(0.7)
        # Cutting a font down removes the letters a form field would need when someone types into it.
        if not doc.is_form_pdf:
            doc.subset_fonts()
        helper.progress(0.8)
        doc.save(dst, garbage=3, deflate=True, deflate_images=True, deflate_fonts=True, use_objstms=1)


def main(src, dst):
    try:
        compress(src, dst)
    except SystemExit:
        raise
    except Exception as e:
        sys.stderr.write(helper.reason(e) + "\n")
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
