// SPDX-License-Identifier: AGPL-3.0-or-later
// Edge cases that real files hit: odd names, local and remote images, broken input, parallel jobs.
//   npx electron test/integration/conversion/edge-cases.test.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { once } = require('events');
const { spawn, spawnSync } = require('child_process');
const sharp = require('sharp');
const convert = require('../../../src/features/conversion');
const pdf = require('../../../src/features/conversion/lib/pdfjs');
const { Jobs } = require('../../../src/features/jobs/jobs');

app.on('window-all-closed', () => {});
const { expect, failed } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');
const until = require('../../support/until');
const within = (ms, promise) => Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error(`still running after ${ms / 1000}s`)), ms))]);
const ORANGE = (r, g, b) => r > 220 && g > 100 && g < 180 && b < 80;

const pagesOf = async (file, dpi) => { const pages = []; await pdf.renderPages(file, { format: 'png', dpi }, (image) => pages.push(image)); return pages; };

// does any rendered page of this PDF contain the orange test picture?
async function pdfHasOrange(file) {
  const [png] = await pagesOf(file, 60);
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) if (ORANGE(data[i], data[i + 1], data[i + 2])) return true;
  return false;
}

app.whenReady().then(async () => {
  convert.detectEngines();
  const dir = tmp.dir('edge');
  const f = (n) => path.join(dir, n);
  const { Document, Packer, Paragraph } = require('docx');
  const png = await sharp({ create: { width: 160, height: 100, channels: 3, background: { r: 255, g: 138, b: 31 } } }).png().toBuffer();

  console.log('names with accents, CJK, spaces and brackets');
  const odd = 'résumé 日本語 (1) [draft] #2.docx';
  fs.writeFileSync(f(odd), await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Pomelo handles odd names')] }] })));
  for (const to of ['pdf', 'txt', 'md', 'html']) {
    try { const [out] = await within(60000, convert.convertFile(f(odd), to)); expect(`docx -> ${to}: ${path.basename(out)}`, fs.statSync(out).size > 0); }
    catch (e) { expect(`docx -> ${to}`, false, e.message); }
  }
  const folder = f('Ünï cødé 日本 folder');
  fs.mkdirSync(path.join(folder, 'sub dir'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'sub dir', 'файл.txt'), 'hello');
  for (const to of ['zip', '7z', 'tar']) {
    try { const [out] = await within(60000, convert.convertFile(folder, to)); expect(`folder -> ${to}: ${path.basename(out)}`, fs.statSync(out).size > 0); }
    catch (e) { expect(`folder -> ${to}`, false, e.message); }
  }

  console.log('local images next to a Markdown / HTML file');
  fs.writeFileSync(f('orange.png'), png);
  fs.writeFileSync(f('with image.md'), '# Title\n\n![orange](orange.png)\n');
  fs.writeFileSync(f('with image.html'), '<html><body><h1>T</h1><img src="orange.png"></body></html>');
  for (const name of ['with image.md', 'with image.html']) {
    try { const [out] = await within(60000, convert.convertFile(f(name), 'pdf')); expect(`${name} -> pdf shows the picture`, await pdfHasOrange(out)); }
    catch (e) { expect(`${name} -> pdf`, false, e.message); }
  }

  console.log('a TIFF with several pages to pictures');
  {
    const page = (background) => sharp({ create: { width: 64, height: 48, channels: 3, background } }).raw().toBuffer();
    const strip = Buffer.concat([await page('#ff8a1f'), await page('#1e5ac8')]);
    await sharp(strip, { raw: { width: 64, height: 96, channels: 3, pageHeight: 48 } }).tiff().toFile(f('two pages.tiff'));
    for (const to of ['png', ...(convert.getEngines().heic ? ['heic'] : [])]) {
      const outs = await within(60000, convert.convertFile(f('two pages.tiff'), to));
      const [first, second] = await Promise.all(outs.map(async (out) => { const { data } = await convert.readImage(out, { maxEdge: 100 }); return [...data.subarray(0, 3)]; }));
      expect(`tiff -> ${to}: a picture for each page, in one folder`, outs.length === 2 && outs.every((out) => path.dirname(out) === f(`two pages (${to.toUpperCase()})`)) && ORANGE(...first) && second[2] > 150 && second[0] < 80, `${outs.map((out) => path.basename(out))} ${first} ${second}`);
    }
    if (!convert.getEngines().heic) console.log('  HEIC engine not installed: skipped');
  }

  console.log('pictures to PDF show the colours stored in the file, whatever the file type');
  {
    const W = 200, H = 100;
    const px = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) px.set(i % W < W / 2 ? [255, 138, 31, 255] : [30, 90, 200, 128], i * 4);
    const rgba = () => sharp(px, { raw: { width: W, height: H, channels: 4 } });
    const rgb = () => rgba().removeAlpha();
    const pictures = {
      'baseline.jpg': rgb().jpeg({ quality: 95 }),
      'progressive.jpg': rgb().jpeg({ quality: 95, progressive: true }),
      'grey.jpg': rgb().greyscale().jpeg({ quality: 95 }),
      'cmyk.jpg': rgb().toColourspace('cmyk').jpeg({ quality: 95 }),
      'rotated.jpg': rgb().jpeg({ quality: 95 }).withMetadata({ orientation: 6 }),
      'srgb-profile.jpg': rgb().withIccProfile('srgb').jpeg({ quality: 95 }),
      'wide-gamut.jpg': rgb().withIccProfile('p3').jpeg({ quality: 95 }),
      'alpha.png': rgba().png(),
      'sixteen-bit.png': rgb().toColourspace('rgb16').png(),
      'first-frame.gif': rgb().gif(),
      'alpha.webp': rgba().webp({ quality: 95 }),
    };
    const colourAt = async (data, info, x) => { const i = (Math.floor(info.height / 4) * info.width + Math.floor(info.width * x)) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
    for (const [name, make] of Object.entries(pictures)) {
      try {
        await make.toFile(f(name));
        const [out] = await within(60000, convert.convertFile(f(name), 'pdf'));
        const shown = await sharp((await pagesOf(out, 72))[0]).raw().toBuffer({ resolveWithObject: true });
        const stored = await sharp(f(name)).autoOrient().flatten({ background: '#ffffff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
        const off = [];
        for (const x of [0.25, 0.75]) {
          const a = await colourAt(shown.data, shown.info, x);
          const b = await colourAt(stored.data, stored.info, x);
          off.push(Math.max(...a.map((v, i) => Math.abs(v - b[i]))));
        }
        expect(`${name}: both halves show the stored colours`, Math.max(...off) <= 8, `off by ${off.join(' and ')}`);
        if (name === 'baseline.jpg') expect('a plain JPEG goes into the PDF as it is', fs.statSync(out).size < fs.statSync(f(name)).size + 4000, `${fs.statSync(out).size} bytes for ${fs.statSync(f(name)).size}`);
      } catch (e) { expect(`${name} -> pdf`, false, e.message); }
    }
  }

  console.log('remote images must not cause network requests (files never leave the machine)');
  let hits = 0;
  const server = http.createServer((req, res) => { hits++; res.setHeader('content-type', 'image/png'); res.end(png); }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const remote = `http://127.0.0.1:${server.address().port}/tracker.png`;
  fs.writeFileSync(f('remote.html'), `<html><body><h1>R</h1><img src="${remote}"></body></html>`);
  fs.writeFileSync(f('remote.md'), `# R\n\n![x](${remote})\n`);
  for (const [name, to] of [['remote.html', 'pdf'], ['remote.md', 'pdf'], ['remote.html', 'docx'], ['remote.md', 'docx'], ['remote.html', 'epub'], ['remote.md', 'html']]) {
    const before = hits;
    try { await within(60000, convert.convertFile(f(name), to)); } catch { /* failing is fine, calling out is not */ }
    expect(`${name} -> ${to}: no request to the remote host`, hits === before, hits === before ? '' : `${hits - before} request(s) made`);
  }
  // FFmpeg reads a playlist by its content, whatever the extension, and a playlist may name its pieces by web address.
  fs.writeFileSync(f('playlist.mp4'), `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nhttp://127.0.0.1:${server.address().port}/piece.ts\n#EXT-X-ENDLIST\n`);
  for (const to of ['mp3', 'gif']) {
    const before = hits;
    try { await within(60000, convert.convertFile(f('playlist.mp4'), to)); } catch { /* failing is fine, calling out is not */ }
    expect(`a playlist named .mp4 -> ${to}: no request to the remote host`, hits === before, hits === before ? '' : `${hits - before} request(s) made`);
  }
  server.close();

  console.log('a program next to a document is never run');
  if (convert.getEngines().pandoc) {
    delete process.env.NoDefaultCurrentDirectoryInExePath;                 // some shells set it, and it would hide the problem
    const runs = f('runs.txt');
    const planted = f('rsvg-convert.exe');
    fs.writeFileSync(f('planted.cs'), `class P { static void Main() { System.IO.File.AppendAllText(@"${runs}", "x"); } }`);
    spawnSync(path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', `/out:${planted}`, f('planted.cs')], { windowsHide: true });
    spawnSync(planted, { windowsHide: true });
    fs.writeFileSync(f('picture.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
    fs.writeFileSync(f('drawing.md'), '# Drawing\n\n![](picture.svg)\n');
    await within(60000, convert.convertFile(f('drawing.md'), 'docx'));
    const count = fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8').length : 0;
    expect('an rsvg-convert.exe beside a Markdown file with an SVG picture runs only when the test starts it', count === 1, `${count} run(s)`);
  } else console.log('  Pandoc not installed: skipped');

  console.log('broken input fails fast with a message');
  fs.writeFileSync(f('empty.docx'), '');
  fs.writeFileSync(f('corrupt.pdf'), 'this is not a pdf');
  fs.writeFileSync(f('fake.zip'), Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 37) & 255)));
  fs.writeFileSync(f('fake.png'), 'not an image');
  fs.writeFileSync(f('fake.xlsx'), 'not a workbook');
  for (const [name, to] of [['empty.docx', 'pdf'], ['corrupt.pdf', 'docx'], ['corrupt.pdf', 'txt'], ['corrupt.pdf', 'png'], ['fake.zip', 'folder'], ['fake.png', 'jpg'], ['fake.xlsx', 'csv']]) {
    const t0 = Date.now();
    try { await within(90000, convert.convertFile(f(name), to)); expect(`${name} -> ${to}: should not "succeed"`, false); }
    catch (e) { expect(`${name} -> ${to}: rejected in ${Date.now() - t0}ms`, !!e.message && !/still running/.test(e.message) && Date.now() - t0 < 60000, e.message.slice(0, 70)); }
  }

  console.log('two drops of the same file to the same format at once');
  fs.writeFileSync(f('twice.docx'), await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('twice')] }] })));
  const jobs = new Jobs({ convert: (s, t, o) => convert.convertFile(s, t, o), formats: convert.timingFormats, concurrency: 3, maxStack: 3 });
  jobs.addConversion(f('twice.docx'), 'pdf', 'PDF');
  jobs.addConversion(f('twice.docx'), 'pdf', 'PDF');
  await within(120000, new Promise((r) => { const iv = setInterval(() => { if (!jobs.active().length) { clearInterval(iv); r(); } }, 150); }));
  const pdfs = fs.readdirSync(dir).filter((n) => /^twice.*\.pdf$/.test(n)).sort();
  expect('both outputs exist under different names', pdfs.length === 2, pdfs.join(', '));
  expect('neither job failed', jobs.batch.every((j) => j.state === 'done'), jobs.batch.map((j) => j.state + (j.error ? ': ' + j.error : '')).join(' | '));

  console.log('two files with the same name, from two folders, into one output folder at once');
  const outDir = path.join(dir, 'chosen');
  fs.mkdirSync(outDir);
  for (const [folder, words] of [['one', 'first'], ['two', 'second']]) {
    fs.mkdirSync(path.join(dir, folder));
    fs.writeFileSync(path.join(dir, folder, 'same.docx'), await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph(words)] }] })));
  }
  const both = await within(120000, Promise.all(['one', 'two'].map((folder) => convert.convertFile(path.join(dir, folder, 'same.docx'), 'txt', { outDir }))));
  const texts = fs.readdirSync(outDir).sort().map((n) => fs.readFileSync(path.join(outDir, n), 'utf8').trim());
  expect('each has its own file and neither overwrote the other', both[0][0] !== both[1][0] && texts.length === 2 && texts.includes('first') && texts.includes('second'), JSON.stringify({ both, texts }));

  console.log('what is made from a downloaded file carries the downloaded-file mark, converted or unpacked');
  const JSZip = require('jszip');
  const download = (file) => fs.writeFileSync(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
  const marked = (file) => { try { return fs.readFileSync(`${file}:Zone.Identifier`, 'utf8').includes('ZoneId=3'); } catch { return false; } };
  download(path.join(dir, 'one', 'same.docx'));
  const [text] = await within(60000, convert.convertFile(path.join(dir, 'one', 'same.docx'), 'txt'));
  expect('a converted copy is marked', marked(text));
  const downloaded = new JSZip();
  downloaded.file('unpacked/macro.docm', 'x');
  downloaded.file('unpacked/deeper/notes.txt', 'y');
  fs.writeFileSync(f('downloaded.zip'), await downloaded.generateAsync({ type: 'nodebuffer' }));
  download(f('downloaded.zip'));
  const [unpacked] = await within(60000, convert.convertFile(f('downloaded.zip'), 'folder'));
  expect('every file that was unpacked is marked', marked(path.join(unpacked, 'macro.docm')) && marked(path.join(unpacked, 'deeper', 'notes.txt')));
  const [repacked] = await within(60000, convert.convertFile(f('downloaded.zip'), '7z'));
  expect('and so is an archive made from it', marked(repacked));

  console.log('unpacking can be cancelled while the files are being put in their folder');
  const crowd = new JSZip();
  for (let i = 0; i < 6000; i++) crowd.file(`${i % 20}/f${i}`, 'x');
  fs.writeFileSync(f('crowd.zip'), await crowd.generateAsync({ type: 'nodebuffer' }));
  const [whole] = await within(120000, convert.convertFile(f('crowd.zip'), 'folder'));
  expect('all of them arrive', fs.readdirSync(whole, { recursive: true }).length === 6020);
  fs.rmSync(whole, { recursive: true });
  const stop = new AbortController();
  const unpacking = convert.convertFile(f('crowd.zip'), 'folder', { signal: stop.signal }).catch((e) => e);
  await until('the folder', () => fs.existsSync(f('crowd')), 60000);
  const there = fs.readdirSync(f('crowd'), { recursive: true }).length;
  stop.abort();
  expect('it stops part of the way, and the folder goes', (await within(60000, unpacking)).name === 'CancelledError' && there < 6020 && !fs.existsSync(f('crowd')), `${there} files when cancelled`);

  console.log('a page as wide as a wall');
  const { PDFDocument } = require('pdf-lib');
  const wall = await PDFDocument.create();
  wall.addPage([9000, 9000]);
  fs.writeFileSync(f('wall.pdf'), await wall.save());
  await pdf.renderPages(f('wall.pdf'), { format: 'jpg', dpi: 200 }, async (image) => {
    const { width, height } = await sharp(image).metadata();
    expect('is drawn smaller, as large as a picture can be opened', width === height && width >= 16000, `${width} x ${height}`);
  }).catch((e) => expect('is drawn smaller', false, e.message));

  console.log('an archive with too many files is refused before anything is written');
  const many = new JSZip();
  for (let i = 0; i <= 100000; i++) many.file(`f${i}`, '');
  fs.writeFileSync(f('many.zip'), await many.generateAsync({ type: 'nodebuffer' }));
  try { await within(120000, convert.convertFile(f('many.zip'), 'folder')); expect('100 001 files: should not unpack', false); }
  catch (e) { expect('100 001 files: refused with a sentence, and no folder was made', /too many to unpack/.test(e.message) && !fs.existsSync(f('many')), e.message); }

  console.log('an archive whose names climb out of its folder is refused before anything is written');
  const tarOf = (name, body) => {
    const head = Buffer.alloc(512);
    for (const [at, text] of [[0, name], [100, '0000644\0'], [108, '0000000\0'], [116, '0000000\0'], [124, `${body.length.toString(8).padStart(11, '0')}\0`], [136, '00000000000\0'], [148, '        '], [156, '0'], [257, 'ustar\0'], [263, '00']]) head.write(text, at, 'latin1');
    head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
    return Buffer.concat([head, body, Buffer.alloc(512 - (body.length % 512 || 512)), Buffer.alloc(1024)]);
  };
  const climbing = new JSZip();
  climbing.file('inside.txt', 'fine');
  climbing.file('../escape.txt', 'not here');
  fs.writeFileSync(f('climb.zip'), await climbing.generateAsync({ type: 'nodebuffer' }));
  fs.writeFileSync(f('climb.tar'), tarOf('../escape.txt', Buffer.from('not here')));
  for (const name of ['climb.zip', 'climb.tar']) {
    try { await within(60000, convert.convertFile(f(name), 'folder')); expect(`${name}: should not unpack`, false); }
    catch (e) { expect(`${name}: refused with a sentence, nothing written beside it or inside`, /outside its folder/.test(e.message) && !fs.existsSync(f('escape.txt')) && !fs.existsSync(f('climb')), e.message); }
  }

  console.log('GIF export: whole clip, any source, animation kept');
  {
    const { execFileSync } = require('child_process');
    const ffmpegBin = convert.getEngines().ffmpeg;
    const lengthOf = (file) => { try { execFileSync(ffmpegBin, ['-hide_banner', '-i', file], { windowsHide: true, stdio: 'pipe' }); } catch (e) { const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(String(e.stderr)); return m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0; } return 0; };
    execFileSync(ffmpegBin, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=10', '-t', '45', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f('clip45.mp4')], { windowsHide: true });
    let gif;
    try { [gif] = await within(120000, convert.convertFile(f('clip45.mp4'), 'gif')); expect('a 45 s video becomes a 45 s GIF (no silent cut-off)', Math.abs(lengthOf(gif) - 45) < 1, `${lengthOf(gif)}s`); }
    catch (e) { expect('mp4 -> gif', false, e.message); }
    try { const [webp] = await within(60000, convert.convertFile(gif, 'webp')); const m = await sharp(webp, { animated: true }).metadata(); expect('animated GIF -> WebP keeps every frame', m.pages > 100, `${m.pages} frames`); }
    catch (e) { expect('gif -> webp', false, e.message); }
  }

  console.log('cancelling a long conversion stops the helper and leaves nothing behind');
  {
    const { execFileSync } = require('child_process');
    const ffmpegBin = convert.getEngines().ffmpeg;
    const src = f('long.mp4');
    execFileSync(ffmpegBin, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-t', '90', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', src], { windowsHide: true });
    const running = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='ffmpeg.exe' AND ParentProcessId=${process.pid}").ProcessId`], { windowsHide: true }).toString().trim() !== '';
    const cjobs = new Jobs({ convert: (s, t, o) => convert.convertFile(s, t, o), formats: convert.timingFormats, concurrency: 3, maxStack: 3 });
    const before = fs.readdirSync(dir).length;
    cjobs.addConversion(src, 'webm', 'WEBM');
    await new Promise((r) => setTimeout(r, 2500));
    expect('the conversion is running', cjobs.batch[0].state === 'working' && running());
    const t0 = Date.now();
    cjobs.cancel(cjobs.batch[0].id);
    await new Promise((r) => setTimeout(r, 1500));
    expect('FFmpeg is gone within a moment', !running(), `${Date.now() - t0}ms`);
    expect('no partial output left in the folder', fs.readdirSync(dir).length === before, fs.readdirSync(dir).filter((n) => /^long.*webm/.test(n)).join(', '));
    expect('a cancelled job shows no card', cjobs.view().cards.length === 0);
  }

  console.log('a file another program holds fails its conversion with a message, without a crash or a hang');
  {
    const held = { 'held.txt.gz': [zlib.gzipSync('hello'), 'folder'], 'held.png': [png, 'jpg'], 'held.txt': ['hello', 'pdf'], 'held.csv': ['a,b\n1,2\n', 'json'] };
    for (const [name, [bytes]] of Object.entries(held)) fs.writeFileSync(f(name), bytes);
    const holder = spawn('powershell', ['-NoProfile', '-Command', "$held = $env:POMELO_HOLD -split '\\|' | ForEach-Object { [IO.File]::Open($_, 'Open', 'Read', 'None') }; Write-Host READY; Start-Sleep 180"],
      { env: { ...process.env, POMELO_HOLD: Object.keys(held).map(f).join('|') }, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    await within(30000, once(holder.stdout, 'data'));
    const crashes = [];
    const onCrash = (e) => crashes.push(e.message);
    process.on('uncaughtException', onCrash);
    for (const [name, [, to]] of Object.entries(held)) {
      const result = await within(30000, convert.convertFile(f(name), to)).then(() => 'converted', (e) => e.message);
      expect(`${name} -> ${to} is refused with a message`, !/^converted$|still running/.test(result) && !crashes.length, `${result} ${crashes.join(' ')}`);
    }
    process.off('uncaughtException', onCrash);
    holder.kill();
    await once(holder, 'exit');
  }

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  sharp.cache(false);   // libvips keeps the clips it read open, and Windows will not delete an open file
  finish();
});
