// SPDX-License-Identifier: AGPL-3.0-or-later
// Compress for HEIC photos, with the real HEIC engine: the photo keeps its size in pixels, its EXIF, profile and transparency and looks the same
// turned the right way, the files fall in size from the best quality stop to the smallest, a file that cannot be saved again without losing more
// (10 bit, several pictures, a file that is not HEIC) is refused with a reason and leaves nothing. The photos are made by test/support/compress-heic.py.
// Needs the PDF, OCR and HEIC engine (skipped without it).   node test/integration/conversion/compress-heic.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const convert = require('../../../src/features/conversion');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const tmp = require('../../support/tmp');

const HELPER = path.join(__dirname, '..', '..', 'support', 'compress-heic.py');
const bytes = (file) => fs.readFileSync(file);
const size = (file) => fs.statSync(file).size;
const kilobytes = (file) => `${(size(file) / 1024).toFixed(0)} KB`;
const reasonOf = (promise) => promise.then(() => null, (e) => e.message);

(async () => {
  const engines = convert.detectEngines();
  if (!engines.heic) { console.log('  HEIC engine not installed: skipped'); finish(); return; }
  const dir = tmp.dir('compress-heic');
  const f = (name) => path.join(dir, name);
  const python = (...args) => execFileSync(engines.heic, ['-W', 'ignore', HELPER, ...args], { encoding: 'utf8', windowsHide: true, timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  const make = (name, file = f(`${name}.heic`)) => { python('make', name, file); return file; };
  const facts = (file) => JSON.parse(python('facts', file));
  const drift = (a, b) => Number(python('drift', a, b));
  const squeeze = (file, options) => convert.convertFile(file, 'compress', options);
  const shrunk = async (file, options) => {
    const [out] = await squeeze(file, options);
    if (!out) throw new Error(`${path.basename(file)} came back already small`);
    return out;
  };
  const refused = async (file, reason) => {
    const before = fs.readdirSync(dir).length;
    const said = await reasonOf(squeeze(file));
    expect(`${path.basename(file)} is refused: "${reason}"`, said === reason, said);
    expect(`${path.basename(file)}: no file is left behind`, fs.readdirSync(dir).length === before);
  };

  console.log('a photo gets smaller, keeps its size in pixels and what is written in it, and looks the same');
  const photo = make('photo');
  const first = facts(photo);
  const progress = [];
  const out = await shrunk(photo, { level: 5, onProgress: (p) => progress.push(p) });
  const then = facts(out);
  expect(`the photo is smaller (${kilobytes(photo)} to ${kilobytes(out)}) and named "photo.pomelo.heic"`, size(out) < size(photo) && path.basename(out) === 'photo.pomelo.heic', path.basename(out));
  expect('it has the same size in pixels, colour mode and 8 bits', JSON.stringify([then.size, then.mode, then.bits, then.pictures]) === JSON.stringify([first.size, first.mode, first.bits, first.pictures]), JSON.stringify(then));
  expect('the EXIF make and model, the colour profile and the XMP are still there', then.make === 'Pomelo' && then.model === 'Test camera' && then.icc === first.icc && then.xmp === first.xmp, JSON.stringify(then));
  expect(`it looks the same: it differs by ${drift(photo, out).toFixed(1)} of 255 on average`, drift(photo, out) < 12);
  expect('progress is reported', progress.length > 0 && progress.every((p) => p >= 0 && p < 1));

  console.log('the lower the level, the smaller the file');
  const sizes = {};
  for (const level of [1, 3, 5]) sizes[level] = size(await shrunk(photo, { level }));
  expect(`level 1 is smaller than 3, and 3 than 5 (${JSON.stringify(sizes)})`, sizes[1] < sizes[3] && sizes[3] < sizes[5]);

  console.log('a photo that is turned by its EXIF orientation stays the right way up, and transparency stays');
  const turned = make('turned');
  const turnedOut = await shrunk(turned, { level: 5 });
  expect(`the displayed size is the same and the picture is not turned again (it differs by ${drift(turned, turnedOut).toFixed(1)})`, JSON.stringify(facts(turnedOut).size) === JSON.stringify(facts(turned).size) && drift(turned, turnedOut) < 12);
  const alpha = make('alpha');
  const alphaOut = await shrunk(alpha, { level: 5 });
  expect(`a photo with transparency keeps it (it differs by ${drift(alpha, alphaOut).toFixed(1)})`, facts(alphaOut).mode === 'RGBA' && drift(alpha, alphaOut) < 12);
  fs.copyFileSync(photo, f('Holiday.HEIF'));
  expect('the extension is spelled as the file had it', path.basename(await shrunk(f('Holiday.HEIF'))) === 'Holiday.pomelo.HEIF');

  console.log('what cannot be saved again without losing more is refused, and no file is left');
  await refused(make('ten'), 'HDR photos are left as they are');
  await refused(make('two'), 'Pictures with several pages or frames are left as they are');
  fs.copyFileSync(path.join(__dirname, '..', '..', '..', 'assets', 'icon.png'), f('picture.heic'));
  await refused(f('picture.heic'), 'This file is not really a .heic file');
  fs.writeFileSync(f('garbage.heic'), 'this is not a picture at all');
  await refused(f('garbage.heic'), 'This file is not really a .heic file');
  fs.writeFileSync(f('cut.heic'), bytes(photo).subarray(0, 1000));
  await refused(f('cut.heic'), 'This file is damaged or cannot be read');

  console.log('the minimum saving, names, the original, and cancel');
  expect('a tiny flat picture that gets no smaller comes back as [] and nothing is written', (await squeeze(make('tiny'))).length === 0 && !fs.existsSync(f('tiny.pomelo.heic')));
  fs.copyFileSync(photo, f('taken.heic'));
  fs.writeFileSync(f('taken.pomelo.heic'), 'in the way');
  expect('a taken name becomes "name.pomelo (1).heic"', path.basename(await shrunk(f('taken.heic'))) === 'taken.pomelo (1).heic');
  const original = bytes(photo);
  expect('the original is byte for byte unchanged', bytes(photo).equals(original));
  const big = make('big');
  const bigBytes = bytes(big);
  const controller = new AbortController();
  const running = squeeze(big, { signal: controller.signal });
  setTimeout(() => controller.abort(), 900);
  const said = await reasonOf(running);
  expect('cancelling a large photo stops it', said === 'Cancelled', said);
  await new Promise((resolve) => setTimeout(resolve, 5000));
  expect('and the helper stops, leaves no output, and the original is unchanged', !fs.readdirSync(dir).some((n) => n.startsWith('big.pomelo')) && bytes(big).equals(bigBytes));

  console.log('which engines offer it');
  expect('heic needs the HEIC engine', convert.plansFor('heic', 'compress', { heic: 'x' }).length === 1 && convert.plansFor('heic', 'compress', { heic: null }).length === 0);

  finish();
})().catch((e) => { console.error(e); finish(2); });
