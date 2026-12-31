// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes out what OutGuess hid in the numbers of a JPG, with a passphrase. Written from how the program works, with none of its code. It adds
// forensicsOutGuess.
(() => {
  const NO_PASSPHRASE = 'Default key', SEEDS = 256;
  const TURNS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]], SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));

  function md5(bytes) {
    const padded = new Uint8Array((bytes.length + 72 >> 6) * 64), view = new DataView(padded.buffer), sum = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    view.setUint32(padded.length - 8, bytes.length * 8, true);
    for (let at = 0; at < padded.length; at += 64) {
      let [a, b, c, d] = sum;
      for (let i = 0; i < 64; i++) {
        const round = i >> 4, mixed = [b & c | ~b & d, d & b | ~d & c, b ^ c ^ d, c ^ (b | ~d)][round], word = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] & 15;
        const x = a + mixed + SINES[i] + view.getInt32(at + word * 4, true) | 0, by = TURNS[round][i & 3];
        [a, d, c, b] = [d, c, b, b + (x << by | x >>> 32 - by) | 0];
      }
      [a, b, c, d].forEach((n, i) => { sum[i] += n; });
    }
    return new Uint8Array(sum.buffer);
  }

  // RC4 whose state can take in more bytes at any time.
  function stream(name, passphrase) {
    const state = Uint8Array.from({ length: 256 }, (_, i) => i);
    let i = 0, j = 0;
    function mix(bytes) {
      i = i - 1 & 255;
      for (let n = 0; n < 256; n++) {
        i = i + 1 & 255;
        const held = state[i];
        j = j + held + bytes[n % bytes.length] & 255;
        state[i] = state[j];
        state[j] = held;
      }
    }
    function byte() {
      i = i + 1 & 255;
      const held = state[i];
      j = j + held & 255;
      state[i] = state[j];
      state[j] = held;
      return state[state[i] + held & 255];
    }
    mix(md5(Uint8Array.of(...new TextEncoder().encode(name), ...passphrase)));
    return { mix, byte, word: () => (byte() << 24 | byte() << 16 | byte() << 8 | byte()) >>> 0 };
  }

  function bitsOf({ values, inside }) {
    const bits = new Uint8Array(values.length);
    let many = 0;
    for (let block = 0; block < inside.length; block++) {
      if (!inside[block]) continue;
      for (let at = block * 64; at < block * 64 + 64; at++) if (values[at] & -2) bits[many++] = values[at] & 1;
    }
    return bits.subarray(0, many);
  }

  // Gives { output } with the bytes, or null when no message fits. Nothing in the file says that the passphrase was right.
  async function extract(numbers, passphrase) {
    const key = passphrase.length ? passphrase : new TextEncoder().encode(NO_PASSPHRASE);
    const bits = bitsOf(numbers), steps = stream('Seeding', key);
    let secret = stream('Encryption', key), widest = 32, at = steps.word() % widest;
    function byte() {
      let all = 0;
      for (let i = 0; i < 8; i++) {
        all |= bits[at] << i;
        at += steps.word() % widest + 1;
      }
      return all ^ secret.byte();
    }
    const seed = byte() | byte() << 8, length = byte() | byte() << 8;
    if (seed >= SEEDS || !length || length * 8 > bits.length) return null;
    steps.mix(Uint8Array.of(seed & 255, seed >> 8));
    secret = stream('Encryption', key);
    const out = new Uint8Array(length), near = Math.floor(bits.length / 32);
    for (let n = 0; n < length; n++) {
      // The program counts in 32-bit floats, and one that is rounded in another way leads to other bits.
      const left = bits.length - at, wide = left > near ? 2 : Math.fround(2 - Math.fround((near - left) / near));
      widest = Math.trunc(Math.fround(Math.fround(wide * left) / (8 * (length - n))));
      if (widest < 1) return null;
      out[n] = byte();
    }
    return { output: out };
  }

  self.forensicsOutGuess = { extract };
})();
