# SPDX-License-Identifier: AGPL-3.0-or-later
"""What a page shows above a table that runs on to it, such as the name of a bank and the number of an account: whether it repeats the page before, and the same as the
header and footer that Word shows on every page of the joined table."""

import copy
import re
from types import SimpleNamespace

from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsmap, qn
from lxml import etree

from .common import NS
from .structure import BAND, NUMBER, ONE_POINT, readings
from .written import PARA, number

CONTINUED = re.compile(r" ?\((?:continued|cont\W?d?\.?)\)| continued$", re.I)
LOOSE = re.compile(r'( w:(?:x|y|w|h|before|line|left|right|hanging|pos)="-?\d+|<w:trHeight w:val="\d+|posOffset>-?\d+| c[xy]="\d+)')
NAMES = re.compile(r' (?:id|name|relativeHeight|xmlns:\w+)="[^"]*"')
PAGE_FIELD = re.compile(r"( PAGE </w:instrText>.*?<w:t[^>]*>)\d+(?=</w:t>)")
NEAR = 120                                # twips: how far a line may move from page to page, as it does beside a page number that gets a digit more


def as_text(el):
    return etree.tostring(el, encoding="unicode", with_tail=False)


def split_at_lengths(xml):
    """XML without its names, in turn the text between two lengths and a length."""
    return LOOSE.split(NAMES.sub("", xml))


def alike(a, b):
    """True for two pieces of XML that show the same at the same place."""
    return close(split_at_lengths(a), split_at_lengths(b))


def close(a, b):
    if len(a) != len(b) or a[::2] != b[::2]:
        return False
    for x, y in zip(a[1::2], b[1::2]):
        (kind, u), (other, v) = (re.fullmatch(r"(.*?)(-?\d+)", t, re.S).groups() for t in (x, y))
        if kind != other or abs(int(u) - int(v)) > NEAR * (1 if "w:" in kind else 635):
            return False
    return True


def sheet_art(el):
    """The runs in an element that hold drawings placed on the sheet, which only hang there because Word needs a paragraph to hang them from."""
    return [d.getparent().getparent() for d in el.iterfind(".//w:drawing/wp:anchor", nsmap) if d.find("wp:positionV", nsmap).get("relativeFrom") == "page"]


def drawings(items):
    """Those drawings of some elements as (run, its XML for `close`), split once here because a form can have hundreds to compare with each other."""
    return [(run, split_at_lengths(as_text(run))) for el in items for run in sheet_art(el)]


def twin(parts, art):
    """The run among `art`, as `drawings` gives it, that shows the same at the same place, or None."""
    return next((run for run, other in art if close(parts, other)), None)


def box_of(run):
    """Where a drawing stands on the sheet, as (left, top, right, bottom) in twips."""
    anchor = run.find("w:drawing/wp:anchor", nsmap)
    x, y = (int(anchor.findtext(f"wp:position{side}/wp:posOffset", "0", nsmap)) / 635 for side in "HV")
    extent, frame = anchor.find("wp:extent", nsmap), next(anchor.iter(qn("a:xfrm")), None)
    w, h = (int(extent.get(side)) / 635 for side in ("cx", "cy"))
    if frame is not None and int(frame.get("rot", 0)) % 10800000 == 5400000:
        x, y, w, h = x + (w - h) / 2, y + (h - w) / 2, h, w
    return x, y, x + w, y + h


def pieces(el):
    """The texts in an element between tabs, line breaks and paragraphs, each as the w:t elements it is made of."""
    out = []
    for para in el.iter(PARA):
        out.append([])
        for run in para.iterfind(".//w:r", nsmap):
            if next(run.iterancestors(PARA)) is not para:
                continue
            for part in run:
                if part.tag == qn("w:t"):
                    out[-1].append(part)
                elif part.tag in (qn("w:tab"), qn("w:br")):
                    out.append([])
    return [p for p in out if "".join(t.text or "" for t in p).strip()]


def text_of(piece):
    return "".join(t.text or "" for t in piece)


def plain(text):
    return CONTINUED.sub("", " ".join(text.split())).strip()


def known_on(page, state):
    """What a page shows, its header and footer among it: its texts and the names of its pictures."""
    furniture = "".join(state[:2]).replace("\x02", "")                       # the mark of a logo's name, which XML does not allow
    furniture = PAGE_FIELD.sub(lambda m: m.group(1) + str(page.no + 1), furniture)
    found = [*page.items, parse_xml(f"<w:body {NS}>{furniture}</w:body>")]
    return {plain(text_of(p)) for el in found for p in pieces(el)} | {blip.get(qn("r:embed")) for el in found for blip in el.iter(qn("a:blip"))}


