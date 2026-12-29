# SPDX-License-Identifier: AGPL-3.0-or-later
"""Repairs to the letters of a page as MuPDF gives them, before they are read as text."""

import re
import unicodedata
from collections import defaultdict
from functools import cache
from itertools import groupby

import pymupdf

from pdf_fonts import MATH_ITALIC, MATH_SYMBOLS, TX_SYMBOLS, bare, math_font, symbol_glyphs, word_family

ZERO_WIDTH = frozenset("\u200b\u2060\ufeff")      # not U+200C and U+200D, which shape Persian, Indic and emoji text
MATHS = re.compile("[\u2100-\u214f\u2190-\u22ff\u27c0-\u27ff\u2900-\u2aff\U0001d400-\U0001d7ff]")
RELATION = re.compile("[\u2190-\u22ff]")
ACCENTS = dict(zip("\u00a8\u00b4`\u02c6\u02dc\u00af\u02d8\u02c7\u02d9\u02da\u02dd\u00b8", "\u0308\u0301\u0300\u0302\u0303\u0304\u0306\u030c\u0307\u030a\u030b\u0327"))
STROKE = re.compile(f"[\u0338{''.join(ACCENTS)}]")
ACCENT = re.compile("[\\^~\u00a8\u00af\u00b4\u02c6-\u02dd\u0300-\u036f\u20d0-\u20ff]")
CLOSING = frozenset(")]},.;:!?\u2032")
APART = re.compile(r"(?!\s)[!-\u058f\u2010-\u2fff]")          # the letters of Arabic, Hindi or Thai overlap and leave gaps inside words


def spot(origin):
    return round(origin[0], 1), round(origin[1], 1)


def table_cell(tags):
    return next((t for t in reversed(tags) if t[1] in ("TD", "TH")), None)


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


def font_copies(page, spans):
    """{the name of a font in the spans: the copies of it that the page embeds}"""
    copies, wanted = {}, {s["font"] for s in spans}
    for xref, _, _, name, *_ in page.get_fonts():
        name = bare(name[:31])                                         # MuPDF keeps 31 letters of a font's name
        data = page.parent.extract_font(xref)[3] if name in wanted else None
        if data:
            try:
                copies.setdefault(name, []).append(pymupdf.Font(fontbuffer=data))
            except Exception:
                pass
    return copies


def glyph_name(copies, s, number):
    """The name that every copy of the span's font gives the glyph, or an empty one."""
    names = {pymupdf.mupdf.fz_get_glyph_name2(f.this, number) for f in copies.get(s["font"], ())}
    return names.pop() if len(names) == 1 else ""


LIBERTINE = re.compile("Lin(?:Libertine|Biolinum)")
LIGATURE = re.compile(r"((?:[A-Za-z]_)+[A-Za-z])(?:\.\w+)?")


def spell_ligatures(page, blocks, glyphs):
    """No character stands for "ft", so a text map can leave its glyph out, which then reads as U+FFFD, or as "f" alone in the Libertine fonts. The font still names the glyph by its letters, as in f_t. The letters
    after the first get no width and stand where the glyph ends, as MuPDF gives those of a ligature that the map does hold."""
    lost = [s for b in blocks for ln in b.get("lines", ()) for s in ln["spans"] if any(c["c"] == "�" or c["c"] in "fQTt" and LIBERTINE.match(bare(s["font"])) for c in s["chars"])]
    if not lost:
        return
    numbers, copies = glyphs(), font_copies(page, lost)
    for s in lost:
        chars = []
        for c in s["chars"]:
            number = numbers.get(spot(c["origin"]), -1) if c["c"] in "�fQTt" else -1
            found = LIGATURE.fullmatch(glyph_name(copies, s, number)) if number >= 0 else None          # MuPDF crashes on a negative number
            if not found:
                chars.append(c)
                continue
            letters = found[1].replace("_", "")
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


def name_signs(page, blocks, glyphs):
    """The symbol fonts of txfonts come with a text map that gives a letter or a mark for many signs ("g" for the one named greaterequal): the glyph's name is right."""
    wrong = [(s, c) for b in blocks for ln in b.get("lines", ()) for s in ln["spans"] if TX_SYMBOLS.match(bare(s["font"])) for c in s["chars"] if "a" <= c["c"] <= "\u00ff"]
    if not wrong:
        return
    numbers, copies = glyphs(), font_copies(page, [s for s, _ in wrong])
    for s, c in wrong:
        number = numbers.get(spot(c["origin"]), -1)
        code = pymupdf.mupdf.fz_unicode_from_glyph_name_strict(glyph_name(copies, s, number)) if number >= 0 else 0
        if code > 0xFF:
            c["c"] = chr(code)


