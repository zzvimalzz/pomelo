# SPDX-License-Identifier: AGPL-3.0-or-later
"""Repairs to the letters of a page as MuPDF gives them, before they are read as text."""

import re

import pymupdf

from pdf_fonts import MATH_ITALIC, MATH_SYMBOLS, symbol_glyphs, word_family

from .common import bare, spot

APART = re.compile(r"(?!\s)[!-\u058f\u2010-\u2fff]")          # the letters of Arabic, Hindi or Thai overlap and leave gaps inside words


def glyph_numbers(page):
    return {spot(c[2]): c[1] for t in page.get_texttrace() for c in t["chars"]}


def recover_symbols(page, blocks):
    """A symbol font that the PDF writes by glyph number with no text map, as Distiller writes Wingdings, reads as U+FFFD. The installed font's own table says which
    character each glyph is; the glyph's width has to agree, in case the PDF's copy numbers its glyphs differently."""
    lost = [(s, c) for b in blocks for ln in b.get("lines", ()) for s in ln["spans"] for c in s["chars"] if c["c"] == "�" and symbol_glyphs(word_family(s["font"]))]
    if not lost:
        return
    numbers = glyph_numbers(page)
    for s, c in lost:
        char, advance = symbol_glyphs(word_family(s["font"])).get(numbers.get(spot(c["origin"])), (None, 0.0))
        if char and abs(c["bbox"][2] - c["bbox"][0] - advance * s["size"]) <= 0.03 * s["size"]:
            c["c"], s["symbol"] = char, True


def name_dingbats(page, blocks):
    """MuPDF gives a glyph of a ZapfDingbats that is not embedded the number in its name, so the circle a71 reads as "G". It draws the glyph from a font of its own, which
    knows the character."""
    spans = [s for b in blocks for ln in b.get("lines", ()) for s in ln["spans"] if s["font"] == "ZapfDingbats"]
    if not spans or {f[1] for f in page.get_fonts() if f[3].endswith("ZapfDingbats")} != {"n/a"}:
        return
    drawn = pymupdf.Font("zadb")
    known = {drawn.has_glyph(code): chr(code) for code in drawn.valid_codepoints()}
    numbers = glyph_numbers(page)
    for s in spans:
        s["font"] = "Segoe UI Symbol"
        for c in s["chars"]:
            if not c["c"].isspace():
                c["c"] = known.get(numbers.get(spot(c["origin"])), c["c"])


LIGATURE = re.compile(r"((?:[A-Za-z]_)+[A-Za-z])(?:\.\w+)?")


def spell_ligatures(page, blocks):
    """No character stands for "ft", so a text map can leave its glyph out, which then reads as U+FFFD. The font still names the glyph by its letters, as in f_t. The letters
    after the first get no width and stand where the glyph ends, as MuPDF gives those of a ligature that the map does hold."""
    lost = [s for b in blocks for ln in b.get("lines", ()) for s in ln["spans"] if any(c["c"] == "�" for c in s["chars"])]
    if not lost:
        return
    numbers, copies = glyph_numbers(page), {}
    for xref, _, _, name, *_ in page.get_fonts():
        name = bare(name[:31])                                         # MuPDF keeps 31 letters of a font's name
        data = page.parent.extract_font(xref)[3] if any(s["font"] == name for s in lost) else None
        if data:
            try:
                copies.setdefault(name, []).append(pymupdf.Font(fontbuffer=data))
            except Exception:
                pass
    for s in lost:
        chars = []
        for c in s["chars"]:
            letters, number = c["c"], numbers.get(spot(c["origin"]), -1)
            if letters == "�" and number >= 0:                    # MuPDF crashes on a negative number
                names = {pymupdf.mupdf.fz_get_glyph_name2(f.this, number) for f in copies.get(s["font"], ())}
                found = LIGATURE.fullmatch(names.pop()) if len(names) == 1 else None
                letters = found[1].replace("_", "") if found else letters
            _, y0, x1, y1 = c["bbox"]
            chars += [dict(c, c=letters[0])] + [dict(c, c=more, origin=(x1, c["origin"][1]), bbox=(x1, y0, x1, y1)) for more in letters[1:]]
        s["chars"] = chars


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
