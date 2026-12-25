// SPDX-License-Identifier: AGPL-3.0-or-later
// Saving the editor's pixels: over the original, as a copy, and every way it can stop.   node test/unit/image-editor/save.test.js
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { createImages } = require('../../../src/features/image-editor/images');
const { createSave } = require('../../../src/features/image-editor/save');
const { read, write } = require('../../../src/features/image-editor/metadata');
const { readImage, writeImage } = require('../../../src/features/conversion/engines/builtin/images');
const { fileIdentity } = require('../../../src/shared/node/fs');
const { uniquePath } = require('../../../src/features/conversion/engine-kit/outputs');
const { extOf } = require('../../../src/features/conversion/catalog/formats');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const root = dir('editor-save');
sharp.cache(false);
const W = 40, H = 30;
const pixels = (r, g, b, a = 255) => { const data = new Uint8Array(W * H * 4); for (let i = 0; i < W * H; i++) data.set([r, g, b, a], i * 4); return data; };
const sizes = { width: W, height: H };
const threw = async (fn) => { try { await fn(); return false; } catch { return true; } };

const entry = (tag, type, count, value) => { const e = Buffer.alloc(12); e.writeUInt16LE(tag, 0); e.writeUInt16LE(type, 2); e.writeUInt32LE(count, 4); e.writeUInt32LE(value, 8); return e; };
const ifd = (next, ...entries) => { const head = Buffer.alloc(2); head.writeUInt16LE(entries.length); const tail = Buffer.alloc(4); tail.writeUInt32LE(next); return Buffer.concat([head, ...entries, tail]); };

// A JPG as a camera writes it: a make, a preview in the maker's own note, and a thumbnail in the second directory.
async function cameraPhoto(file, preview) {
  const exif = 50, thumb = 68, text = 98;
  const note = text + 8, small = note + preview.length;
  const block = Buffer.concat([Buffer.from('Exif\0\0II*\0\x08\0\0\0', 'latin1'),
    ifd(thumb, entry(0x10f, 2, 7, text), entry(0x112, 3, 1, 1), entry(0x8769, 4, 1, exif)), ifd(0, entry(0x927c, 7, preview.length, note)),
    ifd(0, entry(0x201, 4, 1, small), entry(0x202, 4, 1, preview.length)), Buffer.from('Camera\0\0'), preview, preview]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(block.length + 2);
  const plain = await sharp({ create: { width: W, height: H, channels: 3, background: '#0ac85a' } }).jpeg().toBuffer();
  fs.writeFileSync(file, Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, block, plain.subarray(2)]));
}

