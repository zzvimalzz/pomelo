# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pictures with text and codes for the read-picture test, drawn at run time, and what python/read_picture.py finds in them.

  python read-picture.py <python folder>            prints JSON: { name: { lines, codes } } for each picture below
  python read-picture.py <python folder> <out.jpg>  writes the page of codes
"""
import json
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

LEFT = "0001101 0011001 0010011 0111101 0100011 0110001 0101111 0111011 0110111 0001011".split()
RIGHT = ["".join("10"[int(bar)] for bar in bars) for bars in LEFT]
OTHER = [bars[::-1] for bars in RIGHT]
SIDES = "LLLLLL LLGLGG LLGGLG LLGGGL LGLLGG LGGLLG LGGGLL LGLGLG LGLGGL LGGLGL".split()


def text(size, lines):
    """A white picture with [(x, y, height, words)] on it."""
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    for x, y, height, words in lines:
        draw.text((x, y), words, font=ImageFont.truetype("arial.ttf", height), fill="black")
    return np.array(image)[:, :, ::-1].copy()


def turned(image, angle):
    return np.array(Image.fromarray(image).rotate(angle, expand=True, fillcolor="white"))


def ean13(digits):
    pairs = zip(SIDES[int(digits[0])], digits[1:7])
    return "101" + "".join((LEFT if side == "L" else OTHER)[int(d)] for side, d in pairs) + "01010" + "".join(RIGHT[int(d)] for d in digits[7:]) + "101"


def ean8(digits):
    return "101" + "".join(LEFT[int(d)] for d in digits[:4]) + "01010" + "".join(RIGHT[int(d)] for d in digits[4:]) + "101"


def codes():
    page = np.full((1200, 1800, 3), 255, np.uint8)
    for i, held in enumerate(["https://example.com/a?b=1", "WIFI:T:WPA;S:Home;P:secret;;", "javascript:alert(1)"]):
        code = cv2.copyMakeBorder(cv2.QRCodeEncoder.create().encode(held), 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255)
        code = cv2.resize(code, None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST)
        page[100:100 + code.shape[0], 60 + i * 560:60 + i * 560 + code.shape[1]] = code[:, :, None]
    for i, bars in enumerate([ean13("4006381333931"), ean13("0036000291452"), ean8("96385074")]):
        row = np.array([[0 if bar == "1" else 255 for bar in "0" * 12 + bars + "0" * 12]], np.uint8)
        row = cv2.resize(row, (row.shape[1] * 4, 160), interpolation=cv2.INTER_NEAREST)
        page[600 + i // 2 * 260:760 + i // 2 * 260, 80 + i % 2 * 800:80 + i % 2 * 800 + row.shape[1]] = row[:, :, None]
    return page


def main():
    if len(sys.argv) > 2:
        cv2.imwrite(sys.argv[2], codes())
        return
    sys.path.insert(0, sys.argv[1])
    from read_picture import read

    columns = text((1600, 700), [(200, 30, 46, "A title that stands over both of the columns")]
                   + [(x, 150 + i * 70, 32, "%s column line %d runs on" % (side, i + 1)) for side, x in (("Left", 80), ("Right", 860)) for i in range(7)])
    receipt = text((900, 500), [spot for i in range(5) for spot in ((60, 60 + i * 80, 34, "Oat milk number %d" % (i + 1)), (720, 60 + i * 80, 34, "%d.50" % (i + 3)))])
    # a screenshot of a long page, whose letters are 8 pixels high when the whole of it is made small enough for the engine
    tall = text((1300, 5600), [(80, 60 + i * 110, 22, "Entry number %d of the long page is here" % (i + 1)) for i in range(50)])
    story = text((1000, 620), [(60, 40, 44, "The morning ferry")] + [(60, 130 + i * 40, 28, words) for i, words in enumerate(
        ["The boat leaves at seven and calls at both of the", "islands before noon. Bring a coat, because the wind", "is cold.", "Tickets are sold on board."])]
        + [(60, 360, 28, "Dogs travel free of charge."), (60, 460, 28, "Adult"), (500, 460, 28, "12.50"), (60, 500, 28, "Child"), (500, 500, 28, "6.25")])
    badge = text((1000, 460), [(60, 120 + i * 45, 32, words) for i, words in enumerate(["Sample Person", "12 Example Road", "Example Park", "10000 Sampletown"])]
                 + [(640, 145 + i * 45, 32, words) for i, words in enumerate(["Visitor", "Day pass"])])
    icons = Image.fromarray(text((700, 420), [(110, 40 + i * 90, 26, words) for i, words in enumerate(["Lecture notes", "Practice quiz", "Reading list", "Final grade: 0"])]))
    for i in range(4):
        ImageDraw.Draw(icons).rounded_rectangle((60, 44 + i * 90, 82, 66 + i * 90), 4, outline="black", width=2)
    # a card with a fine pattern behind its letters, photographed on its side
    card = text((1600, 900), [(80, 120 + i * 42, 44, words) for i, words in enumerate(["SAMPLE PERSON", "FLAT 12", "THE EXAMPLE BUILDING", "LONG SAMPLE STREET", "10000 SAMPLETOWN", "EXAMPLE COUNTY"])])
    y, x = np.mgrid[0:900, 0:1600]
    waves = 30 * np.sin(x / 3 + 6 * np.sin(y / 40)) + 30 * np.sin(y / 4 + 5 * np.sin(x / 50))
    card = np.clip(card * 0.55 + 90 + waves[:, :, None], 0, 255).astype(np.uint8)
    # a barcode that is a small part of a photo and stands at an angle
    row = np.array([[0 if bar == "1" else 255 for bar in "0" * 12 + ean13("4006381333931") + "0" * 12]], np.uint8)
    small = cv2.resize(row, (row.shape[1] * 3, 140), interpolation=cv2.INTER_NEAREST)
    place = cv2.getRotationMatrix2D((small.shape[1] / 2, 70), 30, 1) + np.array([[0, 0, 1900], [0, 0, 1400]])
    far = cv2.cvtColor(cv2.GaussianBlur(cv2.warpAffine(small, place, (4000, 3000), borderValue=255), (0, 0), 1), cv2.COLOR_GRAY2BGR)
    pictures = {"card": card, "card on its side": np.rot90(card).copy(), "card on its other side": np.rot90(card, 3).copy(), "far": far, "columns": columns, "receipt": receipt, "tall": tall, "story": story, "badge": badge, "icons": np.array(icons), "blank": np.full((300, 400, 3), 255, np.uint8), "codes": codes(), "codes on their side": np.rot90(codes()).copy()}
    for angle in (90, 180, 270, 8):
        pictures["turned %d" % angle] = turned(columns, angle)
    print(json.dumps({name: read(image) for name, image in pictures.items()}))


main()
