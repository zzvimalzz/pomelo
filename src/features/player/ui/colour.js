// SPDX-License-Identifier: AGPL-3.0-or-later
// The liveliest colour of a cover, made light or dark enough for what it is drawn on. A classic script: it adds window.pomeloCover.
window.pomeloCover = (() => {
  const SIDE = 24, HUES = 12;
  const LIGHTNESS = { black: { least: 0.12 }, dark: { least: 0.53 }, light: { most: 0.125 } };

  const linear = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

  function hue([r, g, b], most, chroma) {
    if (most === r) return ((g - b) / chroma + 6) % 6;
    return most === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  }

  function liveliest(img) {
    const pen = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE }).getContext('2d', { willReadFrequently: true });
    pen.drawImage(img, 0, 0, SIDE, SIDE);
    const { data } = pen.getImageData(0, 0, SIDE, SIDE), groups = Array.from({ length: HUES }, () => [0, 0, 0, 0]);
    for (let i = 0; i < data.length; i += 4) {
      const pixel = [data[i], data[i + 1], data[i + 2]], most = Math.max(...pixel), chroma = most - Math.min(...pixel), weight = chroma * chroma + 1;
      const group = groups[chroma ? Math.floor(hue(pixel, most, chroma) / 6 * HUES) % HUES : 0];
      pixel.forEach((v, k) => { group[k] += v * weight; });
      group[3] += weight;
    }
    const [r, g, b, weight] = groups.reduce((best, group) => (group[3] > best[3] ? group : best));
    return [r / weight, g / weight, b / weight];
  }

  function fit(colour, { least = 0, most = 1 }) {
    const to = luminance(colour) < least ? 255 : 0;
    let made = colour;
    for (let part = 0; part < 1 && (luminance(made) < least || luminance(made) > most); part += 0.04) made = colour.map((v) => v + (to - v) * part);
    return `rgb(${made.map(Math.round).join()})`;
  }

  return { coloursOf: (img) => { const colour = liveliest(img); return Object.fromEntries(Object.entries(LIGHTNESS).map(([on, range]) => [on, fit(colour, range)])); } };
})();
