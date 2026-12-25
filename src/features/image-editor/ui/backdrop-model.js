// SPDX-License-Identifier: AGPL-3.0-or-later
// What is put behind and round a picture: the values an edit holds for it, the fills, styles and page shapes to choose from, and the sizes, corners and shadows
// that follow from them. Lengths are measured against the short side of the picture, so a small and a large one get the same look. Nothing here touches the page.
// A classic script that adds window.editorBackdropModel.
(() => {
  // The longest side of a page: that of the largest picture the editor opens (limits.js).
  const MAX_SIDE = 16384;
  // Each control is [lowest, highest, neutral]. Direction is where the shadow falls, in degrees clockwise from the top.
  const RANGES = { pad: [0, 40, 0], corners: [0, 100, 0], lift: [0, 100, 0], edge: [0, 100, 0], softness: [0, 100, 50], distance: [0, 100, 50], strength: [0, 100, 50], direction: [0, 359, 180] };
  // fill: { kind } with the kind 'colour' or 'gradient' and its value, 'blur', 'glow', or 'picture' and the id of one the user added. at: where the picture is on
  // its page, from -1 (against the left or the top) to 1. tinted: whether the shadow takes the colour of the picture.
  const NONE = { fill: null, ...Object.fromEntries(Object.entries(RANGES).map(([key, range]) => [key, range[2]])), tinted: false, page: 'original', at: [0, 0] };
  // From the top left corner to the bottom right one, with a glow of a third colour at a point of the page.
  const GRADIENTS = {
    studio: ['#fbfbfd', '#c9ced8', '#ffffff', 0.5, 0.25], sand: ['#f6ebdc', '#d8bfa0', '#ffffff', 0.25, 0.2], sky: ['#e3ecff', '#f7dcea', '#ffffff', 0.5, 0.1],
    dawn: ['#ffd3b6', '#a7b8f0', '#ffb3c7', 0.2, 0.85], rose: ['#ffe3ea', '#f0a3b8', '#fff5ec', 0.2, 0.2], mint: ['#d8f5e6', '#8fd3d1', '#f7ffe0', 0.8, 0.15],
    lagoon: ['#9be7ff', '#3b6fe0', '#b4fff0', 0.15, 0.2], grape: ['#d9c2ff', '#6c4bd8', '#ff9fd6', 0.85, 0.2], ember: ['#ffb26b', '#d6336c', '#ffe08a', 0.2, 0.15],
    forest: ['#4c7f69', '#14302a', '#8fbf9a', 0.2, 0.15], slate: ['#5b6577', '#232936', '#8a96ad', 0.25, 0.15], night: ['#2b2d3a', '#0b0b10', '#3d3f63', 0.75, 0.1],
  };
  const COLOURS = [['White', '#ffffff'], ['Light grey', '#f2f2f5'], ['Black', '#17171a'], ['Pink', '#ffd6de'], ['Peach', '#ffe9c7'], ['Green', '#d7f0dd'], ['Blue', '#d6e6ff'], ['Pomelo', '#e84d6f']];
  // Width over height; the original has the shape of the picture and its padding.
  const PAGES = { original: 0, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9, '9:16': 9 / 16 };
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
  const isNone = (backdrop) => same(backdrop, NONE);
  // A style sets every control but the shape of the page and the place of the picture on it.
  const styled = (backdrop, { set }) => ({ ...NONE, ...set, page: backdrop.page, at: backdrop.at });
  const styleOf = (backdrop) => STYLES.find((style) => same(styled(backdrop, style), backdrop)) ?? null;

  // A look may come from the settings file, so what is missing or makes no sense is neutral. A picture the user added is not kept: it lasts as long as the window.
  function clean(raw) {
    const { kind, value } = raw?.fill ?? {};
    const known = kind === 'blur' || kind === 'glow' ? { kind } : (kind === 'colour' && /^#[0-9a-f]{6}$/i.test(value)) || (kind === 'gradient' && Object.hasOwn(GRADIENTS, value)) ? { kind, value } : null;
    const numbers = Object.entries(RANGES).map(([key, [low, high, neutral]]) => [key, Number.isFinite(raw?.[key]) ? Math.min(Math.max(raw[key], low), high) : neutral]);
    return { ...NONE, fill: known, ...Object.fromEntries(numbers), tinted: raw?.tinted === true, page: Object.hasOwn(PAGES, raw?.page ?? '') ? raw.page : 'original' };
  }

  // The page of a picture of w by h pixels, with the picture's top left corner on it. `page` may also be a width over height.
  function pageOf({ pad, page, at }, w, h) {
    const long = Math.max(w, h), room = Math.min(Math.round(pad / 100 * Math.min(w, h)), Math.floor((MAX_SIDE - long) / 2));
    let width = w + 2 * room, height = h + 2 * room;
    const shape = PAGES[page] ?? page;
    if (shape && width / height < shape) width = Math.max(width, Math.min(MAX_SIDE, Math.round(height * shape)));
    else if (shape) height = Math.max(height, Math.min(MAX_SIDE, Math.round(width / shape)));
    return { width, height, x: Math.round((width - w) / 2 * (1 + at[0])), y: Math.round((height - h) / 2 * (1 + at[1])) };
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
  // The outline of a shown picture of w by h pixels, as points of it, or null when it has no rounded corners. Those are for a whole picture, not for a cut-out.
  const STEPS = 24;
  function outlineOf({ backdrop, cutout }, w, h) {
    const { reach, power } = cornerOf(cutout ? 0 : laid(backdrop, w, h).corners, w, h);
    if (!reach) return null;
    const quarter = Array.from({ length: STEPS + 1 }, (_, i) => { const turn = i / STEPS * Math.PI / 2; return [Math.sin(turn), Math.cos(turn)].map((v) => reach * (1 - v ** (2 / power))); });
    const back = quarter.toReversed();
    return [...back, ...quarter.map(([x, y]) => [w - x, y]), ...back.map(([x, y]) => [w - x, h - y]), ...quarter.map(([x, y]) => [x, h - y])];
  }

  // The two shadows of a picture, in its pixels: a tight one where it nearly touches the page, and a wide soft one. Both grow with the lift, as they do with
  // height in real light, and fade in over its first tenth.
  function shadows({ lift, softness, distance, strength, direction }, w, h) {
    const side = Math.min(w, h), up = lift / 100, turn = direction * Math.PI / 180, much = Math.min(1, lift / 10) * strength / 50;
    const wide = 0.35 + softness / 50 * 0.65, far = distance / 50;
    return [[0.0056 + 0.014 * up, 0.003 + 0.01 * up, 0.14 + 0.2 * up], [(0.035 + 0.119 * up) * wide, (0.014 + 0.08 * up) * far, 0.18 + 0.44 * up]]
      .map(([sigma, away, alpha]) => ({ sigma: sigma * side, x: Math.sin(turn) * away * side, y: -Math.cos(turn) * away * side, alpha: Math.min(0.95, alpha * much) }));
  }

  // Whether parts of the result are clear: the picture has a page, corners or a removed background, and nothing is put behind it.
  function seeThrough({ backdrop, cutout }, w, h) {
    const { width, height } = pageOf(backdrop, w, h);
    return !backdrop.fill && (!!cutout || backdrop.corners > 0 || width > w || height > h);
  }

  window.editorBackdropModel = { RANGES, NONE, GRADIENTS, COLOURS, PAGES, STYLES, isNone, styled, styleOf, clean, pageOf, laid, cornerOf, outlineOf, shadows, seeThrough };
})();
