// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes out what Jsteg hid in the numbers of a JPG, which needs no passphrase: the program of 1993, and the later one of the same name, which
// begins with a mark. It adds forensicsJsteg.
(() => {
  const { PLACES } = self.forensicsJpg, MARK = 'jsteg', WIDTH_BITS = 5;

  // Gives bit(): the lowest bit of the next number, in the order of the file, that uses(value, k, block) picks, or 0 after the last.
  function reader({ values }, uses) {
    let i = 0, over = false;
    const bit = () => {
      for (; i < values.length; i++) {
        const k = i & 63, value = values[i - k + PLACES[k]];
        if (uses(value, k, i >> 6)) { i++; return value & 1; }
      }
      over = true;
      return 0;
    };
    return { bit, room: () => (values.length - i) / 8, isOver: () => over };
  }

  // The bytes that byte() gives, or null when the picture ends before the last.
  function take(length, from, byte) {
    if (!length || length > from.room()) return null;
    const out = new Uint8Array(length);
    for (let n = 0; n < length && !from.isOver(); n++) out[n] = byte();
    return from.isOver() ? null : out;
  }

  // The mark, the length in four bytes, and the bytes, each from its lowest bit up, in the first colour only.
  function marked(numbers) {
    const from = reader(numbers, (value, k, block) => k && (value < -1 || value > 1) && block % numbers.each < numbers.first);
    const byte = () => { let all = 0; for (let i = 0; i < 8; i++) all |= from.bit() << i; return all; };
    if ([...MARK].some((letter) => byte() !== letter.charCodeAt(0))) return null;
    return take((byte() | byte() << 8 | byte() << 16 | byte() << 24) >>> 0, from, byte);
  }

  // How many bits the length has, the length, and the bytes, each from its highest bit down, in every colour.
  function unmarked(numbers) {
    const from = reader(numbers, (value) => value & -2);
    const read = (many) => { let all = 0; while (many--) all = all * 2 + from.bit(); return all; };
    return take(read(read(WIDTH_BITS)), from, () => read(8));
  }

  async function extract(numbers) {
    const output = marked(numbers);
    return output ? { output, marked: true } : { output: unmarked(numbers) };
  }

  self.forensicsJsteg = { extract };
})();
