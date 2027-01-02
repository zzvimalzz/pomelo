# SPDX-License-Identifier: AGPL-3.0-or-later
"""Writes text boxes, shapes and pictures, and the page that a PDF stored turned."""

import io
import math
import os
import re
import sys

from .bidi import reading_order
from .builder_columns import BREAK
from .common import TW, inside, tw
from .lines import mostly_rtl
from .runs import Para, runs_xml, tracking

QUOTES = "“”\"‘’«»"
CLOSINGS = {"yours sincerely", "yours faithfully", "sincerely", "regards", "best regards", "kind regards", "warm regards"}
WRAP_SQUARE = '<wp:wrapSquare wrapText="bothSides"/>'


class Drawings:
    def float_xml(self, g, T=None):
        """The drawing of a wrapped group: a picture alone, else a text box that holds the pictures, boxes and captions as they stand. x counts from the column and y from the top of the paragraph, where Word starts counting above the space before it."""
        x, y = g.x0 - self.page_x0, g.y0 - (T or 0.0)
        wrap = (x, y, (0.0, g.gap) if g.left else (g.gap, 0.0), g.below)
        if T is None:
            x, y, wrap = g.x0, g.y0, None
        if len(g.members) == 1 and g.members[0].kind == "img" and not g.caps:
            return self.picture_xml(g.members[0], floating=not wrap, wrap=wrap)
        inner, _ = self.in_cell(g.members + g.caps, g.x0, g.x1, g.y0, nested=False)
        if not inner.rstrip().endswith("</w:p>"):
            inner += self.spacer(1)
        return self.text_box_xml(inner, x, y, g.x1 - g.x0, g.y1 - g.y0, wraps=True, wrap=wrap)

    def said(self, lines, text):
        """Large text that is spoken or signed, not a title: a pull quote, a sentence, or a name under the closing of a letter."""
        words = text.split()
        if len(lines) > 2 or len(words) > 12 or text[0] in QUOTES or text[-1] in QUOTES or (text.endswith(".") and len(words) > 6):
            return True
        first = lines[0]
        return len(words) <= 3 and any(m.text.strip(" ,.").lower() in CLOSINGS and 0 <= first.y0 - m.y1 <= 2.5 * first.size and m.x0 < first.x1 and m.x1 > first.x0 - first.size
                                       for m in self.P.upright if m is not first)

    def labels(self, l, text):
        """A short bold line of body size standing alone above text that is not bold, and not a cell of a table: a heading Word should list."""
        if any(inside(l.bbox, t.bbox, 0.5) for t in self.P.tbls) or not (l.bold_all and self.P.body * 0.95 <= l.size < self.P.body * 1.25 and len(text) <= 60 and re.search(r"[^\W\d_]", text) and text[-1] not in ":.,;"):
            return False
        below = [m for m in self.P.upright if m is not l and 0 <= m.y0 - l.y1 <= 2.0 * l.size and m.x0 < l.x1 and m.x1 > l.x0]
        return bool(below) and not any(m.bold_all for m in below)

    def frames(self, lines, extra=0.0):
        """Text that sits on a picture: positioned paragraphs (frames), each one still real text that reflows inside its frame."""
        xml = ""
        paras = self.group(lines, min(l.x0 for l in lines), max(l.x1 for l in lines))
        for p in self.written_order(paras) or paras:
            pitch, T, B = self.metrics(p)
            fx0, fx1 = p.x0 - (p.lines[0].x0 - (p.lines[0].marker[2] if p.lines[0].marker else p.lines[0].x0)), p.x1 + 3.0 + extra + self.spacing_written(p.lines)
            part, T, B = self.para_xml(p, fx0, fx1, T)
            # Word sizes the frame of a single line to its text, which no substitute font or letter spacing can overflow, but only inside the text column: outside it the frame wraps at the margin
            outside = self.page_x1 is not None and (fx0 < self.page_x0 - 0.5 or fx1 > self.page_x1 + 0.5)
            single = len(p.lines) == 1
            width = "" if single and not outside else f' w:w="{tw((fx1 - fx0) * (1.1 if single else 1.0))}"'
            frame = (f'<w:framePr{width} w:h="{tw(B - T)}" w:hRule="atLeast" w:hSpace="0" w:vSpace="0" w:wrap="none" '
                     f'w:vAnchor="page" w:hAnchor="page" w:x="{tw(fx0)}" w:y="{tw(T)}"/>')
            xml += re.sub(r"<w:pPr>(<w:pStyle [^>]*/>)?", lambda m: m.group(0) + frame, part, 1)
        return xml

    def spacing_written(self, lines):
        """The letter spacing, in points, that the longest line adds to its text: a frame or a box that is only as wide as the PDF's line wraps once Word adds it."""
        return max(sum(max(0, tracking(s.get("whole") or s, False, self.meter)) * len(s["text"]) for s in l.spans) for l in lines) / TW

    def hidden(self, lines):
        """Text the PDF does not show, as paragraphs of hidden text whose marks are hidden too, so they take no room until Word is asked to show hidden text.
        The last mark is not hidden: LibreOffice joins a paragraph with a hidden mark to the next one, and then hides the drawings anchored there as well."""
        lines = sorted(lines, key=lambda l: l.seq)
        return "".join(f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>{"" if l is lines[-1] else "<w:rPr><w:vanish/></w:rPr>"}</w:pPr>'
                       f'{runs_xml(self.P, reading_order(l.spans, mostly_rtl([l])), False, self.doc.part, self.meter)}</w:p>' for l in lines)

    def text_boxes(self, lines, tables=()):
        """The text of a design page: every paragraph a text box anchored to the sheet at its PDF position, still real text. -> (the tables, each after the text boxes that
        come before it in reading order, which sit in a paragraph of their own; the text boxes after the last table). Word prints a table's text first whatever the order,
        but the file's own order is what the cursor, a screen reader and select all follow."""
        paras = []
        for l in sorted(lines, key=lambda l: (l.base, l.x0)):
            above = [p for p in paras if self.joins(p, l, 0.0, 0.0)]
            if above:
                max(above, key=lambda p: p.lines[-1].base).lines.append(l)
            else:
                paras.append(Para([l]))
        written = self.written_order(paras + list(tables))
        if written:
            order, mixed = [i for i in written if i.kind == "para"], written
        else:
            order, mixed = self.reading_order(paras), self.reading_order(paras + list(tables))
        if os.environ.get("POMELO_DEBUG"):
            sys.stderr.write("page %d: text boxes in %s order\n" % (self.P.pno + 1, "the PDF's" if written else "reading"))
        for t in [i for i in mixed if i.kind == "tbl"]:                       # the text boxes keep the order they have without the tables
            after = next((i for i in mixed[mixed.index(t):] if i.kind == "para"), None)
            order.insert(order.index(after) if after else len(order), t)
        xml = runs = ""
        for p in order:
            if p.kind == "tbl":
                xml += (f'<w:p><w:pPr>{BREAK}</w:pPr>{runs}</w:p>' if runs else "") + self.table(p, p.x0, p.x1, None, placed=True)[0]
                runs = ""
                continue
            first = p.lines[0]
            fx0 = p.x0 - (first.x0 - (first.marker[2] if first.marker else first.x0))
            fx1 = p.x1 + 3.0 + self.spacing_written(p.lines)
            part, T, B = self.para_xml(p, fx0, fx1, self.metrics(p)[1])
            if '<w:jc w:val="right"/>' in part and "<w:bidi/>" not in part:       # its right edge stays, and a font that is a little wider has room
                fx0 -= 0.1 * (fx1 - fx0)
            elif '<w:jc w:val="center"/>' in part:
                fx0, fx1 = fx0 - 0.05 * (fx1 - fx0), fx1 + 0.05 * (fx1 - fx0)
            runs += self.text_box_xml(part, fx0, T, fx1 - fx0, B - T, wraps='<w:jc w:val="left"/>' not in part)
        return xml, runs

    def written_order(self, items):
        """The items in the order the PDF wrote them, when that reads like a page (at least 80 % of the steps go down, along the row or on to the right), else None. Word prints
        text boxes in the order of the file, and the author's order is also the one Tab follows."""
        ordered = sorted(items, key=lambda i: i.seq)
        steps = list(zip(ordered, ordered[1:]))
        if steps and sum(b.y0 >= a.y0 - 2.5 or b.x0 >= a.x1 - 2 for a, b in steps) >= 0.8 * len(steps):
            return ordered
        return None

    def reading_order(self, items):
        """Columns of text one after the other, but the cells of a table row by row: the order Word reads text boxes in."""
        def rows(its):
            out = []
            for i in sorted(its, key=lambda i: i.y0):
                if out and i.y0 - out[-1][0].y0 <= 2.5:
                    out[-1].append(i)
                else:
                    out.append([i])
            return [i for r in out for i in sorted(r, key=lambda i: i.x0)]

        cols = self.v_cut(items)
        if cols:
            level = sum(any(abs(i.y0 - j.y0) <= 2.5 for d in cols if d is not c for j in d[2]) for c in cols for i in c[2])
            if level >= 0.6 * len(items):
                return rows(items)
            return [i for c in cols for i in self.reading_order(c[2])]
        bands = self.h_bands(items)
        if len(bands) > 1:
            return [i for b in bands for i in self.reading_order(b[2])]
        return rows(items)

    def turned_text_box(self, l):
        """A line at any angle: a text box as long as the line and as thick as a line of its font, turned about its middle. Word turns clockwise by the angle
        and the PDF's y axis points down, so the angle of the text's direction is the angle to give."""
        dx, dy = l.dir
        thick, long = l.thick, l.along(l.bbox)
        rtl = mostly_rtl([l])
        spans = reading_order([dict(s, bbox=(0.0, 0.0, l.along(s["bbox"]), thick)) for s in l.spans], rtl)
        content = (f'<w:p><w:pPr>{"<w:bidi/>" if rtl else ""}<w:spacing w:before="0" w:after="0" w:line="{tw(thick)}" w:lineRule="exact"/><w:jc w:val="left"/></w:pPr>'
                   f'{runs_xml(self.P, spans, False, self.doc.part, self.meter)}</w:p>')
        # the text's first letter is where the PDF's is, and a box two points taller than the text turns about a point one point off the middle of the text
        cx, cy = (l.x0 + l.x1) / 2 + 1.5 * dx - dy, (l.y0 + l.y1) / 2 + dx + 1.5 * dy
        angle = math.degrees(math.atan2(dy, dx)) % 360
        if self.turn:
            cx, cy, angle = *self.turned_centre(cx, cy), (angle + self.turn) % 360
        return self.text_box_xml(content, cx - (long + 3.0) / 2, cy - (thick + 2.0) / 2, long + 3.0, thick, wraps=long > self.P.w, turn=angle)      # Word breaks a line that may not wrap where it is as long as the sheet is wide

    def text_box_xml(self, content, x, y, w, h, wraps, turn=0, wrap=None):
        """A text box without fill or line and with no inset, anchored to the sheet. A left-aligned paragraph is not allowed to wrap, so a substitute font that is a little wider cannot break a line; Word places centred and right-aligned text inside a box that does not wrap as if the box were empty, so those keep a box as wide as the text."""
        pid = self.next_id()
        h, upright = h + 2.0, {90: ' vert="vert"', 270: ' vert="vert270"'}.get(round(turn, 1), "")
        if upright:                                       # Word makes a box that hangs from a table cell no wider than the cell, before it turns it
            x, y, w, h, turn = x + (w - h) / 2, y + (h - w) / 2, h, w, 0
        cx, cy = int(w * 12700), int(h * 12700)
        return (f'<w:r><w:drawing>{self.anchor(pid, x, y, wrap)}'
                f'<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{WRAP_SQUARE if wrap else "<wp:wrapNone/>"}'
                f'<wp:docPr id="{pid}" name="Text {pid}"/><wp:cNvGraphicFramePr/>'
                f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
                f'<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>'
                f'<wps:spPr><a:xfrm{f' rot="{round(turn * 60000)}"' if turn else ''}><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>'
                f'<wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx>'
                f'<wps:bodyPr{upright} wrap="{"square" if wraps else "none"}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:{"spAutoFit" if wrap else "noAutofit"}/></wps:bodyPr></wps:wsp>'
                f'</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>')

    def anchor(self, pid, x, y, wrap):
        """The start of a drawing anchored to the sheet at x, y; with `wrap` (x from the column, y from the paragraph, the distance text keeps at the left and right, and
        below) it moves with its paragraph and text wraps round it."""
        if not wrap:
            left, top = self.flow or (0, 0)
            return (f'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
                    f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="{"column" if self.flow else "page"}"><wp:posOffset>{int((x - left) * 12700)}</wp:posOffset></wp:positionH>'
                    f'<wp:positionV relativeFrom="{"paragraph" if self.flow else "page"}"><wp:posOffset>{int((y - top) * 12700)}</wp:posOffset></wp:positionV>')
        x, y, (left, right), below = wrap
        return (f'<wp:anchor distT="0" distB="{int(below * 12700)}" distL="{int(left * 12700)}" distR="{int(right * 12700)}" simplePos="0" relativeHeight="{pid}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>{int(x * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="paragraph"><wp:posOffset>{int(y * 12700)}</wp:posOffset></wp:positionV>')

    def shape_xml(self, x, y, w, h, prst, fill=None, line=None, adj=None, flow=None, text=""):
        """A shape behind the text, or in front when it holds `text` of its own: a rule (`line`, as wide or as tall as it is long) or a rounded box (`roundRect`, `adj` the corner radius as a share of the
        shorter side in 1/100000). It is anchored to the sheet, or with `flow` to the paragraph that holds it (`x` from the column, `y` from the paragraph's top), so that
        it moves with the text; `flow` is where that column and top are on the sheet. An outline that moves with its text lies in front, as the shading of a cell covers what is behind. fill: hex or None; line: (width in points, hex, dash name or None) or None."""
        if flow and (self.turn or text and self.depth):     # Word never finishes saving as PDF a document with a floating drawing inside a text box
            self.on_sheet.append((flow[0] + x, flow[1] + y, w, h, prst, fill, line, adj, None, text))
            return ""
        if self.turn:
            cx, cy = self.turned_centre(x + w / 2, y + h / 2)
            if self.turn != 180:
                w, h = h, w
            x, y = cx - w / 2, cy - h / 2
        pid = self.next_id()
        ln = '<a:ln><a:noFill/></a:ln>'
        if line:
            ln = (f'<a:ln w="{int(max(0.25, line[0]) * 12700)}"><a:solidFill><a:srgbClr val="{line[1]}"/></a:solidFill>'
                  f'{f"<a:prstDash val={chr(34)}{line[2]}{chr(34)}/>" if line[2] else ""}</a:ln>')
        paint = f'<a:solidFill><a:srgbClr val="{fill}"/></a:solidFill>' if fill else '<a:noFill/>'
        guide = f'<a:gd name="adj" fmla="val {adj}"/>' if adj is not None else ""
        cx, cy = int(w * 12700), int(h * 12700)
        held = (f'<wps:txbx><w:txbxContent>{text}</w:txbxContent></wps:txbx><wps:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr>'
                if text else "<wps:bodyPr/>")
        return (f'<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="{int(not (text or flow and fill is None))}" locked="0" layoutInCell="1" allowOverlap="1">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="{"column" if flow else "page"}"><wp:posOffset>{int(x * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="{"paragraph" if flow else "page"}"><wp:posOffset>{int(y * 12700)}</wp:posOffset></wp:positionV>'
                f'<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
                f'<wp:docPr id="{pid}" name="Shape {pid}"/><wp:cNvGraphicFramePr/>'
                f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
                f'<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr/>'
                f'<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="{prst}"><a:avLst>{guide}</a:avLst></a:prstGeom>{paint}{ln}</wps:spPr>'
                f'{held}</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>')

    def next_id(self):
        return next(self.lists.drawing_ids)

    def picture_xml(self, it, floating=False, name="Picture", rid=None, pid=None, wrap=None):
        rid = rid or self.doc.part.get_or_add_image(io.BytesIO(it.data))[0]
        cx, cy = int((it.x1 - it.x0) * 12700), int((it.y1 - it.y0) * 12700)
        pid = pid or self.next_id()
        x, y, turn = it.x0, it.y0, ""
        if floating and self.turn:
            x, y = self.turned_corner(it)
            turn = f' rot="{self.turn * 60000}"'
        crop = getattr(it, "crop", None)
        src = "<a:srcRect " + " ".join(f'{k}="{int(round(v * 100000))}"' for k, v in zip("ltrb", crop)) + "/>" if crop else ""
        pic = (f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{pid}" name="{name} {pid}"/>'
               f'<pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/>{src}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
               f'<pic:spPr><a:xfrm{turn}><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="{"ellipse" if getattr(it, "ellipse", False) else "rect"}"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>')
        if wrap:
            return (f'<w:r><w:drawing>{self.anchor(pid, 0, 0, wrap)}<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{WRAP_SQUARE}'
                    f'<wp:docPr id="{pid}" name="{name} {pid}"/><wp:cNvGraphicFramePr/>{pic}</wp:anchor></w:drawing></w:r>')
        if not floating:
            return (f'<w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'
                    f'<wp:docPr id="{pid}" name="{name} {pid}"/><wp:cNvGraphicFramePr/>{pic}</wp:inline></w:drawing></w:r>')
        return (f'<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="{int(not getattr(it, "in_front", False))}" locked="1" layoutInCell="1" allowOverlap="1">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{int(x * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="page"><wp:posOffset>{int(y * 12700)}</wp:posOffset></wp:positionV><wp:extent cx="{cx}" cy="{cy}"/>'
                f'<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="{pid}" name="{name} {pid}"/><wp:cNvGraphicFramePr/>{pic}</wp:anchor></w:drawing></w:r>')

    def turned_corner(self, it):
        """Top left corner, on the sheet as it is shown, of a picture that is placed upright and then turned about its centre."""
        w, h = it.x1 - it.x0, it.y1 - it.y0
        nx, ny = self.turned_centre(it.x0 + w / 2, it.y0 + h / 2)
        return nx - w / 2, ny - h / 2

    def turned_centre(self, cx, cy):
        sw, sh = self.P.w, self.P.h
        return {90: (sh - cy, cx), 180: (sw - cx, sh - cy), 270: (cy, sw - cx)}[self.turn]

    def turned_page(self, xml, margins):
        """The page, built upright, as one text box the size of the upright sheet turned about its centre, so the shown sheet
        keeps the PDF's orientation and the text stays text. It lies behind the labels, which its shaded cells would cover."""
        sw, sh = self.P.w, self.P.h
        pid = self.next_id()
        ox, oy = ((sh - sw) / 2, (sw - sh) / 2) if self.turn != 180 else (0.0, 0.0)
        top, right, bottom, left = (int(m * 12700) for m in margins)
        return (f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr><w:r><w:drawing>'
                f'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="{pid}" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1">'
                f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>{int(ox * 12700)}</wp:posOffset></wp:positionH>'
                f'<wp:positionV relativeFrom="page"><wp:posOffset>{int(oy * 12700)}</wp:posOffset></wp:positionV>'
                f'<wp:extent cx="{int(sw * 12700)}" cy="{int(sh * 12700)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
                f'<wp:docPr id="{pid}" name="Page {pid}"/><wp:cNvGraphicFramePr/>'
                f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">'
                f'<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>'
                f'<wps:spPr><a:xfrm rot="{self.turn * 60000}"><a:off x="0" y="0"/><a:ext cx="{int(sw * 12700)}" cy="{int(sh * 12700)}"/></a:xfrm>'
                f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr>'
                f'<wps:txbx><w:txbxContent>{xml}<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p></w:txbxContent></wps:txbx>'
                f'<wps:bodyPr lIns="{left}" tIns="{top}" rIns="{right}" bIns="{bottom}" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp>'
                f'</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>')

    def image_para(self, it, x0, x1, cursor):
        before = 0.0 if cursor is None else max(0.0, it.y0 - cursor)
        if cursor is None and self.first_top is None:
            self.first_top = it.y0
        left, labels, lead = max(0.0, it.x0 - x0), "", ""
        if getattr(it, "labels", None):
            lead, before, self.flow = self.spacer(before), 0.0, (x0, it.y0)
            labels = "".join(self.text_boxes([l])[1] for l in it.labels)
            self.flow = None
        ppr = (f'<w:pPr><w:spacing w:before="{tw(before)}" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="{tw(left)}"/>'
               f'<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>')
        return f"{lead}<w:p>{ppr}{labels}{self.picture_xml(it)}</w:p>", it.y0, it.y1
