# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: writes a smaller copy of a HEIC photo at the same size in pixels (pillow-heif, which bundles libheif and the x265 encoder).

usage: python compress_heic.py <in.heic> <out.heic> <quality>
The picture is saved again at quality (0 to 100). Its EXIF, XMP, colour profile, thumbnail and transparency come with it, and an HDR gain
map does not: pillow-heif reads it but cannot write it. A file that is not really HEIC, holds several pictures, has more than 8 bits a
channel or has a depth map is refused, since saving it again would lose or change more than that.
Exit codes: 0 done, 1 failed or refused (one line on stderr), 2 pillow-heif is not installed.
"""
import os
import sys

import helper

helper.require("pillow-heif", "pillow_heif", "PIL")
import pillow_heif  # noqa: E402

# x265's own default, which libheif uses: 10% to 17% smaller than "medium" at the same quality, and no smaller again at "slower".
PRESET = "slow"


def refuse(message):
    sys.stderr.write(message + "\n")
    sys.exit(1)


def compress(src, dst, quality):
    if pillow_heif.get_file_mimetype(src) not in ("image/heic", "image/heif"):
        refuse("This file is not really a %s file" % os.path.splitext(src)[1].lower())
    try:
        heif = pillow_heif.open_heif(src, depth_images=True, aux_images=False)
    except Exception:
        refuse("This file is damaged or cannot be read")
    if len(heif) > 1:
        refuse("Pictures with several pages or frames are left as they are")
    picture = heif[0]
    if picture.info.get("bit_depth", 8) > 8:
        refuse("HDR photos are left as they are")
    if picture.info.get("depth_images"):
        refuse("Portrait photos with depth are left as they are")
    helper.progress(0.1)
    # to_pillow turns the picture upright and sets the EXIF orientation to 1, which is what is saved. Copying the old EXIF by hand
    # would turn it a second time.
    pillow_heif.register_heif_opener()
    picture.to_pillow().save(dst, format="HEIF", quality=quality, enc_params={"preset": PRESET})


def main(src, dst, quality):
    try:
        compress(src, dst, min(100, max(0, int(quality))))
    except SystemExit:
        raise
    except Exception as e:
        sys.stderr.write("HEIC compress failed: %s\n" % str(e).replace("\n", " ")[:300])
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
