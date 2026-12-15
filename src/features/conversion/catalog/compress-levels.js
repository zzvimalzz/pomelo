// SPDX-License-Identifier: AGPL-3.0-or-later
// What each of the five Compress settings (1 smallest file, 3 balanced, 5 best quality) means for each kind of picture: one row per method,
// one value per setting. Whatever sets a quality, a colour count or a resolution for Compress reads it from here.
const DEFAULT_LEVEL = 3;

// Qualities are the encoders' own scales (mozjpeg and libwebp 0 to 100, libavif 0 to 100, libheif 0 to 100, Pillow 1 to 95). pdfDpi is the resolution a
// picture in a PDF is brought down to when the page shows it at more than that; 0 leaves every picture at its own size.
const LEVELS = {
  jpg: [50, 62, 72, 82, 90],
  webp: [50, 62, 72, 82, 90],
  avif: [38, 48, 58, 70, 82],
  heic: [32, 36, 42, 48, 52],
  pdfQuality: [50, 58, 64, 80, 90],
  pdfDpi: [100, 125, 150, 200, 0],
  gifColours: [16, 24, 32, 64, 128],
};

const isLevel = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const levelOf = (value) => (isLevel(value) ? value : DEFAULT_LEVEL);
const pick = (method, level) => LEVELS[method][levelOf(level) - 1];

// The picture quality each stop saves at, as the percentage the Customize page shows: JPEG for images, the PDF's own pictures for PDFs.
const shownQualities = () => ({ images: LEVELS.jpg, pdf: LEVELS.pdfQuality });
module.exports = { isLevel, levelOf, pick, shownQualities };
