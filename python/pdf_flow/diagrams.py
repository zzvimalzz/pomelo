# SPDX-License-Identifier: AGPL-3.0-or-later
"""Finds the drawings made of boxes that arrows join, such as a flow chart: apart, their boxes would become tables and paragraphs."""

import re

from .common import area, inside, overlap

REACH = 6.0
HEAD = 14.0
MOST = 200
UNREAD = re.compile("[\ud800-\udfff\ufffd]")


def ends(d):
    return [p for it in d["items"] if it[0] in "lc" for p in (it[1], it[-1])]


def is_head(d):
    """A small filled triangle."""
    r = d["rect"]
    return d.get("fill") is not None and all(it[0] == "l" for it in d["items"]) and 2 < max(r.width, r.height) <= HEAD and len({(round(p.x, 1), round(p.y, 1)) for p in ends(d)}) == 3


def is_arrow(d):
    """An arrow painted as one shape: thin along its way, with a head."""
    r, kinds = d["rect"], [it[0] for it in d["items"]]
    if d.get("fill") is None or not 3 <= len(kinds) <= 24 or kinds.count("l") < 2 or max(r.width, r.height) < 2 * REACH:
        return False
    if kinds[0] == "re":
        return min(d["items"][0][1].width, d["items"][0][1].height) <= 2 and set(kinds[1:]) == {"l"}
    points = ends(d)
    painted = abs(sum(a.x * b.y - b.x * a.y for a, b in zip(points, points[1:] + points[:1]))) / 2
    return painted <= 2 * (r.width + r.height)


def is_box(d, sheet):
    r = d["rect"]
    return min(r.width, r.height) >= 12 and area(tuple(r)) <= 0.2 * sheet and (len(d["items"]) >= 4 or d["items"][0][0] in ("re", "qu"))


def grown(r, by=REACH):
    return (r[0] - by, r[1] - by, r[2] + by, r[3] + by)


def around(rects):
    return min(r[0] for r in rects), min(r[1] for r in rects), max(r[2] for r in rects), max(r[3] for r in rects)


def diagrams(P):
    """The areas of a page that hold two or more boxes joined by arrows. Such a box holds a word or a picture and no other box, as the frame of a plot does."""
    drawn = [(d, tuple(d["rect"])) for d in P.drawings]
    heads = [r for d, r in drawn if is_head(d)]
    arrows = [r for d, r in drawn if is_arrow(d)]
    if not 0 < len(heads) + len(arrows) <= MOST:
        return []
    for d, r in drawn:
        if d["type"] == "s" and len(d["items"]) <= 3 and all(it[0] in "lc" for it in d["items"]):
            arrows += [around([r, h]) for h in heads if overlap(grown(r, 1), grown(h, 1)) > 0]
    held = [l.bbox for l in P.upright] + [tuple(i["bbox"]) for i in P.infos]
    boxes = {r for d, r in drawn if is_box(d, P.w * P.h) and any(inside(h, r, 0) and area(h) <= area(r) for h in held)}
    boxes = [b for b in boxes if not any(o != b and inside(o, b, 0) and area(o) < area(b) for o in boxes)]
    groups = []
    for a in arrows:
        joined = [b for b in boxes if overlap(grown(a), b) > 0 and area(a) < area(b) + 4 * HEAD * HEAD]
        if len(joined) < 2:
            continue
        whole = around([a, *joined])
        near = [g for g in groups if overlap(grown(g), whole) > 0]
        groups = [g for g in groups if g not in near] + [around([whole, *near])]
    return groups


def take_diagrams(P):
    """Takes the diagrams of a page of running text from what becomes tables and boxes, so that each is one picture with its labels on it. -> their areas"""
    taken = []
    for g in diagrams(P):
        touching = [r for r in (tuple(d["rect"]) for d in P.drawings) if overlap(grown(r, 1), g) > 0 and not inside(g, r, 0) and r[2] - r[0] <= 0.6 * P.w]
        g = grown(around([g, *touching]), 1)
        labels = [l for l in P.upright if inside(l.bbox, g, 1)]
        words = sum(len(l.text.split()) for l in labels)
        if area(g) <= 0.35 * P.w * P.h and words < sum(len(l.text.split()) for l in P.upright if l not in labels and len(l.text) > 40):
            taken.append(g)
    held = lambda r: any(inside(r, g, 1) for g in taken)
    if taken:
        P.used_segments.update(i for i, (o, pos, a, b, *_) in enumerate(P.segments) if held((a, pos, b, pos) if o == "h" else (pos, a, pos, b)))
        P.drawings = [d for d in P.drawings if not held(tuple(d["rect"]))]
        P.shapes = [sh for sh in P.shapes if not held(tuple(sh[0]))]
        P.infos = [i for i in P.infos if not held(tuple(i["bbox"]))]
        P.upright = [l for l in P.upright if not (held(l.bbox) and UNREAD.search(l.text))]
    return taken
