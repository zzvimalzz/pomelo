// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes out what F5 hid in the numbers of a JPG, with a passphrase. Written from how the program works, with none of its code. It adds forensicsF5.
(() => {
  const NO_PASSPHRASE = 'abc123', MOST_BITS = 16;

  // SHA-1 of 20 bytes, from one Int32Array of 5 words into another.
  function digest(from, to, words) {
    words.set(from);
    words[5] = 0x80000000;
    words.fill(0, 6, 15);
    words[15] = 160;
    for (let i = 16; i < 80; i++) {
      const x = words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16];
      words[i] = x << 1 | x >>> 31;
    }
    let a = 0x67452301, b = 0xefcdab89 | 0, c = 0x98badcfe | 0, d = 0x10325476, e = 0xc3d2e1f0 | 0;
    for (let i = 0; i < 80; i++) {
      const mixed = i < 20 ? (b & c | ~b & d) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? (b & c | b & d | c & d) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      const next = (a << 5 | a >>> 27) + mixed + e + words[i] | 0;
      e = d;
      d = c;
      c = b << 30 | b >>> 2;
      b = a;
      a = next;
    }
    to[0] = a + 0x67452301;
    to[1] = b + 0xefcdab89;
    to[2] = c + 0x98badcfe;
    to[3] = d + 0x10325476;
    to[4] = e + 0xc3d2e1f0;
  }

  // The bytes that Java's SHA1PRNG gives for a seed, as numbers from -128 to 127.
  function randomBytes(seed) {
    const state = new Int32Array(5), out = new Int32Array(5), words = new Int32Array(80), view = new DataView(seed.buffer, seed.byteOffset);
    for (let i = 0; i < 5; i++) state[i] = view.getInt32(i * 4);
    let used = 20;
    const signed = (word, shift) => word << 24 - shift >> 24;
    function next() {
      digest(state, out, words);
      let carry = 1, same = true;
      for (let i = 0; i < 5; i++) {
        let word = 0;
        for (let shift = 24; shift >= 0; shift -= 8) {
          const sum = signed(state[i], shift) + signed(out[i], shift) + carry;
          word |= (sum & 255) << shift;
          carry = sum >> 8;
        }
        same &&= word === state[i];
        state[i] = word;
      }
      if (same) state[0] += 1 << 24;
      used = 0;
    }
    return () => {
      if (used === 20) next();
      const at = used++;
      return signed(out[at >> 2], 24 - (at & 3) * 8);
    };
  }

  // Every number changes places with another, so a picture of 12 megapixels takes seconds.
  function shuffled(many, byte) {
    const order = new Uint32Array(many);
    for (let i = 0; i < many; i++) order[i] = i;
    for (let left = many; left > 0; left--) {
      let at = (byte() | byte() << 8 | byte() << 16 | byte() << 24) % left;
      if (at < 0) at += left;
      const held = order[at];
      order[at] = order[left - 1];
      order[left - 1] = held;
    }
    return order;
  }

  // Gives { output } with the bytes, or null when no message fits. Nothing in the file says that the passphrase was right.
  async function extract({ values }, passphrase) {
    const key = passphrase.length ? passphrase : new TextEncoder().encode(NO_PASSPHRASE);
    const byte = randomBytes(new Uint8Array(await crypto.subtle.digest('SHA-1', key))), order = shuffled(values.length, byte);
    let at = 0;
    function bit() {
      while (at < order.length) {
        const place = order[at++], value = values[place];
        if (value && place % 64) return value > 0 ? value & 1 : 1 - (value & 1);
      }
      return -1;
    }
    let head = 0;
    for (let i = 0; i < 32; i++) head |= bit() << i;
    for (let shift = 0; shift < 32; shift += 8) head ^= byte() << shift;
    const size = (head >> 24) % 32, length = head & 0x7fffff;
    if (size < 0 || size > MOST_BITS || !length || length > values.length / 8) return null;

    // `size` bits are the sum of the places, from 1, of those that are 1 in a group.
    const out = new Uint8Array(length), group = size ? (1 << size) - 1 : 1;
    let held = 0, many = 0;
    for (let n = 0; n < length;) {
      let sum = 0;
      for (let place = 1; place <= group; place++) {
        const one = bit();
        if (one < 0) return null;
        if (one) sum ^= place;
      }
      for (let i = 0; i < (size || 1) && n < length; i++) {
        held |= (sum >> i & 1) << many++;
        if (many < 8) continue;
        out[n++] = held ^ byte();
        held = many = 0;
      }
    }
    return { output: out };
  }

  self.forensicsF5 = { extract };
})();
