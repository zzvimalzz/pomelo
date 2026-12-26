# SPDX-License-Identifier: AGPL-3.0-or-later
"""Built-up mathematics: pieces stacked on several baselines (a fraction, a root, a sum with limits, a matrix) cannot be laid out as lines of text, so each such equation
becomes one inline picture cut from the page, with its own text kept after it as hidden text."""

import io
import re

import pymupdf

from .common import HI_DPI, inside
from .formulas import TAG, between, ends_formula, find_formulas, in_fraction, main_baseline, math_span, middle, prose_span, tall
from .lines import Line, base_rows, join_pieces

MAX_PIXELS = 6e6      # a picture of one equation is never larger than a few hundred points a side; a crafted page must not ask for a whole sheet at high resolution
SCRIPT = 0.65          # the share of a letter's size at which Word draws its sub- and superscripts, measured in its print
WORDS = re.compile(r"[^\W\d_]{2,}")


def reach(spans, a, b, gap, size):
    """The spans of the row that belong to the equation: those standing inside [a, b] and, on each side, the ones next to it that are not words. -> (the spans, a, b), or None
    when a word stands inside the range."""
    taken = {id(s) for s in spans if a <= middle(s) <= b}
    if any(prose_span(s, size) for s in spans if id(s) in taken):
        return None
    for side in (-1, 1):
        while True:
            near = [s for s in spans if id(s) not in taken and s["text"].strip() and -0.5 <= (a - s["bbox"][2] if side < 0 else s["bbox"][0] - b) <= gap]
            if not near:
                break
            s = min(near, key=lambda s: a - s["bbox"][2] if side < 0 else s["bbox"][0] - b)
            if ends_formula(s, size):
                break
            taken.add(id(s))
            a, b = min(a, s["bbox"][0]), max(b, s["bbox"][2])
    return [s for s in spans if id(s) in taken or a <= middle(s) <= b], a, b


def foot(s):
    """Where a span ends: the box of a font of symbols reaches almost a line below its letters."""
    return min(s["bbox"][3], s["origin"][1] + 0.3 * s["size"])


def beside_picture(spans):
    """The spans of a line with a blank wherever the PDF leaves a gap between a picture and the text beside it."""
    out = []
    for s in spans:
        last = out[-1] if out else None
        if last and (last.get("pic") or s.get("pic")) and s["bbox"][0] - last["bbox"][2] > 0.12 * s["size"] and not last["text"][-1:].isspace() and not s["text"][:1].isspace():
            blank = {k: v for k, v in (s if last.get("pic") else last).items() if k != "pic"}
            out.append(dict(blank, text=" ", bbox=(last["bbox"][2], s["bbox"][1], s["bbox"][0], s["bbox"][3])))
        out.append(s)
    return out


