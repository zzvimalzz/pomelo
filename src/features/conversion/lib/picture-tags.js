// SPDX-License-Identifier: AGPL-3.0-or-later
// The tags a picture saved by the image editor takes over from the original, without the small copies of the original's pixels that
// cameras and editing programs put among them: a cropped picture must not carry what was cropped away.
const zlib = require('zlib');

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
const TIFF_START = 6;
const TAG = { exif: 0x8769, makerNote: 0x927c, strips: 0x111, stripSizes: 0x117, jpeg: 0x201, jpegSize: 0x202 };

// The EXIF block with its thumbnail (the second directory) and any preview in the maker's own note blanked out. They are blanked and
// not cut, because a maker's note holds offsets into the whole block. null when the block is damaged or a preview is left elsewhere.
function withoutPreviews(exif) {
  const tiff = Buffer.from(exif.subarray(TIFF_START));
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (at) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const directory = (at) => {
    const entries = new Map();
    const count = u16(at);
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      entries.set(u16(entry), { short: u16(entry + 2) === 3, count: u32(entry + 4), at: entry + 8 });
    }
    return { entries, next: at + 2 + count * 12 };
  };
  const numbers = ({ short, count, at } = { count: 0 }) => {
    const size = short ? 2 : 4;
    const from = count * size > 4 ? u32(at) : at;
    if (from + count * size > tiff.length) throw new RangeError('EXIF value outside its block');
    return Array.from({ length: count }, (_, i) => (short ? u16 : u32)(from + i * size));
  };

  try {
    const main = directory(u32(4));
    const thumbnail = u32(main.next);
    if (thumbnail) {
      const { entries } = directory(thumbnail);
      for (const [where, size] of [[TAG.jpeg, TAG.jpegSize], [TAG.strips, TAG.stripSizes]]) {
        const sizes = numbers(entries.get(size));
        numbers(entries.get(where)).forEach((from, i) => tiff.fill(0, from, from + sizes[i]));
      }
      tiff.fill(0, main.next, main.next + 4);
    }
    const [camera] = numbers(main.entries.get(TAG.exif));
    const note = camera && directory(camera).entries.get(TAG.makerNote);
    if (note?.count > 4 && tiff.subarray(u32(note.at), u32(note.at) + note.count).includes(JPEG_START)) tiff.fill(0, u32(note.at), u32(note.at) + note.count);
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
  return tiff.includes(JPEG_START) ? null : tiff;
}

// A PNG of one pixel that holds the EXIF of a picture and none of its pixels. sharp copies tags from its input only, and has no call that
// sets a whole EXIF block.
async function tagCarrier({ exif }) {
  const png = await require('sharp')({ create: { width: 1, height: 1, channels: 4, background: '#0000' } }).png().toBuffer();
  const tiff = exif && withoutPreviews(exif);
  if (!tiff) return png;
  const body = Buffer.concat([Buffer.from('eXIf'), tiff]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(tiff.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  const afterHeader = 33;
  return Buffer.concat([png.subarray(0, afterHeader), length, body, crc, png.subarray(afterHeader)]);
}

// XMP can hold a preview too, as base64: such a packet is left out.
const cleanXmp = ({ xmp }) => {
  const text = xmp?.toString('utf8');
  return text && !/xmpGImg:image|\/9j\/|iVBORw0KGgo/.test(text) ? text : null;
};

module.exports = { tagCarrier, cleanXmp };
