# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: write HEIC (HEVC in HEIF) with pillow-heif, which bundles libheif and the x265 encoder.

usage: python image_to_heic.py <input image> <output.heic>
Prints OK; a one-line reason on stderr otherwise (exit 1 failed, 2 pillow-heif is not installed).
"""
import sys

import helper

helper.require("pillow-heif", "pillow_heif", "PIL")
import pillow_heif  # noqa: E402
from PIL import Image, ImageOps  # noqa: E402


def main(src, dst):
    pillow_heif.register_heif_opener()
    try:
        im = Image.open(src)
        im = ImageOps.exif_transpose(im)          # keep phone photos upright
        if im.mode.startswith("I;16"):             # Pillow cuts 16-bit greys off at 255, which makes nearly all of them white
            im = im.convert("I").point(lambda v: v * (1 / 256)).convert("L")
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA" if im.has_transparency_data else "RGB")
        im.save(dst, format="HEIF", quality=85)
    except Exception as e:
        helper.log("failed (%s)" % type(e).__name__)
        helper.refuse("HEIC encode failed")
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
