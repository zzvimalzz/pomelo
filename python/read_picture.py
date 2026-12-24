# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: the text and the codes in a picture, for the image editor. The text is read with the OCR engine of pdf_ocr.py, and QR codes and barcodes
(EAN-13, EAN-8 and UPC-A) with OpenCV, which comes with it.

usage: python read_picture.py < picture      (a JPG or a PNG on standard input)
Prints one line of JSON and OK:
    {"rows": [[{"text", "cx", "cy", "w", "h", "angle"}]], "codes": [{"kind": "qr" | "barcode", "text", "cx", "cy", "w", "h", "angle"}]}
The rows are in reading order, and what stands side by side is in one row. A place is in pixels of the picture: the middle, the size along and across the text, and the
angle in degrees, clockwise. Exit 1 failed, 2 the OCR component is not installed.
"""
import json
import math
import statistics
import sys
import time

import helper

helper.require("The OCR component", "pymupdf", "rapidocr", "cv2")
import cv2  # noqa: E402
import numpy as np  # noqa: E402
import pymupdf  # noqa: E402
from pdf_ocr import engine, seen  # noqa: E402

UNSURE = 0.85                # mean score of a page; upright pages score 0.95 or more, one read upside down 0.75 or less
SLACK, LEVEL = 2.5, 1        # degrees a line may be off the page's angle, and a page off level, and still be taken for straight
TILT = 20                    # degrees; the barcode reader misses many codes that stand exactly upright, and finds them tilted
PROSE_LINES, PROSE_CHARS = 3, 15      # a column of text has this many lines or more, half of them this long or longer; a column of prices has not


def read_lines(image):
    """(the lines as `seen` gives them, how sure the engine is of them)"""
    result = engine()(image, use_cls=False)
    height, width = image.shape[:2]
    gray = pymupdf.Pixmap(pymupdf.csGRAY, width, height, cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).tobytes(), False)
    return seen(result, gray), statistics.fmean(result.scores) if result.scores else 1


def place(corners):
    """The middle, size and angle of a box whose text runs from the first corner to the second."""
    (ax, ay), (bx, by), (cx, cy) = corners[:3]
    return {"cx": sum(x for x, y in corners) / 4, "cy": sum(y for x, y in corners) / 4, "w": math.hypot(bx - ax, by - ay), "h": math.hypot(cx - bx, cy - by),
            "angle": math.degrees(math.atan2(by - ay, bx - ax))}


def lines_of(image):
    """The lines of a picture that may be on its side or upside down. The engine turns a tall box a quarter to the left before it reads it, so what it read there runs
    down the right side of the box. A picture it is unsure of is read upside down as well, and the better reading is kept."""
    found, sure = read_lines(image)
    if found and sure < UNSURE:
        turned, better = read_lines(cv2.rotate(image, cv2.ROTATE_180))
        if turned and better > sure:
            height, width = image.shape[:2]
            found = [(text, [(width - x, height - y) for x, y in box]) for text, box in turned]
    lines = []
    for text, box in found:
        if math.dist(box[0], box[3]) >= 1.5 * math.dist(box[0], box[1]):
            box = box[1:] + box[:1]
        lines.append({"text": text, **place(box)})
    return lines


def apart(a, b):
    """How far apart two angles are, in degrees."""
    return abs((a - b + 180) % 360 - 180)


def straighten(lines):
    """Gives every line that runs nearly the way the page does the angle of the page: the engine's boxes are up to a degree or two off. Returns that angle."""
    turn = statistics.median_low(line["angle"] for line in lines)
    level = round(turn / 90) * 90
    turn = level if apart(turn, level) < LEVEL else turn
    for line in lines:
        if apart(line["angle"], turn) < SLACK:
            line["angle"] = turn
    return turn


def upright(lines, angle):
    """[(x0, y0, x1, y1, line)] with the page turned back by the angle of its lines."""
    turn = math.radians(-angle)
    cos, sin = math.cos(turn), math.sin(turn)
    boxes = []
    for line in lines:
        x, y = line["cx"] * cos - line["cy"] * sin, line["cx"] * sin + line["cy"] * cos
        boxes.append((x - line["w"] / 2, y - line["h"] / 2, x + line["w"] / 2, y + line["h"] / 2, line))
    return boxes


