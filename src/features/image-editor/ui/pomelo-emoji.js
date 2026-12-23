// SPDX-License-Identifier: AGPL-3.0-or-later
// Pomelo's own emoji: a round pomelo with a leaf and many faces, and a few things that go with it. Each is a list of layers on a square of
// 100, drawn as lines and shapes, so it is sharp at any size on screen and in the saved file. A classic script that adds window.editorPomelo.
(() => {
  const DARK = '#4b0f21', WHITE = '#ffffff', PINK = '#e84d6f', DEEP = '#bf2f4f';
  const GREEN = ['#b7cf45', '#7f962a'], RED = ['#ff5a6e', '#d81f3f'], GOLD = ['#ffdc5c', '#f5a800'], WATER = ['#a5e0ff', '#3fa7f0'];

  const oval = (x, y, rx, ry = rx) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
  const heart = (x, y, s) => `M${x} ${y + 0.9 * s}C${x - 1.7 * s} ${y - 0.2 * s} ${x - 0.9 * s} ${y - 1.3 * s} ${x} ${y - 0.4 * s}C${x + 0.9 * s} ${y - 1.3 * s} ${x + 1.7 * s} ${y - 0.2 * s} ${x} ${y + 0.9 * s}z`;
  const star = (x, y, s) => `M${Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.48 * s : s, a = (i / 5 - 0.5) * Math.PI; return `${(x + r * Math.cos(a)).toFixed(2)} ${(y + r * Math.sin(a)).toFixed(2)}`; }).join('L')}z`;
  // fill: a colour, or two for one that runs from the top of the square to the bottom.
  const shape = (d, fill, alpha = 1) => ({ d, fill, alpha });
  const line = (d, width = 4.5, fill = DARK) => ({ d, fill, width, alpha: 1 });

  const LEAF = [line('M50 19C49.5 14 51 10 54 7', 4, '#6b7f22'), shape('M53 14C57 3 70 0 82 6C77 17 65 21 53 14z', GREEN), line('M57 13C64 12 70 10 76 7.5', 1.6, '#dfeaa0')];
  const BODY = [...LEAF, shape(oval(50, 56, 40, 39), ['#ff9db0', '#d62e58']), shape('M12.5 68C22 84 78 84 87.5 68C82 85 67 95 50 95C33 95 18 85 12.5 68z', DEEP, 0.35), shape(oval(33, 31, 11, 5.5), WHITE, 0.45)];
  const CHEEKS = [shape(oval(24, 66, 6.5, 4.5), '#ff2f5f', 0.45), shape(oval(76, 66, 6.5, 4.5), '#ff2f5f', 0.45)];

  const eye = (x, y = 53, s = 1) => [shape(oval(x, y, 5 * s, 7 * s), DARK), shape(oval(x + 1.6 * s, y - 2.6 * s, 1.8 * s), WHITE)];
  const EYES = [...eye(36), ...eye(64)];
  const LAUGHING = [line('M28 55Q35 44 42 55'), line('M58 55Q65 44 72 55')];
  const CLOSED = [line('M28 52Q35 59 42 52'), line('M58 52Q65 59 72 52')];
  const SMILE = [line('M38 68Q50 79 62 68')];
  const FROWN = [line('M39 77Q50 67 61 77')];
  const GRIN = [shape('M33 65H67Q66 85 50 85Q34 85 33 65z', DARK), shape('M41 80Q50 72 59 80Q55 85 50 85Q45 85 41 80z', '#ff6d85'), shape('M36 65H64V69H36z', WHITE)];
  // A red heart with a white edge, so it stands out on the pink.
  const lit = (d) => [line(d, 5, WHITE), shape(d, RED)];
  const drop = (x, y, s) => shape(`M${x} ${y - 1.5 * s}C${x + 1.6 * s} ${y + 0.4 * s} ${x + s} ${y + 1.5 * s} ${x} ${y + 1.5 * s}C${x - s} ${y + 1.5 * s} ${x - 1.6 * s} ${y + 0.4 * s} ${x} ${y - 1.5 * s}z`, WATER);
  const face = (...parts) => [...BODY, ...CHEEKS, ...parts.flat()];

  // One of the eight parts of a cut pomelo, drawn as tools/make-icons.js draws the logo: its sides run along the gap to the next one, and its
  // corners are rounded by a line of its own colour.
  function segment(i, near, far, gap, round, fill) {
    const middle = (i / 4 - 0.375) * Math.PI, [r1, r2] = [near + round, far - round];
    const at = (r, side) => { const a = middle + side * (Math.PI / 8 - Math.asin((gap / 2 + round) / r)); return `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`; };
    const d = `M${at(r1, -1)}L${at(r2, -1)}A${r2} ${r2} 0 0 1 ${at(r2, 1)}L${at(r1, 1)}A${r1} ${r1} 0 0 0 ${at(r1, -1)}z`;
    return [shape(d, fill), line(d, 2 * round, fill)];
  }
  const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7];
  const badge = (colours, mark) => [shape(oval(76, 77, 21), WHITE), shape(oval(76, 77, 18), colours), line(mark, 5.5, WHITE)];

  const ART = {
    logo: ['Pomelo', EIGHT.flatMap((i) => segment(i, 18, 48, 4.1, 2.5, i === 1 ? '#93a92f' : '#e8506f'))],
    happy: ['Happy', face(EYES, SMILE)],
    grin: ['Big smile', face(EYES, GRIN)],
    joy: ['Tears of joy', face(LAUGHING, GRIN, drop(20, 62, 5.5), drop(80, 62, 5.5))],
    love: ['In love', face(lit(heart(35, 52, 11)), lit(heart(65, 52, 11)), GRIN)],
    star: ['Starstruck', face(shape(star(35, 52, 11), GOLD), shape(star(65, 52, 11), GOLD), GRIN)],
    wink: ['Wink', face(eye(36), line('M57 54Q65 46 73 54'), SMILE)],
    cool: ['Cool', face(shape('M20 45H80V50Q79 64 66 64Q55 64 53 52H47Q45 64 34 64Q21 64 20 50z', DARK), line('M28 50L34 57M60 50L66 57', 2.6, '#a4566c'), line('M39 74Q52 82 63 71'))],
    kiss: ['Kiss', face(CLOSED, line('M48 66Q55 68 49 72Q55 75 48 79', 4), lit(heart(77, 80, 9)))],
    cheeky: ['Cheeky', face(eye(36), line('M57 54Q65 46 73 54'), shape('M43 71H59V80Q59 88 51 88Q43 88 43 80z', '#ff6d85'), line('M36 69Q50 75 64 69'))],
    party: ['Party', face(LAUGHING, GRIN, shape('M27 26L41 1L58 18z', '#5b8def'), line('M33 16L49 10M29 23L55 15', 3.4, '#ffd84d'), shape(oval(41, 3, 4.5), '#ffc42e'), shape(oval(10, 26, 3), '#5b8def'), shape(oval(89, 32, 3.2), '#ffc42e'), shape(oval(17, 12, 2.6), PINK), line('M91 14l-5 6M5 42l6 4', 3.4, '#8bab2e'))],
    shy: ['Shy', face(CLOSED, shape(oval(26, 66, 9, 6), '#ff1f52', 0.5), shape(oval(74, 66, 9, 6), '#ff1f52', 0.5), line('M43 70Q50 76 57 70'))],
    hmm: ['Thinking', face(eye(38, 51), eye(66, 51), line('M28 39Q36 34 44 39M59 35Q67 32 74 38', 3.6), line('M42 73Q51 68 60 72'))],
    wow: ['Wow', face(eye(35, 50, 1.15), eye(65, 50, 1.15), shape(oval(50, 76, 7.5, 10), DARK), shape(oval(50, 81, 5, 4), '#ff6d85'))],
    dizzy: ['Dizzy', face(line('M29 47l12 12M41 47l-12 12M59 47l12 12M71 47l-12 12'), line('M34 74q4 -6 8 0t8 0t8 0t8 0', 4))],
    sleepy: ['Asleep', face(CLOSED, shape(oval(50, 74, 5, 6), DARK), line('M72 27H82L72 39H82M86 12H93L86 21H93', 3.6, '#5b8def'))],
    sad: ['Sad', face(EYES, line('M27 42L39 38M73 42L61 38', 3.6), FROWN)],
    cry: ['Crying', face(CLOSED, shape('M29 58H41V86Q35 91 29 86z', WATER, 0.9), shape('M59 58H71V86Q65 91 59 86z', WATER, 0.9), shape(oval(50, 76, 7, 8), DARK))],
    angry: ['Angry', face(EYES, line('M26 38L42 45M74 38L58 45', 5), FROWN)],
    yes: ['Yes', [...face(EYES, SMILE), ...badge(['#4cc26a', '#1a8a42'], 'M67 78l6.5 6.5L86 70')]],
    no: ['No', [...face(EYES, FROWN), ...badge(RED, 'M69 70l14 14M83 70l-14 14')]],
    half: ['Half a pomelo', [shape(oval(50, 50, 48), GREEN), shape(oval(50, 50, 42), '#fff3ea'), ...EIGHT.flatMap((i) => segment(i, 3, 38, 3, 2.5, ['#ff7f97', '#dd3a60']))]],
    heart: ['Pomelo heart', [shape(heart(50, 50, 43), ['#ff8fa5', '#cf2b54']), shape(oval(27, 30, 9, 5.5), WHITE, 0.45), shape('M50 24C52 10 65 5 77 9C74 21 62 28 50 24z', GREEN)]],
    juice: ['Juice', [line('M56 34L66 5H78', 5, '#8bab2e'), shape('M22 27H78L71 91Q70 97 64 97H36Q30 97 29 91z', '#e6eef5', 0.92), shape('M25 40Q38 34 50 40T75 40L70 88Q69.5 92 65 92H35Q30.5 92 30 88z', ['#ff9db0', '#dd3a60']), shape(oval(39, 58, 4), WHITE, 0.55), shape(oval(56, 71, 5), WHITE, 0.45), shape(oval(45, 80, 2.6), WHITE, 0.5), shape(oval(23, 25, 17), GREEN), shape(oval(23, 25, 13.5), '#fff3ea'), shape(oval(23, 25, 11), PINK), line('M23 14V36M12 25H34', 2, '#fff3ea')]],
  };

  const paths = new Map();
  // Draws one about the middle of the canvas's own coordinates, `size` wide.
  function draw(ctx, id, size) {
    const layers = ART[id][1];
    if (!paths.has(id)) paths.set(id, layers.map(({ d }) => new Path2D(d)));
    ctx.save();
    ctx.scale(size / 100, size / 100);
    ctx.translate(-50, -50);
    ctx.lineCap = ctx.lineJoin = 'round';
    layers.forEach(({ fill, width, alpha }, i) => {
      let paint = fill;
      if (Array.isArray(fill)) {
        paint = ctx.createLinearGradient(0, 0, 0, 100);
        fill.forEach((colour, at) => paint.addColorStop(at, colour));
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ctx.strokeStyle = paint;
      ctx.lineWidth = width ?? 0;
      if (width) ctx.stroke(paths.get(id)[i]);
      else ctx.fill(paths.get(id)[i]);
    });
    ctx.restore();
  }

  window.editorPomelo = { list: Object.entries(ART).map(([id, [name]]) => [id, name]), draw };
})();