def lines_with(blocks, letters):
    return [ln for b in blocks for ln in b.get("lines", ()) if letters.search("".join([c["c"] for s in ln["spans"] for c in s["chars"]]))]


def strike_signs(blocks):
    """TeX writes the stroke of a crossed out sign before the sign, and an accent before the letter it stands over, where Unicode has them after."""
    for ln in lines_with(blocks, STROKE):
        chars = [(c, s) for s in ln["spans"] for c in s["chars"] if not c["c"].isspace()]
        for (a, s), (b, _) in zip(chars, chars[1:]):
            over = min(a["bbox"][2], b["bbox"][2]) - max(a["bbox"][0], b["bbox"][0]) > 0.5 * (a["bbox"][2] - a["bbox"][0])
            struck = unicodedata.normalize("NFC", b["c"] + ACCENTS.get(a["c"], a["c"])) if STROKE.match(a["c"]) and (over or a["c"] not in ACCENTS) else ""
            if len(struck) == 1:
                b["c"], s["chars"] = struck, [c for c in s["chars"] if c is not a]


def add_blanks(ln, after):
    """Puts a blank after each letter whose id is in `after`, which gives the letter that follows it."""
    for s in ln["spans"] if after else ():
        s["chars"] = [c for a in s["chars"] for c in ((a, dict(a, c=" ", origin=after[id(a)]["origin"], bbox=(a["bbox"][2], a["bbox"][1], after[id(a)]["bbox"][0], a["bbox"][3]))) if id(a) in after else (a,))]


def maths_blanks(blocks):
    """MuPDF reads no gap after a mathematical letter or sign as a blank. The gap between a letter and a bracket or mark is the slant of the letter, not a blank."""
    for ln in (ln for ln in lines_with(blocks, MATHS) if ln["dir"][0] >= 0.98):
        chars = [(c, s["size"]) for s in ln["spans"] for c in s["chars"]]
        add_blanks(ln, {id(a): b for (a, sa), (b, sb) in zip(chars, chars[1:]) if MATHS.match(a["c"]) and not b["c"].isspace() and b["c"] not in CLOSING
                        and (RELATION.match(a["c"]) or b["c"] not in "([{") and 0.15 * max(sa, sb) <= b["bbox"][0] - a["bbox"][2] < max(sa, sb)})


def split_at_cells(blocks, tags):
    """MuPDF carries a line on from one cell of a table into the next when they nearly touch. Such a line is cut where the tags of the PDF start another cell."""
    cells = {at: cell for at, path in tags.items() if (cell := table_cell(path))}
    if not cells:
        return
    for b in blocks:
        out = []
        for ln in b.get("lines", ()):
            pieces, cell = [[]], None
            for s in ln["spans"]:
                for c in s["chars"]:
                    now = cells.get(spot(c["origin"]), cell)
                    if cell and now != cell:
                        pieces.append([])
                    cell = now
                    pieces[-1].append((s, c))
            out += [ln] if len(pieces) == 1 else [part_of(ln, p) for p in pieces if any(c["c"].strip() for _, c in p)]
        if out:
            b["lines"] = out


def part_of(ln, letters):
    """The line with only these of its letters, given as (span, letter), and without the blanks after them."""
    end = max(i for i, (_, c) in enumerate(letters) if c["c"].strip()) + 1
    spans = []
    for _, run in groupby(letters[:end], key=lambda p: id(p[0])):
        owners, chars = zip(*run)
        box = (min(c["bbox"][0] for c in chars), owners[0]["bbox"][1], max(c["bbox"][2] for c in chars), owners[0]["bbox"][3])
        spans.append(dict(owners[0], chars=list(chars), text="".join(c["c"] for c in chars), origin=chars[0]["origin"], bbox=box))
    return dict(ln, spans=spans, bbox=tuple(f(s["bbox"][i] for s in spans) for i, f in enumerate((min, min, max, max))))


def split_levels(blocks):
    """MuPDF carries a line on from the foot of a fraction, or from what stands under a sum, into the text after it. Such a line is cut where its letters return to their own
    baseline. Scripts are smaller than the letter before them and stay with it, and so do an accent and the mark that is raised before a note."""
    for b in blocks:
        out = []
        for ln in b.get("lines", ()):
            cuts, size, base = [0], 0.0, 0.0
            if ln["dir"][0] >= 0.98 and len(ln["spans"]) > 1 and any(math_font(s["font"], s["text"]) or MATH_ITALIC.match(bare(s["font"])) for s in ln["spans"]):
                for s in ln["spans"]:
                    s["origin"] = (s["origin"][0], next((c["origin"][1] for c in s["chars"] if c["c"].strip()), s["origin"][1]))
                for root, s in zip(ln["spans"], ln["spans"][1:]):
                    if root["text"].strip() == "\u221a":                      # TeX hangs it from its top
                        root["origin"] = (root["origin"][0], s["origin"][1])
                for k, s in enumerate(ln["spans"]):
                    if not s["text"].strip() or s["size"] <= 0.85 * size or ACCENT.fullmatch(s["text"].strip()):
                        continue
                    up = base - s["origin"][1]
                    if size and (up > 0.15 * s["size"] if size <= 0.85 * s["size"] else abs(up) > 0.25 * s["size"]):
                        cuts.append(k)
                    size, base = s["size"], s["origin"][1]
            for a, z in zip(cuts, cuts[1:] + [len(ln["spans"])]):
                spans = ln["spans"][a:z]
                while len(cuts) > 1 and spans and not spans[-1]["text"].strip():
                    spans = spans[:-1]
                box = [f(s["bbox"][i] for s in spans) for i, f in enumerate((min, min, max, max))] if len(cuts) > 1 and spans else ln["bbox"]
                out.append(dict(ln, spans=spans, bbox=tuple(box)))
        if b["type"] == 0:
            b["lines"] = out


