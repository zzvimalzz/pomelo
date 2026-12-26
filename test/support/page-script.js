// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs the classic scripts of a window's page under plain Node, in the order given, and returns the `window` they filled in. Only for
// scripts that touch nothing but `window`.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPageScripts(...files) {
  const window = {}, self = window;
  for (const file of files) vm.runInNewContext(fs.readFileSync(path.resolve(file), 'utf8'), { window, self, JSON, Array, Float32Array, Uint8Array, Uint32Array, Map, WeakMap, Set, Number, Math, DataView, TextDecoder, atob, performance, Blob, Response, ReadableStream, CompressionStream, DecompressionStream });
  return window;
}

module.exports = { loadPageScripts };
