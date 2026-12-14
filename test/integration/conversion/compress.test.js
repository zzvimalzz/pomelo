// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for pictures: lossless formats keep every pixel, near-lossless ones keep their size in pixels, what cannot be
// compressed safely is refused with a reason and leaves no file, and a result under the minimum saving is deleted.
//   node test/integration/conversion/compress.test.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

sharp.cache(false);

// Smooth colour with a little noise, like a photograph: the same bytes on every run.
function photo(width, height, noise = 12, shift = 0) {
  const data = Buffer.alloc(width * height * 3);
  let seed = 12345;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        data[(y * width + x) * 3 + c] = Math.max(0, Math.min(255, 128 + 90 * Math.sin((x + c * 40 + shift) / 60) * Math.cos(y / 50) + ((seed >>> 16) % noise)));
      }
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } });
}

// An app screenshot: flat areas and text.
const screenshot = (width, height) => sharp({ create: { width, height, channels: 3, background: '#f4f4f4' } })
  .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="40" y="40" width="${width / 2}" height="${height / 3}" fill="#2a6fdb"/><text x="60" y="${height - 60}" font-size="40" fill="#222">Pomelo</text></svg>`) }]);

// Five 300 x 200 photographic frames, one above the other, the way sharp takes an animation.
async function frames() {
  const each = [];
  for (let i = 0; i < 5; i++) each.push(await photo(300, 200, 12, i * 40).raw().toBuffer());
  return sharp(Buffer.concat(each), { raw: { width: 300, height: 1000, channels: 3, pageHeight: 200 } });
}

const raw = (file, options) => sharp(file, options).ensureAlpha().raw().toBuffer();
const bytes = (file) => fs.readFileSync(file);
const size = (file) => fs.statSync(file).size;
const kilobytes = (file) => `${(size(file) / 1024).toFixed(0)} KB`;
const reasonOf = (promise) => promise.then(() => null, (e) => e.message);

function pngChunks(file, edit) {
  const b = bytes(file);
  const chunks = [];
  for (let at = 8; at < b.length;) { const length = b.readUInt32BE(at); chunks.push(b.subarray(at, at + 12 + length)); at += 12 + length; }
  return Buffer.concat([b.subarray(0, 8), ...edit(chunks)]);
}
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}
const countChunks = (file, type) => { let n = 0; pngChunks(file, (chunks) => { n = chunks.filter((c) => c.toString('latin1', 4, 8) === type).length; return []; }); return n; };

// An Ultra HDR JPEG: a picture, a grey gain map after it, and what joins them (MPF index, XMP, ISO 21496-1 parameters).
function segment(marker, payload) {
  const head = Buffer.alloc(4);
  head[0] = 0xff; head[1] = marker; head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}
const xmp = (inner) => segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" xmlns:Container="http://ns.google.com/photos/1.0/container/" xmlns:Item="http://ns.google.com/photos/1.0/container/item/" hdrgm:Version="1.0"${inner}</rdf:Description></rdf:RDF></x:xmpmeta>`));
const ISO_PARAMETERS = '75726e3a69736f3a7374643a69736f3a74733a32313439363a2d310000000000400000000000000001009333330040000000000000000000010093333300400000000000010000000100000000000000010000000000000001';
const ISO_VERSION = segment(0xe2, Buffer.from('urn:iso:std:iso:ts:21496:-1\0\0\0\0\0', 'latin1'));
function mpf(first, second, secondAt) {
  const b = Buffer.alloc(90);
  b.write('MPF\0II*\0', 0, 'latin1');
  b.writeUInt32LE(8, 8);
  b.writeUInt16LE(3, 12);
  [[0xb000, 7, 4, 0x30303130], [0xb001, 4, 1, 2], [0xb002, 7, 32, 50]].forEach(([id, type, count, value], i) => {
    b.writeUInt16LE(id, 14 + i * 12); b.writeUInt16LE(type, 16 + i * 12); b.writeUInt32LE(count, 18 + i * 12); b.writeUInt32LE(value, 22 + i * 12);
  });
  b.writeUInt32LE(0x030000, 54); b.writeUInt32LE(first, 58);
  b.writeUInt32LE(second, 74); b.writeUInt32LE(secondAt, 78);
  return b;
}
async function ultraHdr(file, width, height) {
  const base = await photo(width, height, 40).jpeg({ quality: 98 }).toBuffer();
  const map = await sharp({ create: { width: width / 4, height: height / 4, channels: 3, background: '#808080' } }).toColourspace('b-w').jpeg().toBuffer();
  const mapXmp = xmp(' hdrgm:GainMapMin="0" hdrgm:GainMapMax="2.3" hdrgm:Gamma="1" hdrgm:OffsetSDR="0" hdrgm:OffsetHDR="0" hdrgm:HDRCapacityMin="0" hdrgm:HDRCapacityMax="2.3" hdrgm:BaseRenditionIsHDR="False">');
  const second = Buffer.concat([map.subarray(0, 2), mapXmp, segment(0xe2, Buffer.from(ISO_PARAMETERS, 'hex')), map.subarray(2)]);
  const mainXmp = xmp(`><Container:Directory><rdf:Seq><rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg"/></rdf:li><rdf:li rdf:parseType="Resource"><Container:Item Item:Semantic="GainMap" Item:Mime="image/jpeg" Item:Length="${second.length}"/></rdf:li></rdf:Seq></Container:Directory>`);
  const assemble = (index) => Buffer.concat([base.subarray(0, 2), mainXmp, ISO_VERSION, segment(0xe2, index), base.subarray(2)]);
  const draft = assemble(mpf(0, 0, 0));
  fs.writeFileSync(file, Buffer.concat([assemble(mpf(draft.length, second.length, draft.length - draft.indexOf('II*\0'))), second]));
}

