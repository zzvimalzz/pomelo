# SPDX-License-Identifier: AGPL-3.0-or-later
"""The colour that a piece of text stands on."""


def flat_colour(seen):
    """The median of the colours when most of them are within a small distance of it; None when the ground is not flat."""
    if len(seen) < 8:
        return None
    if len(set(seen)) == 1:
        return seen[0][:3]
    mid = tuple(sorted(c[i] for c in seen)[len(seen) // 2] for i in range(3))
    flat = sum(abs(c[0] - mid[0]) + abs(c[1] - mid[1]) + abs(c[2] - mid[2]) <= 30 for c in seen)
    return mid if flat >= 0.7 * len(seen) else None


def ground_colour(render, box):
    """The flat colour of the ring 2.5 pt outside `box` in a 72 dpi render (render72), or None."""
    w, h, n, pixels = render
    x0, y0, x1, y1 = box[0] - 2.5, box[1] - 2.5, box[2] + 2.5, box[3] + 2.5
    xs = [x0 + 4 * i for i in range(int((x1 - x0) / 4) + 1)]
    ys = [y0 + 4 * i for i in range(int((y1 - y0) / 4) + 1)]
    ring = [(x, y) for x in xs for y in (y0, y1)] + [(x, y) for y in ys for x in (x0, x1)]
    at = [(int(y) * w + int(x)) * n for x, y in ring if 0 <= x < w and 0 <= y < h]
    return flat_colour([pixels[i:i + 3] for i in at])


def same_colour(ground, color):
    """True when the colour integer of a span is the colour of the ground (r, g, b) to within a few levels a channel: text a little darker than its ground is faint, not hidden."""
    return bool(ground) and abs(ground[0] - (color >> 16 & 255)) + abs(ground[1] - (color >> 8 & 255)) + abs(ground[2] - (color & 255)) <= 15
