# SPDX-License-Identifier: AGPL-3.0-or-later
"""The font, size and weight of the print on a scan, read from its picture: each font sets the words of a line at widths of its own, and bold ones are wider and hold more ink."""

import re
from itertools import accumulate

import pymupdf

from pdf_fonts import installed_font, latin

FAMILIES = ("Times New Roman", "Arial", "Calibri", "Cambria", "Georgia", "Courier New")
CLOSE = 0.035                # how far, as a share, the words of a page lie from the widths of a font: its own gives 0.013 to 0.028, another 0.03 to 0.08
BEARING = 0.06               # the white at both ends of a word, in ems, which the ink does not show


def middle(values):
    return sorted(values)[len(values) // 2]


class Gray:
    def __init__(self, pix):
        self.width, self.height = pix.width, pix.height
        self.data = pymupdf.Pixmap(pymupdf.csGRAY, pix).samples


class Ink:
    """The ink of one line: where it runs along the line, in pixels, and how much of it there is."""

    def __init__(self, gray, box):
        x0, y0, x1, y1 = max(0, box[0] - 2), max(0, box[1]), min(gray.width, box[2] + 3), min(gray.height, box[3] + 1)
        self.rows, self.runs, self.x = [], [], x0
        if x1 - x0 < 4 or y1 - y0 < 6:
            return
        rows = [gray.data[y * gray.width + x0:y * gray.width + x1] for y in range(y0, y1)]
        seen = sorted(b"".join(rows)[::7])
        dark, light = seen[len(seen) // 50], seen[len(seen) // 2]
        if light - dark < 60:
            return
        inked = bytes(v < (light + dark) // 2 for v in range(256))
        self.rows = [r.translate(inked) for r in rows]
        columns = 0
        for r in self.rows:
            columns |= int.from_bytes(r, "big")
        self.runs = [m.span() for m in re.finditer(b"\\x01+", columns.to_bytes(x1 - x0, "big"))]

    def cut(self, least):
        """The runs joined into words, which stand at least `least` pixels apart."""
        out = []
        for a, b in self.runs:
            if out and a - out[-1][1] < least:
                out[-1] = (out[-1][0], b)
            else:
                out.append((a, b))
        return out

    def words(self, count):
        """The places of `count` words, or None when the line does not fall into that many."""
        gaps = sorted((b[0] - a[1] for a, b in zip(self.runs, self.runs[1:])), reverse=True)
        if not self.runs or len(gaps) < count - 1 or 1 < count <= len(gaps) and gaps[count - 2] < 1.35 * gaps[count - 1]:
            return None
        return self.cut(gaps[count - 2] if count > 1 else 1 << 30)

    def amount(self, a, b):
        """The inked pixels between two places, without the rows a rule fills from end to end."""
        return sum(n for n in (r.count(1, a, b) for r in self.rows) if n < 0.9 * (b - a))


def natural(word, font):
    return max(0.05, font.text_length(word, fontsize=1) - BEARING)


def fit(widths, words, font):
    """(the size at which the font sets the words nearest to their widths, how far off they then are as a share)"""
    own = [natural(w, font) for w in words]
    size = sum(w * o for w, o in zip(widths, own)) / sum(o * o for o in own)
    return size, (sum((w - size * o) ** 2 for w, o in zip(widths, own)) / sum(w * w for w in widths)) ** 0.5


def parted(text, widths, size, font):
    """The words of a line that the recogniser ran together, parted where the picture shows a gap, or None when the letters do not fill the widths."""
    letters = left = "".join(text.split())
    out = []
    for w in widths:
        ends = [abs(max(0.05, at - BEARING) * size - w) for at in accumulate(font.char_lengths(left, fontsize=1))]
        if not ends or min(ends) > 0.15 * size:
            return None
        n = ends.index(min(ends)) + 1
        out.append(left[:n])
        left = left[n:]
    known = {len("".join(text[:m.start()].split())) for m in re.finditer(r"(?<=\S)\s", text)}
    ends = {len("".join(out[:n])) for n in range(1, len(out))}
    return out if not left and known <= ends and not any(re.fullmatch(r"[\d.,]{2}", letters[n - 1:n + 1]) for n in ends - known) else None


class Typeface:
    """The font of a scanned page and the words of its lines: [(text, where it starts and ends in points, bold)] by the id of the line."""

    def __init__(self, family, body):
        self.family, self.body, self.size, self.words = family, body, {}, {}
        self.fonts = [installed_font(family, bold, False) for bold in (False, True)]


def typeface(pix, k, lines, known=None):
    """The Typeface of a scanned page, `k` pixels to a point, or None when no font fits. `known`: the family of the pages before, for a page with too little text to tell."""
    fonts = {(f, bold): installed_font(f, bold, False) for f in FAMILIES for bold in (False, True)}
    fonts = {key: font for key, font in fonts.items() if font and fonts[key[0], False] and fonts[key[0], True]}
    gray, read, fits = Gray(pix), [], []
    for l in lines:
        ink = Ink(gray, [int(v * k) for v in l.bbox]) if l.text.strip() and latin(l.text) else None
        if ink and ink.runs:
            words = l.text.split()
            places = ink.words(len(words))
            read.append((l, ink, words, places))
            if places and len(words) >= 4:
                fits.append({key: fit([(b - a) / k for a, b in places], words, font) for key, font in fonts.items()})
    off = sorted((middle([min(f[family, False][1], f[family, True][1]) for f in fits]), family) for family in {key[0] for key in fonts}) if len(fits) >= 5 else []
    if len(off) > 1 and off[0][0] <= min(CLOSE, 0.85 * dict((f, v) for v, f in off).get(known, off[1][0])):
        known = off[0][1]
    if not known:
        return None
    sizes = []
    for l, _, words, places in read:
        size, off = fit([(b - a) / k for a, b in places], words, fonts[known, False]) if places else (0, 1)
        if off <= 2 * CLOSE:
            sizes += [size] * len("".join(words))
    if not sizes:
        return None
    face = Typeface(known, middle(sizes))
    plain, heavy = face.fonts
    even = plain.text_length("il") == plain.text_length("MW")
    share = lambda ink, a, b, word, size: ink.amount(a, b) / (k * k * size * size * natural(word, plain))
    seen = [share(ink, a, b, w, face.body) for l, ink, words, places in read if places and len(words) >= 4 for (a, b), w in zip(places, words) if len(w) > 3]
    usual = middle(seen) if seen else 1.0
    for l, ink, words, places in read:
        if sum(map(len, words)) < 4:
            continue
        fitted = places and [fit([(b - a) / k for a, b in places], words, font) for font in face.fonts]
        if not places or min(off for _, off in fitted) > 0.15:
            places = ink.cut(0.24 * face.body * k)
            words = next(filter(None, (parted(l.text, [(b - a) / k for a, b in places], face.body, font) for font in face.fonts)), None)
            if not words:
                continue
            fitted = [fit([(b - a) / k for a, b in places], words, font) for font in face.fonts]
            if min(off for _, off in fitted) > 2 * CLOSE:
                continue
        (size, off), (thick, off_bold) = fitted
        if min(abs(size - face.body), abs(thick - face.body)) <= 0.06 * face.body:
            size, bold = face.body, []
            for (a, b), w in zip(places, words):
                gain = natural(w, heavy) - natural(w, plain)
                dense = share(ink, a, b, w, size) / usual
                bold.append(dense >= 1.15 and (b - a) / k / size - natural(w, plain) >= 0.5 * gain if gain >= 0.1 else dense >= 1.3 if even and len(w) > 3 else None if dense >= 1.1 else False)
            for order in (range(len(bold)), reversed(range(len(bold)))):
                near = None
                for n in order:
                    bold[n] = near if bold[n] is None else bold[n]
                    near = bold[n]
        else:
            whole = off_bold <= off and (even or sum(natural(w, heavy) - natural(w, plain) for w in words) >= 0.1) and sum(share(ink, a, b, w, size) for (a, b), w in zip(places, words)) >= 1.15 * usual * len(words)
            size, bold = (thick if whole else size), [whole] * len(words)
        face.size[id(l)] = size
        face.words[id(l)] = l.x0, [(w, (ink.x + a) / k - BEARING / 2 * size, (ink.x + b) / k + BEARING / 2 * size, bool(h)) for w, (a, b), h in zip(words, places, bold)]
    return face if face.size else None


def set_typeface(lines, face):
    """Sets the lines in the font found for them; one that could not be measured gets the size of the others when it is about as tall."""
    ratio = middle([face.size[id(l)] / l.size for l in lines if id(l) in face.size] or [1.0])
    for l in lines:
        if not latin(l.text):
            continue
        size = face.size.get(id(l), ratio * l.size)
        if id(l) not in face.size and abs(size - face.body) <= (0.3 if len(l.text.strip()) > 3 else 0.7) * face.body:
            size = face.body
        l.size = max(1.0, round(2 * size) / 2)
        if l.number:
            l.number.update(font=face.family, flags=0, size=l.size)
        before, words = face.words.get(id(l), (l.x0, [(l.text, l.x0, l.x1, False)]))
        moved, spans, y = l.x0 - before, [], l.spans[0]["origin"][1]
        for n, (text, x0, x1, bold) in enumerate(words):
            if not spans or bold != spans[-1][0]:
                spans.append((bold, dict(l.spans[0], font=face.family + (" Bold" if bold else ""), flags=16 if bold else 0, size=l.size, scale=int(100 * size / l.size), text="", org=[])))
            s = spans[-1][1]
            letters = text + (" " if n + 1 < len(words) else "")
            x = x0 + moved
            for c, step in zip(letters, face.fonts[bold].char_lengths(letters, fontsize=size)):
                s["org"].append((x, y))
                x += step
            s["text"] += letters
            s["end"] = x1 + moved
        l.spans = [s for _, s in spans]
        for s in l.spans:
            s.update(raw=s["text"], origin=s["org"][0], bbox=(s["org"][0][0], l.y0, s.pop("end"), l.y1))
        for a, b in zip(l.spans, l.spans[1:]):
            a["bbox"] = (*a["bbox"][:2], b["bbox"][0], a["bbox"][3])
        l.x0, l.x1 = l.spans[0]["bbox"][0], l.spans[-1]["bbox"][2]
        own = sum(face.fonts[bool(s["flags"])].text_length(s["text"], fontsize=l.size) for s in l.spans)
        for s in l.spans:
            s["scale"] = min(s["scale"], int(100 * (l.x1 - l.x0) / own))        # a justified line may be squeezed at its blanks, and Word would wrap it
