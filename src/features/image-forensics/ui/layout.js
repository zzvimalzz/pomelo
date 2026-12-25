// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that reads the bytes of a file for the page: where its picture begins, the ribbon that draws the whole file, and the quantization
// tables of a JPG. Then it picks out the text (strings.js). It gets { bytes, end, kind }, with the end of the picture or null, and answers twice:
// { bars, tables }, then { list, kinds, words, more }. The file is hostile input.
self.importScripts('strings.js');
(() => {
  const BARS = 96;
  // A part that is a sliver of the file still has to be seen.
  const FEWEST = 6;

  const at16 = (b, at) => b[at] * 256 + b[at + 1];
  const at32 = (b, at) => at16(b, at) * 65536 + at16(b, at + 2);
  const little32 = (b, at) => at16([b[at + 3], b[at + 2]], 0) * 65536 + at16([b[at + 1], b[at]], 0);
  const name = (b, at) => String.fromCharCode(...b.subarray(at, at + 4));

  // Calls part(marker, at, next) for each part of a JPG up to its first scan, and gives where that scan begins.
  function walkJpg(b, part) {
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

  // The first part called one of `wanted` in a file made of parts with a size and a name.
  function findPart(b, first, wanted, sizeOf) {
    for (let at = first; at + 8 <= b.length;) {
      const { label, whole } = sizeOf(at);
      if (wanted.includes(label)) return at;
      if (whole < 8) return 0;
      at += whole;
    }
    return 0;
  }
  const STARTS = {
    jpg: (b) => walkJpg(b, () => {}),
    png: (b) => findPart(b, 8, ['IDAT'], (at) => ({ label: name(b, at + 4), whole: 12 + at32(b, at) })),
    webp: (b) => findPart(b, 12, ['VP8 ', 'VP8L', 'ALPH', 'ANIM'], (at) => ({ label: name(b, at), whole: 8 + little32(b, at + 4) + (little32(b, at + 4) & 1) })),
    heic: (b) => findPart(b, 0, ['mdat'], (at) => ({ label: name(b, at + 4), whole: at32(b, at) })),
    bmp: (b) => (b.length > 14 ? little32(b, 10) : 0),
  };
  STARTS.avif = STARTS.heic;

  // How mixed the bytes are, from 0 for one value over and over to 1 for all of them as often.
  function mixed(b, from, to) {
    const counts = new Uint32Array(256), size = to - from;
    if (size < 2) return 0;
    for (let i = from; i < to; i++) counts[b[i]]++;
    let bits = 0;
    for (const count of counts) if (count) bits -= (count / size) * Math.log2(count / size);
    return bits / Math.log2(Math.min(256, size));
  }

  function ribbon(b, from, end) {
    const parts = [['details', 0, from], ['picture', from, end], ['extra', end, b.length]].filter(([, a, z]) => z > a);
    const spare = BARS - parts.length * FEWEST, counts = parts.map(([, a, z]) => FEWEST + Math.floor(spare * (z - a) / b.length)), bars = [];
    if (!parts.length) return bars;
    counts[counts.indexOf(Math.max(...counts))] += BARS - counts.reduce((sum, count) => sum + count);
    parts.forEach(([part, a, z], i) => {
      for (let n = 0; n < counts[i]; n++) {
        const start = a + Math.floor((z - a) * n / counts[i]);
        bars.push({ part, height: mixed(b, start, Math.max(start + 1, a + Math.floor((z - a) * (n + 1) / counts[i]))) });
      }
    });
    return bars;
  }

  // The place in the 8 x 8 block of each number of a table, which a JPG keeps in a zigzag.
  const ZIGZAG = [];
  for (let sum = 0; sum < 15; sum++) for (let i = 0; i <= sum; i++) {
    const row = sum % 2 ? i : sum - i;
    if (row < 8 && sum - row < 8) ZIGZAG.push(row * 8 + sum - row);
  }

  // [{ name, values }]: the table of the brightness, and that of the colours when it is another one.
  function tablesOf(b) {
    const tables = new Map(), used = [];
    walkJpg(b, (marker, at, next) => {
      if (marker === 0xdb) for (let p = at; p < next;) {
        const wide = b[p] >> 4 ? 2 : 1, values = new Array(64);
        if (p + 1 + 64 * wide > next) break;
        ZIGZAG.forEach((to, i) => { values[to] = wide === 2 ? at16(b, p + 1 + i * 2) : b[p + 1 + i]; });
        tables.set(b[p] & 15, values);
        p += 1 + 64 * wide;
      }
      if (marker >= 0xc0 && marker <= 0xc2) for (let i = 0; i < b[at + 5]; i++) used.push(b[at + 8 + i * 3]);
    });
    const ids = [...new Set(used)].filter((id) => tables.has(id)).slice(0, 2);
    return ids.map((id, i) => ({ name: i ? 'Colour' : 'Brightness', values: tables.get(id) }));
  }

  self.onmessage = ({ data: { bytes, end, kind } }) => {
    const b = new Uint8Array(bytes), stop = end === null ? b.length : Math.min(end, b.length);
    self.postMessage({ bars: ribbon(b, Math.min(STARTS[kind]?.(b) || 0, stop), stop), tables: kind === 'jpg' ? tablesOf(b) : [] });
    self.postMessage(self.forensicsStrings.find(b));
  };
})();
