// SPDX-License-Identifier: AGPL-3.0-or-later
// What each of the five Compress settings (1 smallest file, 3 balanced, 5 best quality) means for each kind of picture: one row per method,
// one value per setting. Whatever sets a quality, a colour count or a resolution for Compress reads it from here.
const DEFAULT_LEVEL = 3;

// Qualities are the encoders' own scales (mozjpeg and libwebp 0 to 100, libavif 0 to 100, libheif 0 to 100, Pillow 1 to 95). pdfDpi is the resolution a
// picture in a PDF is brought down to when the page shows it at more than that; 0 leaves every picture at its own size.
// For audio, mp3Quality is LAME's -q:a (0 best, 9 worst) and vorbisQuality libvorbis's (10 best). The Kbps rows are the rate in kbit/s each stop aims at
// for two channels: the AAC and Opus encoders are asked for it, and a file is encoded again only when it is well above it.
// For video, x264, x265 and vp9 are the CRF of each encoder (lower keeps more).
const LEVELS = {
  jpg: [50, 62, 72, 82, 90],
  webp: [50, 62, 72, 82, 90],
  avif: [38, 48, 58, 70, 82],
  heic: [32, 36, 42, 48, 52],
  pdfQuality: [50, 58, 64, 80, 90],
  pdfDpi: [100, 125, 150, 200, 0],
  gifColours: [16, 24, 32, 64, 128],
  mp3Quality: [6, 4, 2, 1, 0],
  vorbisQuality: [3, 4, 5, 6, 7],
  mp3Kbps: [115, 165, 190, 225, 245],
  aacKbps: [96, 128, 160, 192, 256],
  vorbisKbps: [112, 128, 160, 192, 224],
  opusKbps: [64, 80, 96, 128, 160],
  x264: [28, 26, 23, 20, 18],
  x265: [30, 28, 25, 22, 20],
  vp9: [43, 40, 36, 32, 28],
};

const isLevel = (value) => Number.isInteger(value) && value >= 1 && value <= 5;
const levelOf = (value) => (isLevel(value) ? value : DEFAULT_LEVEL);
const pick = (method, level) => LEVELS[method][levelOf(level) - 1];

// What the Customise page's bubble says at each stop: the JPEG quality for images, the PDF's own pictures for PDFs, the MP3 rate for audio.
const shownQualities = () => ({
  images: LEVELS.jpg.map((q) => `${q}% quality`),
  pdf: LEVELS.pdfQuality.map((q) => `${q}% quality`),
  audio: LEVELS.mp3Kbps.map((k) => `about ${k} kbit/s`),
});
module.exports = { isLevel, levelOf, pick, shownQualities };
