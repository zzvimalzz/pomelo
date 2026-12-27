// SPDX-License-Identifier: AGPL-3.0-or-later
// Tells what kind of file some bytes are from how they begin, for the features that look for files inside other files.

// The kind, what it begins with, and what it has from its ninth byte on. A ZIP in several parts begins its first part in a way of its own.
const STARTS = [
  ['zip', 'PK\x03\x04'], ['zip', 'PK\x05\x06'], ['zip', 'PK\x07\x08'], ['rar', 'Rar!\x1a\x07'], ['7z', '7z\xbc\xaf\x27\x1c'], ['pdf', '%PDF-'], ['jpg', '\xff\xd8\xff'], ['png', '\x89PNG\r\n'],
  ['gif', 'GIF8'], ['program', 'MZ'], ['gzip', '\x1f\x8b\x08'], ['wav', 'RIFF', 'WAVE'], ['webp', 'RIFF', 'WEBP'], ['mp3', 'ID3'], ['mp3', '\xff\xfb'], ['ogg', 'OggS'], ['flac', 'fLaC'],
  ['bmp', 'BM'], ['tiff', 'II*\0'], ['tiff', 'MM\0*'], ['xz', '\xfd7zXZ\0'], ['bzip2', 'BZh'], ['sqlite', 'SQLite format 3\0'], ['avif', '\0\0\0', 'avif'],
];
const has = (data, at, text) => [...text].every((letter, i) => data[at + i] === letter.charCodeAt(0));

// The kind, or null for one that is not in the list.
const kindOf = (data) => STARTS.find(([, start, inside = '']) => has(data, 0, start) && has(data, 8, inside))?.[0] ?? null;

module.exports = { kindOf };
