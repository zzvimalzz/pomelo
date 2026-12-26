# SPDX-License-Identifier: AGPL-3.0-or-later
"""Repairs to the letters of a page as MuPDF gives them, before they are read as text."""

import re

from pdf_fonts import MATH_ITALIC, MATH_SYMBOLS

from .common import bare

APART = re.compile(r"(?!\s)[!-\u058f\u2010-\u2fff]")          # the letters of Arabic, Hindi or Thai overlap and leave gaps inside words


def mend_letters(blocks):
    """Mathematical letters whose text map lost the first digit of their number (U+1D45D written as D45D, a Korean syllable) get it back."""
    for s in (s for b in blocks for ln in b.get("lines", ()) for s in ln["spans"]):
        if MATH_ITALIC.match(bare(s["font"])) or MATH_SYMBOLS.search(s["font"]):
            for c in s["chars"]:
                if "\ud400" <= c["c"] <= "\ud7ff":
                    c["c"] = chr(0x10000 + ord(c["c"]))


def tight_blanks(blocks):
    """The word gaps of a line set very tight, which MuPDF reads as blanks only from 0.15 of the size: gaps of 0.11 or more between letters of one font that otherwise touch."""
    for ln in (ln for b in blocks for ln in b.get("lines", ()) if ln["dir"][0] >= 0.98):
        chars = [(c, s) for s in ln["spans"] for c in s["chars"]]
        gaps = [(b["bbox"][0] - a["bbox"][2]) / s["size"] for (a, s), (b, _) in zip(chars, chars[1:])]
        if len(gaps) < 8 or abs(sorted(gaps)[len(gaps) // 2]) > 0.02:
            continue
        after = {id(a): b for (a, s), (b, t), gap in zip(chars, chars[1:], gaps) if 0.11 <= gap < 0.15 and s["font"] == t["font"] and APART.match(a["c"]) and APART.match(b["c"])}
        for s in ln["spans"] if after else ():
            s["chars"] = [c for a in s["chars"] for c in ((a, {"c": " ", "origin": after[id(a)]["origin"]}) if id(a) in after else (a,))]
