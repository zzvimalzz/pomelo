// SPDX-License-Identifier: AGPL-3.0-or-later
// The colours that stand out in a picture, to choose from in the colour card. A classic script that adds window.editorPictureColours.
(() => {
  const MOST = 7;
  const APART = 60;
  const STEP = 24;
  const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

  // rgba: the pixels of a small copy. Colours that are alike count together, and a strong one counts for more than a grey.
  function strongest(rgba) {
    const piles = new Map();
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 128) continue;
      const rgb = [rgba[i], rgba[i + 1], rgba[i + 2]], key = rgb.map((v) => Math.floor(v / STEP)).join();
      const pile = piles.get(key) ?? { count: 0, sum: [0, 0, 0] };
      pile.count++;
      pile.sum = pile.sum.map((v, n) => v + rgb[n]);
      piles.set(key, pile);
    }
    const ranked = [...piles.values()].map(({ count, sum }) => {
      const rgb = sum.map((v) => Math.round(v / count)), most = Math.max(...rgb);
      return { rgb, weight: Math.sqrt(count) * (0.25 + (most ? (most - Math.min(...rgb)) / most : 0)) };
    }).sort((a, b) => b.weight - a.weight);
    const kept = [];
    for (const { rgb } of ranked) if (kept.length < MOST && kept.every((other) => far(rgb, other) > APART)) kept.push(rgb);
    return kept.map((rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  }

  window.editorPictureColours = { strongest };
})();