(async () => {
  convert.detectEngines();
  const engines = convert.getEngines();
  const dir = tmp.dir('compress');
  const f = (name) => path.join(dir, name);
  const squeeze = (file, options) => convert.convertFile(file, 'compress', options);
  const shrunk = async (file, options) => {
    const [out] = await squeeze(file, options);
    if (!out) throw new Error(`${path.basename(file)} came back already small`);
    return out;
  };
  const refused = async (name, reason) => {
    const before = fs.readdirSync(dir).length;
    const said = await reasonOf(squeeze(f(name)));
    expect(`${name} is refused: "${reason}"`, said === reason, said);
    expect(`${name}: no file is left behind`, fs.readdirSync(dir).length === before);
  };

  console.log('lossless formats keep every pixel');
  if (!engines.oxipng) console.log('  skip PNG: oxipng.exe is not in native/bin (npm ci fetches it)');
  else {
    await screenshot(1600, 900).png({ compressionLevel: 1, adaptiveFiltering: false }).toFile(f('shot.png'));
    const out = await shrunk(f('shot.png'));
    expect(`PNG is smaller (${kilobytes(f('shot.png'))} to ${kilobytes(out)}) and named "shot.pomelo.png"`, size(out) < size(f('shot.png')) && path.basename(out) === 'shot.pomelo.png');
    expect('PNG pixels are identical', (await raw(out)).equals(await raw(f('shot.png'))));

    await photo(900, 600).withIccProfile('p3').withExif({ IFD0: { Make: 'Sample' } }).toColourspace('rgb16').png({ compressionLevel: 1 }).toFile(f('deep.png'));
    const deep = await shrunk(f('deep.png'));
    const [then, now] = await Promise.all([sharp(f('deep.png')).metadata(), sharp(deep).metadata()]);
    expect('a 16-bit PNG stays 16-bit, with the same colour profile and EXIF', now.depth === 'ushort' && now.icc?.equals(then.icc) && now.exif?.equals(then.exif));
    expect('and its 16-bit pixels are identical', (await sharp(deep).raw().toBuffer()).equals(await sharp(f('deep.png')).raw().toBuffer()));

    if (engines.ffmpeg) {
      execFileSync(engines.ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=400x300:d=2:r=10', '-plays', '0', '-f', 'apng', f('moving.png')], { windowsHide: true });
      const moving = await shrunk(f('moving.png'));
      expect('an animated PNG keeps its 20 frames and its loop', countChunks(moving, 'fcTL') === 20 && countChunks(moving, 'acTL') === 1 && countChunks(f('moving.png'), 'fcTL') === 20);
    } else console.log('  skip animated PNG: no FFmpeg to make one');
  }

  await photo(800, 600).toColourspace('b-w').tiff({ compression: 'none' }).toFile(f('flat.tiff'));
  {
    const out = await shrunk(f('flat.tiff'));
    expect(`TIFF is smaller (${kilobytes(f('flat.tiff'))} to ${kilobytes(out)}), pixels identical, still grey`, size(out) < size(f('flat.tiff')) && (await raw(out)).equals(await raw(f('flat.tiff'))) && (await sharp(out).metadata()).space === 'b-w');
  }
  await screenshot(1600, 900).webp({ lossless: true, effort: 0 }).toFile(f('lossless.webp'));
  {
    const out = await shrunk(f('lossless.webp'));
    expect('lossless WEBP is smaller, pixels identical, and still lossless (VP8L)', size(out) < size(f('lossless.webp')) && (await raw(out)).equals(await raw(f('lossless.webp'))) && bytes(out).includes('VP8L'));
  }
  await (await frames()).webp({ lossless: true, effort: 0, delay: [100, 200, 100, 200, 100], loop: 3 }).toFile(f('moving-lossless.webp'));
  {
    const out = await shrunk(f('moving-lossless.webp'));
    const [then, now] = await Promise.all([sharp(f('moving-lossless.webp'), { animated: true }).metadata(), sharp(out, { animated: true }).metadata()]);
    expect('an animated lossless WEBP keeps its 5 frames, delays and loop, with identical pixels', now.pages === 5 && now.delay.join() === then.delay.join() && now.loop === then.loop && (await raw(out, { animated: true })).equals(await raw(f('moving-lossless.webp'), { animated: true })));
  }

  console.log('near-lossless formats keep their size in pixels');
  await photo(1200, 800).jpeg({ quality: 98 }).toFile(f('Holiday.JPEG'));
  {
    const out = await shrunk(f('Holiday.JPEG'));
    const [then, now] = await Promise.all([sharp(f('Holiday.JPEG')).metadata(), sharp(out).metadata()]);
    expect(`JPEG is smaller (${kilobytes(f('Holiday.JPEG'))} to ${kilobytes(out)}), the same size in pixels, and keeps ".JPEG"`, size(out) < size(f('Holiday.JPEG')) && now.width === then.width && now.height === then.height && path.basename(out) === 'Holiday.pomelo.JPEG', path.basename(out));
    const [a, b] = await Promise.all([raw(f('Holiday.JPEG')), raw(out)]);
    let drift = 0;
    for (let i = 0; i < a.length; i++) drift += Math.abs(a[i] - b[i]);
    expect(`JPEG pixels differ by ${(drift / a.length).toFixed(2)} of 255 on average`, drift / a.length < 2);
  }
  await photo(800, 600).withIccProfile('p3').withMetadata({ orientation: 6 }).jpeg({ quality: 98 }).toFile(f('rotated.jpg'));
  {
    const out = await shrunk(f('rotated.jpg'));
    const [then, now] = await Promise.all([sharp(f('rotated.jpg')).metadata(), sharp(out).metadata()]);
    expect('a JPEG keeps its Display P3 profile and its orientation', now.orientation === 6 && now.icc?.equals(then.icc) && now.width === 800);
  }
  await photo(800, 600).toColourspace('b-w').jpeg({ quality: 98 }).toFile(f('grey.jpg'));
  {
    const meta = await sharp(await shrunk(f('grey.jpg'))).metadata();
    expect('a grey JPEG stays grey', meta.space === 'b-w' && meta.channels === 1, `${meta.space}, ${meta.channels} channels`);
  }
  await photo(1000, 700).ensureAlpha(0.6).webp({ quality: 98 }).toFile(f('clear.webp'));
  {
    const out = await shrunk(f('clear.webp'));
    const [then, now] = await Promise.all([sharp(f('clear.webp')).metadata(), sharp(out).metadata()]);
    expect('a lossy WEBP is smaller, the same size in pixels, keeps its transparency and is not turned lossless', size(out) < size(f('clear.webp')) && now.hasAlpha && now.width === then.width && now.height === then.height && !bytes(out).includes('VP8L'));
  }
  await photo(800, 600).avif({ quality: 90, effort: 2 }).toFile(f('shot.avif'));
  {
    const out = await shrunk(f('shot.avif'));
    const meta = await sharp(out).metadata();
    expect(`AVIF is smaller (${kilobytes(f('shot.avif'))} to ${kilobytes(out)}) and the same size in pixels`, size(out) < size(f('shot.avif')) && meta.width === 800 && meta.height === 600 && meta.compression === 'av1');
  }

  console.log('an Ultra HDR JPEG keeps its gain map');
  await ultraHdr(f('hdr.jpg'), 1200, 800);
  expect('the made file has a gain map', !!(await sharp(f('hdr.jpg')).metadata()).gainMap);
  {
    const out = await shrunk(f('hdr.jpg'));
    const meta = await sharp(out).metadata();
    expect(`the result is smaller (${kilobytes(f('hdr.jpg'))} to ${kilobytes(out)}) and has its gain map`, size(out) < size(f('hdr.jpg')) && !!meta.gainMap && meta.width === 1200);
  }

  console.log('a GIF keeps its frames, timing, looping and size');
  if (!engines.ffmpeg) console.log('  skip GIF: FFmpeg is not installed');
  else {
    await (await frames()).gif({ delay: [100, 200, 100, 200, 100], loop: 2, colours: 256, dither: 1 }).toFile(f('moving.gif'));
    const out = await shrunk(f('moving.gif'));
    const [then, now] = await Promise.all([sharp(f('moving.gif'), { animated: true }).metadata(), sharp(out, { animated: true }).metadata()]);
    expect(`it is smaller (${kilobytes(f('moving.gif'))} to ${kilobytes(out)}) with ${now.pages} frames, delays ${now.delay} and loop ${now.loop}`, size(out) < size(f('moving.gif')) && now.pages === then.pages && now.delay.join() === then.delay.join() && now.loop === then.loop && now.width === then.width && now.pageHeight === then.pageHeight);
  }

  console.log('what cannot be compressed safely is refused, and no file is left');
  fs.copyFileSync(f('flat.tiff'), f('not-a-jpeg.jpg'));
  await refused('not-a-jpeg.jpg', 'This file is not really a .jpg file');
  fs.copyFileSync(f('flat.tiff'), f('not-an-avif.avif'));
  await refused('not-an-avif.avif', 'This file is not really a .avif file');
  if (engines.ffmpeg) {
    fs.copyFileSync(f('flat.tiff'), f('not-a-gif.gif'));
    await refused('not-a-gif.gif', 'This file is not really a .gif file');
  }
  await photo(400, 300).toColourspace('cmyk').jpeg().toFile(f('print.jpg'));
  await refused('print.jpg', 'CMYK and other print colour pictures are left as they are');
  await photo(400, 300).toColourspace('rgb16').tiff({ compression: 'none' }).toFile(f('deep.tiff'));
  await refused('deep.tiff', 'Pictures with more than 8 bits a channel are left as they are');
  await sharp(Buffer.concat([await photo(300, 200).raw().toBuffer(), await photo(300, 200).raw().toBuffer()]), { raw: { width: 300, height: 400, channels: 3, pageHeight: 200 } }).tiff().toFile(f('two-pages.tiff'));
  await refused('two-pages.tiff', 'Pictures with several pages or frames are left as they are');
  await (await frames()).webp({ quality: 80, delay: [100, 100, 100, 100, 100] }).toFile(f('moving-lossy.webp'));
  await refused('moving-lossy.webp', 'Pictures with several pages or frames are left as they are');
  const description = (attributes) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description ${attributes}/></rdf:RDF></x:xmpmeta>`;
  await photo(400, 300).withXmp(description('xmlns:hdrgm="http://ns.adobe.com/hdr-gain-map/1.0/" hdrgm:Version="1.0"')).jpeg().toFile(f('hdr-claim.jpg'));
  await refused('hdr-claim.jpg', 'HDR photos are left as they are');
  await photo(400, 300).withXmp(description('xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" GCamera:MotionPhoto="1"')).jpeg().toFile(f('motion.jpg'));
  await refused('motion.jpg', 'Motion photos are left as they are');
  fs.writeFileSync(f('samsung-motion.jpg'), Buffer.concat([await photo(400, 300).jpeg().toBuffer(), Buffer.from('video bytes MotionPhoto_Data SEFT')]));
  await refused('samsung-motion.jpg', 'Motion photos are left as they are');
  if (engines.oxipng) {
    fs.writeFileSync(f('credentials.png'), pngChunks(f('shot.png'), (chunks) => [...chunks.slice(0, -1), chunk('caBX', Buffer.from('jumb sample')), chunks.at(-1)]));
    await refused('credentials.png', 'This PNG holds content credentials, which compressing would remove');
    fs.writeFileSync(f('huge.png'), pngChunks(f('shot.png'), ([header, ...rest]) => {
      const ihdr = Buffer.from(header.subarray(8, 21));
      ihdr.writeUInt32BE(60000, 0); ihdr.writeUInt32BE(60000, 4);
      return [chunk('IHDR', ihdr), ...rest];
    }));
    await refused('huge.png', 'This picture is too large to compress');
    fs.copyFileSync(f('flat.tiff'), f('not-a-png.png'));
    await refused('not-a-png.png', 'This file is not really a .png file');
    fs.writeFileSync(f('cut-off.png'), bytes(f('shot.png')).subarray(0, 3000));
    const said = await reasonOf(squeeze(f('cut-off.png')));
    expect('a cut-off PNG fails with a message and leaves no file', !!said && !fs.readdirSync(dir).some((n) => n.startsWith('cut-off.pomelo')), said);
  }

  console.log('the minimum saving');
  {
    const once = await shrunk(f('Holiday.JPEG'));
    const again = await squeeze(once);
    expect('a file compressed by the same method comes back as [] and nothing is written', again.length === 0 && !fs.existsSync(path.join(dir, 'Holiday.pomelo.pomelo.JPEG')));
  }
  await photo(1200, 800).jpeg({ quality: 70 }).toFile(f('just-over.jpg'));
  {
    const out = await shrunk(f('just-over.jpg'));
    const saved = 1 - size(out) / size(f('just-over.jpg'));
    expect(`a JPEG that saves ${(saved * 100).toFixed(1)}% is kept`, saved >= 0.05 && saved < 0.15);
  }

  console.log('the level says how far it goes');
  {
    const sizes = [];
    for (const level of [1, 2, 3, 4, 5]) sizes.push(size(await shrunk(f('Holiday.JPEG'), { level })));
    expect('a photo takes more bytes at every higher level', sizes.every((s, i) => !i || s > sizes[i - 1]), sizes.join());
    expect('no level, or one that is not 1 to 5, is the balanced level', size(await shrunk(f('Holiday.JPEG'))) === sizes[2] && size(await shrunk(f('Holiday.JPEG'), { level: 99 })) === sizes[2]);
  }

  console.log('names, the original, and cancel');
  {
    const first = await shrunk(f('rotated.jpg'));
    expect('a taken name becomes "name.pomelo (1).ext"', path.basename(first) === 'rotated.pomelo (1).jpg', path.basename(first));
  }
  {
    const original = bytes(f('Holiday.JPEG'));
    await shrunk(f('Holiday.JPEG'));
    await reasonOf(squeeze(f('print.jpg')));
    expect('the original is byte for byte unchanged after success and after a refusal', bytes(f('Holiday.JPEG')).equals(original));
  }
  if (engines.oxipng) {
    await photo(4000, 3000, 255).png({ compressionLevel: 1 }).toFile(f('big.png'));
    const original = bytes(f('big.png'));
    const controller = new AbortController();
    const running = squeeze(f('big.png'), { signal: controller.signal });
    setTimeout(() => controller.abort(), 400);
    const said = await reasonOf(running);
    expect('cancelling a large PNG stops it', said === 'Cancelled', said);
    expect('and leaves no output and the original unchanged', !fs.readdirSync(dir).some((n) => n.startsWith('big.pomelo')) && bytes(f('big.png')).equals(original));
  }

  console.log('which engines offer it');
  expect('png needs oxipng', convert.plansFor('png', 'compress', { oxipng: 'x' }).length === 1 && convert.plansFor('png', 'compress', { oxipng: null }).length === 0);
  expect('jpg, webp, avif and tiff need no program', ['jpg', 'webp', 'avif', 'tiff'].every((ext) => convert.plansFor(ext, 'compress', {}).length === 1));
  expect('gif needs FFmpeg', convert.plansFor('gif', 'compress', { ffmpeg: 'x' }).length === 1 && convert.plansFor('gif', 'compress', { ffmpeg: null }).length === 0);
  expect('heic and bmp are not offered', !convert.plansFor('heic', 'compress', { heic: 'x' }).length && !convert.plansFor('bmp', 'compress', {}).length);

  finish();
})().catch((e) => { console.error(e); finish(2); });
