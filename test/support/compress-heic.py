# SPDX-License-Identifier: AGPL-3.0-or-later
"""HEIC files for the Compress tests, made at run time with pillow-heif, and what the tests ask of a result.

  python compress-heic.py make <name> <out.heic>   name: photo, turned, alpha, ten, two, big, tiny
  python compress-heic.py facts <in.heic>          prints JSON: size, mode, bit depth, pictures, EXIF make, model and orientation,
                                                   profile and XMP sizes, thumbnails
  python compress-heic.py drift <a.heic> <b.heic>  prints how far apart the pictures look, 0 to 255 (255 when their sizes differ)

A picture is random noise, blurred, with a few flat shapes on it, so that it neither compresses to nothing nor looks like a test
pattern. The same seed gives the same bytes. "turned" is lopsided (a red left half, a blue right half) and carries EXIF orientation 6, so
a result that was turned twice, or not at all, differs from it by a lot.
"""
import json
import random
import sys

import pillow_heif
from PIL import Image, ImageCms, ImageChops, ImageDraw, ImageFilter, ImageStat

pillow_heif.register_heif_opener()
XMP = b'<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta><?xpacket end="w"?>'


def picture(seed, width, height, mode="RGB"):
    data = random.Random(seed).randbytes(width * height * len(mode))
    image = Image.frombytes(mode, (width, height), data).filter(ImageFilter.GaussianBlur(2))
    draw = ImageDraw.Draw(image)
    draw.rectangle((width // 8, height // 8, width // 2, height // 2), fill=(200, 40, 40, 255)[:len(mode)])
    draw.ellipse((width // 2, height // 3, width * 7 // 8, height * 7 // 8), fill=(30, 60, 200, 255)[:len(mode)])
    return image


def exif(orientation=1):
    tags = Image.Exif()
    tags[271], tags[272], tags[274] = "Pomelo", "Test camera", orientation
    return tags.tobytes()


def make(name, out):
    if name == "ten":
        pillow_heif.from_bytes("RGB;16", (256, 256), (random.Random(1).randbytes(256 * 256 * 6))).save(out, quality=60, bit_depth=10)
    elif name == "two":
        heif = pillow_heif.from_pillow(picture(1, 300, 200))
        heif.add_from_pillow(picture(2, 300, 200))
        heif.save(out, quality=60)
    elif name == "turned":
        image = Image.new("RGB", (400, 300), (200, 40, 40))
        image.paste((30, 60, 200), (200, 0, 400, 300))
        image.save(out, format="HEIF", quality=85, exif=exif(6))
    elif name == "alpha":
        image = picture(3, 400, 300, "RGBA")
        image.putalpha(Image.linear_gradient("L").resize((400, 300)))
        image.save(out, format="HEIF", quality=85)
    elif name == "tiny":
        Image.new("RGB", (64, 64), (255, 140, 30)).save(out, format="HEIF", quality=85)
    else:
        size = (3000, 2000) if name == "big" else (1200, 900)
        profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        picture(4, *size).save(out, format="HEIF", quality=85, exif=exif(), icc_profile=profile, xmp=XMP)


def facts(path):
    heif = pillow_heif.open_heif(path)
    info = heif[0].info
    tags = Image.Exif()
    if info.get("exif"):
        tags.load(info["exif"])
    return dict(size=list(heif[0].size), mode=heif[0].mode, bits=info.get("bit_depth"), pictures=len(heif),
                make=tags.get(271), model=tags.get(272), orientation=tags.get(274),
                icc=len(info.get("icc_profile") or b""), xmp=len(info.get("xmp") or b""), thumbnails=info.get("thumbnails"))


def drift(a, b):
    first, second = (pillow_heif.open_heif(p)[0].to_pillow().convert("RGBA") for p in (a, b))
    if first.size != second.size:
        return 255
    return max(ImageStat.Stat(ImageChops.difference(first, second)).mean)


if __name__ == "__main__":
    if sys.argv[1] == "make":
        make(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == "facts":
        print(json.dumps(facts(sys.argv[2])))
    else:
        print(drift(sys.argv[2], sys.argv[3]))
