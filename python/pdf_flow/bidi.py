# SPDX-License-Identifier: AGPL-3.0-or-later
"""The order of right-to-left text. The converter works on a line from left to right, as it stands on the page; Word wants the letters in the order they are read, in runs of one
direction each, and lays them out from right to left itself."""

import re
import unicodedata
from itertools import groupby

from pdf_letters import spot
from pdf_spans import RTL


BRACKETS = ("()", "[]", "{}", "«»", "‹›")
MIRROR = str.maketrans({a: b for pair in BRACKETS for a, b in (pair, pair[::-1])})
OPENING = {pair[0] for pair in BRACKETS}


def ligatures(page):
    """{where a glyph starts: the letters it stands for after its first}. Arabic writes lam and alef as one glyph, and MuPDF can give the letters of such a glyph in either order."""
    out = {}
    for t in page.get_texttrace():
        first = None
        for char, glyph, origin, _ in t["chars"]:
            if glyph != -1:
                first = spot(origin)
            elif first:
                out.setdefault(first, []).append(chr(char))
    return out


def around(items):
    x0, y0, x1, y1 = zip(*(i["bbox"] for i in items))
    return min(x0), min(y0), max(x1), max(y1)


def left_to_right(line, ligatures):
    """A line that holds right-to-left text, with its letters in the order they stand on the page. MuPDF turns some of that text into reading order and leaves the rest, so
    only the place of each letter can be relied on. The vowel marks and the further letters of a ligature go before their right-to-left letter. -> a list of lines, since
    MuPDF can also make one line of two texts that have a third between them."""
    dx, dy = line["dir"]
    start = lambda c: c["origin"][0] * dx + c["origin"][1] * dy
    width = lambda c: (c["bbox"][2] - c["bbox"][0]) * abs(dx) + (c["bbox"][3] - c["bbox"][1]) * abs(dy)
    is_mark = lambda c: unicodedata.category(c["c"])[0] == "M" if RTL.match(c["c"]) else width(c) <= 0.05
    letters = [(s, c) for s in line["spans"] for c in s["chars"]]
    tails, taken = {}, set()
    for k, (_, c) in enumerate(letters):
        for more in ligatures.get(spot(c["origin"]), ()) if width(c) > 0.05 else ():
            near = range(max(k - 8, 0), min(k + 9, len(letters)))   # the vowel marks of both letters can stand between them
            tail = next((j for j in near if letters[j][1]["c"] == more and j not in taken and width(letters[j][1]) <= 0.05 and abs(start(letters[j][1]) - start(c) - width(c)) <= 0.5), None)
            if tail is not None:
                tails.setdefault(k, []).append(letters[tail])
                taken.add(tail)
    letter, following = None, []
    for _, c in reversed(letters):
        following.append(letter)
        letter = letter if is_mark(c) else c
    following.reverse()
    groups, waiting = {}, []
    last = None
    for k, (s, c) in enumerate(letters):
        if k in taken:
            continue
        if is_mark(c):
            after = following[k]
            if last is None or RTL.match(c["c"]) and after and RTL.match(after["c"]) and start(after) > start(letters[last][1]):
                waiting.append((s, c))                              # text still in the order of the page has a mark before its letter
            else:
                groups[last].append((s, c))
            continue
        groups[k] = [(s, c), *tails.get(k, ()), *waiting]
        last, waiting = k, []
    if last is None:
        return [line]
    groups[last] += waiting
    pieces, end = [], float("-inf")
    for group in sorted(groups.values(), key=lambda g: (start(g[0][1]), g[0][1]["c"].isspace())):
        s, c = group[0]
        gap, blank = start(c) - end, c["c"].isspace()
        if blank and gap + width(c) / 2 < 0:
            continue                                                # Word draws the blank that ends a right-to-left paragraph over its last letter
        if gap > 1.5 * s["size"]:
            pieces.append([])
        elif gap > 0.2 * s["size"] and not blank and not pieces[-1][-1][1]["c"].isspace():
            pieces[-1].append((s, dict(c, c=" ")))                  # the blank between two directions can be a line of its own in MuPDF
        end = max(end, start(c) + width(c))
        pieces[-1] += [(t, dict(d, origin=c["origin"])) for t, d in (group[::-1] if RTL.match(c["c"]) else group)]
    out = []
    for piece in pieces:
        spans = []
        for _, run in groupby(piece, key=lambda p: id(p[0])):
            run = list(run)
            chars = [c for _, c in run]
            spans.append(dict(run[0][0], chars=chars, text="".join(c["c"] for c in chars), bbox=around(chars)))
        out.append(dict(line, spans=spans, bbox=around(spans)))
    return out


