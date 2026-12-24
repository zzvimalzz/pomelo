// SPDX-License-Identifier: AGPL-3.0-or-later
// What the image editor will open: how many pictures at once, how large one may be, which formats it opens and which of them Save can write over. A GIF is not opened because most are animations. No Electron in here.
const MAX_TABS = 10;
const MAX_EDGE = 16384;                  // the largest texture most graphics cards take, and the editor draws a picture as one texture
const EDITABLE = ['png', 'jpg', 'webp', 'avif', 'tiff', 'bmp', 'heic', 'svg'];
const WRITABLE = ['png', 'jpg', 'webp', 'avif', 'tiff', 'bmp'];

const editable = (ext) => EDITABLE.includes(ext);

module.exports = { MAX_TABS, MAX_EDGE, EDITABLE, WRITABLE, editable };
