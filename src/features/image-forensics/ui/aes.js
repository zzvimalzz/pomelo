// SPDX-License-Identifier: AGPL-3.0-or-later
// AES as a locked ZIP uses it. Web Crypto counts the blocks from the other end and has no keys of 192 bits. Adds forensicsAes.
(() => {
  const twice = (x) => x << 1 ^ (x >> 7) * 0x11b, turned = (x, by) => (x >>> by | x << 32 - by) >>> 0, rolled = (x, by) => (x << by | x >> 8 - by) & 255;
  const SWAP = new Uint8Array(256);
  for (let power = 1, inverse = 1, done = false; !done; done = power === 1) {
    power ^= twice(power);
    for (const by of [1, 2, 4]) inverse ^= inverse << by & 255;
    if (inverse & 128) inverse ^= 9;
    SWAP[power] = [1, 2, 3, 4].reduce((sum, by) => sum ^ rolled(inverse, by), inverse) ^ 0x63;
  }
  SWAP[0] = 0x63;
  const MIX = [0, 8, 16, 24].map((by) => Uint32Array.from(SWAP, (x) => turned(twice(x) << 24 | x << 16 | x << 8 | twice(x) ^ x, by)));

  function expand(key) {
    const n = key.length / 4, words = new Uint32Array(4 * (n + 7)), view = new DataView(key.buffer, key.byteOffset, key.length);
    const swapped = (x) => SWAP[x >>> 24] << 24 | SWAP[x >>> 16 & 255] << 16 | SWAP[x >>> 8 & 255] << 8 | SWAP[x & 255];
    for (let i = 0, round = 1; i < words.length; i++) {
      if (i < n) { words[i] = view.getUint32(i * 4); continue; }
      let last = words[i - 1];
      if (i % n === 0) { last = swapped(turned(last, 24)) ^ round << 24; round = twice(round); } else if (n > 6 && i % n === 4) last = swapped(last);
      words[i] = words[i - n] ^ last;
    }
    return words;
  }

  // Encrypts one block, four numbers of 32 bits, in its place. words: what expand gives.
  function encrypt(words, block) {
    const [m0, m1, m2, m3] = MIX, last = words.length - 4;
    let a = block[0] ^ words[0], b = block[1] ^ words[1], c = block[2] ^ words[2], d = block[3] ^ words[3];
    for (let at = 4; at < last; at += 4) {
      const e = m0[a >>> 24] ^ m1[b >>> 16 & 255] ^ m2[c >>> 8 & 255] ^ m3[d & 255] ^ words[at], f = m0[b >>> 24] ^ m1[c >>> 16 & 255] ^ m2[d >>> 8 & 255] ^ m3[a & 255] ^ words[at + 1];
      const g = m0[c >>> 24] ^ m1[d >>> 16 & 255] ^ m2[a >>> 8 & 255] ^ m3[b & 255] ^ words[at + 2], h = m0[d >>> 24] ^ m1[a >>> 16 & 255] ^ m2[b >>> 8 & 255] ^ m3[c & 255] ^ words[at + 3];
      a = e; b = f; c = g; d = h;
    }
    const end = (p, q, r, s, word) => (SWAP[p >>> 24] << 24 | SWAP[q >>> 16 & 255] << 16 | SWAP[r >>> 8 & 255] << 8 | SWAP[s & 255]) ^ word;
    block[0] = end(a, b, c, d, words[last]); block[1] = end(b, c, d, a, words[last + 1]); block[2] = end(c, d, a, b, words[last + 2]); block[3] = end(d, a, b, c, words[last + 3]);
  }

  // Opens what a ZIP locked with `key`, whose blocks are counted from 1, the lowest byte first.
  function unlock(key, data) {
    const words = expand(key), out = new Uint8Array(data.length), block = new Uint32Array(4), number = new DataView(new ArrayBuffer(4));
    for (let at = 0, count = 1; at < data.length; at += 16, count++) {
      number.setUint32(0, count, true);
      block.fill(0);
      block[0] = number.getUint32(0);
      encrypt(words, block);
      for (let i = 0, most = Math.min(16, data.length - at); i < most; i++) out[at + i] = data[at + i] ^ block[i >> 2] >>> 24 - 8 * (i & 3);
    }
    return out;
  }

  self.forensicsAes = { expand, encrypt, unlock };
})();
