// SPDX-License-Identifier: AGPL-3.0-or-later
// Colours as numbers and as text: hue, saturation and value for a picker, and HEX, RGB and HSL to read and type. A classic script that adds window.pomeloColour.
(() => {
  const FORMATS = ['HEX', 'RGB', 'HSL'];
  const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hexOf = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

  function luminance(rgb) {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  // Hue in degrees, the others from 0 to 1.
  function toHsv(hex) {
    const [r, g, b] = channels(hex).map((v) => v / 255), most = Math.max(r, g, b), range = most - Math.min(r, g, b);
    const turn = !range ? 0 : most === r ? ((g - b) / range + 6) % 6 : most === g ? (b - r) / range + 2 : (r - g) / range + 4;
    return [turn * 60, most ? range / most : 0, most];
  }
  function fromHsv([h, s, v]) {
    return hexOf([5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }));
  }
  function toHsl(hex) {
    const [h, s, v] = toHsv(hex), light = v * (1 - s / 2), room = Math.min(light, 1 - light);
    return [h, room ? (v - light) / room : 0, light];
  }
  function fromHsl([h, s, light]) {
    const v = light + s * Math.min(light, 1 - light);
    return fromHsv([h % 360, v ? 2 * (1 - light / v) : 0, v]);
  }

  function write(hex, format) {
    if (format === 'RGB') return channels(hex).join(', ');
    if (format === 'HSL') { const [h, s, light] = toHsl(hex); return `${Math.round(h) % 360}, ${Math.round(s * 100)}%, ${Math.round(light * 100)}%`; }
    return hex.toUpperCase();
  }

  // What was typed as #rrggbb, or null. Three numbers are read in the format that is on, unless they say what they are. whole: nothing more is coming, so three digits
  // are a colour and not the first half of one.
  function read(text, format, whole) {
    const typed = text.trim().toLowerCase(), digits = typed.replace(/^#/, '');
    if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
    if (whole && /^[0-9a-f]{3}$/.test(digits) && (format === 'HEX' || typed !== digits)) return `#${[...digits].map((c) => c + c).join('')}`;
    const numbers = (typed.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    if (numbers.length !== 3 || !/^((rgb|hsl)\()?[\d.\s,%°]+\)?$/.test(typed)) return null;
    const hsl = typed.startsWith('hsl') || (!typed.startsWith('rgb') && (format === 'HSL' || typed.includes('%')));
    if (hsl) return numbers[0] <= 360 && numbers[1] <= 100 && numbers[2] <= 100 ? fromHsl([numbers[0], numbers[1] / 100, numbers[2] / 100]) : null;
    return numbers.every((v) => v <= 255) ? hexOf(numbers) : null;
  }

  window.pomeloColour = { FORMATS, channels, luminance, toHsv, fromHsv, write, read };
})();
