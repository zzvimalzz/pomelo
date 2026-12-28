// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that looks at the numbers a JPG is made of for the traces of a message that was written into them one after the other (chi-square of the
// pairs that differ in their lowest bit). First it gets { bytes }, then { id }. It answers { id, answer }: { even } or { off }.
self.importScripts('jpg-rows.js');
(() => {
  // A photo stays under .01 at one of these at least. A message of 200 bytes goes over it at both.
  const AT = [800, 1600], EVEN = .01, ENOUGH = 10;

  // The chance of a chi-square this high, by Wilson and Hilferty.
  function chance(chi, degrees) {
    const spread = 2 / (9 * degrees), z = (Math.cbrt(chi / degrees) - 1 + spread) / Math.sqrt(spread), t = 1 / (1 + .2316419 * Math.abs(z));
    const tail = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? tail : 1 - tail;
  }

  function evenness(counts) {
    let chi = 0, pairs = 0;
    for (const [value, count] of counts) {
      if (value & 1 && counts.has(value - 1)) continue;
      const other = counts.get(value ^ 1) ?? 0;
      if (count + other < ENOUGH) continue;
      chi += (count - other) ** 2 / (count + other);
      pairs++;
    }
    return pairs > 1 ? chance(chi, pairs) : 0;
  }

  function look(bytes) {
    const counts = new Map(), even = [];
    let used = 0;
    const found = self.forensicsJpg.follow(bytes, (bits, size) => {
      const value = bits < 1 << size - 1 ? bits - (1 << size) + 1 : bits;
      if (value === 1) return false;
      counts.set(value, (counts.get(value) ?? 0) + 1);
      if (AT.includes(++used)) even.push(evenness(counts));
      return used === AT.at(-1);
    });
    if (!found) return { off: 'Not for this JPG' };
    return { even: even.length === AT.length && even.every((one) => one > EVEN) };
  }

  let bytes;
  self.onmessage = ({ data }) => {
    if (data.bytes) bytes = new Uint8Array(data.bytes);
    else self.postMessage({ id: data.id, answer: look(bytes) });
  };
})();
