// SPDX-License-Identifier: AGPL-3.0-or-later
// How a JPG is built, for layout.js and jpg-signs.js: its parts up to the pixels, the numbers its blocks are made of, and the rows of them past its
// height, which a decoder leaves out without a word. It adds forensicsJpg. The file is hostile input.
(() => {
  const at16 = (b, at) => b[at] * 256 + b[at + 1];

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
    const tables = new Map(), blocks = [];
    const codes = (id) => { if (!tables.has(id) && places.has(id)) tables.set(id, codesAt(b, places.get(id))); return tables.get(id); };
    let across = 1, down = 1;
    for (let i = 0; i < parts; i++) {
      const size = b[frame + 7 + i * 3], used = b[scan + 6 + i * 2], first = codes(used >> 4), others = codes(16 + (used & 15));
      if (!first || !others || !(size >> 4) || !(size & 15)) return null;
      across = Math.max(across, size >> 4);
      down = Math.max(down, size & 15);
      for (let n = parts === 1 ? 1 : (size >> 4) * (size & 15); n > 0; n--) blocks.push([first, others]);
    }
    if (parts === 1) across = down = 1;

    // `held` bits of `bits` are not used yet, `empty` of them stand past the last byte of the run. The value of a number is skipped, so `held`
    // can fall below zero until the next bytes are read.
    let at = scan + 2 + at16(b, scan + 2), bits = 0, held = 0, empty = 0, units = 0;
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
          if (number && k && size) {
            if (held < size) read();
            if (number(bits >>> held - size & (1 << size) - 1, size)) return false;
          }
          held -= size;
          if (!k) continue;
          if (!(code & 255)) break;
          k += code >> 4 & 15;
        }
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
    return { units, across, down, width, height, at: frame + 1 };
  }

  // Gives { rows, at }: how many rows the file holds past its height, and where that height is. Null for a file whose blocks are not stored in one
  // run from the top to the bottom, such as a progressive one.
  function count(b) {
    const found = follow(b);
    if (!found) return null;
    const { units, across, down, width, height, at } = found, rows = Math.floor(units / Math.ceil(width / (8 * across))) * 8 * down;
    return { rows: rows - height >= 8 * down ? Math.min(rows, 65535) - height : 0, at };
  }

  self.forensicsJpg = { at16, walk, follow, count };
})();
