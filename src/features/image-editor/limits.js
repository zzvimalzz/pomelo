// SPDX-License-Identifier: AGPL-3.0-or-later
// What the image editor will open: how many pictures at once, how large one may be, how many make a collage, which formats it opens and which of them Save can write over. A GIF is not opened because most are animations. No Electron in here.
const MAX_TABS = 10;
const COLLAGE = [2, 9];                  // the fewest and the most pictures of a collage
const MAX_EDGE = 16384;                  // the largest texture most graphics cards take, and the editor draws a picture as one texture
const EDITABLE = ['png', 'jpg', 'webp', 'avif', 'tiff', 'bmp', 'heic', 'svg'];
const WRITABLE = ['png', 'jpg', 'webp', 'avif', 'tiff', 'bmp'];

// The formats that take from one to over four seconds to read, however few of the pixels are wanted, and the pixels a collage keeps of one: enough to save nine of
// them without reading any again.
const SLOW = ['heic', 'avif'], SLOW_KEPT = 6e6;

const MAX_JPG = 32 * 1048576;           // a JPG of 16 million pixels of noise is 20 MB

const isCollage = (count) => count >= COLLAGE[0] && count <= COLLAGE[1];
const editable = (ext) => EDITABLE.includes(ext);
// Whether the page sent a JPG that can go to a helper program.
const isJpg = (data) => data instanceof Uint8Array && data.length <= MAX_JPG && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;

module.exports = { MAX_TABS, MAX_EDGE, COLLAGE, EDITABLE, WRITABLE, SLOW, SLOW_KEPT, editable, isCollage, isJpg };
