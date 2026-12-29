// SPDX-License-Identifier: AGPL-3.0-or-later
// The parts of the player that keep still, drawn once each: Chromium holds megabytes for every kind of shadow, gradient and mask that it draws itself.
window.pomeloSurfaces = (() => {
  const CARD = { width: 392, height: 132, radius: 34 }, MARGIN = 44, TILE = { x: 18, y: 18, size: 96, radius: 20 }, PLAY = { x: 232, y: 105, radius: 18 }, BESIDE = 40;
  const FAR = 2000, BLACK = [8, 6, 12];
  const { css, tint, pen } = window.pomeloWaves;
  const mix = (a, b, part) => a.map((v, k) => v * part + b[k] * (1 - part));
  const across = (to, degrees, { width: w, height: h }, stops) => {
    const turn = degrees * Math.PI / 180, x = Math.sin(turn), y = -Math.cos(turn), half = (Math.abs(w * x) + Math.abs(h * y)) / 2;
    const colour = to.createLinearGradient(w / 2 - x * half, h / 2 - y * half, w / 2 + x * half, h / 2 + y * half);
    for (const [at, one] of stops) colour.addColorStop(at, one);
    return colour;
  };
  const threeOf = (colours) => [0, 1, 2].map((k) => tint(colours, k / 3));

  function card(to, less = 0, down = 0) {
    to.beginPath();
    to.roundRect(less, less + down, CARD.width - 2 * less, CARD.height - 2 * less, CARD.radius - less);
  }

  // Only the shadow lands on the canvas: what casts it stands far to the left.
  function shadow(to, shape, { x = 0, y, blur, colour }) {
    to.save();
    Object.assign(to, { shadowColor: colour, shadowBlur: blur * devicePixelRatio, shadowOffsetX: (x + FAR) * devicePixelRatio, shadowOffsetY: y * devicePixelRatio, fillStyle: '#000' });
    to.translate(-FAR, 0);
    shape();
    to.fill();
    to.restore();
  }

  function around(canvas, draw) {
    const { to } = pen(canvas);
    to.translate(MARGIN, MARGIN);
    draw(to);
    to.globalCompositeOperation = 'destination-out';
    card(to);
    to.fill();
    to.globalCompositeOperation = 'source-over';
  }

  return {
    glow(canvas, colours) {
      const [a, b, c] = threeOf(colours.black);
      around(canvas, (to) => { for (const [x, y, blur, less, colour] of [[0, 14, 32, 8, b], [14, 8, 34, 4, c], [-14, 6, 34, 4, a]]) shadow(to, () => card(to, less), { x, y, blur, colour: css(colour) }); });
    },
    shade(canvas, colours, behind) {
      const under = mix(threeOf(colours.black)[2], [42, 43, 54], 0.34), lowest = [14, 15, 8][behind];
      around(canvas, (to) => {
        shadow(to, () => card(to, [8, 10, 14][behind]), { y: [14, 24, 36][behind], blur: [28, 26, 24][behind], colour: css(BLACK, 0.6) });
        shadow(to, () => card(to, behind ? 3 : 0), { y: 2 + behind, blur: 8, colour: css(BLACK, 0.3) });
        for (const [less, down, colour] of [[lowest, 33, mix(under, [0, 0, 0], 0.66)], [8, 18, under]].slice(2 - behind)) {
          to.fillStyle = css(colour);
          card(to, less, down);
          to.fill();
        }
      });
    },
    card(canvas, colours, { plain, side, kind }) {
      const { to } = pen(canvas), { width: w, height: h } = CARD, [a, , c] = threeOf(colours.black), beside = side === 'left' ? BESIDE : 0;
      const wash = (x, y, wide, high, colour) => {
        to.save();
        to.translate(x, y);
        to.scale(wide, high);
        const round = to.createRadialGradient(0, 0, 0, 0, 0, 1);
        round.addColorStop(0, css(...colour));
        round.addColorStop(1, css(colour[0], 0));
        to.fillStyle = round;
        to.fillRect(-w, -h, 2 * w, 2 * h);
        to.restore();
      };
      to.save();
      card(to);
      to.clip();
      to.fillStyle = css(mix(a, [12, 14, 27], 0.09), plain ? 1 : 0.8);
      to.fillRect(0, 0, w, h);
      to.fillStyle = across(to, 118, CARD, [[0.58, css([255, 255, 255], 0)], [0.59, css([255, 255, 255], 0.08)], [0.8, css([255, 255, 255], 0.02)], [0.9, css([255, 255, 255], 0)]]);
      to.fillRect(0, 0, w, h);
      wash(w, h * 1.06, 170, 80, [c, 0.5]);
      wash(w * 0.04, h * 1.04, 150, 90, [a, 0.62]);
      to.restore();
      to.lineWidth = 1.5;
      to.strokeStyle = across(to, 200, CARD, [[0, css([255, 255, 255], 0.34)], [0.34, css([255, 255, 255], 0.05)], [0.62, css(c, 0.55)], [1, css(mix(a, [255, 255, 255], 0.6))]]);
      card(to, 0.75);
      to.stroke();
      to.translate(beside, 0);
      const tile = (more) => () => { to.beginPath(); to.roundRect(TILE.x - more, TILE.y - more, TILE.size + 2 * more, TILE.size + 2 * more, TILE.radius + more); };
      shadow(to, tile(-6), { y: 8, blur: 18, colour: css([0, 0, 0], 0.6) });
      to.fillStyle = css(c, 0.45);
      tile(1)();
      to.fill();
      to.fillStyle = '#15151c';
      tile(0)();
      to.fill();
      if (kind !== 'song') return;
      const ring = () => { to.beginPath(); to.arc(PLAY.x, PLAY.y, PLAY.radius, 0, Math.PI * 2); };
      const round = to.createLinearGradient(PLAY.x - 13, PLAY.y - 13, PLAY.x + 13, PLAY.y + 13);
      [0, 1].forEach((at) => round.addColorStop(at, css(tint(colours.card, at / 2))));
      const lit = to.createRadialGradient(PLAY.x, PLAY.y, 14, PLAY.x, PLAY.y, 26);
      lit.addColorStop(0, css(a, 0.34));
      lit.addColorStop(1, css(a, 0));
      to.fillStyle = lit;
      to.beginPath();
      to.arc(PLAY.x, PLAY.y, 26, 0, Math.PI * 2);
      to.fill();
      to.fillStyle = '#17171f';
      ring();
      to.fill();
      to.lineWidth = 2;
      to.strokeStyle = round;
      ring();
      to.stroke();
    },
    record(canvas) {
      const { to, width } = pen(canvas), middle = width / 2, disk = (r) => { to.beginPath(); to.arc(middle, middle, r, 0, Math.PI * 2); };
      shadow(to, () => disk(54), { y: 8, blur: 20, colour: css(BLACK, 0.55) });
      to.fillStyle = '#1b1b21';
      disk(54);
      to.fill();
      to.strokeStyle = '#0d0d11';
      to.lineWidth = 1.6;
      for (let r = 0.8; r < 54; r += 2.6) { disk(r); to.stroke(); }
      const sheen = to.createConicGradient(-70 * Math.PI / 180, middle, middle);
      for (const [at, light] of [[0, 0], [0.08, 0.26], [0.17, 0], [0.48, 0], [0.58, 0.2], [0.68, 0]]) sheen.addColorStop(at, css([255, 255, 255], light));
      to.fillStyle = sheen;
      disk(54);
      to.fill();
    },
    label(canvas, colours, logo, whole) {
      const { to, width } = pen(canvas), middle = width / 2, [a, b, c] = threeOf(colours.black), disk = (r) => { to.beginPath(); to.arc(middle, middle, r, 0, Math.PI * 2); };
      const round = to.createConicGradient(-Math.PI / 2, middle, middle);
      [a, b, c, a].forEach((colour, k) => round.addColorStop(k / 3, css(colour)));
      for (const [r, fill] of [[32, '#0d0d11'], [30, round], [23.5, '#16161c']]) { to.fillStyle = fill; disk(r); to.fill(); }
      const { naturalWidth: w, naturalHeight: h } = logo, box = whole ? 46 : 34, part = whole ? Math.max(box / w, box / h) : Math.min(box / w, box / h);
      if (!w) return;
      to.save();
      if (whole) { disk(23); to.clip(); }
      to.imageSmoothingQuality = 'high';
      to.drawImage(logo, middle - w * part / 2, middle - h * part / 2, w * part, h * part);
      to.restore();
    },
  };
})();
