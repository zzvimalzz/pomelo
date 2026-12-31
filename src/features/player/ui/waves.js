// SPDX-License-Identifier: AGPL-3.0-or-later
// The sound as it is drawn: a liquid ring around the cover, and woven strands along the line of the song that run back from where it is now.
window.pomeloWaves = (() => {
  const TURN = Math.PI * 2, STEPS = 60, FULL = 0.86, ROOM = 10;
  const REACH = 74, FLAT = 27, TILT = -0.5, TRAIL = 36, HUES = 48, SPARKS = [[-0.75, 74, 4], [0.95, 72, 5], [2.2, 72, 3.5]];
  const STRANDS = [[0, 2.5, 1], [1, 1.75, 0.72], [2, 1.5, 0.42]], PLAIN = [[0, 4, 1]];
  const { sin, cos, abs, min } = Math;
  const sound = window.pomeloSound;

  const css = ([r, g, b], alpha = 1) => `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;

  function tint(colours, at) {
    const place = ((at % 1) + 1) % 1 * colours.length, k = Math.floor(place), part = place - k, a = colours[k], b = colours[(k + 1) % colours.length];
    return a.map((v, i) => v + (b[i] - v) * part);
  }

  const dyed = new WeakMap();
  function hue(colours, at) {
    if (!dyed.has(colours)) dyed.set(colours, Array.from({ length: HUES }, (_, k) => css(tint(colours, k / HUES))));
    return dyed.get(colours)[Math.floor((((at % 1) + 1) % 1) * HUES)];
  }

  function pen(canvas) {
    const width = canvas.clientWidth, height = canvas.clientHeight, scale = devicePixelRatio;
    if (canvas.width !== Math.round(width * scale)) Object.assign(canvas, { width: Math.round(width * scale), height: Math.round(height * scale) });
    const to = canvas.getContext('2d', { willReadFrequently: true });
    to.setTransform(scale, 0, 0, scale, 0, 0);
    to.clearRect(0, 0, width, height);
    return { to, width, height };
  }

  function drops(to, middle, colours, inner, room) {
    const { time } = sound;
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
      to.fillStyle = hue(colours, k / 3 + time * 0.03);
      to.globalAlpha = 0.56;
      to.fill('evenodd');
    }
    to.globalAlpha = 1;
  }

  function ring(canvas, colours, inner) {
    const { to, width } = pen(canvas);
    drops(to, width / 2, colours, inner, width / 2 - inner - 1);
  }

  function star(to, x, y, size, colour) {
    to.fillStyle = colour;
    to.beginPath();
    for (let k = 0; k < 4; k++) {
      const turn = k * TURN / 4, next = turn + TURN / 4;
      to.lineTo(x + size * cos(turn), y + size * sin(turn));
      to.quadraticCurveTo(x, y, x + size * cos(next), y + size * sin(next));
    }
    to.fill();
  }

  // The path goes behind the record on its upper side and in front of it on the lower one.
  function orbit(canvas, { black, card }, inner) {
    const { to, width } = pen(canvas), middle = width / 2, { time, level } = sound;
    drops(to, middle, black, inner, ROOM);
    const now = time * 0.9, tilted = cos(TILT), leaning = sin(TILT);
    const xOf = (turn) => middle + REACH * cos(turn) * tilted - FLAT * sin(turn) * leaning, yOf = (turn) => middle + REACH * cos(turn) * leaning + FLAT * sin(turn) * tilted;
    const seen = (turn) => sin(turn) > 0 || Math.hypot(xOf(turn) - middle, yOf(turn) - middle) > inner + 2;
    to.lineCap = 'round';
    to.lineWidth = 1.5;
    for (let step = 0; step < TRAIL; step++) {
      const from = step / TRAIL * TURN, half = from + TURN / TRAIL / 2, until = from + TURN / TRAIL, behind = ((now - from) % TURN + TURN) % TURN / TURN;
      if (!seen(from) || !seen(until)) continue;
      to.strokeStyle = hue(card, step / TRAIL);
      to.globalAlpha = 0.18 + 0.72 * (1 - behind) ** 2;
      to.beginPath();
      to.moveTo(xOf(from), yOf(from));
      to.lineTo(xOf(half), yOf(half));
      to.lineTo(xOf(until), yOf(until));
      to.stroke();
    }
    to.globalAlpha = 1;
    if (seen(now)) star(to, xOf(now), yOf(now), 6 + 4 * level, '#fff');
    for (let k = 0; k < SPARKS.length; k++) {
      const [turn, far, size] = SPARKS[k];
      star(to, middle + far * cos(turn), middle + far * sin(turn), size * (0.55 + 0.9 * sound.ago(k * 120)), hue(card, k / 3));
    }
  }

  function heightAt(x, k, width, room, at, ripple) {
    const { time } = sound, ends = min(1, x / 16, (width - x) / 16), far = abs(x - at), swell = min(1, (0.14 * sound.energy + sound.ago(far * 4) * 1.15) * (x > at ? 0.6 : 1) + ripple * Math.exp(-far / 34));
    return room * ends * swell * sin(x * (0.1 + k * 0.028) - time * (5 + k * 1.7) + k * 2.1) * (0.72 + 0.28 * sin(x * 0.037 + time * 1.3 + k));
  }

  function line(canvas, colours, { part, ahead, plain, lift, held, ripple }) {
    const { to, width, height } = pen(canvas), middle = height / 2, room = plain ? 0 : (middle - 3) * (0.86 + 0.14 * lift), at = part * width;
    const colour = to.createLinearGradient(0, 0, width, 0), white = (alpha) => css([255, 255, 255], alpha);
    for (let k = 0; k <= 6; k++) colour.addColorStop(part * k / 6, hue(colours, part * k / 6 * 0.9 - sound.time * 0.06));
    colour.addColorStop(part, white(0.36 + (ahead > part ? 0.35 * lift : 0)));
    if (ahead > part) for (const more of [0.35 * lift, 0]) colour.addColorStop(ahead, white(0.36 + more));
    const along = (k, back) => { for (let i = 0, last = Math.ceil(width / 3) - 1; i <= last; i++) { const x = 1.5 + (back ? last - i : i) * 3; to.lineTo(x, middle + heightAt(x, k, width, room, at, ripple)); } };
    to.lineCap = to.lineJoin = 'round';
    to.strokeStyle = to.fillStyle = colour;
    if (!plain) {
      to.globalAlpha = 0.28;
      to.beginPath();
      along(0);
      along(1, true);
      to.fill();
    }
    for (const [k, wide, strong] of plain ? PLAIN : STRANDS) {
      to.globalAlpha = strong;
      to.lineWidth = wide * (1 + 0.2 * lift + 0.2 * held);
      to.beginPath();
      along(k);
      to.stroke();
    }
    to.globalAlpha = 1;
  }

  function slices(colours, plays) {
    const { time, energy } = sound, five = [0, 1, 2, 3, 4], moves = plays ? 1 : energy;
    return [five.map((k) => 0.62 + (0.16 - 0.62) * moves + sound.ago(abs(k - 2) * 70) * (0.8 + 0.24 * sin(time * (6 + k * 1.7) + k * 2))), five.map((k) => css(tint(colours, k / 5 + time * 0.04)))];
  }

  return { ring, orbit, line, slices, tint, css, pen };
})();
