// SPDX-License-Identifier: AGPL-3.0-or-later
// How mixed the bytes from one place to another are, from 0 for one value over and over to 1 for all of them as often. For the workers.
self.forensicsMixed = (b, from, to) => {
  const counts = new Uint32Array(256), size = to - from;
  if (size < 2) return 0;
  for (let i = from; i < to; i++) counts[b[i]]++;
  let bits = 0;
  for (const count of counts) if (count) bits -= (count / size) * Math.log2(count / size);
  return bits / Math.log2(Math.min(256, size));
};
