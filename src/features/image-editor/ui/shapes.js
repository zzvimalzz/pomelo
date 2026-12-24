// SPDX-License-Identifier: AGPL-3.0-or-later
// The shapes of the Markup tool: their names and groups, and the path of each in a box of any size. A classic script that adds
// window.editorShapes.
(() => {
  // The corners of a star with n points, spread over the whole square. inner: how far in it goes between them, as a share.
  function star(n, inner) {
    const points = Array.from({ length: 2 * n }, (_, i) => { const r = i % 2 ? inner : 1, a = (i / n - 0.5) * Math.PI; return [r * Math.cos(a), r * Math.sin(a)]; });
    const [xs, ys] = [0, 1].map((axis) => points.map((p) => p[axis])), across = (all, v) => (v - Math.min(...all)) / (Math.max(...all) - Math.min(...all));
    return points.map(([x, y]) => [across(xs, x), across(ys, y)]);
  }
  const RIGHT = [[0, 0.27], [0.56, 0.27], [0.56, 0], [1, 0.5], [0.56, 1], [0.56, 0.73], [0, 0.73]];
  const puff = (k) => `M20 ${100 * k}A20 ${24 * k} 0 0 1 14 ${53 * k}A14 ${14 * k} 0 0 1 26.5 ${40.4 * k}A28 ${34 * k} 0 1 1 81 ${25 * k}A22 ${38 * k} 0 0 1 78 ${100 * k}z`;

  // Each shape: its name, how much wider than high it starts, and either its corners in a square of 1 or a path in a square of 100.
  const BOXES = {
    rect: ['Rectangle', 1.4, [[0, 0], [1, 0], [1, 1], [0, 1]]],
    ellipse: ['Ellipse', 1.4, 'M0 50A50 50 0 0 1 100 50A50 50 0 0 1 0 50z'],
    triangle: ['Triangle', 1.15, [[0.5, 0], [1, 1], [0, 1]]],
    right: ['Right triangle', 1.15, [[0, 0], [1, 1], [0, 1]]],
    diamond: ['Diamond', 1, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]],
    slanted: ['Parallelogram', 1.4, [[0.25, 0], [1, 0], [0.75, 1], [0, 1]]],
    trapezoid: ['Trapezoid', 1.4, [[0.22, 0], [0.78, 0], [1, 1], [0, 1]]],
    pentagon: ['Pentagon', 1.05, [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]]],
    hexagon: ['Hexagon', 1.15, [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]],
    octagon: ['Octagon', 1, [[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]]],
    plus: ['Plus', 1, [[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]]],
    drop: ['Drop', 0.75, 'M50 0C60 28 100 42 100 67C100 86 78 100 50 100C22 100 0 86 0 67C0 42 40 28 50 0z'],
    toright: ['Block arrow right', 1.4, RIGHT],
    toleft: ['Block arrow left', 1.4, RIGHT.map(([x, y]) => [1 - x, y])],
    toup: ['Block arrow up', 0.72, RIGHT.map(([x, y]) => [y, 1 - x])],
    todown: ['Block arrow down', 0.72, RIGHT.map(([x, y]) => [y, x])],
    both: ['Block arrow both ways', 1.6, [[0, 0.5], [0.3, 0], [0.3, 0.27], [0.7, 0.27], [0.7, 0], [1, 0.5], [0.7, 1], [0.7, 0.73], [0.3, 0.73], [0.3, 1]]],
    chevron: ['Chevron', 1.1, [[0, 0], [0.65, 0], [1, 0.5], [0.65, 1], [0, 1], [0.35, 0.5]]],
    star4: ['Star with 4 points', 1, star(4, 0.4)],
    star5: ['Star', 1, star(5, 0.45)],
    star6: ['Star with 6 points', 1, star(6, 0.6)],
    burst: ['Burst', 1, star(12, 0.76)],
    heart: ['Heart', 1.1, 'M50 100C20 75 0 55 0 29C0 12 13 0 28 0C38 0 46 6 50 15C54 6 62 0 72 0C87 0 100 12 100 29C100 55 80 75 50 100z'],
    cloud: ['Cloud', 1.4, puff(1)],
    lightning: ['Lightning', 0.75, [[0.6, 0], [0, 0.58], [0.42, 0.58], [0.3, 1], [1, 0.38], [0.58, 0.38], [0.85, 0]]],
    moon: ['Moon', 0.75, 'M100 5C64 11 46 30 46 50C46 70 64 89 100 95C89 99 78 100 68 100C28 100 0 78 0 50C0 22 28 0 68 0C78 0 89 1 100 5z'],
    tick: ['Tick', 1.2, [[0, 0.55], [0.15, 0.37], [0.37, 0.6], [0.85, 0], [1, 0.17], [0.38, 1]]],
    cross: ['Cross', 1, [[0.19, 0], [0.5, 0.31], [0.81, 0], [1, 0.19], [0.69, 0.5], [1, 0.81], [0.81, 1], [0.5, 0.69], [0.19, 1], [0, 0.81], [0.31, 0.5], [0, 0.19]]],
    speech: ['Speech bubble', 1.4, [[0, 0], [1, 0], [1, 0.76], [0.46, 0.76], [0.2, 1], [0.24, 0.76], [0, 0.76]]],
    round: ['Round speech bubble', 1.3, 'M24 70.5L16 100L44 75.7A50 38 0 1 0 24 70.5z'],
    thought: ['Thought bubble', 1.3, `${puff(0.78)}M20 87A7 5.5 0 0 1 34 87A7 5.5 0 0 1 20 87zM8 96A5 4 0 0 1 18 96A5 4 0 0 1 8 96z`],
  };
  // Each line: its name, what a mark made with it has, and its picture.
  const LINES = {
    line: ['Line', { kind: 'line', bend: 0 }, 'M5 19 19 5'],
    arrow: ['Arrow', { kind: 'arrow', bend: 0 }, 'M5 19 19 5M11 5h8v8'],
    double: ['Arrow both ways', { kind: 'double', bend: 0 }, 'M5 19 19 5M12 5h7v7M5 12v7h7'],
    curve: ['Curved line', { kind: 'line', bend: -0.25 }, 'M4 18C6 6 18 6 20 18'],
    curvearrow: ['Curved arrow', { kind: 'arrow', bend: -0.25 }, 'M4 18C5 6 17 5 20 17M14 14.5l6 3 2.5-6'],
    curvedouble: ['Curved arrow both ways', { kind: 'double', bend: -0.25 }, 'M4 17C7 5 17 5 20 17M14.5 14l5.5 3.5 2-6M9.5 14 4 17.5 2 11.5'],
  };
  const GROUPS = [
    ['Lines', Object.keys(LINES)],
    ['Basic', ['rect', 'ellipse', 'triangle', 'right', 'diamond', 'slanted', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'plus', 'drop']],
    ['Arrows', ['toright', 'toleft', 'toup', 'todown', 'both', 'chevron']],
    ['Stars and symbols', ['star4', 'star5', 'star6', 'burst', 'heart', 'cloud', 'lightning', 'moon', 'tick', 'cross']],
    ['Speech bubbles', ['speech', 'round', 'thought']],
  ];

  const isBox = (kind) => kind in BOXES;
  const hasCorners = (kind) => Array.isArray(BOXES[kind]?.[2]);
  // How much of a side a corner of 90 degrees leaves to the handles of the curve that rounds it, so it is a part of a circle.
  const ROUND = 0.4477;

  // How far each choice of corners goes along the edges beside one: at most this share of the shorter side of the shape, and this share of half
  // the shorter of the two edges. More than that turns a triangle or a hexagon into a circle, so only a rectangle is rounded all the way.
  const CORNERS = { sharp: [0, 0], soft: [0.1, 0.5], round: [0.22, 0.75] }, PILL = [0.5, 1];

  // The path of a shape with its middle at 0. corner: one of CORNERS.
  function outline(kind, w, h, corner) {
    const path = new Path2D(), [, , form] = BOXES[kind];
    if (!Array.isArray(form)) {
      path.addPath(new Path2D(form), new DOMMatrix([w / 100, 0, 0, h / 100, -w / 2, -h / 2]));
      return path;
    }
    const points = form.map(([x, y]) => [(x - 0.5) * w, (y - 0.5) * h]), n = points.length;
    const [ofSide, ofEdge] = kind === 'rect' && corner === 'round' ? PILL : CORNERS[corner], most = ofSide * Math.min(w, h);
    points.forEach(([x, y], i) => {
      const beside = [points[(i + n - 1) % n], points[(i + 1) % n]], edges = beside.map(([ox, oy]) => Math.hypot(ox - x, oy - y));
      const cut = Math.min(most, ofEdge / 2 * Math.min(...edges));
      const [before, after] = beside.map(([ox, oy], side) => { const share = cut && cut / edges[side]; return (k) => [x + (ox - x) * share * k, y + (oy - y) * share * k]; });
      path[i ? 'lineTo' : 'moveTo'](...before(1));
      if (cut) path.bezierCurveTo(...before(ROUND), ...after(ROUND), ...after(1));
    });
    path.closePath();
    return path;
  }

  // The picture of a shape for its button.
  function icon(id) {
    const attributes = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
    if (LINES[id]) return `<svg class="i" viewBox="0 0 24 24" ${attributes} aria-hidden="true"><path d="${LINES[id][2]}"/></svg>`;
    const [, ratio, form] = BOXES[id], w = 19 * Math.min(1, ratio), h = 19 / Math.max(1, ratio);
    const d = Array.isArray(form) ? `M${form.map(([x, y]) => `${(100 * x).toFixed(1)} ${(100 * y).toFixed(1)}`).join('L')}z` : form;
    return `<svg class="i" viewBox="0 0 24 24" ${attributes} aria-hidden="true"><path vector-effect="non-scaling-stroke" transform="translate(${12 - w / 2} ${12 - h / 2}) scale(${w / 100} ${h / 100})" d="${d}"/></svg>`;
  }

  window.editorShapes = {
    GROUPS, isBox, hasCorners, outline, icon,
    nameOf: (id) => (LINES[id] ?? BOXES[id])[0],
    // What a mark made with this shape has.
    lookOf: (id) => LINES[id]?.[1] ?? { kind: id },
    ratioOf: (kind) => BOXES[kind][1],
  };
})();
