# SPDX-License-Identifier: AGPL-3.0-or-later
"""Cuts what is on a page into columns and bands."""

import re
from types import SimpleNamespace

from .common import tw
from .lines import over_gutter

NUMBERED = re.compile(r"\(\d{1,3}\)")
BREAK = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>'


def late(cursor, top):
    """How far below its place in the PDF Word sets what should start at `top`: what stands above it reached further down. The next gap takes it back."""
    return 0.0 if cursor is None else max(0.0, cursor - top)


class Columns:
    def v_cut(self, items, g=None):
        g = g or max(9.0, 0.85 * self.P.body)
        spans = [(it.x0, it.x1, it) for it in sorted(items, key=lambda i: (i.x0, i.x1))]
        cols = []
        for x0, x1, it in spans:
            gap_needed = -0.5 if (cols and it.kind == "box" and all(i.kind == "box" for i in cols[-1][2])) else g / 2 if it.kind == "tbl" else g
            if cols and getattr(it, "leader", None) and all(getattr(i, "leader", None) for i in cols[-1][2]):
                gap_needed = 2.0                                  # an entry ends at its figure, so the next entry that starts a little after it is the next column
            elif cols and it.kind == "line" and cols[-1][1] + 3.0 <= x0 < cols[-1][1] + g:
                left = max(cols[-1][2], key=lambda i: i.x1)
                if left.kind == "line" and over_gutter(left, it, self.P.upright):
                    gap_needed = 3.0
            if cols and x0 < cols[-1][1] + gap_needed:
                cols[-1][1] = max(cols[-1][1], x1)
                cols[-1][2].append(it)
            else:
                cols.append([x0, x1, [it]])
        if len(cols) < 2:
            return None
        # a cut needs both sides to share rows (a lone right-aligned date under the text is a paragraph, not a column)
        good = [cols[0]]
        for c in cols[1:]:
            prev = good[-1]
            ya = (min(i.y0 for i in prev[2]), max(i.y1 for i in prev[2]))
            yb = (min(i.y0 for i in c[2]), max(i.y1 for i in c[2]))
            share = min(ya[1], yb[1]) - max(ya[0], yb[0])
            if share >= 0.3 * min(ya[1] - ya[0], yb[1] - yb[0]) and share > 2:
                good.append(c)
            else:
                prev[1] = max(prev[1], c[1])
                prev[2].extend(c[2])
        if len(good) < 2 or self.scattered(good, items):
            return None
        return good

    def scattered(self, cols, items):
        """True when a column has no item on a row of any other column: pieces that stand each on a row of their own, like the marks at the right of each question of a worksheet, are paragraphs in the order of the page and not a column."""
        bands = self.h_bands(items)
        if len(bands) < 2:
            return False
        home = {id(i): k for k, c in enumerate(cols) for i in c[2]}
        alone = [all(len({home[id(i)] for i in its}) == 1 for _, _, its in bands if any(home[id(i)] == k for i in its)) for k in range(len(cols))]
        return any(alone)

    def h_bands(self, items, tight=False):
        """`tight`: what reaches only into the top or bottom quarter of a line, where its letters leave room, is of another band: the next of tightly set lines, a rule under them."""
        edge = lambda i: 0.25 * (i.y1 - i.y0) if tight and i.kind == "line" else 0.0
        spans = sorted(((i.y0 + edge(i), i.x0, i.y1 - edge(i), i) for i in items), key=lambda s: s[:2])
        bands = []
        for y0, _, y1, it in spans:
            touches = bands and it.kind == "box" and all(i.kind == "img" for i in bands[-1][2]) and bands[-1][1] - y0 < 0.03 * (y1 - y0)      # a row of boxes that only touches the connectors above it is a band of its own
            if bands and y0 < bands[-1][1] - 0.5 and not touches:
                bands[-1][1] = max(bands[-1][1], y1)
                bands[-1][2].append(it)
            else:
                bands.append([y0, y1, [it]])
        return bands

    def column_runs(self, bands, x0, x1):
        """Runs of consecutive bands that are running text in two or three columns: [(first band, last band + 1, [(left, right) of each gutter])]. A line that is alone in
        its band belongs to the column it stands in."""
        info = []
        for _, _, its in bands:
            if not all(i.kind in ("line", "img", "tbl", "box") for i in its):
                info.append("x")
                continue
            cols = self.v_cut(self.numbered(its))
            info.append("s" if not cols else [(a[1], b[0]) for a, b in zip(cols, cols[1:])] if len(cols) <= 3 else "x")
        runs, k = [], 0
        while k < len(bands):
            if info[k] == "x":
                k += 1
                continue
            j, gaps = k, None
            while j < len(bands) and info[j] != "x":
                if isinstance(info[j], list):
                    gaps = info[j] if gaps is None else self.shared(gaps, info[j])
                    if gaps is None:
                        break
                j += 1
            runs += self.settle(bands, info, k, j, x0, x1)
            k = max(j, k + 1)
        return runs

    def numbered(self, its):
        """The items of a band with an equation number counted as part of the line it stands beside, so that the gap between them is not taken for a gutter."""
        for n in [l for l in its if l.kind == "line" and NUMBERED.fullmatch(l.text.strip())]:
            beside = [o for o in its if o.kind == "line" and o is not n and o.x1 <= n.x0 and abs(o.base - n.base) <= 0.3 * n.size]
            if beside:
                o = max(beside, key=lambda o: o.x1)
                joined = SimpleNamespace(kind="line", text=o.text, base=o.base, size=o.size, x0=o.x0, x1=n.x1, y0=min(o.y0, n.y0), y1=max(o.y1, n.y1))
                its = [joined if i is o else i for i in its if i is not n]
        return its

    def shared(self, a, b):
        """The gutters two bands have in common, or None when they do not line up."""
        if len(a) != len(b):
            return None
        out = [(max(p[0], q[0]), min(p[1], q[1])) for p, q in zip(a, b)]
        return out if all(r - l >= 3.0 for l, r in out) else None

    def settle(self, bands, info, k, j, x0, x1):
        """The runs inside bands k to j. A band that does not belong (a line across a gutter, a contents line with its page number) splits the run, and what is left must
        be columns of text: several lines in each, about as wide as each other, close together and filled by their lines."""
        gaps = None
        for m in range(k, j):
            if isinstance(info[m], list):
                gaps = info[m] if gaps is None else self.shared(gaps, info[m])
                if gaps is None:
                    return []
        if gaps is None:
            return []
        mids = [(a + b) / 2 for a, b in gaps]
        while k < j and not isinstance(info[k], list) and all((i.x0 + i.x1) / 2 < mids[0] for i in bands[k][2]):
            k += 1                                                   # a short line over the first column is the end of the paragraph above, not a column
        edges = [x0] + mids + [x1]
        wide = [b - a for a, b in zip(edges, edges[1:])]
        for m in range(k, j):
            if not self.belongs(bands[m][2], gaps, mids, edges, wide):
                return self.settle(bands, info, k, m, x0, x1) + self.settle(bands, info, m + 1, j, x0, x1)
        items = [i for b in bands[k:j] for i in b[2]]
        per = [[i for i in items if sum(1 for m in mids if (i.x0 + i.x1) / 2 > m) == n] for n in range(len(wide))]
        text = [[i for i in p if i.kind == "line"] for p in per]
        if not all(len(t) >= 5 for t in text):
            return []
        gaps = [(max(i.x1 for i in per[n]), min(i.x0 for i in per[n + 1])) for n in range(len(mids))]
        ok = (all(r - l >= 3.0 for l, r in gaps) and max(wide) <= 1.7 * min(wide) and max(r - l for l, r in gaps) <= 0.35 * min(wide)
              and all(max(l.x1 for l in t) - min(l.x0 for l in t) >= 0.7 * w for t, w in zip(text, wide)))
        return [(k, j, gaps)] if ok else []

    def belongs(self, its, gaps, mids, edges, wide):
        if any(l.x0 < m < l.x1 for l in its for m in mids):
            return False
        per = [[l for l in its if l.kind == "line" and sum(1 for m in mids if (l.x0 + l.x1) / 2 > m) == n] for n in range(len(wide))]
        if sum(1 for p in per if p) < 2:
            return True
        return all(min(l.x0 for l in p) - (gaps[n - 1][1] if n else edges[0]) <= 0.3 * wide[n]
                   or all(abs((l.x0 + l.x1) / 2 - (edges[n] + edges[n + 1]) / 2) <= 0.06 * wide[n] for l in p) for n, p in enumerate(per) if p)

    def with_columns(self, bands, runs, x0, x1, cursor):
        xml, at = "", 0
        for first, last, gaps in runs:
            before = [i for b in bands[at:first] for i in b[2]]
            if before:
                part, cursor = self.laid(before, x0, x1, cursor, False)
                xml += part
            part, cursor = self.columns([i for b in bands[first:last] for i in b[2]], gaps, x0, x1, cursor, bool(xml))
            xml += part
            at = last
        rest = [i for b in bands[at:] for i in b[2]]
        if rest:
            part, cursor = self.laid(rest, x0, x1, cursor, False)
            xml += part
        return xml, cursor

    def columns(self, items, gaps, x0, x1, cursor, lead):
        """Running text in columns as a continuous section with Word columns: the text of each column in turn, a column break where a column ends. The section's own
        properties are filled in once the page's margins are known, where the marks made of the control character \x01 stand (text can never hold one)."""
        P = self.P
        mids = [(a + b) / 2 for a, b in gaps]
        n = len(mids) + 1
        space = max(1.0, min(r - l for l, r in gaps))
        total = P.w - x0 - max(0.0, P.w - x1 - self.slack)
        lo = [x0] + [m + space / 2 for m in mids]
        hi = [m - space / 2 for m in mids] + [x0 + total]
        top = min(i.y0 for i in items)
        if cursor is None and self.first_top is None:
            self.first_top = top
        start = top if cursor is None else cursor + 1
        xml = f'<w:p><w:pPr>{BREAK}\x01SECT:\x01</w:pPr></w:p>' if lead else ""
        ends, parts = [], []
        for k in range(n):
            inner, end = self.in_cell([i for i in items if sum(1 for m in mids if (i.x0 + i.x1) / 2 > m) == k], lo[k], hi[k], start, nested=False)
            if not inner.rstrip().endswith("</w:p>"):
                inner += self.spacer(1)
            parts.append(inner)
            ends.append(end)
        # Word balances the columns of a section that ends in a continuous break, so each ends in a break. It is a paragraph of its own: inside
        # the last one of a column it stretches that paragraph's last line and takes a full line at the top of the next column.
        parts = [p + f'<w:p><w:pPr>{BREAK}</w:pPr><w:r><w:br w:type="column"/></w:r></w:p>' for p in parts[:-1]] + parts[-1:]
        xml += "".join(parts)
        widths = [tw(hi[k] - lo[k]) for k in range(n)]
        widths[-1] = tw(total) - sum(widths[:-1]) - (n - 1) * tw(space)
        cols = (f'<w:cols w:num="{n}" w:space="{tw(space)}" w:equalWidth="0">'
                + "".join(f'<w:col w:w="{w}"{f' w:space="{tw(space)}"' if k < n - 1 else ""}/>' for k, w in enumerate(widths)) + "</w:cols>")
        return xml + f'<w:p><w:pPr>{BREAK}\x01SECT:{cols}\x01</w:pPr></w:p>', max(ends) + 1
