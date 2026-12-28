# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: the text and the codes in a picture, for the image editor. The text is read with the OCR engine of pdf_ocr.py, and QR codes and barcodes
(EAN-13, EAN-8 and UPC-A) with OpenCV, which comes with it.

usage: python read_picture.py < picture      (a JPG or a PNG on standard input)
Prints one line of JSON and OK:
    {"lines": [{"text", "before", "cx", "cy", "w", "h", "angle"}], "codes": [{"kind": "qr" | "barcode", "text", "cx", "cy", "w", "h", "angle"}]}
The lines are in reading order. `before` is what stands between a line and the one before it: a space when the sentence runs on, a tab between the cells of a row, a
line break, or two before a new paragraph. A place is in pixels of the picture: the middle, the size along and across the text, and the angle in degrees, clockwise.
Exit 1 failed, 2 the OCR component is not installed.
"""
import json
import math
import statistics
import sys
import time
from collections import Counter

import helper

helper.require("The OCR component", "pymupdf", "rapidocr", "cv2")
import cv2  # noqa: E402
import numpy as np  # noqa: E402
import pymupdf  # noqa: E402
from pdf_ocr import engine, seen  # noqa: E402

SMALL = 20                   # pixels; the engine misreads or misses letters lower than this
PART, SHARED = 1600, 300     # pixels; the height of the parts a picture with small letters is read in, and how much of it two parts share
TALL = 2.5                   # times as high as wide: a picture of a long page, whose letters are always small on the copy
ICONS, CLEAR = "口日目回田0OoD", 0.95      # what the engine takes a small icon for, and how sure it is of a real one of these
UNSURE = 0.85                # mean score of a page; upright pages score 0.95 or more, one read upside down 0.75 or less
SLACK, LEVEL = 2.5, 1        # degrees a line may be off the page's angle, and a page off level, and still be taken for straight
TILT = 20                    # degrees; the barcode reader misses many codes that stand exactly upright, and finds them tilted
COARSE = 1000                # pixels; the longer side of the copy that is searched for the stripes of a barcode
BLUR, SLICE = 25, 45         # pixels; how far round a point the stripes are looked for on that copy, and the height of a slice through a barcode
SAME, PARTED = 1.3, 0.5      # lines of one paragraph are at most this many times as high as each other, and less than this share of their height apart
WRAPPED, SURELY = 25, 40     # characters; a shorter line is an entry of a list or an address, and not one that ran out of room, unless a small letter follows it
PROSE_LINES, PROSE_CHARS = 3, 15      # a column of text has this many lines or more, half of them this long or longer; a column of prices has not


def read_lines(image):
    """(the lines as `seen` gives them, how sure the engine is of them)"""
    result = engine()(image, use_cls=False)
    height, width = image.shape[:2]
    gray = pymupdf.Pixmap(pymupdf.csGRAY, width, height, cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).tobytes(), False)
    lines = [(text.strip("□ "), box) for text, box, score in seen(result, gray) if any(c.isalnum() for c in text) and (score >= CLEAR or text.strip(ICONS))]
    return lines, statistics.fmean(result.scores) if result.scores else 1


def place(corners):
    """The middle, size and angle of a box whose text runs from the first corner to the second."""
    (ax, ay), (bx, by), (cx, cy) = corners[:3]
    return {"cx": sum(x for x, y in corners) / 4, "cy": sum(y for x, y in corners) / 4, "w": math.hypot(bx - ax, by - ay), "h": math.hypot(cx - bx, cy - by),
            "angle": math.degrees(math.atan2(by - ay, bx - ax))}


def placed(found):
    """The lines with their places. The engine turns a tall box a quarter to the left before it reads it, so what it read there runs down the right side of the box."""
    lines = []
    for text, box in found:
        if math.dist(box[0], box[3]) >= 1.5 * math.dist(box[0], box[1]):
            box = box[1:] + box[:1]
        lines.append({"text": text, **place(box)})
    return lines


def lines_of(image, found, sure):
    """The lines that `read_lines` found in a picture. One it is unsure of may be upside down, so it is read that way as well, and the better reading is kept."""
    if found and sure < UNSURE:
        turned, better = read_lines(cv2.rotate(image, cv2.ROTATE_180))
        if turned and better > sure:
            height, width = image.shape[:2]
            found = [(text, [(width - x, height - y) for x, y in box]) for text, box in turned]
    return placed(found)


def lines_in(image, turned=False):
    """The lines of a picture of any size. The engine works on a copy whose longer side is `max_side_len`, so a picture whose letters are small on that copy is read
    in parts at its full size, cut between its lines. A line in what two parts share is taken from the part that has more of what is round it. A picture on its side
    is turned first: the engine cuts lines that run down a picture into pieces, or misses them all, when there is a pattern behind them."""
    (height, width), size = image.shape[:2], engine().max_side_len
    longer, whole = max(height, width), []
    if longer <= size or height < TALL * width:
        found, sure = read_lines(image)
        whole = placed(found)
        if not turned and (not whole or 45 < abs(statistics.median_low(line["angle"] for line in whole)) < 135):
            return [{**line, "cx": width - line["cy"], "cy": line["cx"], "angle": (line["angle"] + 270) % 360 - 180} for line in lines_in(cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE), True)]
        if longer <= size or not whole or statistics.median(line["h"] for line in whole) * size / longer >= SMALL:
            return lines_of(image, found, sure)
    count = max(1, math.ceil((height - SHARED) / (PART - SHARED)))
    step = (height - SHARED) / count
    large = [line for line in whole if line["h"] > SHARED / 2]
    lines = list(large)
    engine().max_side_len = longer
    for i in range(count):
        start = round(i * step)
        end = round(start + step + SHARED)
        part = image[start:end]
        for line in lines_of(part, *read_lines(part)):
            line["cy"] += start
            if (i == 0 or line["cy"] >= start + SHARED / 2) and (i == count - 1 or line["cy"] < end - SHARED / 2) and not any(inside(line, other) for other in large):
                lines.append(line)
    engine().max_side_len = size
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


def in_step(left, right):
    """Whether lines of the shorter of two columns have one beside them in the other, as in a table. A few do by chance."""
    fewer, more = sorted((left, right), key=len)
    return sum(any(abs(a[1] + a[3] - b[1] - b[3]) < 0.7 * (a[3] - a[1]) for b in more) for a in fewer) > len(fewer) / 4


def gutter(boxes):
    """Where the space between two columns of text is, or None. A few lines may cross it, such as a title over both columns."""
    best = None
    for x in sorted({b[2] for b in boxes}):
        left, right = [b for b in boxes if b[2] <= x], [b for b in boxes if b[0] >= x]
        crossing = len(boxes) - len(left) - len(right)
        if crossing <= len(boxes) / 5 and min(len(left), len(right)) > 1 and (prose(left) and prose(right) or not in_step(left, right)) and (best is None or crossing < best[0]):
            best = (crossing, x)
    return best and best[1]


def rows_of(boxes):
    """The boxes in rows from top to bottom, and each row from left to right."""
    rows = []
    for box in sorted(boxes, key=lambda b: b[1] + b[3]):
        middle = (box[1] + box[3]) / 2
        if rows and rows[-1][0][1] < middle < rows[-1][0][3]:
            rows[-1].append(box)
        else:
            rows.append([box])
    return [sorted(row, key=lambda b: b[0]) for row in rows]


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
            rows.append([box])
    return rows


def runs_on(row, after, right):
    """Whether the sentence of a row goes on in the row after it: the first word there had no room left before `right`, where the paragraph ends."""
    (x0, _, x1, _, line), last = after[0], row[-1]
    text = line["text"]
    word = (x1 - x0) * (len(text.split()[0]) + 1) / len(text)
    return len(row) == len(after) == 1 and len(last[4]["text"]) >= (WRAPPED if text[0].islower() else SURELY) and last[2] + word > right


def paragraphs(rows):
    """The rows in groups of the same size of letters with no gap between them."""
    groups = []
    for row in rows:
        top, height = min(b[1] for b in row), statistics.median(b[3] - b[1] for b in row)
        if groups:
            last = groups[-1][-1]
            bottom, before = max(b[3] for b in last), statistics.median(b[3] - b[1] for b in last)
            if max(height, before) <= SAME * min(height, before) and -height < top - bottom < PARTED * min(height, before) and row[0][0] < max(b[2] for b in last) and last[0][0] < row[-1][2]:
                groups[-1].append(row)
                continue
        groups.append([row])
    return groups


def as_text(rows):
    """The lines of the rows one after the other, each with what stands before it."""
    lines = []
    for group in paragraphs(rows):
        right = max(row[-1][2] for row in group)
        for i, row in enumerate(group):
            for j, box in enumerate(row):
                if j:
                    before = " " if box[0] - row[j - 1][2] < box[3] - box[1] else "\t"
                elif i:
                    before = " " if runs_on(group[i - 1], row, right) else "\n"
                else:
                    before = "\n\n" if lines else ""
                lines.append({**box[4], "before": before})
    return lines


def striped(image):
    """The areas full of parallel stripes: their corners, and the angle in degrees at which to cut across the stripes."""
    scale = min(1, COARSE / max(image.shape[:2]))
    gray = cv2.cvtColor(cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    x, y = cv2.Sobel(gray, cv2.CV_32F, 1, 0), cv2.Sobel(gray, cv2.CV_32F, 0, 1)
    xx, yy, xy = (cv2.blur(product, (BLUR, BLUR)) for product in (x * x, y * y, x * y))
    strength = xx + yy
    alike = np.sqrt((xx - yy) ** 2 + 4 * xy * xy) / (strength + 1)
    areas = []
    for contour in cv2.findContours(((alike > 0.8) & (strength > 3000)).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
        if cv2.contourArea(contour) >= 1500:
            (cx, cy), (w, h), turn = cv2.minAreaRect(contour)
            at = min(int(cy), gray.shape[0] - 1), min(int(cx), gray.shape[1] - 1)
            areas.append((cv2.boxPoints(((cx, cy), (w - BLUR / 2, h - BLUR / 2), turn)) / scale, math.degrees(math.atan2(2 * xy[at], xx[at] - yy[at])) / 2))
    return areas


def cut_across(image):
    """[(number, corners)] of the EAN-13 barcodes in the striped areas, which OpenCV reads from a slice where it does not find them itself. A number counts when two
    slices agree on it, and the shorter kinds are left out: their checks let wrong numbers through."""
    reader, found = cv2.barcode.BarcodeDetector(), []
    for corners, angle in striped(image):
        (cx, cy), side = corners.mean(axis=0).tolist(), max(math.dist(corners[0], corners[1]), math.dist(corners[1], corners[2]))
        width, votes = int(side * 1.4), Counter()
        across = cv2.getRotationMatrix2D((cx, cy), angle, 1)
        across[:, 2] += (width / 2 - cx, SLICE / 2 - cy)
        slices = np.array([[[0, 0], [width - 1, 0], [width - 1, SLICE * 3 - 1], [0, SLICE * 3 - 1]]], np.float32)
        for off in (-0.2, -0.1, 0, 0.1, 0.2):
            piece = cv2.warpAffine(image, across + np.array([[0, 0, 0], [0, 0, off * side]]), (width, SLICE), borderValue=(255, 255, 255))
            votes.update(text for text in reader.decodeWithType(cv2.resize(piece, (width, SLICE * 3)), slices)[1] if len(text) == 13)
        found += [(text, corners) for text, count in votes.most_common(1) if count > 1]
    return found


def codes_in(image, quick=False):
    """Every code that can be read, each once, but with `quick` no barcode that is tilted."""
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
    for moved, size in ((level, (width, height)), (tilted, (int(width * c + height * s) + 1, int(width * s + height * c) + 1)))[:1 if quick else 2]:
        _, texts, boxes = reader.detectAndDecodeMulti(cv2.warpAffine(image, moved, size, borderValue=(255, 255, 255)))[:3]
        add("barcode", texts, boxes, moved)
    if not quick and not any(kind == "barcode" for kind, _ in codes):
        for text, corners in cut_across(image):
            add("barcode", [text], [corners], level)
    return list(codes.values())


def inside(line, code):
    """Whether the middle of a line is in a code, where the engine takes the squares for letters, or in another line."""
    turn, x, y = math.radians(code["angle"]), line["cx"] - code["cx"], line["cy"] - code["cy"]
    return abs(x * math.cos(turn) + y * math.sin(turn)) < code["w"] / 2 and abs(y * math.cos(turn) - x * math.sin(turn)) < code["h"] / 2


def read(image):
    started = time.monotonic()
    codes = codes_in(image)
    helper.log("codes looked for in %d ms" % ((time.monotonic() - started) * 1000))
    lines = [line for line in lines_in(image) if not any(inside(line, code) for code in codes)]
    return {"lines": as_text(in_order(upright(lines, straighten(lines)))) if lines else [], "codes": codes}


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
