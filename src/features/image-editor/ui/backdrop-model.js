// SPDX-License-Identifier: AGPL-3.0-or-later
// What is put behind and round a picture: the values an edit holds for it, the fills, styles and page shapes to choose from, and the sizes, corners and shadows
// that follow from them. Lengths are measured against the short side of the picture, so a small and a large one get the same look. Nothing here touches the page.
// A classic script that adds window.editorBackdropModel.
(() => {
  const { resizeFrame } = window.editorGeometry;
  // The longest side of a page: that of the largest picture the editor opens (limits.js).
  const MAX_SIDE = 16384;
  // Each control is [lowest, highest, neutral]. Direction is where the shadow falls, in degrees clockwise from the top.
  const RANGES = { pad: [0, 40, 0], corners: [0, 100, 0], lift: [0, 100, 0], edge: [0, 100, 0], softness: [0, 100, 50], distance: [0, 100, 50], strength: [0, 100, 50], direction: [0, 359, 180] };
  // The share of a side of the picture that a free page always shows, and how many times the longer side of the picture its own sides can be pulled to.
  const SEEN = 0.1, FREE_MOST = 2;
  // fill: { kind } with the kind 'colour' or 'gradient' and its value, 'blur', 'glow', or 'picture' and the id of one the user added as its value, its zoom in
  // hundredths of what covers the page and at, which part of it is seen. at: where the picture is on its page, from -1 (against the left or the top) to 1. free: the
  // room on the left, top, right and bottom of a free page besides the padding, as shares of the short side; less than 0 cuts the picture off. tinted: whether the
  // shadow takes the colour of the picture.
  const NONE = { fill: null, ...Object.fromEntries(Object.entries(RANGES).map(([key, range]) => [key, range[2]])), tinted: false, page: 'original', at: [0, 0], free: [0, 0, 0, 0] };
  // From the top left corner to the bottom right one, with a glow of a third colour at a point of the page.
  const GRADIENTS = {
    studio: ['#fbfbfd', '#c9ced8', '#ffffff', 0.5, 0.25], sand: ['#f6ebdc', '#d8bfa0', '#ffffff', 0.25, 0.2], sky: ['#e3ecff', '#f7dcea', '#ffffff', 0.5, 0.1],
    dawn: ['#ffd3b6', '#a7b8f0', '#ffb3c7', 0.2, 0.85], rose: ['#ffe3ea', '#f0a3b8', '#fff5ec', 0.2, 0.2], mint: ['#d8f5e6', '#8fd3d1', '#f7ffe0', 0.8, 0.15],
    lagoon: ['#9be7ff', '#3b6fe0', '#b4fff0', 0.15, 0.2], grape: ['#d9c2ff', '#6c4bd8', '#ff9fd6', 0.85, 0.2], ember: ['#ffb26b', '#d6336c', '#ffe08a', 0.2, 0.15],
    forest: ['#4c7f69', '#14302a', '#8fbf9a', 0.2, 0.15], slate: ['#5b6577', '#232936', '#8a96ad', 0.25, 0.15], night: ['#2b2d3a', '#0b0b10', '#3d3f63', 0.75, 0.1],
  };
  const COLOURS = [['White', '#ffffff'], ['Light grey', '#f2f2f5'], ['Black', '#17171a'], ['Pink', '#ffd6de'], ['Peach', '#ffe9c7'], ['Green', '#d7f0dd'], ['Blue', '#d6e6ff'], ['Pomelo', '#e84d6f']];
  // Width over height; the original has the shape of the picture and its padding.
  const PAGES = { original: 0, free: 0, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9, '9:16': 9 / 16 };
  const gradient = (value) => ({ kind: 'gradient', value });
  const colour = (value) => ({ kind: 'colour', value });
  const STYLES = [
    { id: 'none', name: 'None', set: {} },
    { id: 'clean', name: 'Clean', set: { fill: colour('#ffffff'), pad: 11, corners: 14, lift: 34, edge: 15 } },
    { id: 'studio', name: 'Studio', set: { fill: gradient('studio'), pad: 13, corners: 15, lift: 62, edge: 35 } },
    { id: 'glow', name: 'Glow', set: { fill: { kind: 'glow' }, pad: 12, corners: 16, lift: 66, edge: 45, tinted: true } },
    { id: 'night', name: 'Night', set: { fill: gradient('night'), pad: 13, corners: 16, lift: 72, edge: 80 } },
    { id: 'float', name: 'Float', set: { fill: gradient('sky'), pad: 20, corners: 20, lift: 100, edge: 40 } },
    { id: 'flat', name: 'Flat', set: { fill: colour('#ffd6de'), pad: 10, corners: 14 } },
  ];

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);
  const tidy = (v) => Math.round(v * 1e5) / 1e5;
  const isNone = (backdrop) => same(backdrop, NONE);
  // A style sets every control but the shape of the page and the place of the picture on it.
  const styled = (backdrop, { set }) => ({ ...NONE, ...set, page: backdrop.page, at: backdrop.at, free: backdrop.free });
  const styleOf = (backdrop) => STYLES.find((style) => same(styled(backdrop, style), backdrop)) ?? null;

  // A look may come from the settings file, so what is missing or makes no sense is neutral. A picture the user added is not kept: it lasts as long as the window.
  function clean(raw) {
    const { kind, value } = raw?.fill ?? {};
    const known = kind === 'blur' || kind === 'glow' ? { kind } : (kind === 'colour' && /^#[0-9a-f]{6}$/i.test(value)) || (kind === 'gradient' && Object.hasOwn(GRADIENTS, value)) ? { kind, value } : null;
    const numbers = Object.entries(RANGES).map(([key, [low, high, neutral]]) => [key, Number.isFinite(raw?.[key]) ? clamp(raw[key], low, high) : neutral]);
    const free = raw?.page === 'free' && Array.isArray(raw.free) && raw.free.length === 4 && raw.free.every(Number.isFinite);
    const page = Object.hasOwn(PAGES, raw?.page ?? '') && (free || raw.page !== 'free') ? raw.page : 'original';
    return { ...NONE, fill: known, ...Object.fromEntries(numbers), tinted: raw?.tinted === true, page, ...(free && { free: [...raw.free] }) };
  }

  // The page of a picture of w by h pixels, with the picture's top left corner on it. `page` may also be a width over height.
  const roomOf = (pad, w, h) => Math.min(Math.round(pad / 100 * Math.min(w, h)), Math.floor((MAX_SIDE - Math.max(w, h)) / 2));
  const leastOf = (side) => Math.max(1, Math.round(side * SEEN));
  function pageOf({ pad, page, at, free }, w, h) {
    const room = roomOf(pad, w, h);
    if (page === 'free') {
      const sides = (side, before, after) => {
        const least = leastOf(side), [a, b] = [before, after].map((share) => Math.round(share * Math.min(w, h)) + room), first = clamp(a, least - side, MAX_SIDE - least);
        return [first, first + side + clamp(b, least - side - Math.min(first, 0), MAX_SIDE - side - first)];
      };
      const [x, width] = sides(w, free[0], free[2]), [y, height] = sides(h, free[1], free[3]);
      return { width, height, x, y };
    }
    let width = w + 2 * room, height = h + 2 * room;
    const shape = PAGES[page] ?? page;
    if (shape && width / height < shape) width = Math.max(width, Math.min(MAX_SIDE, Math.round(height * shape)));
    else if (shape) height = Math.max(height, Math.min(MAX_SIDE, Math.round(width / shape)));
    return { width, height, x: Math.round((width - w) / 2 * (1 + at[0])), y: Math.round((height - h) / 2 * (1 + at[1])) };
  }

  // The backdrop with a free page of that size and that place of the picture on it.
  function freed(backdrop, w, h, { width, height, x, y }) {
    const room = roomOf(backdrop.pad, w, h);
    return { ...backdrop, page: 'free', at: [0, 0], free: [x, y, width - w - x, height - h - y].map((side) => tidy((side - room) / Math.min(w, h))) };
  }

  // The backdrop with the picture's top left corner at a point of its page. Only on a free page can the picture go over the edge.
  function movedTo(backdrop, w, h, x, y) {
    const { width, height } = pageOf(backdrop, w, h);
    if (backdrop.page === 'free') return freed(backdrop, w, h, { width, height, x: clamp(x, leastOf(w) - w, width - leastOf(w)), y: clamp(y, leastOf(h) - h, height - leastOf(h)) });
    return { ...backdrop, at: [[x, width - w], [y, height - h]].map(([v, room]) => (room > 0 ? tidy(clamp(2 * v / room - 1, -1, 1)) : 0)) };
  }

  // The backdrop with a side or a corner of its free page (handle, as 'n' or 'se') pulled by dx, dy pixels of the picture from where the page was as `from`. ratio:
  // the width over the height it keeps, or null.
  function pulled(backdrop, w, h, from, handle, dx, dy, ratio) {
    const box = [-from.x, -from.y, from.width - from.x, from.height - from.y], most = Math.min(MAX_SIDE, FREE_MOST * Math.max(w, h)), area = [Math.max(most, from.width), Math.max(most, from.height)];
    // The page is resized in an area as large as it can become, which begins at the side that stays.
    const start = ['we', 'ns'].map(([low, high], i) => (handle.includes(high) ? box[i] : handle.includes(low) ? box[i + 2] - area[i] : (box[i] + box[i + 2] - area[i]) / 2));
    const made = resizeFrame({ x: (box[0] - start[0]) / area[0], y: (box[1] - start[1]) / area[1], w: from.width / area[0], h: from.height / area[1] }, handle, dx, dy, ratio, ...area);
    let [x0, y0] = [start[0] + made.x * area[0], start[1] + made.y * area[1]], [x1, y1] = [x0 + made.w * area[0], y0 + made.h * area[1]];
    if (handle.includes('w')) x0 = Math.min(x0, Math.min(x1, w) - leastOf(w));
    if (handle.includes('e')) x1 = Math.max(x1, Math.max(x0, 0) + leastOf(w));
    if (handle.includes('n')) y0 = Math.min(y0, Math.min(y1, h) - leastOf(h));
    if (handle.includes('s')) y1 = Math.max(y1, Math.max(y0, 0) + leastOf(h));
    return freed(backdrop, w, h, { x: -x0, y: -y0, width: x1 - x0, height: y1 - y0 });
  }

  // How a fill of that size, in pixels, covers a page: its scale, the share of its width and height that is seen, and the middle of what is seen.
  function coverOf({ zoom = 100, at = [0, 0] }, { width, height }, [across, down]) {
    const scale = Math.max(width / across, height / down) * zoom / 100, share = [width / across / scale, height / down / scale];
    return { scale, share, middle: share.map((part, i) => 0.5 - at[i] * (1 - part) / 2) };
  }

  // A backdrop laid out for a picture of w by h pixels: the page (sheet), the controls, and the fills with how far the first has given way to the second (share).
  // While one backdrop glides into another, the edit holds the new one with the old one as `from` and that share.
  function laid(backdrop, w, h) {
    const { from, share = 1, ...next } = backdrop, sheet = pageOf(next, w, h), tint = next.tinted ? 1 : 0;
    if (!from) return { ...next, tint, sheet, fills: [null, next.fill], share: 1 };
    const between = (a, b) => a + (b - a) * share, was = pageOf(from, w, h);
    const turn = ((next.direction - from.direction + 540) % 360) - 180;
    return {
      ...next, ...Object.fromEntries(Object.keys(RANGES).map((key) => [key, between(from[key], next[key])])), direction: from.direction + turn * share, tint: between(from.tinted ? 1 : 0, tint),
      sheet: Object.fromEntries(Object.keys(sheet).map((key) => [key, between(was[key], sheet[key])])), fills: [from.fill, next.fill], share,
    };
  }

  // A corner of continuous curvature. It is the curve |x|^power + |y|^power = 1 over `reach` pixels of either side, which cuts off as much of the corner as a
  // quarter circle of the radius but begins half a radius earlier. A fully round corner has no room for that and is a circle.
  const EARLIER = 1.528665;
  function cornerOf(corners, w, h) {
    const half = Math.min(w, h) / 2, radius = corners / 100 * half;
    if (!radius) return { radius: 0, reach: 0, power: 2 };
    const reach = Math.min(radius * EARLIER, half);
    return { radius, reach, power: -1 / Math.log2(1 - (1 - Math.SQRT1_2) * radius / reach) };
  }
  // The outline of a box of w by h pixels with these corners, as points of it: a quarter of them for each corner, from the top left one on.
  const STEPS = 24;
  function traced(corners, w, h) {
    const { reach, power } = cornerOf(corners, w, h);
    const quarter = Array.from({ length: STEPS + 1 }, (_, i) => { const turn = i / STEPS * Math.PI / 2; return [Math.sin(turn), Math.cos(turn)].map((v) => reach * (1 - v ** (2 / power))); });
    const back = quarter.toReversed();
    return [...back, ...quarter.map(([x, y]) => [w - x, y]), ...back.map(([x, y]) => [w - x, h - y]), ...quarter.map(([x, y]) => [x, h - y])];
  }
  // The same, or null when they are square.
  const roundOf = (corners, w, h) => (corners && Math.min(w, h) ? traced(corners, w, h) : null);
  // That of a shown picture. Rounded corners are for a whole picture, not for a cut-out.
  const outlineOf = ({ backdrop, cutout }, w, h) => roundOf(cutout ? 0 : laid(backdrop, w, h).corners, w, h);

  // The two shadows of a picture, in its pixels: a tight one where it nearly touches the page, and a wide soft one. Both grow with the lift, as they do with
  // height in real light, and fade in over its first tenth.
  function shadows({ lift, softness, distance, strength, direction }, w, h) {
    const side = Math.min(w, h), up = lift / 100, turn = direction * Math.PI / 180, much = Math.min(1, lift / 10) * strength / 50;
    const wide = 0.35 + softness / 50 * 0.65, far = distance / 50;
    return [[0.0056 + 0.014 * up, 0.003 + 0.01 * up, 0.14 + 0.2 * up], [(0.035 + 0.119 * up) * wide, (0.014 + 0.08 * up) * far, 0.18 + 0.44 * up]]
      .map(([sigma, away, alpha]) => ({ sigma: sigma * side, x: Math.sin(turn) * away * side, y: -Math.cos(turn) * away * side, alpha: Math.min(0.95, alpha * much) }));
  }

  // Whether the page is seen past an edge of the picture.
  function hasRoom(backdrop, w, h) {
    const { width, height, x, y } = pageOf(backdrop, w, h);
    return x > 0 || y > 0 || width - x > w || height - y > h;
  }
  // Whether parts of the result are clear: the picture has a page, corners or a removed background, and nothing is put behind it.
  const seeThrough = ({ backdrop, cutout }, w, h) => !backdrop.fill && (!!cutout || backdrop.corners > 0 || hasRoom(backdrop, w, h));

  window.editorBackdropModel = { RANGES, NONE, GRADIENTS, COLOURS, PAGES, STYLES, isNone, styled, styleOf, clean, pageOf, freed, movedTo, pulled, coverOf, hasRoom, laid, cornerOf, traced, outlineOf, shadows, seeThrough };
})();
