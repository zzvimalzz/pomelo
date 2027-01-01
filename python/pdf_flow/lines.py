# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reading the text of a page as lines: spans joined into lines, and the pieces on one row merged."""

import re
from functools import cache

import pymupdf

from pdf_fonts import MATH_ITALIC, tex_style
from pdf_letters import MATHS, glyph_numbers, mend, off_level, spell_ligatures, split_at_cells, split_levels, spot, table_cell
from pdf_spans import RTL, TEXT_FLAGS, has_unmapped_symbols

from .bidi import left_to_right, ligatures
from .cell_cuts import cut_span, letter_x
from .common import BULLETS


class Line:
    """A line of text: spans on one baseline."""
    kind = "line"

    def __init__(self, spans, bbox, base, size, rot=False):
        self.spans, self.rot, self.base, self.size = spans, rot, base, size
        self.x0, self.y0, self.x1, self.y1 = bbox
        big = max(spans, key=lambda s: s["size"])
        self.asc = big.get("ascender") or 0.9
        self.desc = big.get("descender") or -0.2
        self.marker = None            # (kind, token, marker_x0, text_x0)
        self.marker_box = None
        self.bullet = None            # the span of a bullet that is larger than its text or a symbol, in the font Word sets it in
        self.number = None
        self.block = self.block_x1 = None   # the PDF text block the line came from, and where it ends on the right
        self.seq = 0                  # where the PDF wrote the line among the lines of its page
        self.justified = False
        self.dir = (1.0, 0.0)
        self.cap = None               # the drop capital that stands beside this line, when it starts the paragraph the capital opens
        self.leader = None            # (Word's name for the leader, where the end piece ends) when a tab with a leader leads to the end of the line
        self.lead_in = None           # Word's name for the leader of the tab that leads to this line, when a dotted stroke runs to it on its row
        self.parts = ()               # the lines this one was joined from, so that the check for text never written counts them
        self.wrapped = False          # a picture or box beside the line shortens it, and Word wraps the paragraph round that drawing
        self.floats = ()              # the drawings anchored in the paragraph this line belongs to
        self.tags = ()                # the elements a tagged PDF puts the line in, outermost first, as (number, type)

    @property
    def text(self):
        return "".join(s["text"] for s in self.spans)

    @property
    def bbox(self):
        return (self.x0, self.y0, self.x1, self.y1)

    @property
    def thick(self):
        return (self.asc - self.desc) * self.size

    def along(self, box):
        """The length of a box round the line or a piece of it, along the text: the box of turned text is wider than the text by the thickness it covers."""
        dx, dy = abs(self.dir[0]), abs(self.dir[1])
        return (box[2] - box[0]) * dx + (box[3] - box[1]) * dy - 2 * self.thick * dx * dy

    @property
    def left(self):
        return self.marker[2] if self.marker else self.x0

    @property
    def bold_all(self):
        real = [s for s in self.spans if s["text"].strip()]
        return bool(real) and all(is_bold(s) for s in real)


def is_bold(s):
    n = s["font"].lower()
    return bool(s["flags"] & 16) or "bold" in n or "black" in n or "heavy" in n or "semibold" in n or any(x in tex_style(n) for x in ("b", "z"))


def is_italic(s):
    n = s["font"].lower()
    return bool(s["flags"] & 2) or "italic" in n or "oblique" in n or bool(MATH_ITALIC.match(re.sub(r"^[a-z]{6}\+", "", n))) or any(x in tex_style(n) for x in ("i", "sl"))


def span_ok(s, hidden_ok=False):
    t = s["text"]
    if s["size"] < 1.0:
        return False
    if s.get("alpha", 255) == 0 and not hidden_ok:
        return False
    if t.strip() and not t.replace("�", "").strip():                 # an ornament in a symbol font with no text map at all
        return False
    return s.get("symbol") or not has_unmapped_symbols(t, BULLETS)


TRACKED = re.compile(r"^(?:[^\s]{1,3} ){2,}[^\s]{1,3}$|(?:^|\s)[A-Z] [A-Z]{1,3} ")


