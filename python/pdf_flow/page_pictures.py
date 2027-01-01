# SPDX-License-Identifier: AGPL-3.0-or-later
"""The pictures of a page, and what is left on it once its text is taken off."""

import math
from collections import Counter

import pymupdf

from .common import HI_DPI, area, inside, overlap
from .shapes import polygon_area


class PagePictures:
    def ellipse_clips(self):
        out = []
        for d in self.page.get_drawings(extended=True):
            items = d.get("items") or []
            if d["type"] != "clip" or not d.get("scissor") or len(items) < 24 and sum(it[0] == "c" for it in items) < 4:
                continue
            r = pymupdf.Rect(d["scissor"])
            round_at = lambda p: abs(math.hypot((2 * p.x - r.x0 - r.x1) / r.width, (2 * p.y - r.y0 - r.y1) / r.height) - 1) <= 0.1
            if r.width >= 8 and r.height >= 8 and polygon_area(items) <= 0.83 * r.width * r.height and all(round_at(it[1]) for it in items if it[0] in "lc"):
                out.append(tuple(r))
        return out

    def pictures(self, ocr_scan=False):
        self.imgs = []
        page = self.page
        infos = self.infos
        ellipses = self.ellipse_clips() if infos else []
        in_ellipse = lambda box: any(all(abs(a - b) <= 1.5 for a, b in zip(c, box)) for c in ellipses)
        uses = Counter(i.get("xref") for i in infos)
        # a picture clipped by the page (a photo cropped to a panel or a circle) shows less than its own rectangle: the text layer reports the shown part
        visible = {b["number"]: tuple(b["bbox"]) for b in page.get_text("dict")["blocks"] if b["type"] == 1} if infos else {}
        over = self.overdrawn() if infos else ()
        covered = []
        solid = lambda i: not i.get("has-mask") and i["colorspace"] and all(abs(v) <= 0.05 for v in i["transform"][1:3])
        for n, info in enumerate(infos):
            r = tuple(info["bbox"])
            if any(solid(later) and inside(r, tuple(later["bbox"]), 0.5) for later in infos[n + 1:]):
                continue
            if area(r) < 20 or (r[2] - r[0]) < 3 or (r[3] - r[1]) < 3:
                continue
            if tuple(round(v) for v in r) in over:
                info = dict(info, overdrawn=True)
            tf = info.get("transform")
            if tf and (abs(tf[1]) > 0.05 or abs(tf[2]) > 0.05):
                continue                                              # rotated picture: left to the leftovers pass
            if r[2] - r[0] > 0.92 * self.w and r[3] - r[1] > 0.92 * self.h and ocr_scan:
                covered.append(r)
                continue
            shown = visible.get(info.get("number"))
            if shown and area(shown) >= 0.15 * area(r) and (shown[0] - r[0] > 1.5 or shown[1] - r[1] > 1.5 or r[2] - shown[2] > 1.5 or r[3] - shown[3] > 1.5):
                info = dict(info, full=r, unique=uses[info.get("xref")] == 1)
                r = shown
            info = dict(info, ellipse=in_ellipse(r))
            self.imgs.append((r, info))
            covered.append(info.get("full", r))
        self.picture_boxes = covered

    def overdrawn(self):
        """The pictures (by their rounded box) that a filled shape is drawn over later, such as a caption band. Such a picture is cut from the page, because the file's own copy has no band."""
        try:
            log = self.page.get_bboxlog()
        except Exception:
            return set()
        out = set()
        for k, (kind, bb) in enumerate(log):
            if kind != "fill-image":
                continue
            if any(t == "fill-path" and area(tuple(b)) >= 100 and area(tuple(b)) < 0.9 * area(tuple(bb)) and overlap(tuple(b), tuple(bb)) >= 0.8 * area(tuple(b)) for t, b in log[k + 1:]):
                out.add(tuple(round(v) for v in bb))
        return out

    def encode_image(self, info, r, dpi_cap=300):
        xref = info.get("xref")
        tf = info.get("transform") or (1, 0, 0, 1)
        if xref and not info.get("overdrawn") and tf[0] > 0 and tf[3] > 0:      # the file's copy is not mirrored or turned over as the page shows it
            try:
                raw = self.doc.extract_image(xref)
                if raw and raw.get("ext") in ("jpeg", "jpg") and not raw.get("smask") and raw.get("colorspace", 3) in (1, 3) and raw.get("cs-name", "") != "DeviceCMYK":
                    data = raw["image"]
                    at = data.find(b"Adobe\0")
                    if raw.get("colorspace") == 3 and 0 < at < 4096 and data[at + 11:at + 12] == b"\0":      # stored as RGB, which only the marker that Word ignores tells
                        data = pymupdf.Pixmap(data).tobytes("jpeg")
                    if data[:4] not in (bytes.fromhex("ffd8ffe0"), bytes.fromhex("ffd8ffe1")):      # python-docx wants a JFIF or Exif marker first
                        data = data[:2] + bytes.fromhex("ffe000104a46494600010100000100010000") + data[2:]
                    if info.get("full"):
                        f = info["full"]
                        info["crop"] = tuple(max(0.0, v) for v in ((r[0] - f[0]) / (f[2] - f[0]), (r[1] - f[1]) / (f[3] - f[1]), (f[2] - r[2]) / (f[2] - f[0]), (f[3] - r[3]) / (f[3] - f[1])))
                    return data, "jpg"
            except Exception:
                pass
        native = (info.get("width") or 0) / max(1.0, r[2] - r[0]) * 72
        return self.render_clip(r, dpi=int(min(dpi_cap, max(150, native))))

    def render_clip(self, r, dpi=HI_DPI, work=None):
        work = work or self.work_keep
        clip = pymupdf.Rect(r) & work.rect
        if clip.is_empty:
            return None
        pix = work.get_pixmap(dpi=dpi, clip=clip, alpha=False)
        png = pix.tobytes("png")
        jpg = pix.tobytes("jpeg", jpg_quality=88)
        return (png, "png") if len(png) <= len(jpg) * 1.3 else (jpg, "jpg")

    def leftovers(self):
        """Rectangles of everything visible that is not text, not a table, not a box's own fill and not a rule."""
        scale = 48 / 72.0
        pix = self.work_all.get_pixmap(dpi=48, alpha=False)
        w, h, n = pix.width, pix.height, pix.n
        s = pix.samples
        dark = s.translate(bytes(v < 238 for v in range(256)))
        red, green, blue = (int.from_bytes(dark[i::n], "little") for i in range(3))
        mask = bytearray((red | green | blue).to_bytes(w * h, "little"))

        def blended(p, a, b):
            d = [y - x for x, y in zip(a, b)]
            k = max(range(3), key=lambda i: abs(d[i]))
            if abs(d[k]) < 24:
                return False
            t = (p[k] - a[k]) / d[k]
            return -0.05 <= t <= 1.05 and all(abs(p[i] - (a[i] + t * d[i])) < 12 for i in range(3))

        def blank(b, pad=1.2, colors=None, edges=()):
            """Clears the pixels of colour `colors` in the box, and those that blend it into one of `edges` (the soft edge where it meets paper or another colour)."""
            x0, y0 = max(0, int((b[0] - pad) * scale)), max(0, int((b[1] - pad) * scale))
            x1, y1 = min(w, int(math.ceil((b[2] + pad) * scale))), min(h, int(math.ceil((b[3] + pad) * scale)))
            for y in range(y0, y1):
                row = y * w
                for x in range(x0, x1):
                    if mask[row + x]:
                        if colors is None:
                            mask[row + x] = 0
                        else:
                            j = (row + x) * n
                            if abs(s[j] - colors[0]) < 10 and abs(s[j + 1] - colors[1]) < 10 and abs(s[j + 2] - colors[2]) < 10 or any(blended(s[j:j + 3], colors, e) for e in edges):
                                mask[row + x] = 0

        def outline(b, thick):
            x0, y0, x1, y1 = b
            for edge in ((x0, y0, x1, y0 + thick), (x0, y1 - thick, x1, y1), (x0, y0, x0 + thick, y1), (x1 - thick, y0, x1, y1)):
                blank(edge, 1.5)

        for t in self.tbls:
            fills = {c["fill"] for c in t.cells if c["fill"]}
            rgbs = lambda f: tuple(int(f[i:i + 2], 16) for i in (0, 2, 4))
            for c in t.cells:
                if c["fill"]:
                    blank(c["bbox"], 0.5, colors=rgbs(c["fill"]), edges=[(255, 255, 255)] + [rgbs(f) for f in fills if f != c["fill"]])
        for bx in self.box_items:
            if bx.fill:
                col = tuple(int(bx.fill[i:i + 2], 16) for i in (0, 2, 4))
                blank(bx.bbox, 0.5, colors=col, edges=[(255, 255, 255)])
            if bx.border:
                outline(bx.bbox, bx.border[0] + 1.5)
        for r, fill, border, dashed in self.highlight_shapes:
            blank(tuple(r), 1.0)
        for r in self.bar_rects + self.maths + self.ticks:
            blank(r, 1.0)
        for box, fill, border in self.field_boxes:
            if fill:
                blank(box, 1.0)
            else:
                outline(box, border[0] + 1.5)
        for (r, info) in self.imgs:
            blank(r, 1.0)
        for b in self.rot_boxes:
            blank(b, 2.0)
        for edge in ((0, 0, self.w, 1.5), (0, self.h - 1.5, self.w, self.h), (0, 0, 1.5, self.h), (self.w - 1.5, 0, self.w, self.h)):
            blank(edge, 0.5)                                          # the soft edge of the sheet itself
        for bb, fill in getattr(self, "page_fills", []):
            blank(bb, 0.0, colors=tuple(int(fill[i:i + 2], 16) for i in (0, 2, 4)))
        for i in self.used_segments:
            so, pos, a, b, width, color, d = self.segments[i]
            blank((a, pos - width, b, pos + width) if so == "h" else (pos - width, a, pos + width, b), 1.0)
        # what is left: cells of 3 x 3 pixels that hold anything, joined
        cw, ch = (w + 2) // 3, (h + 2) // 3
        cells = bytearray(cw * ch)
        for y in range(h):
            row = y * w
            if 1 not in mask[row:row + w]:
                continue
            cr = (y // 3) * cw
            for x in range(w):
                if mask[row + x]:
                    cells[cr + x // 3] = 1
        seen = bytearray(cw * ch)
        found = []
        waves = [tuple(a.rect) for a in self.page.annots() if a.type[0] == pymupdf.PDF_ANNOT_SQUIGGLY]
        for start in range(cw * ch):
            if not cells[start] or seen[start]:
                continue
            stack = [start]
            seen[start] = 1
            xs0, ys0, xs1, ys1 = cw, ch, 0, 0
            count = 0
            while stack:
                c = stack.pop()
                cy, cx = divmod(c, cw)
                count += 1
                xs0, ys0, xs1, ys1 = min(xs0, cx), min(ys0, cy), max(xs1, cx), max(ys1, cy)
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < cw and 0 <= ny < ch:
                            k = ny * cw + nx
                            if cells[k] and not seen[k]:
                                seen[k] = 1
                                stack.append(k)
            # the component's true extent in pixels (the cells above are 3 x 3 pixels coarse)
            px0, py0, px1, py1, ink = w, h, 0, 0, 0
            for y in range(ys0 * 3, min(h, (ys1 + 1) * 3)):
                row = y * w
                for x in range(xs0 * 3, min(w, (xs1 + 1) * 3)):
                    if mask[row + x]:
                        ink += 1
                        if x < px0: px0 = x
                        if x > px1: px1 = x
                        if y < py0: py0 = y
                        if y > py1: py1 = y
            if px1 < px0:
                continue
            found.append([px0 / scale, py0 / scale, (px1 + 1) / scale, (py1 + 1) / scale, count, ink / scale ** 2])
        outlines = [b.bbox for b in self.box_items] + [c["bbox"] for t in self.tbls for c in t.cells]
        kept = []
        for f in found:
            fw, fh = f[2] - f[0], f[3] - f[1]
            if fw < 3 or fh < 3 or f[4] < 1:
                continue
            if fw < fh:
                edge = any(min(abs((f[0] + f[2]) / 2 - o[0]), abs((f[0] + f[2]) / 2 - o[2])) <= 6 and f[1] < o[3] and f[3] > o[1] for o in outlines)
            else:
                edge = any(min(abs((f[1] + f[3]) / 2 - o[1]), abs((f[1] + f[3]) / 2 - o[3])) <= 6 and f[0] < o[2] and f[2] > o[0] for o in outlines)
            if min(fw, fh) <= (3 / scale + 0.01 if edge else 4.2) and max(fw, fh) >= 10 and not any(inside(f, a, 3) for a in waves):
                continue                                              # a hairline: a rule or a border, already carried over; the half point border of a box that straddles pixels marks three
            across = [s for s in self.segments if s[0] == "h" and f[1] <= s[1] <= f[3] and s[2] <= f[0] + 3 and s[3] >= f[2] - 3]
            if fh <= 10 and len(across) >= 2 and f[5] <= 0.85 * fw * fh:
                continue
            if f[5] <= 4.5 * 2 * (fw + fh) and any(all(abs(f[i] - o[i]) <= 4.5 for i in range(4)) for o in outlines):
                continue                                              # the soft edge of a box that is a cell here: a ring no thicker than the 4.5 pt the box may be off by, not shapes inside it
            kept.append(f)
        found = []
        for f in kept:
            fw, fh = f[2] - f[0], f[3] - f[1]
            if any(overlap(tuple(f[:4]), l.bbox) >= 0.5 * min(area(l.bbox), area(f)) for l in self.field_lines):
                continue                                              # a check box or a radio button is written as a character
            mate = None
            if fw <= 1.4 * self.body and fh <= 1.4 * self.body:
                mate = next((l for l in self.upright if not l.marker and 0 < l.x0 - f[2] <= 3.2 * l.size and l.y0 - 2 <= (f[1] + f[3]) / 2 <= l.y1 + 2), None)
            # a shape on each side of a line, as the stars that flank a running head, is an ornament and not a bullet
            if mate is None or any(0 < o[0] - mate.x1 <= 4 * mate.size and o[1] < mate.y1 and o[3] > mate.y0 for o in kept):
                found.append(f)
                continue
            glyph = "•"
            try:
                pix = self.work_all.get_pixmap(dpi=144, clip=pymupdf.Rect(f[0], f[1], f[2], f[3]), alpha=False)
                c = (pix.height // 2) * pix.width * pix.n + (pix.width // 2) * pix.n
                hollow = min(pix.samples[c:c + 3]) > 200
                square = any({"re", "qu"} & {it[0] for it in d["items"]} and 0.8 <= d["rect"].width / max(d["rect"].height, 0.1) <= 1.25 and d["rect"].height >= 0.4 * mate.size and inside(tuple(d["rect"]), tuple(f[:4]), 2.5) for d in self.drawings)
                if square:
                    glyph = "☐" if hollow else "☒"                        # a box drawn as a rectangle, empty or with a cross in it
                elif hollow:
                    glyph = "o"                                           # hollow: a circle bullet
            except Exception:
                pass
            mate.marker = ("bullet", glyph, f[0], mate.x0)
        for f in found if self.over else ():
            for d in self.drawings:                                    # a drawing that reaches under a box of its own colour was cleared there with the box
                if overlap(tuple(d["rect"]), f) >= 0.7 * area(tuple(d["rect"])) and any(d["seqno"] < b.drawn and overlap(tuple(d["rect"]), b.bbox) > 0 for b in self.over):
                    f[:4] = tuple(pymupdf.Rect(f[:4]) | d["rect"])
        # components that touch or nearly touch are one figure
        changed = True
        while changed:
            changed = False
            for i in range(len(found)):
                for j in range(i + 1, len(found)):
                    a, b = found[i], found[j]
                    if a[0] - 13 <= b[2] and b[0] - 13 <= a[2] and a[1] - 10 <= b[3] and b[1] - 10 <= a[3]:
                        found[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]), a[4] + b[4], a[5] + b[5]]
                        del found[j]
                        changed = True
                        break
                if changed:
                    break
        for f in found:
            for i, (o, pos, a, b, *_) in enumerate(self.segments):
                if o == "h" and i not in self.used_segments and f[1] - 2 < pos < f[3] + 2 and min(b, f[2]) - max(a, f[0]) > 0.5 * (b - a) and b - a <= 1.6 * (f[2] - f[0]):
                    f[:4] = min(f[0], a), min(f[1], pos - 1), max(f[2], b), max(f[3], pos + 1)
                    self.used_segments.add(i)
        self.figs = [tuple(f[:4]) for f in found]
        self.fig_ink = {tuple(f[:4]): f[5] for f in found}            # what a figure paints, in square points: its box says nothing about a grid of rules
