// SPDX-License-Identifier: AGPL-3.0-or-later
// The app's side of the conversion process: starts it when something first needs it, sends it each request and settles the request
// with the answer. A process that dies fails what it was doing, and the next request starts a new one.
const path = require('path');
const { killTreeNow } = require('#shared/node/process');

// fork(): start conversion's worker.js as a utility process. getEngines(): the engines found, sent with every request, so one that
// was installed meanwhile is used. print(html, out, options): print a page to a PDF, which needs a window, until options.signal stops it. log(...). idleMs: how long
// the process is kept once it has nothing to do. It starts again in under 0.1 s, and ending it gives back what its libraries still hold.
function createConverter({ fork, getEngines, print, log, idleMs = 20000 }) {
  let child = null;
  let idleTimer = null;
  let requests = 0;
  const waiting = new Map();       // request id -> { resolve, reject, onProgress }

  // prints: the AbortController of each page this process is waiting for, by its number.
  async function printFor(from, prints, { print: number, html, out, options }) {
    const stopper = new AbortController();
    prints.set(number, stopper);
    let error;
    try {
      if (typeof html !== 'string' || typeof out !== 'string' || !path.isAbsolute(out)) throw new Error('bad request');
      await print(html, out, { landscape: options?.landscape === true, src: typeof options?.src === 'string' ? options.src : undefined, signal: stopper.signal });
    } catch (e) {
      error = e.message;
    }
    prints.delete(number);
    if (from === child) from.postMessage({ printed: number, error });
  }

  function receive(from, prints, message) {
    if (typeof message?.log === 'string') return log(message.log);
    if (Number.isInteger(message?.print)) return printFor(from, prints, message);
    if (Number.isInteger(message?.stopPrint)) return prints.get(message.stopPrint)?.abort();
    const request = waiting.get(message?.id);
    if (!request) return;
    if ('progress' in message) {
      if (Number.isFinite(message.progress)) request.onProgress?.(message.progress);
      return;
    }
    waiting.delete(message.id);
    restLater();
    if (message.error) request.reject(Object.assign(new Error(), message.error));
    else request.resolve(message.value);
  }

  function restLater() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!child || waiting.size) return;
      const resting = child;
      child = null;
      resting.kill();
      log('conversion process ended: nothing to do');
    }, idleMs);
  }

  // Called when the wheel opens, so that the process is up by the time a format is chosen.
  function wake() {
    child ??= start();
    restLater();
  }

  function start() {
    const started = fork();
    const prints = new Map();
    started.on('message', (message) => receive(started, prints, message));
    started.once('exit', (code) => {
      for (const stopper of prints.values()) stopper.abort();
      if (started !== child) return;          // stopped on purpose
      child = null;
      log('conversion process ended with code', code);
      for (const request of waiting.values()) request.reject(new Error('The conversion stopped unexpectedly. Try again'));
      waiting.clear();
    });
    return started;
  }

  function call(op, args, { onProgress, signal } = {}) {
    if (signal?.aborted) return Promise.reject(Object.assign(new Error('Cancelled'), { name: 'CancelledError' }));
    wake();
    const id = ++requests;
    const cancel = () => child?.postMessage({ cancel: id });
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject, onProgress });
      signal?.addEventListener('abort', cancel, { once: true });
      child.postMessage({ id, op, args, engines: getEngines() });
    }).finally(() => signal?.removeEventListener('abort', cancel));
  }

  // A message carries all the memory a buffer is a view of, and a small Buffer is a view of a pool it shares with others. So a
  // password is sent as a copy of its own, wiped once it has gone.
  function withSecret(secret, send) {
    const own = secret && new Uint8Array(secret);
    const sent = send(own);
    own?.fill(0);
    return sent;
  }

  // The programs the process started (LibreOffice, FFmpeg, Python) go with it.
  function stop() {
    clearTimeout(idleTimer);
    const stopping = child;
    child = null;
    if (stopping?.pid) killTreeNow(stopping.pid);
    else stopping?.kill();
  }

  return {
    convertFile: (src, to, { onProgress, signal, outDir, password, plainCopy, level } = {}) => withSecret(password, (own) => call('convertFile', [src, to, { outDir, password: own, plainCopy, level }], { onProgress, signal })),
    readImage: (src, limits) => call('readImage', [src, limits]),
    writeImage: (rgba, out, to, options) => call('writeImage', [rgba, out, to, options]),
    probeLocked: (file) => call('probeLocked', [file]).catch(() => null),     // never rejects: the conversion says what is wrong
    checkPassword: (file, password) => withSecret(password, (own) => call('checkPassword', [file, own])),
    countPages: (file) => call('countPages', [file]),
    coverOf: (file, longest) => call('coverOf', [file, longest]),
    busy: () => waiting.size > 0,
    wake,
    stop,
  };
}

module.exports = { createConverter };
