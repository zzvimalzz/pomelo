# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pomelo helper: the QR codes and barcodes that the pixels of a picture hide, for the Forensic window.

usage: python hidden_codes.py WIDTH HEIGHT LOW < pixels      (four bytes for each pixel: red, green, blue and alpha)
Looks in each channel, and in each of its LOW lowest bits, for codes that cannot be read in the picture itself. Prints one line of JSON and OK:
    {"codes": [{"kind": "qr" | "barcode", "text", "channel": 0 to 3, "bit": 0 to LOW - 1, or null for the whole channel}]}
Exit 1 failed, 2 the OCR component is not installed.
"""
import json
import sys

import helper
from read_picture import codes_in, cv2, np

MOST_CODES, MOST_TEXT = 100, 4096


def codes_in_view(view):
    codes = codes_in(view, quick=True)
    if any(code["kind"] == "barcode" for code in codes):
        # The rows of a table can be read as a barcode, but as another one at another size.
        again = {code["text"] for code in codes_in(cv2.resize(view, None, fx=1.5, fy=1.5), quick=True)}
        codes = [code for code in codes if code["kind"] == "qr" or code["text"] in again]
    return codes


def hidden_codes(pixels, low):
    told = {(code["kind"], code["text"]) for code in codes_in(cv2.cvtColor(pixels, cv2.COLOR_RGBA2BGR))}
    found, before = [], None
    for channel in range(4):
        values = cv2.extractChannel(pixels, channel)
        if before is not None and np.array_equal(values, before):
            continue
        before = values
        for bit in (None, *range(low)):
            view = cv2.normalize(values if bit is None else values >> bit & 1, None, 0, 255, cv2.NORM_MINMAX)
            for code in codes_in_view(view):
                if (code["kind"], code["text"]) not in told:
                    told.add((code["kind"], code["text"]))
                    found.append({"kind": code["kind"], "text": code["text"][:MOST_TEXT], "channel": channel, "bit": bit})
    return found[:MOST_CODES]


def main():
    width, height, low = map(int, sys.argv[1:4])
    try:
        codes = hidden_codes(np.frombuffer(sys.stdin.buffer.read(), np.uint8).reshape(height, width, 4), low)
    except Exception as e:
        helper.log("failed (%s)" % type(e).__name__)
        helper.refuse("The picture could not be read")
    print(json.dumps({"codes": codes}))
    print("OK")


if __name__ == "__main__":
    main()
