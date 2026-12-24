// SPDX-License-Identifier: AGPL-3.0-or-later
// Handing a large buffer to a page in pieces, so no single message holds either process for long.
const PIECE = 16 * 1048576;

// A copy of the bytes from begin to end, which come from a page. A view of the big buffer would make Electron send the whole buffer with
// every piece.
function pieceOf(data, begin, end) {
  if (!data || !Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end <= begin || end > data.length || end - begin > PIECE) throw new Error('bad range');
  const piece = new Uint8Array(end - begin);
  piece.set(data.subarray(begin, end));
  return piece;
}

module.exports = { PIECE, pieceOf };
