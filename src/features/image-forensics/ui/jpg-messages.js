// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that takes out what a program hid in the numbers of a JPG. First it gets { bytes }, then { id, method, input }. It answers { id, answer }:
// { output, marked } with the bytes or null and whether the file says that they are there, or { off } with the kind of JPG that cannot be read.
self.importScripts('jpg-rows.js', 'outguess.js', 'jsteg.js', 'f5.js');
(() => {
  const METHODS = { OutGuess: self.forensicsOutGuess, Jsteg: self.forensicsJsteg, F5: self.forensicsF5 }, PROGRESSIVE = 0xc2;
  let numbers = null, off = 'this JPG';

  self.onmessage = async ({ data: { bytes, id, method, input } }) => {
    if (bytes) {
      const picture = new Uint8Array(bytes);
      self.forensicsJpg.walk(picture, (marker) => { if (marker === PROGRESSIVE) off = 'a progressive JPG'; });
      try { numbers = self.forensicsJpg.numbers(picture); } catch { numbers = null; }
      return;
    }
    const found = numbers && await METHODS[method].extract(numbers, input).catch(() => null);
    input.fill(0);
    self.postMessage({ id, answer: numbers ? found ?? { output: null } : { off } });
  };
})();