def inline_run(pic):
    """The run that holds the picture: inline, lowered so that the equation's main baseline lies on the line's."""
    rid, pid, cx, cy, drop, alt = pic
    graphic = (f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{pid}" name="Equation {pid}"/>'
               f'<pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
               f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>')
    return (f'<w:r><w:rPr><w:position w:val="{-round(2 * drop)}"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/>'
            f'<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="{pid}" name="Equation {pid}"/><wp:cNvGraphicFramePr/>{graphic}</wp:inline></w:drawing></w:r>')


def picture(page, clip, others):
    """-> (the clip of the page as a PNG, the clip cut down to the rows that hold ink). Clear where nothing is drawn, so that the text a tall glyph overlaps shows through, and with
    the letters of the `others` painted out: the box of a big integral sign reaches into the lines above and below, and their letters would show."""
    k = HI_DPI / 72

    def render(clip):
        pix = page.get_pixmap(dpi=HI_DPI, clip=clip, alpha=True)
        for s in others:
            x0, x1 = max(s["bbox"][0], clip.x0), min(s["bbox"][2], clip.x1)
            y0, y1 = max(s["origin"][1] - 0.78 * s["size"], clip.y0), min(s["origin"][1] + 0.22 * s["size"], clip.y1)
            if x1 > x0 and y1 > y0:
                pix.set_rect(pymupdf.IRect(int(x0 * k), int(y0 * k), int(x1 * k) + 1, int(y1 * k) + 1), (0, 0, 0, 0))
        return pix
    pix = render(clip)
    alpha = pix.samples[3::4]
    inked = [max(alpha[y * pix.width:(y + 1) * pix.width], default=0) > 24 for y in range(pix.height)]
    if any(inked):
        top, bottom = inked.index(True), len(inked) - inked[::-1].index(True)
        trimmed = pymupdf.Rect(clip.x0, clip.y0 + max(0, top - 1) / k, clip.x1, clip.y0 + min(pix.height, bottom + 1) / k)
        if trimmed.height < clip.height - 1:
            clip, pix = trimmed, render(trimmed)
    return pix.tobytes("png"), clip


def equations(P, part, ids):
    """Replaces the built-up equations among the lines of the page by inline pictures. A picture goes into the line of text that stands on the equation's main baseline, taking
    the spans of the equation out of it; with no such line it is a line of its own."""
    body = P.body
    candidates = [l for l in P.upright if not any(inside(l.bbox, t.bbox, 0.5) for t in P.tbls)]
    groups, hosts, rules = find_formulas(P, candidates)
    letters = [s for l in P.upright for s in l.spans if s["text"].strip()]
    gone = set()
    for group, own_row in groups:
        lines = [i for i in group if isinstance(i, Line)]
        base, size = main_baseline([l for l in lines if not in_fraction(l, group)] or lines, body)
        a, b = min(i.x0 for i in group), max(i.x1 for i in group)
        gap = 0.6 * max(size, body)
        tag = min((l for l in candidates if l not in hosts and id(l) not in gone and l.x0 > b + gap and min(i.y0 for i in group) <= l.base <= max(i.y1 for i in group) and TAG.fullmatch(l.text.strip())),
                  key=lambda l: l.x0, default=None)
        if tag:
            base = tag.base
        beside = [h for h in hosts if id(h) not in gone and h.x1 >= a - gap and h.x0 <= b + gap and abs(h.base - base) <= 0.8 * h.size]
        if own_row:
            base, size = own_row.base, own_row.size
        elif beside:
            nearest = min(beside, key=lambda h: abs(h.base - base))
            base, size = nearest.base, nearest.size
        row = [h for h in hosts if id(h) not in gone and abs(h.base - base) <= 0.3 * h.size]
        found = reach([s for h in row for s in h.spans], a, b, gap, size)
        if found is None:
            continue
        taken, a, b = found
        y0 = min([i.y0 for i in group] + [s["bbox"][1] for s in taken])
        y1 = max([foot(s) for s in taken + [s for l in lines if not tall(l) for s in l.spans]] + [l.y1 for l in lines if tall(l)])
        across = [r.base for r in rules if r.x0 <= a and r.x1 >= b]
        y0 = max([y0] + [pos + 1 for pos in across if pos < min(l.base for l in lines) - 0.5 * size])
        y1 = min([y1] + [pos - 1 for pos in across if pos > max(l.base for l in lines)])
        clip = pymupdf.Rect(a - 0.5, y0 - 0.5, b + 0.5, y1 + 0.5) & P.page.rect
        if clip.is_empty or clip.width * clip.height * (HI_DPI / 72) ** 2 > MAX_PIXELS:
            continue
        ours = {id(s) for s in taken}
        own = {id(s): s for s in [s for l in lines for s in l.spans] + taken}
        spans = sorted(own.values(), key=lambda s: (s["bbox"][0], s["bbox"][1]))
        png, clip = picture(P.page, clip, [s for s in letters if id(s) not in own])
        main = max(spans, key=lambda s: s["size"])
        pic = dict(main, text="\ufffc", bbox=tuple(clip), origin=(clip.x0, base), pic=(part.get_or_add_image(io.BytesIO(png))[0], next(ids), round(clip.width * 12700), round(clip.height * 12700),
                                                                                     max(0.0, clip.y1 - base), [dict(s, hidden=True, text=s["text"].rstrip() + " ") for s in spans if s["text"]]))
        near = sorted([h for h in row if any(id(s) in ours for s in h.spans) or h.x1 >= a - gap and h.x0 <= b + gap], key=lambda h: h.x0)
        if near:
            host = near[0]
            kept = [s for h in near for s in h.spans if id(s) not in ours]
            host.spans = beside_picture(sorted(kept + [pic], key=lambda s: s["bbox"][0]))
            if not kept:
                host.size = size
            host.x0, host.x1 = min([h.x0 for h in near] + [clip.x0]), max([h.x1 for h in near] + [clip.x1])
            host.y0, host.y1 = min(base - host.asc * size, clip.y0), max(base - host.desc * size, clip.y1)
            host.parts += tuple(x for h in near[1:] for x in (h, *h.parts))
            gone.update(id(h) for h in near[1:])
        else:
            host = Line([pic], tuple(clip), base, size)
            host.seq = min(l.seq for l in lines)
            host.block = lines[0].block
            P.upright.append(host)
        if tag and host.spans[-1] is pic and not any(m is not tag and m is not host and abs(m.base - base) <= 0.3 * size and clip.x1 < m.x0 < tag.x0 for m in candidates):
            host.spans += [dict(main, text="\t", bbox=(clip.x1, clip.y0, tag.x0, clip.y1))] + tag.spans
            host.x1 = tag.x1
            host.parts += (tag, *tag.parts)
            gone.add(id(tag))
        gone.update(id(l) for l in lines)
        P.maths.append(tuple(clip))
        P.used_segments.update(i for i, (o, pos, sa, sb, *_) in enumerate(P.segments) if inside((sa, pos, sb, pos) if o == "h" else (pos, sa, pos, sb), tuple(clip), 1.5))
    P.upright = join_rows([l for l in P.upright if id(l) not in gone])


def join_rows(lines):
    """The lines of the page, with the pieces of a row that stand beside a picture put into one line."""
    out = []
    for row in base_rows(lines):
        for l in row:
            last = out[-1] if out else None
            if last in row and any(s.get("pic") for m in (last, l) for s in m.spans) and -1 <= l.x0 - last.x1 <= 0.9 * max(l.size, last.size):
                out[-1] = join_pieces(last, l)
                out[-1].parts = (last, *last.parts, l, *l.parts)
                row = row + [out[-1]]
            else:
                out.append(l)
    return out


def attach_scripts(lines):
    """Puts the scripts that the PDF stores as lines of their own into the line of their letter: the second of two on one letter, of which one is raised and the other
    lowered, after the first; a single one of mathematics after the letter it touches. The text after it, which MuPDF then starts a line with, goes on the same line."""
    gone = set()
    largest = max((l.size for l in lines), default=0)
    rows = sorted(lines, key=lambda l: l.base)
    for l in sorted((l for l in lines if l.size <= 0.85 * largest), key=lambda l: l.x0):
        for h in between(rows, l.base - 0.6 * largest, l.base + 0.6 * largest):
            if l.size > 0.85 * h.size or not 0.08 * h.size < abs(l.base - h.base) < 0.6 * h.size or not h.x0 < l.x0 < h.x1 + 0.35 * h.size or id(h) in gone:
                continue
            small = lambda s: s["size"] <= 0.85 * h.size and s["text"].strip()
            apart = lambda s: min(s["origin"][1], l.base) < h.base - 0.1 * h.size and max(s["origin"][1], l.base) > h.base + 0.1 * h.size
            at = next((k for k, s in enumerate(h.spans) if k and small(s) and not small(h.spans[k - 1]) and abs(s["bbox"][0] - l.x0) <= 0.35 * h.size and apart(s)), None)
            if at is not None:
                at = next((k for k in range(at, len(h.spans)) if not small(h.spans[k])), len(h.spans))
            elif any(math_span(s) for s in l.spans):
                at = next((k + 1 for k, s in enumerate(h.spans) if s["text"].strip() and not s.get("pic") and -0.1 * h.size <= l.x0 - s["bbox"][2] <= 0.35 * h.size), None)
            if at is None:
                continue
            before = h.spans[at - 1]
            if before["text"][-1].isspace():
                before["text"], l.spans[-1]["text"] = before["text"].rstrip(), l.spans[-1]["text"].rstrip() + " "
            after = next((n for n in between(rows, h.base - 0.1 * h.size, h.base + 0.1 * h.size) if n is not h and id(n) not in gone and at == len(h.spans) and abs(n.x0 - l.x1) <= 0.6 * h.size), None)
            h.spans[at:at] = l.spans + (after.spans if after else [])
            for n in (l, after) if after else (l,):
                h.x1, h.y0, h.y1 = max(h.x1, n.x1), min(h.y0, n.y0), max(h.y1, n.y1)
                h.parts += (n, *n.parts)
                gone.add(id(n))
            break
    return [l for l in lines if id(l) not in gone]


def mark_scripts(spans, l):
    """The spans of a line, its sub- and superscripts marked and in the size from which Word makes theirs, but never above that of the line, which would grow. A prime is
    raised in its font already, and words beside a larger number are no script of it."""
    out = []
    for s in spans:
        up, small = l.base - s["origin"][1], s["size"] <= 0.85 * l.size
        script = "superscript" if s["flags"] & 1 and s["size"] < 0.95 * l.size or small and 0.2 * l.size < up else "subscript" if small and up < -0.08 * l.size else None
        if script and s["text"].strip() and not s.get("pic") and len(WORDS.findall(s["text"])) < 3:
            prime = not s["text"].strip("\u2032 ")
            s = dict(s, size=l.size if prime else min(l.size, s["size"] / SCRIPT), script=None if prime else script)
        out.append(s)
    return out