def prose(boxes):
    return len(boxes) >= PROSE_LINES and statistics.median(len(b[4]["text"]) for b in boxes) >= PROSE_CHARS


def gutter(boxes):
    """Where the space between two columns of text is, or None. A few lines may cross it, such as a title over both columns."""
    best = None
    for x in sorted({b[2] for b in boxes}):
        left, right = [b for b in boxes if b[2] <= x], [b for b in boxes if b[0] >= x]
        crossing = len(boxes) - len(left) - len(right)
        if crossing <= len(boxes) / 5 and prose(left) and prose(right) and (best is None or crossing < best[0]):
            best = (crossing, x)
    return best and best[1]


def rows_of(boxes):
    rows = []
    for box in sorted(boxes, key=lambda b: b[1] + b[3]):
        middle = (box[1] + box[3]) / 2
        if rows and rows[-1][0][1] < middle < rows[-1][0][3]:
            rows[-1].append(box)
        else:
            rows.append([box])
    return [[b[4] for b in sorted(row, key=lambda b: b[0])] for row in rows]


def in_order(boxes):
    """The rows of a page in reading order: one column after the other, between the lines that cross them."""
    x = gutter(boxes)
    if x is None:
        return rows_of(boxes)
    rows, band = [], []
    for box in sorted(boxes, key=lambda b: b[1]) + [None]:
        if box and (box[2] <= x or box[0] >= x):
            band.append(box)
            continue
        for column in ([b for b in band if b[2] <= x], [b for b in band if b[0] >= x]):
            rows += in_order(column)
        band = []
        if box:
            rows.append([box[4]])
    return rows


def codes_in(image):
    """Every code that can be read, each once."""
    height, width = image.shape[:2]
    level = np.array([[1.0, 0, 0], [0, 1, 0]])
    c, s = math.cos(math.radians(TILT)), math.sin(math.radians(TILT))
    tilted = np.array([[c, s, 0], [-s, c, width * s]])
    codes = {}

    def add(kind, texts, boxes, moved):
        back = cv2.invertAffineTransform(moved)
        for text, box in zip(texts, boxes if boxes is not None else ()):
            if text:
                codes.setdefault((kind, text), {"kind": kind, "text": text, **place([(float(x), float(y)) for x, y in cv2.transform(box.reshape(1, -1, 2), back)[0]])})

    _, texts, boxes, _ = cv2.QRCodeDetectorAruco().detectAndDecodeMulti(image)
    add("qr", texts, boxes, level)
    reader = cv2.barcode.BarcodeDetector()
    for moved, size in ((level, (width, height)), (tilted, (int(width * c + height * s) + 1, int(width * s + height * c) + 1))):
        _, texts, boxes = reader.detectAndDecodeMulti(cv2.warpAffine(image, moved, size, borderValue=(255, 255, 255)))[:3]
        add("barcode", texts, boxes, moved)
    return list(codes.values())


def inside(line, code):
    """Whether the middle of a line is in a code, where the engine takes the squares for letters."""
    turn, x, y = math.radians(code["angle"]), line["cx"] - code["cx"], line["cy"] - code["cy"]
    return abs(x * math.cos(turn) + y * math.sin(turn)) < code["w"] / 2 and abs(y * math.cos(turn) - x * math.sin(turn)) < code["h"] / 2


def read(image):
    started = time.monotonic()
    codes = codes_in(image)
    helper.log("codes looked for in %d ms" % ((time.monotonic() - started) * 1000))
    lines = [line for line in lines_of(image) if any(c.isalnum() for c in line["text"]) and not any(inside(line, code) for code in codes)]
    return {"rows": in_order(upright(lines, straighten(lines))) if lines else [], "codes": codes}


def main():
    try:
        found = read(cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), np.uint8), cv2.IMREAD_COLOR))
    except Exception as e:
        helper.log("failed (%s)" % type(e).__name__)
        helper.refuse("The picture could not be read")
    print(json.dumps(found))
    print("OK")


if __name__ == "__main__":
    main()