(async () => {
  const notices = [];
  let nextPath = null;
  const shown = [];
  const images = createImages({ readImage: async () => ({ data: Buffer.alloc(W * H * 4), width: W, height: H, hasAlpha: false }), extOf });
  const { save } = createSave({ images, writeImage, uniquePath, notify: (m) => notices.push(m), log: () => {}, chooseSavePath: async () => nextPath, show: async (file) => { shown.push(file); return true; } });

  const photo = async (name) => {
    const file = path.join(root, name);
    await sharp({ create: { width: W, height: H, channels: 3, background: { r: 10, g: 200, b: 90 } } }).withExif({ IFD0: { Copyright: 'Pomelo test', Make: 'Camera' } }).jpeg().toFile(file);
    return { file, token: (await images.open(file)).token };
  };
  const look = async (file) => { const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const meta = await sharp(file).metadata(); return { ...info, first: [...data.subarray(0, 4)], exif: !!meta.exif, format: meta.format }; };

  console.log('over the original');
  let { file, token } = await photo('over.jpg');
  const before = fs.statSync(file).size;
  expect('a JPG is written over, and the answer is ok', (await save(token, pixels(200, 20, 20), { mode: 'replace', format: 'same', ...sizes }))?.ok === true);
  let now = await look(file);
  expect('it is still a JPG of the same size, now red', now.format === 'jpeg' && now.width === W && now.height === H && now.first[0] > 180 && now.first[1] < 60 && fs.statSync(file).size !== before, JSON.stringify(now));
  expect('and it keeps the camera and copyright tags', now.exif === true);
  expect('a second save works, because the new identity was kept', (await save(token, pixels(20, 20, 200), { mode: 'replace', format: 'same', ...sizes }))?.ok === true && (await look(file)).first[2] > 180);
  expect('nothing is left in the folder but the file', fs.readdirSync(root).filter((n) => n.includes('over')).join() === 'over.jpg');

  console.log('another program got there first');
  ({ file, token } = await photo('changed.jpg'));
  await new Promise((r) => setTimeout(r, 30));
  fs.appendFileSync(file, 'x');
  expect('a file that was changed is not written over', (await save(token, pixels(1, 2, 3), { mode: 'replace', format: 'same', ...sizes }))?.stop === 'changed' && notices.length === 0);
  fs.rmSync(file);
  expect('and neither is one that was deleted', (await save(token, pixels(1, 2, 3), { mode: 'replace', format: 'same', ...sizes }))?.stop === 'changed');

  console.log('a read-only file');
  ({ file, token } = await photo('locked.jpg'));
  fs.chmodSync(file, 0o444);
  expect('a read-only file stops the save, with the sentence for it', (await save(token, pixels(1, 2, 3), { mode: 'replace', format: 'same', ...sizes }))?.stop === 'read-only' && notices.at(-1)?.title === "Can't save" && notices.at(-1)?.detail === 'locked.jpg is read-only. Save a copy instead.', JSON.stringify(notices.at(-1)));
  fs.chmodSync(file, 0o666);

  console.log('a picture that was read can be deleted');
  const webp = path.join(root, 'read.webp');
  await sharp({ create: { width: 8, height: 8, channels: 3, background: '#4a8' } }).webp().toFile(webp);
  sharp.cache(true);
  await readImage(webp, { maxEdge: 1e4 });
  expect('a WebP the editor has read is not held open', await fs.promises.rm(webp).then(() => true, () => false));

  console.log('a copy');
  ({ file, token } = await photo('copy.jpg'));
  nextPath = path.join(root, 'copy (edited).png');
  expect('a copy in another format is written where the user chose, and is opened as a tab', (await save(token, pixels(200, 20, 20, 255), { mode: 'copy', format: 'png', ...sizes }))?.copy === 'opened' && (await look(nextPath)).format === 'png' && shown.at(-1) === nextPath);
  expect('and the original is as it was', (await look(file)).first[1] > 150);
  for (const [format, signature, copy] of [['tiff', '49492a00', 'opened'], ['bmp', '424d', 'opened'], ['gif', '474946', 'written'], ['pdf', '255044462d', 'written']]) {
    nextPath = path.join(root, `other.${format}`);
    const result = await save(token, pixels(30, 60, 90), { mode: 'copy', format, ...sizes });
    expect(`a copy as ${format.toUpperCase()} is written, and ${copy === 'opened' ? 'opens as a tab' : 'is not opened, because the editor does not open it'}`, result?.copy === copy && (shown.at(-1) === nextPath) === (copy === 'opened') && fs.readFileSync(nextPath).subarray(0, signature.length / 2).toString('hex') === signature);
  }
  nextPath = path.join(root, 'small.webp');
  expect('a smaller long edge scales the picture', (await save(token, pixels(200, 20, 20), { mode: 'copy', format: 'webp', quality: 70, longEdge: 20, ...sizes }))?.ok === true && (await look(nextPath)).width === 20 && (await look(nextPath)).height === 15);
  nextPath = path.join(root, 'noext.txt');
  expect('a name with the wrong extension gets the right one, and nothing is overwritten', (await save(token, pixels(1, 2, 3), { mode: 'copy', format: 'png', ...sizes }))?.ok === true && fs.existsSync(path.join(root, 'noext.txt.png')) && !fs.existsSync(nextPath));
  nextPath = null;
  expect('cancelling the dialog stops quietly and writes nothing', (await save(token, pixels(1, 2, 3), { mode: 'copy', format: 'png', ...sizes }))?.stop === 'cancelled' && fs.readdirSync(root).every((n) => !n.includes('tmp')));
  nextPath = file;
  const reread = fs.statSync(file).mtimeMs;
  expect('a copy chosen over the original itself is a save over it, so a second one works', (await save(token, pixels(5, 5, 200), { mode: 'copy', format: 'jpg', ...sizes }))?.copy === undefined && (await save(token, pixels(5, 200, 5), { mode: 'replace', format: 'same', ...sizes }))?.ok === true && fs.statSync(file).mtimeMs !== reread);

  console.log('the small pictures a camera hides in a photo');
  const camera = path.join(root, 'camera.jpg');
  const preview = await sharp({ create: { width: 16, height: 12, channels: 3, background: '#c81414' } }).jpeg().toBuffer();
  await cameraPhoto(camera, preview);
  expect('the photo to save has both of them', (await sharp(camera).metadata()).exif.toString('latin1').split(preview.toString('latin1')).length === 3);
  for (const to of ['jpg', 'png', 'webp', 'avif']) {
    const out = path.join(root, `camera-out.${to}`);
    await writeImage(pixels(20, 20, 200), out, to, { ...sizes, metadataFrom: camera });
    const { exif } = await sharp(out).metadata();
    expect(`a ${to} saved from it has neither, and still names the camera`, !!exif && !exif.includes(Buffer.from([0xff, 0xd8, 0xff])) && exif.includes('Camera'), `${exif?.length} bytes`);
  }
  const broken = fs.readFileSync(camera);
  broken.writeUInt32LE(0xffffffff, 92);
  fs.writeFileSync(camera, broken);
  const plain = path.join(root, 'camera-out.jpg');
  await writeImage(pixels(20, 20, 200), plain, 'jpg', { ...sizes, metadataFrom: camera });
  expect('a photo whose thumbnail points outside its tags is saved without them', !(await sharp(plain).metadata()).exif?.includes('Camera'));
  const xmp = (value) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:source="${value}"/></rdf:RDF></x:xmpmeta>`;
  const kept = [];
  for (const value of ['Pomelo test', preview.toString('base64')]) {
    await sharp({ create: { width: W, height: H, channels: 3, background: '#0ac85a' } }).withXmp(xmp(value)).jpeg().toFile(camera);
    await writeImage(pixels(20, 20, 200), plain, 'jpg', { ...sizes, metadataFrom: camera });
    kept.push(!!(await sharp(plain).metadata()).xmp);
  }
  expect('an XMP description is kept, and one with a picture in it is not', kept.join() === 'true,false', kept.join());

  console.log('what the page may not do');
  expect('pixels of the wrong length are refused', await threw(() => save(token, new Uint8Array(10), { mode: 'copy', format: 'png', ...sizes })));
  expect('so is something that is not a byte array', await threw(() => save(token, [1, 2, 3], { mode: 'copy', format: 'png', ...sizes })));
  expect('a token that is not open', await threw(() => save('f'.repeat(64), pixels(1, 2, 3), { mode: 'copy', format: 'png', ...sizes })));
  expect('a save over the original in another format, or smaller', await threw(() => save(token, pixels(1, 2, 3), { mode: 'replace', format: 'png', ...sizes })) && await threw(() => save(token, pixels(1, 2, 3), { mode: 'replace', format: 'same', longEdge: 20, ...sizes })));
  const heic = path.join(root, 'phone.heic');
  fs.writeFileSync(heic, 'x');
  const phone = (await images.open(heic)).token;
  expect('a HEIC file cannot be written over, nor saved as "same"', await threw(() => save(phone, pixels(1, 2, 3), { mode: 'replace', format: 'same', ...sizes })) && await threw(() => save(phone, pixels(1, 2, 3), { mode: 'copy', format: 'same', ...sizes })));
  nextPath = path.join(root, 'phone.jpg');
  expect('but a copy of it as a JPG is fine', (await save(phone, pixels(1, 2, 3), { mode: 'copy', format: 'jpg', ...sizes }))?.ok === true && (await look(nextPath)).format === 'jpeg');

  console.log('the details');
  const noted = async (name) => {
    const { file: at, token: t } = await photo(name);
    await write(at, { ext: 'jpg', changes: { title: 'Harbour', author: 'Pomelo', place: { lat: 3.139, lon: 101.687 } } });
    images.get(t).identity = await fileIdentity(at);
    return { at, t };
  };
  const raw = async (at) => sharp(at).raw().toBuffer(), about = async (at) => (await read(at)).fields;
  const over = { mode: 'replace', format: 'same', untouched: true, ...sizes };
  const { at, t } = await noted('noted.jpg'), pixelsBefore = await raw(at);
  expect('a change of details alone is written over the file without its pixels', (await save(t, null, { ...over, changes: { title: 'Quay' } }))?.ok === true && (await about(at)).title === 'Quay' && (await about(at)).author === 'Pomelo' && (await raw(at)).equals(pixelsBefore));
  expect('and again, because the new identity was kept', (await save(t, null, { ...over, changes: { place: null } }))?.ok === true && (await about(at)).place === null && (await raw(at)).equals(pixelsBefore));
  const { at: whole, t: wholeToken } = await noted('whole.jpg');
  expect('new pixels take the details over, with what was changed', (await save(wholeToken, pixels(200, 20, 20), { mode: 'replace', format: 'same', ...sizes, changes: { author: 'Someone' } }))?.ok === true && (await look(whole)).first[0] > 180 && (await about(whole)).title === 'Harbour' && (await about(whole)).author === 'Someone' && !!(await about(whole)).place);
  for (const [format, untouched] of [['same', true], ['same', false], ['png', false], ['tiff', false]]) {
    const how = untouched ? 'as it is' : `as ${format}`;
    for (const [details, right] of [['keep', (f) => f.title === 'Harbour' && f.place], ['place', (f) => f.title === 'Harbour' && !f.place], ['none', (f) => !f.title && !f.place && !f.author && !f.copyright && !f.camera]]) {
      nextPath = path.join(root, `details-${details}-${untouched}.${format === 'same' ? 'jpg' : format}`);
      const answer = await save(wholeToken, untouched ? null : pixels(1, 2, 3), { mode: 'copy', format, untouched, details, ...sizes });
      const fields = await about(nextPath);
      expect(`a copy ${how} with Details: ${details}`, answer?.ok === true && right(fields), JSON.stringify(fields));
    }
  }
  nextPath = path.join(root, 'cleared.jpg');
  await save(wholeToken, pixels(1, 2, 3), { mode: 'copy', format: 'jpg', ...sizes, changes: { all: true, title: 'Only this' } });
  expect('all removed and a title written after that', (await about(nextPath)).title === 'Only this' && !(await about(nextPath)).author && !(await about(nextPath)).copyright);
  const { at: shut, t: shutToken } = await noted('shut.jpg');
  fs.chmodSync(shut, 0o444);
  expect('a read-only file stops a change of its details, with the sentence for it', (await save(shutToken, null, { ...over, changes: { title: 'x' } }))?.stop === 'read-only');
  fs.chmodSync(shut, 0o666);
  fs.writeFileSync(shut, fs.readFileSync(shut).subarray(0, 60));
  images.get(shutToken).identity = await fileIdentity(shut);
  expect('a damaged file is left as it is, and the notice says that it was the details', (await save(shutToken, null, { ...over, changes: { title: 'x' } }))?.stop === 'failed' && notices.at(-1).detail === 'The details of shut.jpg could not be written.' && fs.statSync(shut).size === 60, JSON.stringify(notices.at(-1)));
  expect('details alone cannot be saved in another format, smaller or redacted', (await Promise.all([{ format: 'png' }, { longEdge: 20 }, { redacted: true }].map((more) => threw(() => save(t, null, { ...over, ...more }))))).every(Boolean));

  console.log('a redacted picture');
  const secret = await photo('secret.jpg'), untouched = fs.readFileSync(secret.file), lines = [];
  let offered = null;
  const guarded = createSave({ images, writeImage, uniquePath, notify: (m) => notices.push(m), log: (...args) => lines.push(args.join(' ')), chooseSavePath: async (suggested) => { offered = suggested; return nextPath ?? suggested; }, show: async () => true });
  const copy = { mode: 'copy', format: 'same', redacted: true, ...sizes };
  expect('it cannot be saved over the original', await threw(() => guarded.save(secret.token, pixels(1, 2, 3), { ...copy, mode: 'replace' })));
  nextPath = path.join(root, 'SECRET.JPG');
  expect('nor by choosing the original in the Save dialog', (await guarded.save(secret.token, pixels(1, 2, 3), copy)).stop === 'redacted' && /original stays as it is/.test(notices.at(-1)?.detail));
  nextPath = path.join(root, 'another-name.jpg');
  fs.linkSync(secret.file, nextPath);
  expect('nor through a second name of the same file', (await guarded.save(secret.token, pixels(1, 2, 3), copy)).stop === 'redacted');
  expect('and the original is as it was', fs.readFileSync(secret.file).equals(untouched));
  nextPath = null;
  expect('a copy is written, under a name that says so', (await guarded.save(secret.token, pixels(1, 2, 3), { ...copy, rendered: 41 })).ok === true && path.basename(offered) === 'secret (redacted).jpg', offered);
  expect('with none of the details of the original', (await look(offered)).exif === false && !fs.readFileSync(offered).includes('Pomelo test'));
  expect('the log says how long it took and never what the file is called', lines.length === 1 && /^image saved in \d+ ms, drawn in 41 ms: 40x30 jpg redacted$/.test(lines[0]), JSON.stringify(lines));

  console.log('HEIC without its engine');
  const noEngine = createSave({ images, writeImage: async () => { throw Object.assign(new Error('missing'), { code: 'NO_ENGINE' }); }, uniquePath, notify: (m) => notices.push(m), log: () => {}, chooseSavePath: async () => path.join(root, 'none.heic'), show: async () => true });
  expect('a missing HEIC engine stops the save with a sentence that says what to install', (await noEngine.save(token, pixels(1, 2, 3), { mode: 'copy', format: 'heic', ...sizes }))?.stop === 'engine' && /HEIC components/.test(notices.at(-1)?.detail) && !fs.existsSync(path.join(root, 'none.heic')));

  console.log('a collage');
  const albums = [], collage = images.create(root).token;
  const album = createSave({ images, writeImage, uniquePath, notify: (m) => notices.push(m), log: () => {}, chooseSavePath: async (suggested) => { albums.push(suggested); return nextPath; }, show: async () => { throw new Error('a collage opened its copy'); } });
  nextPath = path.join(root, 'album.jpg');
  expect('it is saved as a copy, and stays the one on show', (await album.save(collage, pixels(9, 200, 9), { mode: 'copy', format: 'jpg', ...sizes }))?.ok === true && (await look(nextPath)).first[1] > 180);
  expect('with its own name, in the folder of the pictures', albums[0] === path.join(root, 'Collage.jpg'), albums[0]);
  fs.writeFileSync(path.join(root, 'Collage.png'), 'x');
  nextPath = path.join(root, 'album.png');
  await album.save(collage, pixels(9, 200, 9), { mode: 'copy', format: 'png', redacted: true, ...sizes });
  expect('and another where that one is taken', albums[1] === path.join(root, 'Collage (1).png') && fs.existsSync(nextPath), albums[1]);
  expect('it cannot be written over a file it does not have', await threw(() => album.save(collage, pixels(1, 2, 3), { mode: 'replace', format: 'same', ...sizes })) && await threw(() => album.save(collage, pixels(1, 2, 3), { mode: 'copy', format: 'same', ...sizes })));

  console.log('a save at a time');
  const busy = images.get(token);
  busy.saving = true;
  expect('a second save while one runs is turned away', (await save(token, pixels(1, 2, 3), { mode: 'copy', format: 'png', ...sizes }))?.stop === 'busy');
  busy.saving = false;
  finish();
})().catch((e) => { console.error(e); finish(2); });
