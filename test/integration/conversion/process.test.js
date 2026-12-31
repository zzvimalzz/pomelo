// SPDX-License-Identifier: AGPL-3.0-or-later
// The conversion process, started for real: requests and answers, printing (which it asks the main process for), cancelling, a
// crash, and that the main process loads none of the conversion libraries.
//   npx electron test/integration/conversion/process.test.js
const { app, BrowserWindow, nativeImage, utilityProcess } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { execFileSync } = require('child_process');
const conversion = require('../../../src/features/conversion');
const { createConverter } = require('../../../src/app/converter');
const { sleep } = require('../../../src/shared/node/fs');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

app.on('window-all-closed', () => {});

// A 24-bit BMP: orange, with noise when `noisy`, so that it takes a while to compress.
function bmp(width, height, noisy = false) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const b = Buffer.alloc(54 + row * height);
  b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14); b.writeInt32LE(width, 18); b.writeInt32LE(height, 22);
  b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  let seed = 1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    seed = (seed * 16807) % 2147483647;
    b.set([noisy ? seed & 255 : 31, noisy ? (seed >> 8) & 255 : 138, noisy ? (seed >> 16) & 255 : 255], 54 + y * row + x * 3);
  }
  return b;
}

const within = (ms, promise) => Promise.race([promise, sleep(ms)]);
const failure = (promise) => promise.then(() => null, (e) => e);

