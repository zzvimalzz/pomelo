# SPDX-License-Identifier: AGPL-3.0-or-later
"""The runs of a line as Word writes them, and the lines that make one paragraph."""

import math
import re
import unicodedata

from docx.opc.constants import RELATIONSHIP_TYPE

from pdf_fonts import latin
from pdf_spans import hexcolor

from .common import esc, tw
from .lines import is_bold, is_italic
from .maths import inline_run

SHAPED = re.compile(r"[\ufb50-\ufdff\ufe70-\ufeff]+")


def letter_step(whole, size, meter):
    """The letter spacing of a span in points, read from where its letters start: the median over neighbouring letters of the step minus the first letter's own width.
    None unless at least two letters agree within 0.1 pt. A span's box is no use for this, as it holds a removed list marker, trailing spaces and the font's side bearings."""
    text, raw, org = whole["text"].rstrip(), whole.get("raw"), whole.get("org")
    start = raw.find(text) if raw and org else -1
    if start < 0 or len(text) < 3:
        return None
    steps = []
    widths = meter.widths(whole, set(text), size)
    for k in range(len(text) - 1):
        if text[k].isspace() or text[k + 1].isspace():
            continue
        advance = widths[text[k]]
        if advance:
            (x0, y0), (x1, y1) = org[start + k], org[start + k + 1]
            steps.append(math.hypot(x1 - x0, y1 - y0) - advance)
    steps.sort()
    if len(steps) < 2:
        return None
    mid = steps[len(steps) // 2]
    return mid if sum(abs(v - mid) <= 0.1 for v in steps) >= 2 else None


def tracking(whole, justified, meter):
    """The letter spacing of a span in twips: the spacing its letters have, or the squeeze that fits a justified line's text in its box."""
    size, src = whole["size"], whole["text"]
    step = None if justified else letter_step(whole, size, meter)
    if step is not None and 0.35 < step < 0.5 * size:
        shown = src.rstrip()
        if meter.stretch(whole) != 100 and meter.width(whole, shown, size):        # a stand-in's letters differ one by one from the font's, so the line's width bounds the spacing
            step = min(step, (whole["bbox"][2] - whole["bbox"][0] - meter.width(whole, shown, size)) / max(1, len(shown) - 1))
        return tw(step)
    if latin(src) and meter.width(whole, src, size):
        shown = src.rstrip()
        w = whole["bbox"][2] - whole["bbox"][0]
        tight = (w - (meter.width(whole, shown, size) or w)) / max(1, len(shown) - 1)
        if tight <= -0.05:
            return tw(max(tight, -0.8))
    return 0


def span_run(page, s, justified, meter, gap=None, last=False):
    """One <w:r>, or two when the line ends here against the cell's edge and the last letter must leave the letter spacing. `gap`: room between the line and the right edge of its cell, None outside a cell."""
    if s.get("pic"):
        return inline_run(s["pic"]) + "".join(span_run(page, a, False, meter) for a in s["pic"][5])
    if s.get("note"):
        style = '<w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr>'
        return "".join(f'<w:r>{style}<w:footnoteReference w:id="{nid}"' + (f' w:customMarkFollows="1"/></w:r><w:r>{style}<w:t>{esc(custom)}</w:t></w:r>' if custom else "/></w:r>") for nid, custom in s["note"])
    font = esc(meter.family(s))
    size = s["size"]
    shrink = meter.shrink(s)
    half = max(2, round(size * shrink * 2))
    rpr = f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:eastAsia="{font}" w:cs="{font}"/>' if font != meter.base[0] else ""
    by_color, by_bold = s.get("by_style", (False, False))             # what the table's style gives a header or first column cell, so the run does not state it
    if is_bold(s) and not by_bold:
        rpr += "<w:b/><w:bCs/>"
    if is_italic(s):
        rpr += "<w:i/><w:iCs/>"
    if s.get("st"):
        rpr += "<w:strike/>"
    if s.get("hidden"):
        rpr += "<w:vanish/>"
    if not by_color:
        rpr += f'<w:color w:val="{hexcolor(s["color"])}"/>'
    text = SHAPED.sub(lambda m: unicodedata.normalize("NFKC", m.group()), s["text"])      # the PDF stores shaped forms of Arabic letters; Word shapes them again from the letters
    if text == "	":
        return f'<w:r><w:rPr>{rpr}</w:rPr><w:tab/></w:r>'
    spacing = 0
    whole = s.get("whole") or s                                    # a span cut at its page numbers keeps the spacing of the whole
    src = whole["text"]
    if len(src) >= 3 and not s.get("script"):
        spacing = tracking(whole, justified, meter)
    if gap is not None and gap < 1.5 and latin(text):
        spacing -= 1
    letters = f'<w:spacing w:val="{spacing}"/>' if spacing else ""
    scale = meter.stretch(s) if shrink == 1 else 100
    rpr += letters + (f'<w:w w:val="{scale}"/>' if scale != 100 else "") + (f'<w:sz w:val="{half}"/><w:szCs w:val="{half}"/>' if half != meter.base[1] else "")
    if s.get("ul"):
        rpr += f'<w:u w:val="single" w:color="{s["ul"]}"/>'
    if s.get("hl"):
        rpr += f'<w:shd w:val="clear" w:color="auto" w:fill="{s["hl"]}"/>'
    if s.get("script"):
        rpr += f'<w:vertAlign w:val="{s["script"]}"/>'
    if s.get("rtl"):
        rpr += "<w:rtl/>"
    if 0 < s.get("alpha", 255) < 250:
        rpr += f'<w14:textFill><w14:solidFill><w14:srgbClr w14:val="{hexcolor(s["color"])}"><w14:alpha w14:val="{round((1 - s["alpha"] / 255) * 100000)}"/></w14:srgbClr></w14:solidFill></w14:textFill>'
    run = lambda props, t: f'<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{esc(t)}</w:t></w:r>'
    if s.get("field"):                                             # a complex field: Word sets a simple field's result in the paragraph's size, not the run's
        mark = lambda kind: f'<w:r><w:rPr>{rpr}</w:rPr><w:fldChar w:fldCharType="{kind}"/></w:r>'
        return (mark("begin") + f'<w:r><w:rPr>{rpr}</w:rPr><w:instrText xml:space="preserve"> {s["field"]} </w:instrText></w:r>'
                + mark("separate") + run(rpr, text) + mark("end"))
    if last and gap is not None and spacing > 0 and gap < 1.5 + spacing / 20 and len(text) > 1 and text[-1] != " ":
        return run(rpr, text[:-1]) + run(rpr.replace(letters, ""), text[-1])   # Word adds the letter spacing after the last letter too, which wraps a line that fills its cell
    return run(rpr, text)


def runs_xml(page, spans, justified, doc_part, meter, gap=None):
    xml = ""
    pending_link, buf = None, ""
    for s in spans:
        link = s.get("link")
        run = span_run(page, s, justified, meter, gap, s is spans[-1])
        if link != pending_link:
            if pending_link:
                xml += f'<w:hyperlink r:id="{doc_part.relate_to(pending_link, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)}" w:history="1">{buf}</w:hyperlink>'
                buf = ""
            pending_link = link
        if link:
            buf += run
        else:
            xml += run
    if pending_link:
        xml += f'<w:hyperlink r:id="{doc_part.relate_to(pending_link, RELATIONSHIP_TYPE.HYPERLINK, is_external=True)}" w:history="1">{buf}</w:hyperlink>'
    return xml


class Para:
    kind = "para"

    def __init__(self, lines):
        self.lines = lines

    @property
    def cap(self):
        return self.lines[0].cap

    @property
    def seq(self):
        return min(l.seq for l in self.lines)

    @property
    def x0(self):
        return min(l.x0 for l in self.lines)

    @property
    def x1(self):
        return max(l.x1 for l in self.lines)

    @property
    def y0(self):
        return min(l.y0 for l in self.lines)

    @property
    def y1(self):
        return max(l.y1 for l in self.lines)