def kind(c):
    """R and L for letters, N for a digit, s for what joins two digits, t for a sign that goes with a number, w for a blank, - for the rest."""
    b = unicodedata.bidirectional(c)
    if b in ("R", "AL") or b == "NSM" and RTL.match(c):
        return "R"
    if c.isspace():
        return "w"                                                  # a no-break space too: Chromium writes every blank of an Arabic text as one
    return {"L": "L", "NSM": "L", "EN": "N", "AN": "N", "CS": "s", "ES": "s", "BN": "s", "ET": "t"}.get(b, "-")


def bracket_pairs(text):
    """(left, right, swapped) for each pair of brackets. Word and LibreOffice write a bracket of right-to-left text as the character that was typed, so that the pair stands
    swapped on the page, ")abc("; Chromium writes the character that looks like it."""
    for opening, closing in BRACKETS:
        opened, closed = [], []
        for i, c in enumerate(text):
            if c == opening:
                opened.append(i)
            elif c == closing and opened:
                yield opened.pop(), i, False
            elif c == closing:
                closed.append(i)
        yield from ((i, j, True) for i, j in zip(reversed(closed), opened))


def directions(text, rtl):
    """R, L or N (a number inside right-to-left text) for each letter of a line that is given from left to right: Unicode's rules for the direction of text, worked out backwards."""
    kinds = "".join(map(kind, text))
    base, other = ("R", "L") if rtl else ("L", "R")
    strong = lambda ks: next((k for k in ks if k in "RL"), "")

    def number(m):
        letter = next((c for c, k in zip(text[m.end():], kinds[m.end():]) if k in "RL"), " ")
        ahead = len(m.group()) - len(m.group().lstrip("t")) if unicodedata.bidirectional(letter) == "AL" else 0
        return "t" * ahead + "N" * (len(m.group()) - ahead)         # after Arabic, "10%" stands as "%10" on the page

    kinds = list(re.sub(r"t*N(?:s?N)*t*", number, kinds))
    for i, j, swapped in bracket_pairs(text):
        before = strong(reversed(kinds[:i]) if rtl else kinds[j + 1:])
        if swapped:
            side = "R" if rtl or before == "R" or "R" in kinds[i:j] else "L"
        else:
            within = {"R" if k == "N" and not rtl else "L" if k == "N" else k for k in kinds[i + 1:j]}
            side = other if base not in within and other in within and before == other else base
        kinds[i] = kinds[j] = side
        if side == "L":
            kinds[i:j] = ["L" if k == "N" else k for k in kinds[i:j]]
    kinds = "".join(kinds)
    if rtl:
        def join(m):
            arabic = any(unicodedata.bidirectional(c) == "AN" for c in text[m.start():m.end()])
            return m.group() if arabic else "L" * len(m.group())

        joined = None
        while joined != kinds:                                      # "PDF 123" and "COVID-19" are read as one; Arabic digits stand by themselves
            joined, kinds = kinds, re.sub(r"L(?:w+|[st-]*)N+|N+(?:w+|[st-]*)L", join, kinds)
    else:
        kinds = re.sub(r"N+", lambda m: ("N" if strong(kinds[m.end():]) == strong(reversed(kinds[:m.start()])) == "R" else "L") * len(m.group()), kinds)

    def neutral(m):
        sides = {k.replace("N", "R") for k in (kinds[m.start() - 1:m.start()] or base, kinds[m.end():m.end() + 1] or base)}
        return (sides.pop() if len(sides) == 1 else base) * len(m.group())

    return re.sub(r"[stw-]+", neutral, kinds)


def reading_order(spans, rtl):
    """The spans of a line, which stand from left to right, in the order they are read in a paragraph of that direction, cut where the direction changes. `rtl` on a span says
    that Word has to lay it out from right to left."""
    text = "".join(s["text"] for s in spans)
    if not rtl and not RTL.search(text):
        return spans
    sides = directions(text, rtl)
    order = []
    for zone in re.finditer(r"[RLN]+" if rtl else r"L+|[RN]+", sides):
        for part in reversed(list(re.finditer(r"R+|L+|N+", zone.group()))):
            at = range(zone.start() + part.start(), zone.start() + part.end())
            side = part.group()[0]
            # Word turns the parts of a date round in a right-to-left run after Arabic, so only plain digits go in one
            turned = side == "R" or side == "N" and text[at.start:at.stop].isdigit()
            order += [(i, turned, side) for i in (reversed(at) if side == "R" else at)]
    brackets = [text[i] for i, _, side in order if side == "R" and ord(text[i]) in MIRROR]
    as_drawn = brackets and brackets[0] not in OPENING and any(b in OPENING for b in brackets)
    owner = [s for s in spans for _ in s["text"]]
    out = []
    for (_, turned), run in groupby(order, key=lambda o: (id(owner[o[0]]), o[1])):
        run = list(run)
        s = owner[run[0][0]]
        letters = "".join(text[i].translate(MIRROR) if as_drawn and side == "R" else text[i] for i, _, side in run)
        out.append(dict(s, text=letters, rtl=turned, whole=s.get("whole") or s))
    return out
