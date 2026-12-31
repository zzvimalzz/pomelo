// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs the classic scripts of a window's page under plain Node, in the order given, and returns the `window` they filled in. Only for
// scripts that touch nothing but `window` and what is handed to them. Also runs the scripts of a page's worker.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { Worker } = require('worker_threads');

const loadPageScripts = (...files) => loadPageScriptsWith({}, ...files);
// more: what the scripts find beside the usual names.
function loadPageScriptsWith(more, ...files) {
  const window = {}, self = window;
  for (const file of files) vm.runInNewContext(fs.readFileSync(path.resolve(file), 'utf8'), { window, self, JSON, Array, Float32Array, Uint8Array, Uint32Array, Map, WeakMap, Set, Number, Math, DataView, TextDecoder, atob, performance, Blob, Response, ReadableStream, CompressionStream, DecompressionStream, ...more });
  return window;
}

// A worker that has read the scripts in the order given.
function pageWorker(...files) {
  const start = `const { parentPort } = require('worker_threads'); globalThis.self = globalThis; self.importScripts = () => {}; self.postMessage = (...sent) => parentPort.postMessage(...sent); parentPort.on('message', (data) => self.onmessage({ data }));`;
  return new Worker([start, ...files.map((file) => fs.readFileSync(path.resolve(file), 'utf8'))].join('\n'), { eval: true });
}

// The page's Worker, on a thread of Node, whatever file it is asked for.
const PageWorker = (...files) => class {
  constructor() {
    this.thread = pageWorker(...files);
    this.thread.on('message', (data) => this.onmessage({ data }));
  }
  postMessage(...sent) { this.thread.postMessage(...sent); }
  terminate() { this.thread.terminate(); }
};

// Resolves its first answer to the messages, or 'late'.
function askWorker(files, messages, ms = 60000) {
  const worker = pageWorker(...files);
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => resolve('late'), ms);
    worker.on('message', (answer) => { clearTimeout(late); resolve(answer); });
    worker.on('error', reject);
    for (const message of messages) worker.postMessage(message);
  }).finally(() => worker.terminate());
}

module.exports = { loadPageScripts, loadPageScriptsWith, pageWorker, PageWorker, askWorker };
