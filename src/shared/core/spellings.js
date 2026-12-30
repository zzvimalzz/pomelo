// SPDX-License-Identifier: AGPL-3.0-or-later
// The other endings a picture's file name can have, and every ending of one format.
const PICTURE_ALIASES = { jpeg: 'jpg', tif: 'tiff', heif: 'heic' };

const spellings = (format) => [format, ...Object.keys(PICTURE_ALIASES).filter((ext) => PICTURE_ALIASES[ext] === format)];

module.exports = { PICTURE_ALIASES, spellings };