app.whenReady().then(async () => {
  const dir = tmp.dir('process');
  const f = (n) => path.join(dir, n);
  const lines = [];
  const sent = [];
  let forked;
  let forks = 0;
  let engines = {};
  const converter = createConverter({
    fork: () => {
      forks++;
      forked = utilityProcess.fork(conversion.workerFile);
      const post = forked.postMessage.bind(forked);
      forked.postMessage = (message) => { sent.push(structuredClone(message)); post(message); };
      return forked;
    },
    getEngines: () => engines, print: conversion.htmlToPdf, log: (...parts) => lines.push(parts.join(' ')),
  });
  fs.writeFileSync(f('orange.bmp'), bmp(60, 40));
  fs.writeFileSync(f('big.bmp'), bmp(3000, 2000, true));
  fs.writeFileSync(f('page.html'), '<h1>Printed by the main process</h1>');
  fs.writeFileSync(f('empty.txt'), '');

  console.log('requests');
  expect('nothing is started before the first request', forks === 0);
  const [png] = await converter.convertFile(f('orange.bmp'), 'png');
  expect('a BMP is converted', fs.statSync(png).size > 0);
  const picture = await converter.readImage(f('orange.bmp'), { maxEdge: 1000 });
  expect('a picture is decoded to its pixels', picture.width === 60 && picture.height === 40 && Array.from(picture.data.subarray(0, 4)).join() === '255,138,31,255' && picture.density === 96, Array.from(picture.data.subarray(0, 4)).join());
  await converter.writeImage(picture.data, f('written.jpg'), 'jpg', { width: 60, height: 40 });
  expect('and pixels are written as a picture', fs.readFileSync(f('written.jpg')).subarray(0, 2).toString('hex') === 'ffd8');
  const [printed] = await converter.convertFile(f('page.html'), 'pdf');
  expect('a page is printed to a PDF', fs.readFileSync(printed).subarray(0, 5).toString() === '%PDF-');
  expect('whose pages can be counted', await converter.countPages(printed) === 1);
  const cover = nativeImage.createFromBuffer(Buffer.from(await converter.coverOf(printed, 320))).getSize();
  expect('and whose first page can be drawn small', Math.max(cover.width, cover.height) === 320, JSON.stringify([cover.width, cover.height]));
  expect('a file that is no PDF has no cover', await failure(converter.coverOf(__filename, 320)));
  expect('and which needs no password', await converter.probeLocked(printed) === null);
  expect('one process serves them all', forks === 1);
  expect('its log lines arrive', lines.some((l) => l.startsWith('converted bmp to png')) && lines.some((l) => l.startsWith('conversion process ready after')));

  console.log('a document cannot call out or show another file');
  let calls = 0;
  const server = http.createServer((_req, res) => { calls++; res.end(); }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const web = `http://127.0.0.1:${server.address().port}`;
  const page = (name, html) => { fs.writeFileSync(f(name), `<h1>Mine</h1>${html}`); return f(name); };
  const convert = async (src, to) => (await converter.convertFile(src, to, { outDir: dir }))[0];
  for (const [what, img] of [['no quotes', `<img src=${web}/a.png>`], ['a space first', `<img src=" ${web}/a.png">`], ['a tag that seems to end early', `<img alt=">" src="${web}/a.png">`]]) {
    await failure(convert(page('web.html', img), 'docx'));
    expect(`html -> docx, a web picture with ${what}: no request`, calls === 0, `${calls} request(s)`);
  }
  const { files } = await require('jszip').loadAsync(fs.readFileSync(await convert(page('inline.html', `<img src="data:image/png;base64,${fs.readFileSync(png, 'base64')}">`), 'docx')));
  expect('html -> docx keeps a picture that is part of the page', Object.keys(files).some((name) => /^word\/media\/.+/.test(name)));
  fs.writeFileSync(f('other.txt'), 'OTHERFILE');
  for (const [what, html] of [['a frame', '<iframe src="other.txt"></iframe>'], ['an object', '<object data="other.txt"></object>'], ['a page that moves on', '<meta http-equiv="refresh" content="0;url=other.txt">']]) {
    const text = fs.readFileSync(await convert(await convert(page('other.html', html), 'pdf'), 'txt'), 'utf8');
    expect(`html -> pdf, ${what} does not show another file`, text.includes('Mine') && !text.includes('OTHERFILE'), text.trim());
  }
  await convert(page('web.html', `<meta http-equiv="refresh" content="0;url=${web}/"><img src="${web}/a.png"><link rel="stylesheet" href="${web}/a.css">`), 'pdf');
  expect('html -> pdf: no request', calls === 0, `${calls} request(s)`);
  server.close();
  const pictures = async (src) => fs.readFileSync(await convert(src, 'pdf'), 'latin1').split('/Width 60').length - 1;          // the BMP's width: the icon for a missing picture is an image too
  expect('html -> pdf shows a picture next to the page', await pictures(page('near.html', `<img src="${path.basename(png)}">`)) === 1);
  const share = `\\\\127.0.0.1\\${dir[0]}$${dir.slice(2)}`;
  if (fs.existsSync(share)) {
    page('far.html', `<img src="${share}\\${path.basename(png)}">`);
    expect('but not one on a network share', await pictures(f('far.html')) === 0);
    expect('unless the page is on that share too', await pictures(path.join(share, 'far.html')) === 1);
  } else console.log('  this PC does not share its own drive: skipped');

  console.log('failures keep their words');
  const empty = await failure(converter.convertFile(f('empty.txt'), 'pdf'));
  expect('a conversion\'s message', empty?.message === 'This file is empty', empty?.message);
  const large = await failure(converter.readImage(f('big.bmp'), { maxEdge: 2999 }));
  expect('and the code of a picture that is too large', large?.code === 'TOO_LARGE');
  const relative = await failure(converter.countPages('page.pdf'));
  expect('a path that is not absolute is refused', relative?.message === 'bad request', relative?.message);
  const odd = await failure(converter.convertFile(f('orange.bmp'), 'jpg', { level: 9 }));
  expect('and so is a Compress level that is not 1 to 5', odd?.message === 'bad request', odd?.message);
  fs.writeFileSync(f('noise.bmp'), bmp(300, 200, true));
  const [noise] = await converter.convertFile(f('noise.bmp'), 'jpg');
  const [low] = await converter.convertFile(noise, 'compress', { level: 1 });
  const [balanced] = await converter.convertFile(noise, 'compress', { level: 3 });
  expect(`the level reaches the engine: level 1 gives ${fs.statSync(low).size} bytes, level 3 ${fs.statSync(balanced).size}`, fs.statSync(low).size < fs.statSync(balanced).size);
  await failure(converter.checkPassword(f('orange.bmp'), Buffer.from('secret')));
  const secret = sent.at(-1).args[1];
  expect('a password is sent without the memory around it', Buffer.from(secret).toString() === 'secret' && secret.buffer.byteLength === 6, `${secret.buffer.byteLength} bytes`);

  console.log('a refusal that offers a copy');
  const found = conversion.detectEngines();
  if (found.pdf) {
    execFileSync(found.pdf, ['-W', 'ignore', path.join(__dirname, '..', '..', 'support', 'compress-pdf.py'), 'make', 'pdfa', f('archive.pdf')], { windowsHide: true, timeout: 120000 });
    engines = found;
    const refused = await failure(converter.convertFile(f('archive.pdf'), 'compress'));
    expect('says what the copy would lose', refused?.plainCopy === 'pdfa', refused?.message);
    const copy = await failure(converter.convertFile(f('archive.pdf'), 'compress', { plainCopy: true }));
    expect('and the request for the copy gets through', copy === null || copy.message !== 'bad request', copy?.message);
    engines = {};
  } else console.log('  PDF engine not installed: skipped');

  console.log('cancelling');
  const stop = new AbortController();
  const cancelled = failure(converter.convertFile(f('big.bmp'), 'avif', { signal: stop.signal }));
  expect('the app knows it is busy', converter.busy());
  await sleep(100);
  stop.abort();
  expect('a cancelled conversion says so', (await cancelled)?.name === 'CancelledError');
  expect('and leaves no file', !fs.existsSync(f('big.avif')));
  expect('and nothing is left running', !converter.busy());

  console.log('a page that never finishes printing');
  const { loadFile } = BrowserWindow.prototype;
  BrowserWindow.prototype.loadFile = () => new Promise(() => {});
  const windows = () => BrowserWindow.getAllWindows().length;
  const until = async (done) => { for (let i = 0; i < 100 && !done(); i++) await sleep(50); return done(); };
  const wait = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => wait(fn, ms >= 600000 ? 300 : ms, ...rest);
  const slow = await within(5000, failure(conversion.htmlToPdf('<p>Slow</p>', f('slow.pdf'))));
  global.setTimeout = wait;
  expect('is stopped at the time limit, and its window goes', slow?.message === 'This file took too long and was stopped' && windows() === 0, `${slow?.message}, ${windows()} window(s)`);
  BrowserWindow.prototype.loadFile = function () { this.webContents.printToPDF = () => Promise.reject(new Error('Failed to generate PDF: Printing failed')); return Promise.resolve(); };
  const endless = await within(5000, failure(converter.convertFile(page('endless.html', ''), 'pdf')));
  expect('one that is too long to print says so', endless?.message === 'This document is too long for one PDF. Split it and try again', endless?.message);
  BrowserWindow.prototype.loadFile = () => new Promise(() => {});
  const quit = new AbortController();
  const unprinted = failure(converter.convertFile(page('cancelled.html', ''), 'pdf', { signal: quit.signal }));
  expect('its window is there while it prints', await until(() => windows() === 1));
  quit.abort();
  expect('cancelling ends it', (await within(5000, unprinted))?.name === 'CancelledError' && windows() === 0 && !fs.existsSync(f('cancelled.pdf')), `${windows()} window(s)`);
  const orphan = failure(converter.convertFile(f('cancelled.html'), 'pdf'));
  await until(() => windows() === 1);
  process.kill(forked.pid);
  await orphan;
  expect('and so does the end of the process that asked for it', await until(() => windows() === 0), `${windows()} window(s)`);
  BrowserWindow.prototype.loadFile = loadFile;
  for (const win of BrowserWindow.getAllWindows()) win.destroy();

  console.log('a process that dies');
  const alreadyForked = forks;
  const dying = failure(converter.convertFile(f('big.bmp'), 'avif'));
  await sleep(100);
  process.kill(forked.pid);
  expect('fails what it was doing', (await dying)?.message === 'The conversion stopped unexpectedly. Try again');
  await converter.convertFile(f('orange.bmp'), 'jpg');
  expect('and the next request starts another', forks === alreadyForked + 2);

  console.log('a process with nothing to do');
  const idler = createConverter({ fork: () => { forks++; return (forked = utilityProcess.fork(conversion.workerFile)); }, getEngines: () => engines, print: conversion.htmlToPdf, log: (...parts) => lines.push(parts.join(' ')), idleMs: 300 });
  const before = forks;
  const long = idler.convertFile(f('big.bmp'), 'webp');
  await idler.countPages(printed);
  await long;
  await idler.countPages(printed);
  expect('stays while there is work', forks === before + 1);
  const ended = new Promise((resolve) => { forked.once('exit', resolve); });
  await Promise.race([ended.then(() => { ended.done = true; }), sleep(5000)]);
  expect('ends after a while', ended.done === true);
  expect('and says so, not that it stopped unexpectedly', lines.at(-1) === 'conversion process ended: nothing to do', lines.at(-1));
  expect('and comes back for the next request', await idler.countPages(printed) === 1 && forks === before + 2);
  await within(5000, new Promise((resolve) => { forked.once('exit', resolve); }));
  idler.wake();
  const woken = forked;
  expect('the wheel starts it ahead of a request, which then uses it', forks === before + 3 && await idler.countPages(printed) === 1 && forked === woken);
  await within(5000, new Promise((resolve) => { forked.once('exit', resolve); }));
  expect('and it ends again', lines.at(-1) === 'conversion process ended: nothing to do', lines.at(-1));
  idler.stop();

  console.log('cancelling a long PDF');
  fs.writeFileSync(f('book.html'), '<h1 style="break-after: page">Page</h1>'.repeat(39) + '<h1>Page</h1>');
  await converter.convertFile(f('book.html'), 'pdf');
  const halt = new AbortController();
  const drawn = failure(converter.convertFile(f('book.pdf'), 'png', { signal: halt.signal, onProgress: (p) => { if (p > 0.1) halt.abort(); } }));
  const folder = f('book (PNG)');
  expect('the pages stop being drawn', (await drawn)?.name === 'CancelledError' && lines.some((l) => l.startsWith('cancelled converting pdf to png')));
  expect('and the pictures made so far are deleted', !fs.existsSync(folder));
  const sheets = await converter.convertFile(f('book.pdf'), 'png');
  expect('uncancelled, each page is a picture, in order', sheets.length === 40 && sheets.every((p, i) => p === path.join(folder, `book-${i + 1}.png`) && fs.existsSync(p)), sheets.length);

  const heavy = ['sharp', 'pdf-lib', 'docx', 'xlsx', '@napi-rs', 'pdfjs-dist'].filter((name) => Object.keys(require.cache).some((file) => file.includes(`node_modules${path.sep}${name}${path.sep}`)));
  expect('the main process loaded no conversion library', !heavy.length, heavy.join());

  const { pid } = forked;
  converter.stop();
  await sleep(500);
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  expect('stopping ends the process', !alive);
  finish();
}).catch((e) => { console.log(e.stack); finish(1); });
