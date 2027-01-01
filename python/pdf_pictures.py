# SPDX-License-Identifier: AGPL-3.0-or-later
"""The pictures of a PDF that are worth keeping in Markdown and HTML (PyMuPDF)."""
import math
from collections import Counter

import pymupdf

MAX_PIXELS = 4_000_000


def same_size(pix, mask):
    """A picture and its mask, which a PDF may hold in two sizes, both in the larger one."""
    if (pix.width, pix.height) == (mask.width, mask.height):
        return pix, mask
    w, h = max(pix.width, mask.width), max(pix.height, mask.height)
    k = min(1, math.sqrt(MAX_PIXELS / (w * h)))
    size = max(1, int(w * k)), max(1, int(h * k))
    return pymupdf.Pixmap(pix, *size), pymupdf.Pixmap(mask, *size)


class Pictures:
    """Pictures worth keeping: not tiny, not the page-sized background of a page of text, and not a logo repeated on every page."""

    def __init__(self, doc):
        self.doc = doc
        self.seen = Counter()
        for page in doc:
            for info in page.get_image_info(xrefs=True):
                if info.get("xref"):
                    self.seen[info["xref"]] += 1

    def on_page(self, page, has_text):
        found = []
        for info in page.get_image_info(xrefs=True):
            r = pymupdf.Rect(info["bbox"])
            xref = info.get("xref")
            if not xref or r.width < 24 or r.height < 24:
                continue
            if has_text and r.width * r.height > 0.8 * page.rect.width * page.rect.height:
                continue
            if self.seen[xref] > 2 and len(self.doc) > 2:
                continue
            data = self.encode(page, xref, r)
            if data:
                found.append((r, data))
        return found

    def encode(self, page, xref, rect):
        try:
            pix = pymupdf.Pixmap(self.doc, xref)
            smask = self.doc.extract_image(xref).get("smask", 0)
            if smask:
                pix = pymupdf.Pixmap(*same_size(pix, pymupdf.Pixmap(self.doc, smask)))
            if pix.colorspace and pix.colorspace.n > 3:
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            if pix.width * pix.height > MAX_PIXELS:
                pix.shrink(1)
            raw = self.doc.extract_image(xref)
            if raw["ext"] in ("jpeg", "jpg") and not smask and raw.get("colorspace", 3) in (1, 3):
                return raw["image"], "jpg"
            return pix.tobytes("png"), "png"
        except Exception:
            return None
