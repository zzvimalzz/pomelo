// SPDX-License-Identifier: AGPL-3.0-or-later
// The spectrum of a picture: how much of each repeating pattern is in it, from none in the middle to one that repeats every two pixels at the
// edge. For planes.js, a worker, which finds it as self.forensicsSpectrum.
(() => {
  const SIZE = 1024, HALF = SIZE / 2;
  const COS = Float64Array.from({ length: HALF }, (_, i) => Math.cos(2 * Math.PI * i / SIZE)), SIN = Float64Array.from({ length: HALF }, (_, i) => -Math.sin(2 * Math.PI * i / SIZE));
  const SWAPS = Uint16Array.from({ length: SIZE }, (_, i) => { let back = 0; for (let bit = 1; bit < SIZE; bit <<= 1) back = back << 1 | (i & bit ? 1 : 0); return back; });
  // The strengths, as natural logarithms, go from black, a little under the middle one of all, to white, which so many of a thousand reach. In a
  // picture without much in it all are close to nothing, which stays dark.
  const UNDER = 1, WHITE = 1, LEAST = 4;

  // The fast Fourier transform of one line, in place.
  function transform(re, im) {
    for (let i = 0; i < SIZE; i++) {
      const j = SWAPS[i];
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let half = 1; half < SIZE; half *= 2) {
      const step = HALF / half;
      for (let from = 0; from < SIZE; from += 2 * half) for (let k = 0; k < half; k++) {
        const a = from + k, b = a + half, cos = COS[k * step], sin = SIN[k * step], x = re[b] * cos - im[b] * sin, y = re[b] * sin + im[b] * cos;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }

  // Fades out towards both ends: an edge that stops dead would be a bright cross over everything.
  const fade = (length) => Float64Array.from({ length }, (_, i) => Math.sin(Math.PI * (i + .5) / length) ** 2);

  // An image of SIZE x SIZE. It reads the middle of a larger picture as it is, because making it smaller would take the finest patterns out
  // of it. light(i): the brightness of the pixel at i.
  function draw(width, height, light) {
    const w = Math.min(SIZE, width), h = Math.min(SIZE, height), first = (height - h >> 1) * width + (width - w >> 1), across = fade(w), down = fade(h);
    const re = new Float32Array(SIZE * SIZE), im = new Float32Array(SIZE * SIZE), line = [new Float64Array(SIZE), new Float64Array(SIZE)];
    let mean = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mean += light(first + y * width + x) / (w * h);
    for (let y = 0; y < h; y++) {
      line[0].fill(0);
      line[1].fill(0);
      for (let x = 0; x < w; x++) line[0][x] = (light(first + y * width + x) - mean) * across[x] * down[y];
      transform(...line);
      re.set(line[0], y * SIZE);
      im.set(line[1], y * SIZE);
    }
    const strength = new Float32Array(SIZE * SIZE), shown = new Uint32Array(SIZE * SIZE);
    for (let x = 0; x < SIZE; x++) {
      for (let y = 0; y < SIZE; y++) { line[0][y] = re[y * SIZE + x]; line[1][y] = im[y * SIZE + x]; }
      transform(...line);
      for (let y = 0; y < SIZE; y++) strength[(y + HALF) % SIZE * SIZE + (x + HALF) % SIZE] = Math.log(1 + Math.hypot(line[0][y], line[1][y]));
    }
    const sorted = strength.toSorted(), black = sorted[sorted.length >> 1] - UNDER, span = Math.max(LEAST, sorted[Math.floor(sorted.length * (1 - WHITE / 1000))] - black);
    strength.forEach((value, i) => { shown[i] = 0xff000000 | Math.max(0, Math.min(255, Math.round((value - black) * 255 / span))) * 0x10101; });
    return new ImageData(new Uint8ClampedArray(shown.buffer), SIZE, SIZE);
  }

  self.forensicsSpectrum = { draw };
})();