def repair_tracked(blocks):
    """Letter-spaced capitals (a label with tracking) come out of the text layer with spaces inside the words. The gaps
    between the real characters say where the real spaces are."""
    for b in blocks:
        if b["type"] != 0:
            continue
        for ln in b["lines"]:
            for s in ln["spans"]:
                t = s["text"].strip()
                if s["text"].count(" ") < 2 or t.upper() != t or t.lower() == t or not TRACKED.search(t) or MATHS.search(t):
                    continue
                kept, last = [], None
                for ch in s["chars"]:
                    if ch["c"].isspace():
                        continue
                    if last is not None and ch["bbox"][0] - last["bbox"][2] > 0.34 * s["size"] and kept and kept[-1]["c"] != " ":
                        kept.append({"c": " ", "origin": ch["origin"]})
                    kept.append(ch)
                    last = ch
                s["chars"] = kept
                s["text"] = "".join(c["c"] for c in kept)


def clipped_runs(spans, seen, upright):
    """The spans with the letters that the page's clip paths cut away (a long title in a cell that is narrower than it) split off as hidden runs: the PDF does not show them."""
    out = []
    for s in spans:
        org, text = s["org"], s["text"]
        shown = [(round(x, 2), round(y, 2)) in seen for x, y in org]
        if not upright:
            out.append(dict(s, hidden=True) if org and not any(shown) else s)
            continue
        if all(shown) or s["raw"] != text or len(org) != len(text):
            out.append(s)
            continue
        cuts = [0] + [k for k in range(1, len(text)) if shown[k] != shown[k - 1]] + [len(text)]
        for a, b in zip(cuts, cuts[1:]):
            x0 = org[a][0]
            x1 = org[b][0] if b < len(text) else s["bbox"][2]
            out.append(dict(s, text=text[a:b], raw=text[a:b], org=org[a:b], bbox=(x0, s["bbox"][1], x1, s["bbox"][3]), origin=org[a], hidden=not shown[a]))
    return out


HEADINGS = {"Title": 0, "H": 1, "H1": 1, "H2": 2, "H3": 3, "H4": 3, "H5": 3, "H6": 3}
PARAGRAPHS = {"P", "LI", "TD", "TH", "Caption", "TOCI", "BlockQuote", *HEADINGS}


def is_tagged(doc):
    return doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")[0] != "null"


def struct_tags(page, clip=None):
    """{where a span starts: the elements it is tagged with, outermost first} for a tagged PDF, as Word, Google Docs and most office programs write them; {} for any other.
    The tags say which lines make one paragraph, which are headings and which are the cells of a table, where the page itself only says where each letter stands."""
    doc = getattr(page.parent, "tagged", page.parent)                # the copy that kept its tags (open_upright)
    try:
        if not is_tagged(doc):
            return {}
        blocks = doc[page.number].get_text("dict", flags=TEXT_FLAGS | pymupdf.TEXT_COLLECT_STRUCTURE, clip=clip)["blocks"]
    except Exception:
        return {}
    out = {}
    todo = [(b, ()) for b in blocks]
    while todo:
        b, path = todo.pop()
        if b["type"] == 2:
            path += ((b["number"], b.get("std") or b.get("raw") or ""),)
            todo += [(c, path) for c in b.get("blocks", ())]
        elif b["type"] == 0 and path:
            out.update((spot(s["origin"]), path) for ln in b["lines"] for s in ln["spans"])
    return out


def para_tag(l):
    """The paragraph a tagged PDF puts the line in, as (number, type): its innermost list item (whose number and text are tagged apart), or else its innermost paragraph,
    heading or cell; None when the line has no such tag."""
    return next((t for t in reversed(l.tags) if t[1] == "LI"), None) or next((t for t in reversed(l.tags) if t[1] in PARAGRAPHS), None)


