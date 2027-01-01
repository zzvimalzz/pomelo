# SPDX-License-Identifier: AGPL-3.0-or-later
"""One page as it is read from the PDF: its lines, shapes, pictures and tables."""

import pymupdf

from pdf_spans import dedupe, web_links

from .cell_cuts import cut_at_rects
from .common import area, inside, overlap, rgb_hex
from .formulas import EXTENSION, sign
from .grounds import flat_colour, ground_colour, same_colour
from .lines import even_sizes, field_marks, merge_rows, read_lines
from .markers import attach_markers, hangs, split_leader, split_marker
from .page_covers import PageCovers
from .page_notes import PageNotes
from .page_pictures import PagePictures
from .page_tables import PageTables
from .shapes import Box, corner_radius, field_grounds, rect_shapes
from .strokes import dash_style, segments_of, uncovered

STAMP = pymupdf.PDF_ANNOT_STAMP


class Page(PageNotes, PageCovers, PageTables, PagePictures):
    def __init__(self, doc, work_all, work_keep, page, pno, meter, body):
        self.doc, self.page, self.pno, self.meter, self.body = doc, page, pno, meter, body
        self.w, self.h = page.rect.width, page.rect.height
        self.work_all, self.work_keep = work_all, work_keep
        self.floaters = []                # Img/Fig objects drawn behind the text, anchored to the page
        self.textboxes = []               # rotated lines
        self.used_segments = set()
        self.xml_id = 0
        self.ground = None
        self.layer = False
        self.fig_ink = {}
        self.maths = []                   # boxes of the built-up equations, which are pictures
        self.ticks = []                   # the boxes to tick that table cells hold
        self.homed = []                   # the grounds of form fields that a table cell or a box holds
        self.over = []                    # the boxes that lie over a table
        self.chips = {}                   # the grounds of words in table cells, by the id of their rectangle

    def read(self):
        page = self.page
        links = web_links(page)
        self.infos = page.get_image_info(xrefs=True)
        try:
            painted = [d for d in page.get_drawings() if d["rect"].y1 >= 0 and d["rect"].y0 <= self.h and d["rect"].x1 >= 0 and d["rect"].x0 <= self.w]
        except Exception:
            painted = []
        self.drawings = uncovered(page, painted) if self.infos else painted
        self.covered = len(self.drawings) < len(painted)
        fields = [] if page.rotation else list(page.widgets() or [])
        self.field_boxes = field_grounds(fields)
        self.field_lines = field_marks(fields)
        drawn = self.drawings
        if self.field_boxes or self.field_lines:
            self.drawings = self.without_fields(fields)
        # Ghostscript writes the rules of a dvi file as stencils of one pixel.
        stencils = [pymupdf.Rect(i["bbox"]) for i in self.infos if i["width"] == i["height"] == 1 and not i["colorspace"]]
        self.segments = segments_of(self.drawings + [{"rect": r, "fill": (0, 0, 0), "items": [("re", r)], "seqno": 0} for r in stencils])
        faint = []
        self.shapes = rect_shapes(self.drawings, faint)
        for i, (o, pos, a, b, *_) in enumerate(self.segments):          # the border of a check box that is a character already
            mid = ((a + b) / 2, pos) if o == "h" else (pos, (a + b) / 2)
            if any(inside((*mid, *mid), f.bbox, 1.5) for f in self.field_lines):
                self.used_segments.add(i)
        self.blend(faint, page)
        self.radii = {tuple(round(v) for v in d["rect"]): corner_radius(d["items"]) for d in self.drawings if "c" in {it[0] for it in d["items"]}}
        self.layer = bool(self.infos) and self.text_layer(page)
        scan = self.layer or any(area(tuple(i["bbox"])) > 0.85 * self.w * self.h for i in self.infos)     # the invisible text layer of a scan is not hidden text
        unread = []
        lines = read_lines(page, hidden_ok=not scan or self.layer, signs=unread)
        self.signs = [sign(s) for s in unread if EXTENSION.search(s["font"])]
        if self.layer:
            even_sizes(lines)
        if not scan:
            self.hide(lines, drawn)
            lines = [l for l in lines if any(s["text"].strip() for s in l.spans)]
        self.hidden_lines = [l for l in lines if not any(s["text"].strip() and not s.get("hidden") for s in l.spans)]
        gone = {id(l) for l in self.hidden_lines}
        lines = dedupe([l for l in lines if id(l) not in gone], 3)
        lines = [l for l in lines if not any(inside(l.bbox, f.bbox, 1.0) for f in self.field_lines)]       # the tick in the appearance of a check box is written as the box
        self.upright = attach_markers(merge_rows([l for l in lines if not l.rot], self.shapes))
        self.rotated = [l for l in lines if l.rot]
        for l in self.upright:
            if hangs(l, self.upright):
                split_marker(l, self.body)
            split_leader(l)
        self.stroke_leaders()
        for m in self.field_lines:
            beside = [l for l in self.upright if l.y0 <= (m.y0 + m.y1) / 2 <= l.y1]
            if beside:                                                 # on the baseline of the text it belongs to, or it would take a line of its own
                near = min(beside, key=lambda l: max(l.x0 - m.x1, m.x0 - l.x1))
                m.y0, m.y1, m.base, m.size = near.y0, near.y1, near.base, min(m.size, near.size)
                m.spans[0]["size"] = m.size
        self.links = links

    def without_fields(self, fields):
        """The drawings of the page without the grounds, outlines, combs and boxes that `field_boxes` and `field_lines` stand for. MuPDF draws the fields after all else."""
        bare = pymupdf.open()
        bare.insert_pdf(self.doc, from_page=self.pno, to_page=self.pno, widgets=False)
        n = len(bare[0].get_drawings())
        bare.close()
        within = lambda a, b, slack: b[0] - slack <= a[0] and b[1] - slack <= a[1] and a[2] <= b[2] + slack and a[3] <= b[3] + slack
        whole = [tuple(w.rect) for w in fields if w.field_type_string in ("Text", "ComboBox", "CheckBox", "RadioButton")]
        own = [(tuple(d["rect"]), d) for d in self.drawings[:n]]
        # fields in a cell drawn round them: the boxes for the letters printed there are not cells, as they are where they share the rules of the form
        cells = [r for r, d in own if d.get("color")]
        set_in = [f for f in whole if any(within(f, c, -2) and c[3] - c[1] <= 4 * (f[3] - f[1]) for c in cells)]
        out = []
        for r, d in own:
            boxes = [it[1] for it in d["items"] if it[0] == "re"]
            if d.get("color") and len(boxes) == len(d["items"]) and any(within(r, f, 1) and boxes[0].width < 0.5 * (f[2] - f[0]) for f in set_in):
                self.field_boxes += [(tuple(b), None, (d.get("width") or 1.0, rgb_hex(d["color"]))) for b in boxes]
            else:
                out.append(d)
        ground = lambda r: any(max(abs(a - b) for a, b in zip(r, box)) <= 1 + (border[0] if border else 0) for box, _, border in self.field_boxes)
        return out + [d for d in self.drawings[n:] if not (ground(d["rect"]) or any(inside(d["rect"], f) for f in whole))]

    def stroke_leaders(self):
        """A dotted or dashed stroke on the baseline that runs from one piece of a row to the next (a menu line and its price) is the leader of the tab between them."""
        for i, (o, pos, a, b, width, color, d) in enumerate(self.segments):
            dash = dash_style(d, width)
            if o != "h" or not dash:
                continue
            for end in self.upright:
                near = abs(end.x0 - b) <= 0.8 * end.size and -0.5 * end.size <= pos - end.base <= 0.3 * end.size
                if near and any(l is not end and abs(l.base - end.base) <= 0.3 * end.size and abs(l.x1 - a) <= 0.8 * end.size for l in self.upright):
                    end.lead_in = "dot" if dash == "sysDot" else "hyphen"
                    self.used_segments.add(i)
                    break

    def text_layer(self, page):
        """True when one picture covers at least 80 % of the sheet and at least 80 % of the text is invisible or drawn under it: the searchable layer a scanner or an OCR program adds to a scan."""
        try:
            log = page.get_bboxlog()
        except Exception:
            return False
        sheet = pymupdf.Rect(0, 0, self.w, self.h)
        pictures = [(k, pymupdf.Rect(box) & sheet) for k, (kind, box) in enumerate(log) if kind == "fill-image"]
        pictures = [(k, r) for k, r in pictures if r.get_area() >= 0.8 * self.w * self.h]
        words = [(k, kind, pymupdf.Rect(box)) for k, (kind, box) in enumerate(log) if kind.endswith("-text")]
        hidden = sum(kind == "ignore-text" or any(k < pk and (r & box).get_area() >= 0.9 * box.get_area() for pk, r in pictures) for k, kind, box in words)
        return bool(pictures and words) and hidden >= 0.8 * len(words)

    def blend(self, faint, page):
        """A translucent fill is the colour it makes with what is under it when that is flat (paper or a flat colour round the shape), because Word's shading has no
        transparency. Under a picture or a gradient it stays in the picture. Below a quarter it is a shadow or a glow, which stays in the picture too."""
        images = [tuple(i["bbox"]) for i in self.infos]
        for index, fill, opacity in faint:
            r, _, border, dashed = self.shapes[index]
            if opacity < 0.25 or any(overlap(tuple(r), ib) >= 0.5 * area(tuple(r)) for ib in images):
                continue
            ground = ground_colour(self.render72(), tuple(r))
            if ground:
                rgb = [int(fill[i:i + 2], 16) for i in (0, 2, 4)]
                self.shapes[index] = (r, "%02X%02X%02X" % tuple(round(opacity * c + (1 - opacity) * g) for c, g in zip(rgb, ground)), border, dashed)
        self.shapes = [sh for sh in self.shapes if sh[1] or sh[2]]

    def render72(self):
        """The page at 72 dpi: (width, height, bytes a pixel, the pixels). As bytes, since Pixmap.pixel is slow and a page of text asks for thousands."""
        if self.ground is None:
            pix = self.page.get_pixmap(dpi=72, alpha=False)
            self.ground = pix.width, pix.height, pix.n, pix.samples
        return self.ground

    def page_span_starts(self):
        """Where each span of the page's text starts and ends without its stamps, or None when the page has none. A stamp is a picture, and redaction cannot take
        its text out of the page picture, so a span that starts anywhere else is already in the picture."""
        if not any(a.type[0] == STAMP for a in self.page.annots()):
            return None
        bare = pymupdf.open()
        bare.insert_pdf(self.doc, from_page=self.pno, to_page=self.pno)
        page = bare[0]
        for a in [a for a in page.annots() if a.type[0] == STAMP]:
            page.delete_annot(a)
        starts = [(*s["origin"], s["bbox"][2]) for b in page.get_text("dict")["blocks"] for l in b.get("lines", []) for s in l["spans"]]
        bare.close()
        return starts

    def hide(self, lines, drawings):
        """Marks `hidden` on the spans the PDF does not show, which Word then keeps as hidden text: drawn in the invisible render mode, under an opaque rectangle drawn
        after them or a picture, or in the colour of the flat ground under them."""
        page_starts = self.page_span_starts()
        try:
            trace = self.page.get_texttrace()
        except Exception:
            trace = []
        starts = {}
        for t in trace:
            if t.get("chars"):
                o = t["chars"][0][2]
                starts.setdefault(round(o[1]), []).append((o[0], t["seqno"], t["type"], t["bbox"], t["color"]))
        covers = {}
        for d in drawings:
            f, r = d.get("fill"), d["rect"]
            opacity = d.get("fill_opacity") if d.get("fill_opacity") is not None else 1
            if f and "f" in d["type"] and opacity >= 0.85 and "seqno" in d and r.width * r.height >= 16 and ({it[0] for it in d["items"]} <= {"re", "qu"} or corner_radius(d["items"])):
                for cy in range(int(r.y0 // 32), int(r.y1 // 32) + 1):
                    for cx in range(int(r.x0 // 32), int(r.x1 // 32) + 1):
                        covers.setdefault((cx, cy), []).append((d["seqno"], tuple(r)))
        pictures = [(k, tuple(box)) for k, (kind, box) in enumerate(self.page.get_bboxlog()) if kind == "fill-image"] if self.infos else []
        maybe, beneath = [], []
        for l in lines:
            for s in l.spans:
                if not s["text"].strip():
                    continue
                if page_starts is not None:
                    ox, oy = s["origin"]
                    if not any(abs(oy - y) <= 1.5 and x - 1.5 <= ox <= x1 + 1.5 for x, y, x1 in page_starts):
                        s["hidden"] = True
                        continue
                oy = round(s["origin"][1])
                near = [e for k in (oy - 1, oy, oy + 1) for e in starts.get(k, ()) if s["bbox"][0] - 1 <= e[0] <= s["bbox"][2] + 1]
                if near:
                    s["drawn"] = max(e[1] for e in near)
                    if {e[4] for e in near if e[2] == 0} & {e[4] for e in near if e[2] == 1}:          # its outline in its own colour as well prints it bold
                        s["flags"] |= 16
                box = near[0][3] if near else s["bbox"]
                for e in near[1:]:
                    box = tuple(pymupdf.Rect(box) | e[3])
                if s.get("alpha", 255) == 0:
                    if near:
                        s["hidden"] = True
                    else:
                        s["clip"] = True                                  # clip render modes are not in the text trace and paint nothing: the picture shows through the letters, so they stay in the picture
                elif near and area(box) > 0 and any(sq > s["drawn"] and overlap(box, r) >= 0.9 * area(box)
                                  for sq, r in covers.get((int((box[0] + box[2]) // 64), int((box[1] + box[3]) // 64)), ())):
                    s["hidden"] = True
                elif near and area(box) > 0 and any(k > s["drawn"] and overlap(box, r) >= 0.9 * area(box) for k, r in pictures):
                    beneath.append((s, pymupdf.Rect(box)))
                elif not l.rot and not any(e[2] != 0 for e in near):          # outlined letters show whatever their fill is
                    if same_colour(ground_colour(self.render72(), box), s["color"]):
                        maybe.append((s, pymupdf.Rect(box)))
        for l in lines:
            l.spans = [s for s in l.spans if not s.get("clip")]
        if maybe or beneath:
            # the same colour all round is only a hint (white text on a snug dark label has white paper round it): what counts is the ground under the text
            for s, box in maybe + beneath:
                self.work_all.add_redact_annot(pymupdf.Rect(box.x0, box.y0 + 0.18 * box.height, box.x1, box.y1 - 0.18 * box.height), fill=False)
            self.work_all.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE, text=pymupdf.PDF_REDACT_TEXT_REMOVE)
            for s, box in maybe:
                under = self.work_all.get_pixmap(dpi=72, clip=box, alpha=False)
                seen = [under.pixel(x, y) for x in range(under.width) for y in range(under.height)]
                s["hidden"] = same_colour(flat_colour(seen), s["color"])
            for s, box in beneath:
                s["hidden"] = self.page.get_pixmap(dpi=72, clip=box, alpha=False).samples == self.work_all.get_pixmap(dpi=72, clip=box, alpha=False).samples

    def decorate(self):
        used_shapes = set()
        taken = set(self.used_segments)                # a cell's border runs close under its text and is not an underline
        shaded = self.shaded_cells()
        for l in self.upright:
            marks = [r for r, fill, border, _ in self.shapes if fill and not border and r.height <= 1.9 * l.size and overlap(l.bbox, tuple(r)) >= 0.5 * area(tuple(r)) and r.width < 0.9 * (l.x1 - l.x0)]
            l.spans = cut_at_rects(l.spans, marks)
            for s in l.spans:
                bb = s["bbox"]
                size = s["size"]
                base = s["origin"][1]
                w = bb[2] - bb[0]
                if w <= 0 or not s["text"].strip():
                    continue
                for i, (o, pos, a, b, width, color, d) in enumerate(self.segments):
                    if o != "h" or i in taken or min(b, bb[2]) - max(a, bb[0]) < 0.6 * w:
                        continue
                    if base + 0.04 * size <= pos <= base + 0.32 * size and (b - a) < w * 1.6 + 6:
                        s["ul"] = color
                        self.used_segments.add(i)
                    elif base - 0.42 * size <= pos <= base - 0.2 * size and (b - a) < w * 1.6 + 6:
                        s["st"] = color
                        self.used_segments.add(i)
                for si, (r, fill, border, dashed) in enumerate(self.shapes):
                    if not fill or border or r.height > 1.9 * size or overlap(bb, tuple(r)) < 0.6 * area(bb):
                        continue
                    rr = tuple(r)
                    marked = [t["bbox"] for t in l.spans if t["text"].strip() and overlap(t["bbox"], rr) > 0]
                    tile = any(f == fill and abs(t.y0 - r.y0) <= 1 and abs(t.y1 - r.y1) <= 1 and min(abs(t.x0 - r.x1), abs(t.x1 - r.x0)) <= 1.5 * size for t, f, *_ in self.shapes)
                    if not tile and r.width > max(b[2] for b in marked) - min(b[0] for b in marked) + 1.5 * size:
                        continue
                    if any(inside(rr, whole, 0.5) for whole in shaded) or len([m for m in self.upright if overlap(m.bbox, rr) > 0.5 * area(m.bbox)]) > 1:
                        continue                                      # a block of text on a colour: a box, not a highlight
                    s["hl"] = fill
                    used_shapes.add(si)
                for rect, uri in self.links:
                    if overlap(bb, tuple(rect)) >= 0.5 * area(bb):
                        s["link"] = uri
                        break
        self.highlight_shapes = [sh for i, sh in enumerate(self.shapes) if i in used_shapes]
        self.shapes = [sh for i, sh in enumerate(self.shapes) if i not in used_shapes]

    def cuts(self):
        """The clips that each drawing is cut by, under its place in the painting order."""
        out, stack = {}, []
        for d in self.page.get_drawings(extended=True):
            if d["type"] in ("clip", "group"):
                stack[d["level"]:] = [d.get("scissor")]
            else:
                out[d["seqno"]] = [cut for cut in stack[:d["level"]] if cut is not None]
        return out

    def boxes(self):
        self.box_items = []
        cands = []
        for r, fill, border, dashed in self.shapes:
            rr = tuple(r)
            if area(rr) > 0.9 * self.w * self.h and not fill:
                continue
            if any(overlap(rr, t.bbox) >= 0.5 * area(rr) for t in self.tbls):
                continue
            if fill and any(overlap(rr, ib) >= 0.8 * area(rr) and area(ib) > area(rr) * 1.05 for ib in self.picture_boxes):
                continue                                              # a colour a picture lies on: the picture shows it
            n = sum(1 for l in self.upright if inside(l.bbox, rr))
            holds_image = any(inside(tuple(i["bbox"]), rr) for i in self.infos)
            if n or holds_image:
                cands.append(Box(rr, fill, border, dashed))
                cands[-1].radius = self.radii.get(tuple(round(v) for v in rr), 0.0)
        for field in self.field_boxes:
            held = [l for l in self.upright if inside(l.bbox, field[0])]
            if field not in self.homed and held and min(field[0][2] - field[0][0], field[0][3] - field[0][1]) > 1.9 * held[0].size:        # one line of text runs on in its row, on the ground of its field
                self.homed.append(field)
                cands.append(Box(*field))
        # a box drawn with its shadow, accent or outline (a few points apart) is one box: the innermost colour fills it, the
        # outermost colour shows as its border
        out = []
        for b in sorted(cands, key=lambda b: -area(b.bbox)):
            outer = next((o for o in out if all(abs(a - c) <= 6 for a, c in zip(o.bbox, b.bbox))), None)
            if outer is None:
                out.append(b)
                continue
            inner_fill = b.fill or outer.fill
            if outer.fill and inner_fill and outer.fill != inner_fill:
                gap = max(abs(a - c) for a, c in zip(outer.bbox, b.bbox))
                outer.border = outer.border or (max(1.0, gap), outer.fill)
            outer.fill = inner_fill
        self.box_items = out + self.over
        self.edge_bars()
