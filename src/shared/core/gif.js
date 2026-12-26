// SPDX-License-Identifier: AGPL-3.0-or-later
// The blocks a GIF is made of, for the features that look at how one is built. The file is hostile input: one that stops in the middle of a
// block throws a RangeError.
const MAX_BLOCKS = 200000;

const colours = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);

// A block is kept in pieces of at most 255 bytes, each after its own size, up to an empty one.
function skip(data, at) {
  for (let size = data.readUInt8(at); size; size = data.readUInt8(at)) at += 1 + size;
  return at + 1;
}
function joined(data, from, end) {
  const out = Buffer.allocUnsafe(end - from);
  let size = 0;
  for (let at = from; at < end - 1; at += 1 + data[at]) size += data.copy(out, size, at + 1, at + 1 + data[at]);
  return out.subarray(0, size);
}

// Each frame as { left, top, width, height }, each extension as { at, label, bytes }, and last { end }: where the picture ends. A GIF that has
// something else between its blocks, or more of them than any real one, gives no end.
function* gifBlocks(data) {
  for (let at = 13 + colours(data.readUInt8(10)), count = 0; count < MAX_BLOCKS; count++) {
    const mark = data.readUInt8(at);
    if (mark === 0x3b) { yield { end: at + 1 }; return; }
    if (mark === 0x2c) {
      const [left, top, width, height] = [1, 3, 5, 7].map((i) => data.readUInt16LE(at + i));
      yield { left, top, width, height };
      at = skip(data, at + 11 + colours(data.readUInt8(at + 9)));
    } else if (mark === 0x21) {
      const end = skip(data, at + 2);
      yield { at, label: data[at + 1], bytes: joined(data, at + 2, end) };
      at = end;
    } else return;
  }
}

module.exports = { gifBlocks };
