// SPDX-License-Identifier: AGPL-3.0-or-later
// WCAG contrast for the window tests, and a page script that turns any CSS colour (rgba, color-mix) into the RGB a person sees.
const luminance = ([r, g, b]) => [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// Defines two functions in the page. seen(colour, over): the colour painted over another one, read back as [r, g, b]. ink(el): an
// element's text colour and the colour behind it, every translucent background above it included. A canvas does the parsing and the
// blending, so the test does not depend on how Chromium writes a computed color-mix().
const SEEN = `const paint = (fills) => { const c = document.createElement('canvas').getContext('2d');
  for (const fill of fills) { c.fillStyle = fill; c.fillRect(0, 0, 1, 1); } return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)]; };
const seen = (colour, over = '#fff') => paint([over, colour]);
const ink = (el) => { const backs = []; for (let n = el; n; n = n.parentElement) backs.unshift(getComputedStyle(n).backgroundColor);
  return { text: paint(['#fff', ...backs, getComputedStyle(el).color]), back: paint(['#fff', ...backs]) }; };`;

module.exports = { luminance, contrast, SEEN };