def off_level(a, b):
    """True for a small piece of mathematics on a baseline of its own beside larger text: a script, a limit or a part of a fraction, not a word of the row."""
    small, big = (a, b) if a.size < b.size else (b, a)
    return small.size <= 0.85 * big.size and abs(a.base - b.base) > 0.1 * big.size and any(math_font(s["font"], s["text"]) or MATH_ITALIC.match(bare(s["font"])) for s in small.spans)


def tight_blanks(blocks):
    """The word gaps of a line set very tight, which MuPDF reads as blanks only from 0.15 of the size: gaps of 0.11 or more between letters of one font that otherwise touch."""
    for ln in (ln for b in blocks for ln in b.get("lines", ()) if ln["dir"][0] >= 0.98):
        chars = [(c, s) for s in ln["spans"] for c in s["chars"]]
        gaps = [(b["bbox"][0] - a["bbox"][2]) / s["size"] for (a, s), (b, _) in zip(chars, chars[1:])]
        if len(gaps) < 8 or abs(sorted(gaps)[len(gaps) // 2]) > 0.02:
            continue
        add_blanks(ln, {id(a): b for (a, s), (b, t), gap in zip(chars, chars[1:], gaps)
                        if 0.11 <= gap < 0.15 and s["font"] == t["font"] and APART.match(a["c"]) and APART.match(b["c"]) and b["c"] not in CLOSING})


def spans_of(blocks):
    return [s for b in blocks for ln in b.get("lines", ()) for s in ln["spans"]]


def read_letters(page, textpage):
    """The blocks of a page letter by letter."""
    letters = page.get_text("rawdict", textpage=textpage)["blocks"]
    # rawdict gives half of a character beyond U+FFFF
    if any("\ud800" <= c["c"] <= "\udfff" for s in spans_of(letters) for c in s["chars"]):
        for s, whole in zip(spans_of(letters), spans_of(page.get_text("dict", textpage=textpage)["blocks"])):
            for c, char in zip(s["chars"], whole["text"]):
                c["c"] = char
    return letters


def mend(page, blocks, glyphs):
    recover_symbols(page, blocks)
    name_dingbats(page, blocks)
    mend_letters(blocks)
    name_signs(page, blocks, glyphs)
    strike_signs(blocks)
    tight_blanks(blocks)
    maths_blanks(blocks)
    for s in spans_of(blocks):
        s["chars"] = [c for c in s["chars"] if c["c"] not in ZERO_WIDTH]
        s["text"] = "".join(c["c"] for c in s["chars"])


def text_blocks(page, flags):
    """The blocks of a page with its letters put right."""
    # With this flag MuPDF gives a glyph it cannot name its number in the font, which is often the letter itself, but looks like a letter that needs no repair.
    codes = flags & pymupdf.TEXT_CID_FOR_UNKNOWN_UNICODE
    blocks = read_letters(page, page.get_textpage(flags=flags & ~codes))
    if codes and any(c["c"] == "\ufffd" for s in spans_of(blocks) for c in s["chars"]):
        numbers = defaultdict(list)
        for c in (c for s in spans_of(read_letters(page, page.get_textpage(flags=flags))) for c in s["chars"]):
            numbers[c["origin"]].append(c["c"])
        for c in (c for s in spans_of(blocks) for c in s["chars"]):
            c["code"] = numbers[c["origin"]].pop(0) if numbers[c["origin"]] else c["c"]
    glyphs = cache(lambda: glyph_numbers(page))
    spell_ligatures(page, blocks, glyphs)
    mend(page, blocks, glyphs)
    for s in (s for s in spans_of(blocks) if codes and "\ufffd" in s["text"]):
        s["text"] = "".join(c.get("code", c["c"]) if c["c"] == "\ufffd" else c["c"] for c in s["chars"])
    return blocks