def numbers_in(text, known, at, count, margin):
    """The page numbers in a text that the page before shows too, as ([(start, end, field)], the number printed on the first page), or None when that page does not show it.
    at: the page, from 0; margin: the text stands in the outer tenth of the sheet, where a number that counts on is a page number whatever it starts from."""
    if plain(text) in known:
        return [], None
    for _, cuts in readings(text, at, count):
        if {field for *_, field in cuts} == {"PAGE", "NUMPAGES"}:
            before = text
            for a, b, field in reversed(cuts):
                before = before[:a] + (str(at) if field == "PAGE" else before[a:b]) + before[b:]
            if plain(before) in known:
                return cuts, 1
    for m in NUMBER.finditer(text) if margin else ():
        if plain(f"{text[:m.start()]}{int(m.group()) - 1}{text[m.end():]}") in known:
            return [(m.start(), m.end(), "PAGE")], int(m.group()) - at
    return None


def write_fields(piece, cuts):
    """Puts fields in place of parts of a piece's text; False when one of them is not within one run."""
    at, left = 0, list(cuts)
    for t in piece:
        text, run = t.text or "", t.getparent()
        mine = [(a - at, b - at, field) for a, b, field in left if at <= a and b <= at + len(text)]
        left = [cut for cut in left if (cut[0] - at, cut[1] - at, cut[2]) not in mine]
        at += len(text)
        done, parts = 0, []
        for a, b, field in mine:
            mark = lambda kind: parse_xml(f'<w:fldChar {NS} w:fldCharType="{kind}"/>')
            parts += [text[done:a], mark("begin"), parse_xml(f'<w:instrText {NS} xml:space="preserve"> {field} </w:instrText>'), mark("separate"), "1" if field == "PAGE" else text[a:b], mark("end")]
            done = b
        for part in [*parts, text[done:]] if mine else ():
            new = OxmlElement("w:r")
            if run.rPr is not None:
                new.append(copy.deepcopy(run.rPr))
            if isinstance(part, str):
                new.add_t(part)
            else:
                new.append(part)
            run.addprevious(new)
        if mine:
            run.getparent().remove(run)
    return not left


def masthead(page, items, before, state, count):
    """What stands above the table on a page, `items`, when all of it is on the page before as well, with the header and footer `state`; or None.
    -> items: the same for a header, its drawings on the sheet left out; low: those of them that stand in the lower half of the sheet; first: the number its page numbers
    give the first page; titled: it holds more than page numbers."""
    known, flows = known_on(before, state), False
    head = SimpleNamespace(items=[], low=[], first=None, titled=False)
    for el in items:
        el = copy.deepcopy(el)
        for run in sheet_art(el):
            run.getparent().remove(run)
        if any(blip.get(qn("r:embed")) not in known for blip in el.iter(qn("a:blip"))):
            return None
        framed = el.find("w:pPr/w:framePr", nsmap) is not None
        y, height = number(el, "w:pPr/w:framePr", "w:y") if framed else page.top, page.size[1]
        margin = (framed or not flows) and not BAND * height < y < (1 - BAND) * height
        flows = flows or not framed
        for piece in pieces(el):
            found = numbers_in(text_of(piece), known, page.no, count, margin)
            if found is None or found[1] is not None and head.first not in (None, found[1]):
                return None
            if not write_fields(piece, found[0]):
                return None
            head.first = head.first if found[1] is None else found[1]
            head.titled = head.titled or not found[0]
        (head.low if framed and y > height / 2 else head.items).append(el)
    return head


def same_masthead(a, b):
    return a.first == b.first and all(alike("".join(map(as_text, x)), "".join(map(as_text, y))) for x, y in ((a.items, b.items), (a.low, b.low)))


def with_masthead(state, head, art, top):
    """The header and footer `state` with what repeats above the table added. art: drawings that hang from the header; top: the room above the masthead in twips, when the
    header is to push the text of the page down, as Word does under a header taller than the top margin."""
    held = "".join(map(as_text, art))
    room = (ONE_POINT % held).replace('w:line="20"', f'w:line="{max(20, top - 20)}"') if held or top else ""
    return state[0] + room + "".join(map(as_text, head.items)), state[1] + "".join(map(as_text, head.low))
