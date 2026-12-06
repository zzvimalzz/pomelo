# SPDX-License-Identifier: AGPL-3.0-or-later
"""Renders pages of a PDF with PyMuPDF at 100 dpi and compares each with the picture pdf.js drew of the same page.
usage: python pdf-render-compare.py <file.pdf> <folder holding 1.png, 2.png ...>
Prints one JSON line per picture: the page, PyMuPDF's time in ms and the similarity (1 minus the mean grey difference)."""
import json
import os
import sys
import time

import pymupdf

pdf, folder = sys.argv[1:3]
doc = pymupdf.open(pdf)
for name in sorted(os.listdir(folder), key=lambda n: int(n.split(".")[0])):
    n = int(name.split(".")[0])
    started = time.perf_counter()
    mine = doc[n - 1].get_pixmap(dpi=100, colorspace=pymupdf.csGRAY)
    ms = (time.perf_counter() - started) * 1000
    drawn = pymupdf.Pixmap(os.path.join(folder, name))
    if drawn.alpha:
        drawn = pymupdf.Pixmap(drawn, 0)
    drawn = pymupdf.Pixmap(pymupdf.csGRAY, drawn)
    # A page whose size differs by more than a rounding pixel is a different picture, not a near one.
    if abs(mine.width - drawn.width) > 2 or abs(mine.height - drawn.height) > 2:
        similarity = 0.0
    else:
        w, h = min(mine.width, drawn.width), min(mine.height, drawn.height)
        a, b = (b"".join(p.samples[y * p.width:y * p.width + w] for y in range(h)) for p in (mine, drawn))
        similarity = 1 - sum(abs(x - y) for x, y in zip(a, b)) / (len(a) * 255)
    print(json.dumps({"page": n, "ms": round(ms, 1), "similarity": round(similarity, 4)}))
