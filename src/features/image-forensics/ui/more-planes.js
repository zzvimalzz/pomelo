// SPDX-License-Identifier: AGPL-3.0-or-later
// The views under More, and the difference between two pictures, for planes.js: each gives the RGBA of a part of the picture. It adds
// self.forensicsMorePlanes to that worker.
(() => {
  // One pixel of every 2 to 8 is taken when it is this many times as far from those round it as the usual one.
  const LARGEST = 8, STANDS_OUT = 2, BLOCKS = 40000;
  // A step that fits as well as the best one but for this much is taken when it is smaller: every eighth pixel stands out where every fourth does.
  const AS_GOOD = .8;
  const LEAST_SHIFT = 16, ROWS = 48;
  const FAINT = 12, PAPER = 40;
  const { abs, ceil, floor, max, min, round, sqrt } = Math;
  const grey = (value) => 0xff000000 | value * 0x10101;

  function farthest({ pixels, width, height }, k) {
    const across = floor(width / k), down = floor(height / k), by = max(1, floor(sqrt(across * down / BLOCKS))), far = new Float64Array(k * k);
    for (let row = 0; row < down; row += by) for (let column = 0; column < across; column += by) for (let c = 0; c < 3; c++) {
      const first = (row * k * width + column * k) * 4 + c;
      let sum = 0;
      for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) sum += pixels[first + (y * width + x) * 4];
      for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) far[y * k + x] += abs(pixels[first + (y * width + x) * 4] - sum / k / k);
    }
    const at = far.indexOf(max(...far)), usual = far.slice().sort()[k * k >> 1];
    return { k, x: at % k, y: floor(at / k), ratio: far[at] / (usual || 1) };
  }
  function stepOf(picture) {
    const all = Array.from({ length: LARGEST - 1 }, (_, i) => farthest(picture, i + 2)), best = max(...all.map(({ ratio }) => ratio));
    return best > STANDS_OUT ? all.find(({ ratio }) => ratio >= best * AS_GOOD) : { k: 2, x: 0, y: 0 };
  }

  const lightAt = (pixels, at) => pixels[at] + pixels[at + 1] + pixels[at + 2];
  function shiftOf({ pixels, width, height }) {
    const rows = min(ROWS, height), light = new Uint16Array(rows * width);
    for (let row = 0, i = 0; row < rows; row++) for (let x = 0, at = floor((row + .5) * height / rows) * width * 4; x < width; x++, i++, at += 4) light[i] = lightAt(pixels, at);
    let best = LEAST_SHIFT, least = Infinity;
    for (let shift = LEAST_SHIFT; shift < width / 3; shift++) {
      let sum = 0, count = 0;
      for (let row = 0; row < rows; row++) for (let x = row * width + shift, end = (row + 1) * width; x < end; x += 2, count++) sum += abs(light[x] - light[x - shift]);
      if (sum / count < least) [best, least] = [shift, sum / count];
    }
    return best;
  }

  // picture: { pixels, width, height }. kept: what the page read from the file, by the name of its view, as { data, channels }. Each view is
  // (x, y, w, h) => RGBA.
  function create(picture, kept) {
    const { pixels, width, height } = picture;
    let step, shift, apart = null, any = 0;

    const each = (of) => (x, y, w, h) => {
      const out = new Uint32Array(w * h);
      for (let row = 0, i = 0; row < h; row++) for (let column = 0, at = (y + row) * width + x; column < w; column++, i++, at++) out[i] = of(at, x + column, y + row);
      return new Uint8ClampedArray(out.buffer);
    };
    const on = (paper) => each((at) => {
      const from = at * 4, solid = pixels[from + 3], rest = paper * (255 - solid);
      return 0xff000000 | round((pixels[from + 2] * solid + rest) / 255) << 16 | round((pixels[from + 1] * solid + rest) / 255) << 8 | round((pixels[from] * solid + rest) / 255);
    });
    const stored = (name) => (...area) => {
      const { data, channels } = kept[name];
      return each(channels === 1 ? (at) => grey(data[at]) : (at) => 0xff000000 | data[at * 3 + 2] << 16 | data[at * 3 + 1] << 8 | data[at * 3])(...area);
    };

    // count: in how many pixels the other picture, which has the same size, differs. keep: 'first' or 'next', for difference() to show it alone or
    // with those before it; any: in how many pixels one of them differs.
    function compare(other, keep) {
      const one = new Uint32Array(pixels.buffer), two = new Uint32Array(other), values = new Uint8Array(other), far = keep && new Uint8Array(one.length);
      let count = 0, most = 0;
      for (let i = 0; i < one.length; i++) {
        if (one[i] === two[i]) continue;
        count++;
        if (!keep) continue;
        const at = i * 4;
        far[i] = max(abs(pixels[at] - values[at]), abs(pixels[at + 1] - values[at + 1]), abs(pixels[at + 2] - values[at + 2]), abs(pixels[at + 3] - values[at + 3]));
        if (far[i] > most) most = far[i];
      }
      if (!keep) return { count };
      if (keep === 'first') [apart, any] = [new Uint8Array(one.length), 0];
      const strong = Uint8Array.from({ length: 256 }, (_, value) => round(value * 255 / (most || 1)));
      for (let i = 0; i < far.length; i++) if (far[i]) {
        if (!apart[i]) any++;
        if (strong[far[i]] > apart[i]) apart[i] = strong[far[i]];
      }
      return { count, any };
    }
    // Each point shows the furthest pixel under it: a mean would hide a single one.
    function difference({ x, y, w, h, factor }) {
      const across = ceil(w / factor), image = new ImageData(across, ceil(h / factor)), out = new Uint32Array(image.data.buffer), points = new Uint8Array(out.length);
      for (let row = 0; row < h; row++) for (let column = 0, at = (y + row) * width + x, first = floor(row / factor) * across; column < w; column++, at++) if (apart[at]) {
        const point = first + floor(column / factor);
        if (apart[at] > points[point]) points[point] = apart[at];
      }
      for (let i = 0; i < out.length; i++) out[i] = grey(points[i]);
      return image;
    }

    return {
      compare, difference,
      views: {
        white: on(255),
        black: on(0),
        ...Object.fromEntries(['palette', 'lower', 'average', 'brightest'].map((name) => [name, stored(name)])),
        smaller: (...area) => {
          step ??= stepOf(picture);
          const { k } = step, words = new Uint32Array(pixels.buffer), right = width - 1, bottom = height - 1;
          return each((_at, x, y) => 0xff000000 | words[min(bottom, y - y % k + step.y) * width + min(right, x - x % k + step.x)])(...area);
        },
        repeats: (...area) => {
          shift ??= shiftOf(picture);
          return each((at, x) => grey(x < shift ? 0 : min(255, round(abs(lightAt(pixels, at * 4) - lightAt(pixels, (at - shift) * 4)) * 2 / 3))))(...area);
        },
        yellow: each((at) => grey(255 - max(0, min(255, (min(pixels[at * 4], pixels[at * 4 + 1]) - pixels[at * 4 + 2]) * FAINT - PAPER)))),
      },
    };
  }

  self.forensicsMorePlanes = { create, stepOf, shiftOf };
})();
