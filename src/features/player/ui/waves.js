// SPDX-License-Identifier: AGPL-3.0-or-later
// The sound as it is drawn: a liquid ring around the cover, and woven strands along the line of the song that run back from where it is now.
window.pomeloWaves = (() => {
  const TURN = Math.PI * 2, STEPS = 90, FULL = 0.86;
  const { sin, cos, abs, min } = Math;
  const sound = window.pomeloSound;

  const css = ([r, g, b], alpha = 1) => `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;

  function tint(colours, at) {
    const place = ((at % 1) + 1) % 1 * colours.length, k = Math.floor(place), part = place - k, a = colours[k], b = colours[(k + 1) % colours.length];
    return a.map((v, i) => v + (b[i] - v) * part);
  }

  function pen(canvas) {
    const width = canvas.clientWidth, height = canvas.clientHeight, scale = devicePixelRatio;
    if (canvas.width !== Math.round(width * scale)) Object.assign(canvas, { width: Math.round(width * scale), height: Math.round(height * scale) });
    const to = canvas.getContext('2d');
    to.setTransform(scale, 0, 0, scale, 0, 0);
    to.clearRect(0, 0, width, height);
    return { to, width, height };
  }

  function ring(canvas, colours, inner) {
    const { to, width } = pen(canvas), middle = width / 2, room = middle - inner - 1, { time } = sound;
    for (const [k, lobes, speed, reach] of [[0, 3, 2, 1], [1, 4, -1.6, 0.92], [2, 5, 1.2, 0.84]]) {
      to.beginPath();
      for (let step = 0; step < STEPS; step++) {
        const turn = step / STEPS * TURN, away = abs(((step / STEPS + 0.25 + k / 3) % 1) * 2 - 1);
        const swell = 0.1 + sound.ago((1 - away) * 420) * (0.62 + 0.5 * sin(lobes * turn + time * speed + k * 2));
        const r = inner + room * reach * (1 - Math.exp(-1.7 * swell)) / FULL;
        to.lineTo(middle + r * cos(turn), middle + r * sin(turn));
      }
      to.closePath();
      to.arc(middle, middle, inner, 0, TURN);
      to.fillStyle = css(tint(colours, k / 3 + time * 0.03), 0.56);
      to.fill('evenodd');
    }
  }

  function heightAt(x, k, width, room, at) {
    const { time } = sound, ends = min(1, x / 16, (width - x) / 16), swell = min(1, 0.14 * sound.energy + sound.ago(abs(x - at) * 4) * 1.15) * (x > at ? 0.6 : 1);
    return room * ends * swell * sin(x * (0.1 + k * 0.028) - time * (5 + k * 1.7) + k * 2.1) * (0.72 + 0.28 * sin(x * 0.037 + time * 1.3 + k));
  }

  function line(canvas, colours, ink, part, plain) {
    const { to, width, height } = pen(canvas), middle = height / 2, room = plain ? 0 : middle - 3, at = part * width;
    const strands = [0, 1, 2].map((k) => Array.from({ length: Math.ceil(width / 3) }, (_, i) => [1.5 + i * 3, middle + heightAt(1.5 + i * 3, k, width, room, at)]));
    const washed = (played, left) => {
      const colour = to.createLinearGradient(0, 0, width, 0);
      for (let k = 0; k <= 6; k++) colour.addColorStop(part * k / 6, css(tint(colours, part * k / 6 * 0.9 - sound.time * 0.06), played));
      colour.addColorStop(part, css(ink, left));
      return colour;
    };
    const along = (points) => { for (const [x, y] of points) to.lineTo(x, y); };
    to.lineCap = to.lineJoin = 'round';
    if (!plain) {
      to.fillStyle = washed(0.28, 0.08);
      to.beginPath();
      along(strands[0]);
      along(strands[1].reverse());
      to.fill();
    }
    for (const [k, wide, played, left] of plain ? [[0, 4, 1, 0.34]] : [[0, 2.5, 1, 0.4], [1, 1.75, 0.75, 0.24], [2, 1.5, 0.5, 0]]) {
      to.strokeStyle = washed(played, left);
      to.lineWidth = wide;
      to.beginPath();
      along(strands[k]);
      to.stroke();
    }
  }

  return { ring, line, tint, css };
})();
