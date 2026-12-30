// SPDX-License-Identifier: AGPL-3.0-or-later
// How a JPG is built, for layout.js, jpg-signs.js and jpg-messages.js: its parts up to the pixels, the numbers its blocks are made of, and the rows of them past its
// height, which a decoder leaves out without a word. It adds forensicsJpg. The file is hostile input.
(() => {
  // With 2 bytes each here and 4 in f5.js, this many stay under the 1 GB that a program in the box may use.
  const MOST_NUMBERS = 160e6;
  const at16 = (b, at) => b[at] * 256 + b[at + 1];
  // Where each number of a block stands in it, row by row. A file has them from the smoothest to the finest.
  const PLACES = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
  const valueOf = (bits, size) => (bits < 1 << size - 1 ? bits - (1 << size) + 1 : bits);

  // Calls part(marker, at, next) for each part of a JPG up to its first scan, and gives where that scan begins.
  function walk(b, part) {
    for (let at = 2; at + 4 <= b.length && b[at] === 0xff;) {
      if (b[at + 1] === 0xff) { at++; continue; }
      if (b[at + 1] === 0xda) return at;
      const next = at + 2 + at16(b, at + 2);
      if (next > b.length || next < at + 4) return 0;
      part(b[at + 1], at + 4, next);
      at = next;
    }
    return 0;
  }

  // The Huffman table at `at`, as the length and the symbol of the code that each 16 bits begin with: length * 256 + symbol, or 0 for no code.
  function codesAt(b, at) {
    const codes = new Uint16Array(65536);
    let from = 0, symbol = at + 17;
    for (let length = 1; length <= 16; length++) for (let n = b[at + length]; n > 0; n--) {
      const to = from + (65536 >> length);
      codes.fill(length << 8 | b[symbol], from, to);
      from = to;
      symbol++;
    }
    return codes;
  }

  // number(value, k, block): called for each number that is not 0, in the order of the file, until it gives true. The first of a block, k 0, is
  // stored as its difference from the one before.
  function follow(b, number) {
    const places = new Map();
    let frame = 0, every = 0;
    const scan = walk(b, (marker, at, next) => {
      if (marker === 0xc0 || marker === 0xc1) frame = at;
      if (marker === 0xdd) every = at16(b, at);
      if (marker === 0xc4) for (let p = at; p + 17 <= next;) {
        places.set(b[p], p);
        p += 17 + b.subarray(p + 1, p + 17).reduce((sum, n) => sum + n, 0);
      }
    });
    const parts = b[frame + 5], height = at16(b, frame + 1), width = at16(b, frame + 3);
    if (!scan || !frame || b[frame] !== 8 || !parts || b[scan + 4] !== parts || !width || !height) return null;

    // The tables for each block of a unit, which is one or more blocks of every colour.
    const tables = new Map(), blocks = [], colours = [];
    const codes = (id) => { if (!tables.has(id) && places.has(id)) tables.set(id, codesAt(b, places.get(id))); return tables.get(id); };
    let across = 1, down = 1;
    for (let i = 0; i < parts; i++) {
      const size = b[frame + 7 + i * 3], used = b[scan + 6 + i * 2], first = codes(used >> 4), others = codes(16 + (used & 15));
      if (!first || !others || !(size >> 4) || !(size & 15)) return null;
      across = Math.max(across, size >> 4);
      down = Math.max(down, size & 15);
      colours.push(parts === 1 ? { h: 1, v: 1 } : { h: size >> 4, v: size & 15 });
      for (let n = colours[i].h * colours[i].v; n > 0; n--) blocks.push([first, others]);
    }
    if (parts === 1) across = down = 1;

    // `held` bits of `bits` are not used yet, `empty` of them stand past the last byte of the run. The value of a number is skipped, so `held`
    // can fall below zero until the next bytes are read.
    let at = scan + 2 + at16(b, scan + 2), bits = 0, held = 0, empty = 0, units = 0, block = 0;
    function read() {
      while (held < 25) {
        let byte = b[at];
        if (byte === 0xff) {
          if (b[at + 1] === 0) at += 2;
          else { byte = 0; empty += 8; }
        } else if (byte === undefined) empty += 8;
        else at++;
        bits = bits << 8 | byte;
        held += 8;
      }
    }
    function unit() {
      for (const [first, others] of blocks) {
        for (let k = 0; k < 64; k++) {
          if (held < 16) read();
          const code = (k ? others : first)[bits >>> held - 16 & 0xffff];
          if (!code) return false;
          const size = code & 15;
          held -= code >> 8;
          if (k) k += code >> 4 & 15;
          if (number && size && k < 64) {
            if (held < size) read();
            if (number(valueOf(bits >>> held - size & (1 << size) - 1, size), k, block)) return false;
          }
          held -= size;
          if (k && !(code & 255)) break;
        }
        block++;
      }
      if (held < 0) read();
      return held >= empty;
    }
    while (unit()) {
      units++;
      if (!every || units % every) continue;
      read();
      while (b[at] === 0xff && b[at + 1] === 0xff) at++;
      if (b[at] !== 0xff || b[at + 1] < 0xd0 || b[at + 1] > 0xd7) break;
      at += 2;
      bits = held = empty = 0;
    }
    return { units, across, down, width, height, at: frame + 1, every, colours };
  }

  // Gives { values, inside, each, first }: 64 numbers for each block in the order of the file, which blocks hold a part of the picture, not only of
  // what fills it up, and that of every `each` blocks the `first` are of the first colour. Null for a file that `follow` cannot read, or too many.
  function numbers(b) {
    const found = follow(b);
    if (!found) return null;
    const { across, down, width, height, every, colours } = found, wide = Math.ceil(width / (8 * across)), units = wide * Math.ceil(height / (8 * down));
    const each = colours.reduce((sum, { h, v }) => sum + h * v, 0);
    if (found.units < units || units * each * 64 > MOST_NUMBERS) return null;
    const values = new Int16Array(units * each * 64), inside = new Uint8Array(units * each);
    follow(b, (value, k, block) => {
      if (block >= inside.length) return true;
      values[block * 64 + PLACES[k]] = value;
      return false;
    });
    for (let unit = 0, block = 0, last; unit < units; unit++) {
      if (!unit || (every && unit % every === 0)) last = colours.map(() => 0);
      colours.forEach(({ h, v }, i) => {
        for (let n = 0; n < h * v; n++, block++) {
          values[block * 64] = last[i] += values[block * 64];
          const x = unit % wide * h + n % h, y = Math.floor(unit / wide) * v + Math.floor(n / h);
          inside[block] = x < Math.ceil(width * h / across / 8) && y < Math.ceil(height * v / down / 8) ? 1 : 0;
        }
      });
    }
    return { values, inside, each, first: colours[0].h * colours[0].v };
  }

  // Gives { rows, at }: how many rows the file holds past its height, and where that height is. Null for a file whose blocks are not stored in one
  // run from the top to the bottom, such as a progressive one.
  function count(b) {
    const found = follow(b);
    if (!found) return null;
    const { units, across, down, width, height, at } = found, rows = Math.floor(units / Math.ceil(width / (8 * across))) * 8 * down;
    return { rows: rows - height >= 8 * down ? Math.min(rows, 65535) - height : 0, at };
  }

  self.forensicsJpg = { PLACES, at16, walk, follow, numbers, count };
})();
