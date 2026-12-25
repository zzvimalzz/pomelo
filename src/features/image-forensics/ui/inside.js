// SPDX-License-Identifier: AGPL-3.0-or-later
// Compares the small picture that a camera puts in the EXIF data with the picture on show. A classic script that adds window.forensicsInside.
(() => {
  // Both are compared as this many points of grey across and down.
  const POINTS = 32;
  // Of 75 ordinary pictures with a small one inside, 74 came to .74 or more. The other showed another crop and came to .05.
  const ALIKE = .6;
  // Cameras fill a small picture of another shape up with black bars, which JPG does not leave quite black.
  const OTHER_SHAPE = .06, DARK = 24;
  // Without this much contrast there is nothing to compare.
  const FLAT = 2;
  const SHOWN = 240;

  const greyAt = ({ data, width }, x, y) => { const i = (y * width + x) * 4; return .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]; };
  function mean(image, left, top, right, bottom) {
    let sum = 0, count = 0;
    for (let y = Math.floor(top); y < Math.max(Math.floor(top) + 1, Math.floor(bottom)); y++) for (let x = Math.floor(left); x < Math.max(Math.floor(left) + 1, Math.floor(right)); x++) { sum += greyAt(image, x, y); count++; }
    return sum / count;
  }

  // The part of `image` that has the shape width : height, when nothing but black bars stands beside it, or null.
  function inBars(image, shape) {
    const own = image.width / image.height;
    if (Math.abs(own / shape - 1) < OTHER_SHAPE) return { x: 0, y: 0, w: image.width, h: image.height };
    const w = Math.min(image.width, image.height * shape), h = Math.min(image.height, image.width / shape), x = (image.width - w) / 2, y = (image.height - h) / 2;
    const bars = own > shape ? [[0, 0, x, image.height], [x + w, 0, image.width, image.height]] : [[0, 0, image.width, y], [0, y + h, image.width, image.height]];
    return bars.every((bar) => mean(image, ...bar) < DARK) ? { x, y, w, h } : null;
  }

  function points(image, { x, y, w, h }) {
    const out = [];
    for (let row = 0; row < POINTS; row++) for (let column = 0; column < POINTS; column++) out.push(mean(image, x + w * column / POINTS, y + h * row / POINTS, x + w * (column + 1) / POINTS, y + h * (row + 1) / POINTS));
    const middle = out.reduce((sum, value) => sum + value, 0) / out.length, spread = Math.sqrt(out.reduce((sum, value) => sum + (value - middle) ** 2, 0) / out.length);
    return spread < FLAT ? null : out.map((value) => (value - middle) / spread);
  }

  // How alike two pictures of { data, width, height } are, from -1 to 1. A camera held upright stores the small one lying down, so it is tried in
  // every position it can be turned or flipped to.
  function alike(picture, inside) {
    const shape = picture.width / picture.height, all = points(picture, { x: 0, y: 0, w: picture.width, h: picture.height });
    let best = -1;
    for (const lying of [false, true]) {
      const part = inBars(inside, lying ? 1 / shape : shape), some = part && points(inside, part);
      if (!part) continue;
      if (!some || !all) return some === all ? 1 : -1;
      for (const across of [1, -1]) for (const down of [1, -1]) {
        let sum = 0;
        for (let i = 0; i < all.length; i++) {
          const column = across > 0 ? i % POINTS : POINTS - 1 - i % POINTS, row = down > 0 ? Math.floor(i / POINTS) : POINTS - 1 - Math.floor(i / POINTS);
          sum += all[i] * some[lying ? column * POINTS + row : row * POINTS + column];
        }
        best = Math.max(best, sum / all.length);
      }
    }
    return best;
  }

  function drawn(bitmap, longest) {
    const k = Math.min(1, longest / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [bitmap.width, bitmap.height].map((side) => Math.max(1, Math.round(side * k)));
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  // bytes: the small picture. picture: the one on show, with `small` and its `sample`. Resolves { differs, pair }, with both to look at.
  async function compare(bytes, { small, sample }) {
    const bitmap = await createImageBitmap(new Blob([bytes])), inside = drawn(bitmap, SHOWN), { width, height } = inside;
    bitmap.close();
    return { differs: alike(sample, inside.getContext('2d').getImageData(0, 0, width, height)) < ALIKE, pair: [drawn(small, SHOWN), inside] };
  }

  window.forensicsInside = { alike, compare };
})();
