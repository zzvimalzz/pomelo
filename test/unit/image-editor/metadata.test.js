// SPDX-License-Identifier: AGPL-3.0-or-later
// The details of a picture file: reading them, changing and removing them in every format without touching a pixel, and what is refused.
//   node test/unit/image-editor/metadata.test.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const { read, write, checkChanges, holds } = require('../../../src/features/image-editor/metadata');
const { inApp } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const root = dir('editor-metadata');
sharp.cache(false);
const FORMATS = ['jpg', 'png', 'webp', 'avif', 'tiff'];
const tool = (...args) => execFileSync(inApp('native', 'bin', 'exiftool', 'perl.exe'), [inApp('native', 'bin', 'exiftool', 'exiftool.pl'), '-config', '', '-charset', 'filename=UTF8', ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const pixels = async (file) => crypto.createHash('sha256').update(await sharp(file).raw().toBuffer()).digest('hex');
const make = async (name, ext) => { const file = path.join(root, `${name}.${ext}`); await sharp({ create: { width: 64, height: 48, channels: 3, background: '#0ac85a' } }).composite([{ input: { create: { width: 20, height: 20, channels: 3, background: '#c81414' } }, left: 5, top: 5 }]).toFormat(ext === 'jpg' ? 'jpeg' : ext).toFile(file); return file; };
const threw = (fn) => { try { fn(); return false; } catch { return true; } };

// Everything a photo can say, in each place it can say it.
const FULL = ['-overwrite_original', '-IFD0:Make=Acme', '-IFD0:Model=Acme One', '-ExifIFD:LensModel=Acme 35', '-ExifIFD:SerialNumber=S3R1AL', '-ExifIFD:OwnerName=Acme Owner', '-XMP-aux:SerialNumber=S3R1AL', '-XMP-aux:Lens=Acme 35', '-XMP-tiff:Model=Acme One', '-ExifIFD:ExposureTime=1/250', '-ExifIFD:FNumber=8', '-ExifIFD:ISO=100', '-ExifIFD:FocalLength=35',
  '-ExifIFD:DateTimeOriginal=2024:05:06 07:08:09', '-ExifIFD:CreateDate=2024:05:06 07:08:09', '-IFD0:ModifyDate=2024:05:07 01:02:03', '-XMP-photoshop:DateCreated=2024:05:06 07:08:09',
  '-GPS:GPSLatitude=3.139', '-GPS:GPSLatitudeRef=N', '-GPS:GPSLongitude=101.687', '-GPS:GPSLongitudeRef=E', '-GPS:GPSAltitude=66', '-XMP-exif:GPSLatitude=3.139', '-XMP-exif:GPSLongitude=101.687', '-XMP-photoshop:City=Hiddentown', '-XMP-iptcExt:LocationShownCity=Hiddentown',
  '-XMP-dc:Title=Old title', '-IFD0:ImageDescription=Old words', '-IFD0:Artist=Old author', '-IFD0:Copyright=Old rights', '-XMP-dc:Subject=one', '-XMP-dc:Subject=two', '-XMP-xmp:Rating=3'];

(async () => {
  const NEW = { when: '2020-01-02T03:04:05', title: 'Tajuk ü \\n "x" <y>', description: 'First line\nsecond -all= line', author: 'Zoë', copyright: '© Pomelo', keywords: 'red, two words ,, blue', rating: 5, place: { lat: -33.8688, lon: -70.5 } };
  const samples = await Promise.all(FORMATS.map((ext) => make('plain', ext)));
  await Promise.all(FORMATS.map(async (ext, i) => {
    const file = path.join(root, `full.${ext}`), lines = [], check = (...args) => lines.push(args);
    fs.copyFileSync(samples[i], file);
    tool(...FULL, ...(['jpg', 'tiff'].includes(ext) ? ['-IPTC:City=Hiddentown', '-IPTC:ObjectName=Old title', '-IPTC:Keywords=one', '-IPTC:DateCreated=2024:05:06', '-IFD0:XPTitle=Old title'] : []), file);
    const before = await pixels(file), copy = async (name, changes) => { const to = path.join(root, `${name}.${ext}`); fs.copyFileSync(file, to); await write(to, { ext, changes }); return to; };

    const { fields, rows, size } = await read(file);
    check('it is read', fields.when === '2024-05-06T07:08:09' && Math.abs(fields.place.lat - 3.139) < 1e-4 && Math.abs(fields.place.lon - 101.687) < 1e-4 && fields.camera.name === 'Acme One' && fields.camera.lens === 'Acme 35' && fields.camera.settings === '1/250 s · f/8 · ISO 100 · 35 mm'
      && fields.title === 'Old title' && fields.description === 'Old words' && fields.author === 'Old author' && fields.copyright === 'Old rights' && fields.keywords === 'one, two' && fields.rating === 3 && size === fs.statSync(file).size, JSON.stringify(fields));
    check('no row says where the file is', rows.length > 15 && !JSON.stringify(rows).includes(path.basename(root)) && !JSON.stringify(rows).includes('full.'));

    const [changed, bare, nowhere, undated, noCamera, untitled] = await Promise.all([copy('changed', NEW), copy('bare', { all: true }), copy('nowhere', { place: null }), copy('undated', { when: '' }), copy('nocamera', { camera: null }), copy('untitled', { title: '', keywords: '' })]);
    const now = (await read(changed)).fields;
    check('it is changed', now.when === NEW.when && now.title === NEW.title && now.description === NEW.description && now.author === NEW.author && now.copyright === NEW.copyright && now.keywords === 'red, two words, blue' && now.rating === 5 && Math.abs(now.place.lat + 33.8688) < 1e-4 && Math.abs(now.place.lon + 70.5) < 1e-4 && now.camera.name === 'Acme One', JSON.stringify(now));
    check('no older copy of what was changed is left', !/Old title|Old words|Old author|Old rights|Hiddentown|2024:05:06/.test(tool('-a', '-G1', '--System:all', changed)), tool('-a', '-G1', '--System:all', changed).split('\n').filter((l) => /Old|Hidden|2024/.test(l)).join());
    const raw = (from) => fs.readFileSync(from).toString('latin1');
    check('Remove all leaves nothing', Object.values((await read(bare)).fields).every((v) => !v) && !/Acme|S3R1AL|Hiddentown|Old |2024:05/.test(raw(bare)), JSON.stringify((await read(bare)).fields));
    const left = (await read(nowhere));
    check('Remove location clears it everywhere and keeps the rest', left.fields.place === null && !raw(nowhere).includes('Hiddentown') && !left.rows.some((r) => r.part === 'place') && left.fields.title === 'Old title' && left.fields.camera.name === 'Acme One');
    check('Remove date', (await read(undated)).fields.when === '' && !raw(undated).includes('2024:05'));
    check('Remove camera', (await read(noCamera)).fields.camera === null && !/Acme|S3R1AL/.test(raw(noCamera)) && (await read(noCamera)).fields.title === 'Old title');
    const emptied = (await read(untitled)).fields;
    check('a field that is emptied goes, and the others stay', emptied.title === '' && emptied.keywords === '' && emptied.author === 'Old author');
    check('no pixel is touched', (await Promise.all([changed, bare, nowhere, undated, noCamera, untitled].map(pixels))).every((hash) => hash === before));
    console.log(ext.toUpperCase());
    for (const [name, ...rest] of lines) expect(`${ext}: ${name}`, ...rest);
  }));

  console.log('a picture whose pixels are written anew');
  const small = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#1414c8' } }).jpeg().toBuffer(), thumb = path.join(root, 'thumb.jpg');
  fs.writeFileSync(thumb, small);
  for (const [from, to] of [['jpg', 'jpg'], ['tiff', 'jpg'], ['jpg', 'tiff'], ['png', 'webp']]) {
    const source = path.join(root, `source-${to}.${from}`), out = path.join(root, `anew-${from}.${to}`);
    fs.copyFileSync(path.join(root, `full.${from}`), source);
    tool('-overwrite_original', '-m', `-ThumbnailImage<=${thumb}`, '-Orientation#=6', source);
    fs.copyFileSync(samples[FORMATS.indexOf(to)], out);
    await write(out, { ext: to, from: source, changes: { author: 'New author' } });
    const got = await read(out);
    expect(`${from} to ${to}: it takes over the details, with the change`, got.fields.when === '2024-05-06T07:08:09' && got.fields.title === 'Old title' && got.fields.author === 'New author' && got.fields.camera.name === 'Acme One' && !!got.fields.place, JSON.stringify(got.fields));
    expect(`${from} to ${to}: but no small picture and no orientation`, !fs.readFileSync(out).includes(small.subarray(-200)) && !/Rotate/.test(tool('-Orientation', out)));
  }
  const photo = path.join(root, 'turned.jpg');
  fs.copyFileSync(path.join(root, 'source-jpg.jpg'), photo);
  await write(photo, { ext: 'jpg', changes: { all: true } });
  expect('Remove all keeps the way a photo is turned', /Rotate 90/.test(tool('-Orientation', photo)));

  console.log('names, damage and nonsense');
  const odd = path.join(root, "Gambar ñ 写真 #1 -all=.jpg");
  fs.copyFileSync(path.join(root, 'full.jpg'), odd);
  await write(odd, { ext: 'jpg', changes: { title: '-all=\n-Artist=injected' } });
  const safe = (await read(odd)).fields;
  expect('a value cannot become an argument, in a file with an odd name', safe.title === '-all=\n-Artist=injected' && safe.author === 'Old author' && safe.camera.name === 'Acme One', JSON.stringify(safe));
  const percent = path.join(root, '100%d [1] {a} é %%f %.jpg'), taken = path.join(root, 'taken.jpg');
  fs.copyFileSync(path.join(root, 'full.jpg'), percent);
  fs.copyFileSync(samples[0], taken);
  const carried = await write(taken, { ext: 'jpg', from: percent, changes: {} }).then(() => read(taken), () => null);
  expect('a file name with %, brackets and accents in it is taken as it is', carried?.fields.title === 'Old title');
  const words = path.join(root, 'words.png');
  fs.copyFileSync(samples[1], words);
  tool('-overwrite_original', '-PNG:Title=Png title', '-PNG:Author=Png author', '-XMP-exif:DateTimeOriginal=2024:05:06 07:08:09', '-XMP-exif:GPSLatitude=3.139', '-XMP-exif:GPSLongitude=101.687', words);
  for (const to of ['png', 'webp', 'jpg']) {
    const out = path.join(root, `words-anew.${to}`);
    fs.copyFileSync(samples[FORMATS.indexOf(to)], out);
    await write(out, { ext: to, from: words, changes: {} });
    const { fields } = await read(out);
    expect(`words, a date and a place that only a PNG's text or XMP holds are taken over to ${to}`, fields.title === 'Png title' && fields.author === 'Png author' && fields.when === '2024-05-06T07:08:09' && !!fields.place, JSON.stringify(fields));
  }
  const video = path.join(root, 'moving.jpg');
  execFileSync(inApp('native', 'bin', 'ffmpeg.exe'), ['-v', 'error', '-f', 'lavfi', '-i', 'color=size=32x32:duration=0.2', '-metadata', 'location=+03.1390+101.6870/', '-y', path.join(root, 'clip.mp4')]);
  const clip = fs.readFileSync(path.join(root, 'clip.mp4'));
  fs.copyFileSync(path.join(root, 'full.jpg'), video);
  tool('-overwrite_original', '-XMP-GCamera:MotionPhoto=1', '-XMP-GCamera:MotionPhotoVersion=1', `-XMP-GCamera:MicroVideoOffset=${clip.length}`, video);
  fs.appendFileSync(video, clip);
  await write(video, { ext: 'jpg', changes: { place: null } });
  expect('a moving photo whose video says where it was taken loses that too', !fs.readFileSync(video).includes('+03.1390'));
  const cut = path.join(root, 'cut.jpg');
  fs.writeFileSync(cut, fs.readFileSync(path.join(root, 'full.jpg')).subarray(0, 60));
  const failure = await write(cut, { ext: 'jpg', changes: { title: 'x' } }).then(() => null, (e) => e);
  expect('a damaged file fails without its name in the message', failure?.code === 'DETAILS' && !failure.message.includes('cut'), failure?.message);
  expect('and nothing is left beside it', !fs.readdirSync(root).some((name) => name.includes('exiftool_tmp')));

  console.log('what the page may ask for');
  expect('all of the changes above', !threw(() => checkChanges(NEW)) && !threw(() => checkChanges({ all: true, hidden: true, camera: null, place: null, when: '' })));
  expect('nothing else', [null, 5, { Artist: 'x' }, { all: 1 }, { rating: 6 }, { rating: '5' }, { when: 'today' }, { when: '2020-01-02T03:04:05\n-all=' }, { title: 5 }, { title: 'x'.repeat(2001) }, { place: { lat: 91, lon: 0 } }, { place: { lat: '3', lon: 0 } }, { camera: 'x' }].every((raw) => threw(() => checkChanges(raw))));
  expect('of a place only the numbers', JSON.stringify(checkChanges({ place: { lat: 1, lon: 2, name: 'x' } })) === '{"place":{"lat":1,"lon":2}}');
  expect('BMP and SVG hold no details', !holds('bmp') && !holds('svg') && FORMATS.every(holds) && holds('heic'));
  finish();
})().catch((e) => { console.error(e); finish(2); });
