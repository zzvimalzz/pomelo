// SPDX-License-Identifier: AGPL-3.0-or-later
// The patterns of the page of a collage, in its colour and a tone of it. A classic script that adds window.editorCollagePatterns.
(() => {
  const TURN = Math.PI * 2;
  const BRIGHT = ['#e84d6f', '#ffc857', '#6fcf97', '#6aa9ff'];
  const ACROSS = 26;

  function toned(hex) {
    const parts = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), light = parts[0] * 0.2126 + parts[1] * 0.7152 + parts[2] * 0.0722 > 128, other = light ? [90, 42, 52] : [255, 255, 255];
    return `rgb(${parts.map((v, i) => Math.round(v * 0.87 + other[i] * 0.13)).join()})`;
  }
  // Calls at(x, y) for the middle of each thing in rows of a height of `down`, every other of which begins `off` further on.
  function rows([w, h], across, down, off, at) {
    for (let row = 0; row * down < h + down; row++) for (let x = row % 2 ? off : 0; x < w + across; x += across) at(x, row * down);
  }

  // Each draws on a page of this size with u, the unit of it, as its measure.
  const PATTERNS = {
    plain() {},
    dots(ctx, size, u) { rows(size, u * 1.1, u * 0.55, u * 0.55, (x, y) => { ctx.beginPath(); ctx.arc(x, y, u * 0.13, 0, TURN); ctx.fill(); }); },
    stripes(ctx, [w, h], u) {
      ctx.rotate(-TURN / 8);
      for (let x = -h; x < w; x += u) ctx.fillRect(x, 0, u / 2, w + h);
    },
    checks(ctx, [w, h], u) {
      ctx.globalAlpha = 0.55;
      for (let x = 0; x < w; x += u) ctx.fillRect(x, 0, u / 2, h);
      for (let y = 0; y < h; y += u) ctx.fillRect(0, y, w, u / 2);
    },
    confetti(ctx, [w, h], u) {
      let now = 77;
      const dice = () => { now = now * 16807 % 2147483647; return now / 2147483647; }, colours = [ctx.fillStyle, ...BRIGHT], long = Math.max(w, h);
      ctx.globalAlpha = 0.75;
      for (let i = 0; i < ACROSS * ACROSS * 1.6; i++) {
        const [x, y, turn, colour, round] = Array.from({ length: 5 }, dice);
        ctx.save();
        ctx.translate(x * long, y * long);
        ctx.rotate(turn * TURN);
        ctx.fillStyle = colours[Math.floor(colour * colours.length)];
        ctx.beginPath();
        if (round > 0.5) ctx.arc(0, 0, u * 0.09, 0, TURN);
        else ctx.rect(-u * 0.16, -u * 0.06, u * 0.32, u * 0.12);
        ctx.fill();
        ctx.restore();
      }
    },
    waves(ctx, [w, h], u) {
      ctx.lineWidth = u * 0.16;
      for (let y = 0; y < h + u; y += u * 0.7) {
        ctx.beginPath();
        for (let x = -u; x < w + u; x += u / 12) ctx.lineTo(x, y + Math.sin(x / u * 4.2) * u * 0.17);
        ctx.stroke();
      }
    },
    pomelo(ctx, size, u) {
      ctx.lineWidth = u * 0.07;
      rows(size, u * 2, u * 1.5, u, (x, y) => {
        ctx.beginPath();
        ctx.arc(x, y, u * 0.62, 0, TURN);
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = i / 8 * TURN;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * u * 0.1, y + Math.sin(a) * u * 0.1);
          ctx.arc(x, y, u * 0.5, a - 0.3, a + 0.3);
          ctx.closePath();
          ctx.fill();
        }
      });
    },
  };
  const NAMES = [...Object.keys(PATTERNS), 'own'];

  // Draws a page in its colour, with its pattern or the user's picture over all of it.
  function draw(ctx, [w, h], { pattern, colour }, own, u = Math.max(w, h) / ACROSS) {
    ctx.save();
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, w, h);
    if (own) {
      const k = Math.max(w / own.width, h / own.height), [wide, high] = [own.width * k, own.height * k];
      ctx.drawImage(own, (w - wide) / 2, (h - high) / 2, wide, high);
    } else {
      ctx.fillStyle = ctx.strokeStyle = toned(colour);
      PATTERNS[pattern]?.(ctx, [w, h], u);
    }
    ctx.restore();
  }

  window.editorCollagePatterns = { NAMES, draw };
})();