def read_lines(page, clip=None, hidden_ok=False, signs=None):
    """The lines of text of a page. `signs`: a list that takes the glyphs without a text map, which are left out."""
    out = []
    tags = struct_tags(page, clip)
    blocks = page.get_text("rawdict", flags=TEXT_FLAGS, clip=clip)["blocks"]
    r = page.rect
    off = lambda c: c["bbox"][0] < r.x0 or c["bbox"][1] < r.y0 or c["bbox"][2] > r.x1 or c["bbox"][3] > r.y1
    chars = lambda bs, keep: {(round(c["origin"][0], 2), round(c["origin"][1], 2)) for b in bs for ln in b.get("lines", ()) for s in ln["spans"] for c in s["chars"] if keep(c)}
    shown = page.get_text("rawdict", flags=TEXT_FLAGS | pymupdf.TEXT_CLIP, clip=clip)["blocks"]
    glyphs = cache(lambda: glyph_numbers(page))
    spell_ligatures(page, blocks + shown, glyphs)
    # None when no letter is cut away; the sheet's own edge cuts letters too, and those are left as they are
    seen = None if shown == blocks else chars(shown, lambda c: True) | chars(blocks, off)
    mend(page, blocks, glyphs)
    split_at_cells(blocks, tags)
    split_levels(blocks)
    try:
        repair_tracked(blocks)
    except Exception:
        pass
    has_rtl = lambda ln: any(RTL.search(s["text"]) for s in ln["spans"])
    if any(has_rtl(ln) for block in blocks for ln in block.get("lines", ())):
        joined = ligatures(page)
        for block in blocks:
            if block["type"] == 0:
                block["lines"] = [piece for ln in block["lines"] for piece in (left_to_right(ln, joined) if has_rtl(ln) else [ln])]
    for block in blocks:
        for ln in block.get("lines", ()):
            for s in ln["spans"]:
                s["org"] = [c["origin"] for c in s.pop("chars")]       # where each letter starts, for the letter spacing
                s["raw"] = s["text"]                                   # what those starts belong to, since the text is cut later
    for bi, block in enumerate(blocks):
        if block["type"] != 0:
            continue
        for ln in block["lines"]:
            spans = [s for s in ln["spans"] if s["text"] != ""]
            if seen is not None:
                spans = clipped_runs(spans, seen, abs(ln["dir"][1]) <= 0.02 and ln["dir"][0] >= 0.98)
            if not any(s["text"].strip() for s in spans):
                continue
            dx, dy = ln["dir"]
            rot = abs(dy) > 0.02 or dx < 0.98
            real = [s for s in spans if s["text"].strip()]
            if not all(span_ok(s, hidden_ok) for s in real):
                if signs is not None and not rot:
                    signs += [s for s in real if not span_ok(s, hidden_ok)]
                # a symbol-font glyph that has no Unicode meaning stays in the picture, whatever else the line holds
                spans = [s for s in spans if span_ok(s, hidden_ok)]
                if not any(s["text"].strip() for s in spans):
                    continue
            size = max(s["size"] for s in spans if s["text"].strip())
            base = next(s["origin"][1] for s in spans if s["text"].strip() and s["size"] > 0.85 * size)          # not a script, nor the raised blank a note mark leaves before the words
            line = Line([dict(s) for s in spans], ln["bbox"], base, size, rot)
            line.block, line.block_x1 = bi, block["bbox"][2]
            line.seq = len(out)
            line.dir = (dx, dy)
            line.tags = next((tags[spot(s["origin"])] for s in real if spot(s["origin"]) in tags), ())
            out.append(line)
    return out


