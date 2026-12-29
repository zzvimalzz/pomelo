// SPDX-License-Identifier: AGPL-3.0-or-later
// The colours of a cover, made vivid, and light or dark enough for what they are drawn on. A classic script: it adds window.pomeloCover.
window.pomeloCover = (() => {
  const SIDE = 24, HUES = 12, WANTED = 3, STEPS = 8, FAR = 75, APART = 2, WORTH = 0.03, BESIDE = 38, GREY = 14;
  const VIVID = { s: 0.62, v: 0.92 };
  const LIGHTNESS = { black: { least: 0.12 }, dark: { least: 0.53 }, light: { most: 0.125 } };
  const FRUIT = [[255, 111, 145], [255, 168, 92], [226, 120, 255]];
  const { luminance, channels, toHsv, fromHsv } = window.pomeloColour;

  const hexOf = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

  function groupsOf(img) {
    const pen = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE }).getContext('2d', { willReadFrequently: true });
    pen.drawImage(img, 0, 0, SIDE, SIDE);
    const { data } = pen.getImageData(0, 0, SIDE, SIDE), groups = Array.from({ length: HUES }, (_, at) => ({ at, sum: [0, 0, 0], weight: 0 }));
    for (let i = 0; i < data.length; i += 4) {
      const pixel = [data[i], data[i + 1], data[i + 2]], chroma = Math.max(...pixel) - Math.min(...pixel);
      if (chroma < GREY) continue;
      const group = groups[Math.floor(toHsv(hexOf(pixel))[0] / 360 * HUES) % HUES];
      pixel.forEach((v, k) => { group.sum[k] += v * chroma * chroma; });
      group.weight += chroma * chroma;
    }
    return groups.filter((group) => group.weight).sort((a, b) => b.weight - a.weight);
  }

  const vivid = ([h, s, v]) => channels(fromHsv([(h + 360) % 360, Math.max(s, VIVID.s), Math.max(v, VIVID.v)]));

  function liveliest(img) {
    const groups = groupsOf(img);
    if (!groups.length) return FRUIT;
    const picked = [];
    for (const group of groups) {
      const apart = picked.every(({ at }) => Math.min(Math.abs(at - group.at), HUES - Math.abs(at - group.at)) >= APART);
      if (picked.length < WANTED && apart && group.weight >= groups[0].weight * WORTH) picked.push(group);
    }
    const hues = picked.map(({ sum, weight }) => toHsv(hexOf(sum.map((v) => v / weight))));
    for (const turn of [BESIDE, -BESIDE]) if (hues.length < WANTED) hues.push([hues[0][0] + turn, hues[0][1], hues[0][2]]);
    return hues.map(vivid);
  }

  function fit(colour, { least = 0, most = 1 }) {
    const to = luminance(colour) < least ? 255 : 0;
    let made = colour;
    for (let part = 0; part < 1 && (luminance(made) < least || luminance(made) > most); part += 0.04) made = colour.map((v) => Math.round(v + (to - v) * part));
    return made;
  }

  // Neighbours flow into each other along the hues. Colours far apart meet at an edge: between them lie others that the cover does not have.
  function around(colours) {
    const hues = colours.map((colour) => toHsv(hexOf(colour))).sort((a, b) => a[0] - b[0]);
    return hues.flatMap(([h, s, v], k) => {
      const [next, s2, v2] = hues[(k + 1) % hues.length], way = ((next - h + 540) % 360) - 180;
      return Array.from({ length: STEPS }, (_, i) => { const part = Math.abs(way) > FAR ? Math.round(i / STEPS) : i / STEPS; return channels(fromHsv([(h + way * part + 360) % 360, s + (s2 - s) * part, v + (v2 - v) * part])); });
    });
  }

  function fitted(colours) {
    const circle = around(colours);
    return Object.fromEntries(Object.entries(LIGHTNESS).map(([on, range]) => [on, circle.map((colour) => fit(colour, range))]));
  }

  return { coloursOf: (img) => fitted(liveliest(img)), fruit: fitted(FRUIT) };
})();