def even_sizes(lines):
    """A scanner's text layer sets every word at the height of its own box, so one line holds many sizes: each line is set in the size most of its letters have, and a line
    within a fifth of the page's usual size in that size."""
    own = {}
    for l in lines:
        sizes = sorted(s["size"] for s in l.spans for c in s["text"] if c.strip())
        if sizes:
            own[id(l)] = sizes[len(sizes) // 2]
    usual = sorted(own.values())[len(own) // 2] if own else 0.0
    for l in lines:
        if id(l) in own:
            l.size = usual if 0.85 * usual <= own[id(l)] <= 1.18 * usual else own[id(l)]
            for s in l.spans:
                s["size"] = l.size


def field_marks(fields):
    """The check boxes and radio buttons of a form as one character each in Segoe UI Symbol, the way Word draws its own: they are widgets, which the text of the page does not hold and its drawings may not."""
    out = []
    for w in fields:
        radio = w.field_type_string == "RadioButton"
        if radio or w.field_type_string == "CheckBox":
            on = str(w.field_value) not in ("Off", "False", "", "None")
            r, size = w.rect, max(7.0, min(14.0, 1.15 * w.rect.height))
            text = ("◉" if on else "○") if radio else ("☒" if on else "☐")
            span = {"size": size, "flags": 0, "font": "Segoe UI Symbol", "color": 0, "ascender": 1.0, "descender": -0.3, "text": text, "raw": text, "origin": (r.x0, r.y1), "org": [(r.x0, r.y1)], "bbox": tuple(r)}
            out.append(Line([span], tuple(r), r.y1, size))
    return out


def in_separate_cells(*pieces):
    return len({table_cell(l.tags) for l in pieces} - {None}) > 1


def in_separate_boxes(r, shapes):
    """True when the pieces sit in different drawn boxes (the pills of a tag list), which a justified line never does."""
    homes = set()
    for l in r:
        cx, cy = (l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2
        around = [s[0] for s in shapes if s[0].x0 <= cx <= s[0].x1 and s[0].y0 <= cy <= s[0].y1]
        if around:
            homes.add(tuple(min(around, key=lambda b: b.width * b.height)))
    return len(homes) > 1


def stretched_row(r, shapes=(), others=()):
    """The words of a justified line, which the PDF holds one by one: three or more of them from one text block, with the same wide gap between each pair (or two, one wide gap apart, that start and end on the edges of other lines of the block), the last one
    at the block's right edge or at an edge that other lines of the block end on, as in a column that text wraps round. A row of numbers, a menu bar or the cells of a
    table fail one of these tests and stay apart."""
    if len(r) < 2 or r[0].block is None or any(l.block != r[0].block for l in r) or in_separate_boxes(r, shapes) or in_separate_cells(*r):
        return False
    mates = [m for m in others if m.block == r[0].block and abs(m.base - r[0].base) > 0.3 * r[0].size]
    if len(r) == 2:
        return (r[1].x0 - r[0].x1 < 1.5 * r[0].size and all(re.search(r"[^\W\d_]{2}", l.text) for l in r)
                and any(abs(m.x0 - r[0].x0) <= 1.5 for m in mates) and any(abs(m.x1 - r[1].x1) <= 1.5 for m in mates))
    if sum(bool(re.search(r"[^\W\d_]", l.text)) for l in r) < 2 * len(r) / 3:
        return False
    gaps = [b.x0 - a.x1 for a, b in zip(r, r[1:])]
    flush = r[-1].x1 >= r[-1].block_x1 - 2.5 or any(abs(m.x1 - r[-1].x1) <= 1.5 for m in mates)
    return max(gaps) - min(gaps) <= 1.0 and max(gaps) < 3 * min(l.size for l in r) and flush


def mostly_rtl(lines):
    text = "".join(l.text for l in lines)
    if not RTL.search(text):
        return False
    letters = [c for c in text if c.isalpha()]
    return sum(bool(RTL.match(c)) for c in letters) * 2 > len(letters)


def in_blank(spans, piece):
    """The spans with a piece in place of the blanks it is printed on, as the / between the parts of a date in a form; None when it is printed on letters."""
    for n, s in enumerate(spans):
        if s["bbox"][0] <= piece.x0 and piece.x1 <= s["bbox"][2] and s.get("org") and s["text"] == s.get("raw"):
            under = [i for i in range(len(s["text"])) if letter_x(s, i) < piece.x1 and letter_x(s, i + 1) > piece.x0]
            if under and not s["text"][under[0]:under[-1] + 1].strip():
                sides = [cut_span(s, a, b) if a < b else None for a, b in ((0, under[0]), (under[-1] + 1, len(s["text"])))]
                return spans[:n] + [x for x in [sides[0], *piece.spans, sides[1]] if x] + spans[n + 1:]
    return None


def join_pieces(cur, nxt, tab=False):
    gap = nxt.x0 - cur.x1
    spans, added = cur.spans, nxt.spans
    placed = in_blank(spans, nxt) if gap < 0 else None
    if placed:
        spans, added = placed, []
    elif tab:
        spans = [s for s in spans if s["text"].strip()]
        last = dict(spans[-1], text=spans[-1]["text"].rstrip())
        stop = {k: v for k, v in last.items() if k not in ("ul", "st", "hl", "link", "field")}
        spans = spans[:-1] + [last, dict(stop, text="\t", bbox=(cur.x1, cur.y0, nxt.x0, cur.y1))]
    elif gap > 0.12 * cur.size and not cur.text.endswith(" ") and not nxt.text.startswith(" "):
        plain = {k: v for k, v in cur.spans[-1].items() if k != "pic"}
        spans = spans + [dict(plain, text=" ", raw=" ", org=[(cur.x1, cur.base)], bbox=(cur.x1, cur.y0, nxt.x0, cur.y1))]
    merged = Line(spans + added, (min(cur.x0, nxt.x0), min(cur.y0, nxt.y0), max(cur.x1, nxt.x1), max(cur.y1, nxt.y1)), cur.base, max(cur.size, nxt.size))
    merged.block, merged.block_x1 = cur.block, cur.block_x1
    merged.seq = min(cur.seq, nxt.seq)
    merged.tags = cur.tags
    return merged


def join_stretched(r, shapes, others):
    """The words of each justified line in a row become one line. Two columns share a row, so each text block is judged on its own."""
    blocks = {}
    for l in r:
        blocks.setdefault(l.block, []).append(l)
    out = []
    for group in blocks.values():
        if not stretched_row(group, shapes, others):
            out += group
            continue
        cur = group[0]
        for nxt in group[1:]:
            cur = join_pieces(cur, nxt)
        cur.justified = True
        out.append(cur)
    return sorted(out, key=lambda l: l.x0)


def is_letter(l):
    t = l.text.strip()
    return len(t) == 1 and t.isalpha()


def is_drop_cap(a, b):
    """A single letter at least twice the size of the text beside it, on its baseline: the capital that opens a paragraph, not a part of its first line."""
    big, small = (a, b) if a.size > b.size else (b, a)
    return is_letter(big) and big.size >= 2 * small.size


LEADER_PIECE = re.compile(r"\s*(?:[.·…_\-]\s*){4,}[^\s.·…_\-]\S{0,11}\s*$")
SECTION = re.compile(r"\d{1,2}(?:\.\d{1,2})*\.?")


def heading_number(a, b):
    """A bold section number and the bold title after it in the same size, up to one and a half sizes apart: a heading Word sets with a tab after its number. Years and table figures are not section numbers."""
    return bool(SECTION.fullmatch(a.text.strip())) and a.bold_all and b.bold_all and abs(a.size - b.size) <= 0.5 and 0 <= b.x0 - a.x1 < 1.5 * a.size and bool(re.search(r"[^\W\d_]", b.text))


def over_gutter(a, b, lines):
    """Whether the small gap between two pieces of a row is the one between two columns of text: five or more long lines near them stand on each side of it and none crosses it."""
    x, reach = (a.x1 + b.x0) / 2, 20 * a.size
    near = [l for l in lines if abs(l.base - a.base) <= reach and l.x1 - l.x0 >= 10 * l.size]
    return not any(l.x0 < x < l.x1 for l in near) and all(sum(side) >= 5 for side in ([0 <= x - l.x1 <= 6 * l.size for l in near], [0 <= l.x0 - x <= 6 * l.size for l in near]))


def merge_rows(lines, shapes=()):
    """Pieces on one row that sit close together are one line; pieces far apart stay apart (columns, a title and its date)."""
    lines = sorted(lines, key=lambda l: (l.base, l.x0))
    rows = []
    for l in lines:
        for r in rows:
            if abs(r[-1].base - l.base) <= 0.3 * min(r[-1].size, l.size) and not any(off_level(p, l) for p in r):
                r.append(l)
                break
        else:
            rows.append([l])
    out = []
    for r in rows:
        r = join_stretched(sorted(r, key=lambda l: l.x0), shapes, lines)
        runs = [[r[0]]]
        for nxt in r[1:]:
            cur = runs[-1][-1]
            if (nxt.x0 - max(p.x1 for p in runs[-1]) < 0.8 * min(cur.size, nxt.size) or LEADER_PIECE.match(nxt.text) or heading_number(cur, nxt)) and not is_drop_cap(cur, nxt) and not in_separate_cells(cur, nxt) and (cur.block == nxt.block or not over_gutter(cur, nxt, lines)):
                runs[-1].append(nxt)
            else:
                runs.append([nxt])
        for pieces in runs:
            cur = pieces[0]
            for nxt in pieces[1:]:
                cur = join_pieces(cur, nxt, heading_number(cur, nxt) and nxt.x0 - cur.x1 >= 0.8 * min(cur.size, nxt.size))
            out.append(cur)
    return out


def base_rows(lines):
    """The lines that share a baseline, each row from left to right, from the top of the page down."""
    rows = []
    for l in sorted(lines, key=lambda l: (l.base, l.x0)):
        if rows and abs(rows[-1][0].base - l.base) <= 0.3 * min(rows[-1][0].size, l.size):
            rows[-1].append(l)
        else:
            rows.append([l])
    return [sorted(r, key=lambda l: l.x0) for r in rows]


LEADER = re.compile(r"(?P<run>\s*(?:[.·…_\-]\s*){4,})(?P<tail>[^\s.·…_\-]\S{0,11}(?:\s\S{1,5})?)\s*$")
LEADERS = {".": "dot", "·": "dot", "…": "dot", "_": "underscore", "-": "hyphen"}


FIGURE = re.compile(r"[£$€]?\d[\d.,]*%?")


DASHES = {"-", "\u2013", "\u2014", "*"}
NOTHING = re.compile(r"[-\u2013\u2014]|\(\d+\)")


RTL_NUMBER = re.compile(r"[.()]\d{1,3}")                  # a list number whose dot or bracket stands to its left
