// SPDX-License-Identifier: AGPL-3.0-or-later
// Forensic: a window that examines pictures, one tab for each. It only reads them: no picture is changed, and nothing found in one is run.
// The rest of the app uses only this file. The window code is loaded the first time a picture is examined.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PIECE, pieceOf } = require('#shared/core/pieces');
const { oneAtATime } = require('#shared/core/queue');
const { fileIdentity, freeBytes, keyOf, sameFile, makeTempDir, removeDirReliably, sweepLeftDirs, dropOwnDirs } = require('#shared/node/fs');
const { inApp } = require('#shared/node/paths');
const { took, pageTimes } = require('#shared/node/log');
const { savedName } = require('./saved-name');
const { MAX_FILE, MAX_HANDED, HASHES, createScan, identify } = require('./scan');
const { createPours } = require('./pour');
const { createCodes } = require('./codes');
const { registerForensicsIpc } = require('./forensics.ipc');

const EXAMINED = ['jpg', 'png', 'webp', 'avif', 'tiff', 'bmp', 'heic', 'gif'];
const MAX_TABS = 10;
const TEMP_TAG = 'forensic';
// The longest side of a picture that is shown, the same as in the image editor.
const MAX_EDGE = 16384;
const MAX_COPY = 128e6;
const OPENING_STEPS = ['page', 'scripts', 'file read', 'picture', 'findings', 'checked'];
const TOOK = { layout: 'layout of the file drawn', rows: 'rows of the JPG counted', strings: 'strings read', inside: 'small picture compared', whole: 'hidden rows shown', view: 'first view drawn', strip: 'small views drawn', unseen: 'pixels looked through', levels: 'error levels drawn', noise: 'noise drawn', spectrum: 'spectrum drawn', files: 'files inside looked for', bits: 'lowest bits looked through', ways: 'other orders of the lowest bits looked through', alone: 'frames compared', signs: 'numbers of the JPG looked through', OutGuess: 'search with OutGuess finished', Jsteg: 'search with Jsteg finished', F5: 'search with F5 finished', extract: 'extraction finished', unzip: 'ZIP listed', shown: 'file of a ZIP shown', wave: 'wave of a sound drawn', pages: 'first page of a PDF drawn', 'tab moved': 'tab dragged', frame: 'first frame shown', played: 'frames played', film: 'small frames drawn', faint: 'frames looked through', movie: 'video opened', more: 'view under More drawn', stored: 'stored values read', mixed: 'frames mixed', compare: 'difference drawn', compared: 'pictures compared' };
const TOOLS = ['binwalk.wasm', 'ruby.wasm', 'ruby.files', 'extract.wasm'];
const CHANGED = 'The picture has changed. Open it again.';
// What Windows puts beside a file from the internet, so that it asks before it is opened.
const DOWNLOADED = '[ZoneTransfer]\r\nZoneId=3\r\n';

// asset(name): path of a file shipped in assets/. getSettings(), setSettings(patch): the stored settings. notify({ title, detail }): the notice in
// the corner of the screen. log(...). readImage(file, { maxEdge, exact, page, part }): decode a picture, or one page or frame of it, to upright RGBA, in
// sRGB or with the values as they are in the file. extOf(file): the format a file name stands for. readDetails, findHidden: see scan.js. hiddenCodes: see codes.js. copyText(text): put it on the
// clipboard. solid: draw an opaque window; by default only before Windows 11. choosePictures(): the files to examine; by default the Open
// dialog on the window. chooseTarget(file): where to save something, or null; by default the Save dialog, which starts at `file`.
function createForensics({ asset, getSettings, setSettings, notify, log, readImage, extOf, readDetails, findHidden, hiddenCodes, copyText, solid, choosePictures, chooseTarget }) {
  const pictures = new Map();
  const scan = createScan({ readDetails, findHidden, log });
  const pours = createPours(HASHES);
  const codes = createCodes({ decoded, giveBack, hiddenCodes, log });
  let win = null;
  let asked = 0;

  const examines = (file) => EXAMINED.includes(extOf(file));
  // What the page is told of a picture. It never gets a path.
  const info = ({ token, name, ext, size }) => ({ token, name, ext, size, tooLarge: size > MAX_FILE });
  function get(token) {
    const picture = typeof token === 'string' ? pictures.get(token) : null;
    if (!picture) throw new Error('unknown picture');
    return picture;
  }

  function createWindow() {
    asked = Date.now();
    win = require('./forensics.window').create({
      asset, solid, saved: getSettings().forensicsView?.window,
      onBounds: (bounds) => setSettings({ forensicsView: { window: bounds } }),
      onGone: () => notify({ title: 'Forensic closed unexpectedly', detail: 'Open the picture again to go on.' }),
    });
    win.on('closed', () => { win = null; for (const token of pictures.keys()) close(token); pours.endAll().catch(() => {}); });
  }

  function close(token) {
    const picture = get(token), { dir } = picture;
    codes.stop(picture);
    pictures.delete(token);
    if (dir) removeDirReliably(dir);
  }

  // Opens each picture as a tab, in the open window or in a new one, and brings the window to the front. Calls are served one at a time.
  const inTurn = oneAtATime((work) => work());
  const open = (paths) => inTurn(() => add(paths));

  // Opens the picture that lies in `poured` in a tab of its own. got: see pour.js.
  const examine = (folder, dir, poured, name, got) => inTurn(async () => {
    const { kind, hashes } = got ?? {}, known = got && [...pictures.values()].find((picture) => picture.same === hashes.sha256);
    if (known) await add([known.file]);
    else if (EXAMINED.includes(kind)) {
      const made = path.join(dir, `picture.${kind}`);
      await fs.promises.rename(poured, made);
      await add([made], { dir, folder, same: hashes.sha256, name: savedName('Picture', { kind, label: 'hidden', name }) });
    }
    if (!got) notify({ title: "Can't examine this picture", detail: 'Not all of it could be read.' });
    if (![...pictures.values()].some((picture) => picture.dir === dir)) await removeDirReliably(dir);
  });

  // The page hands over a file that it opened, piece by piece: for its hashes, to save it or to examine it. Resolves an id for the pieces, or null when
  // the user does not say where to save it.
  async function pour(token, purpose, { sum, size, ...what } = {}) {
    const picture = examined(token), offer = scan.handed(picture, { ...what, bytes: new Uint8Array(0) });
    if (!offer || !(sum === undefined || sum === null || Number.isInteger(sum)) || !(Number.isInteger(size) && size >= 0)) throw new Error('unknown file');
    if (purpose === 'hashes') return pours.begin({ sum, done: (got) => got?.hashes ?? null });
    if (purpose === 'examine') {
      const dir = makeTempDir(TEMP_TAG), file = path.join(dir, 'picture');
      return pours.begin({ file, sum, most: MAX_FILE, done: (got) => examine(picture.folder, dir, file, offer.name, got) });
    }
    if (purpose !== 'save') throw new Error('unknown purpose');
    const target = await targetFor(picture, offer), file = target && path.join(path.dirname(target), `.${crypto.randomUUID()}.pomelo.tmp`);
    if (!target || !win) return null;
    const done = (got, failed) => write(picture, target, async () => {
      if (!got) throw failed ?? Object.assign(new Error('not whole'), { code: 'PART' });
      await fs.promises.rename(file, target);
      return got.size;
    }).finally(() => fs.promises.rm(file, { force: true }));
    const start = async () => {
      if (await freeBytes(path.dirname(target)) < size) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return pours.begin({ file, sum, most: size, hashed: false, done });
    };
    return start().catch(async (e) => { await done(null, e); return null; });
  }

  async function add(paths, more) {
    const shown = [];
    let refusal = null;
    for (const file of paths) {
      const known = [...pictures.values()].find((picture) => keyOf(picture.file) === keyOf(file));
      if (known) { shown.push(known); continue; }
      if (pictures.size >= MAX_TABS) { refusal = { title: 'Too many pictures open', detail: 'Close one to open another.' }; break; }
      const stat = await fs.promises.stat(file).catch(() => null);
      if (!stat?.isFile()) { refusal = { title: "Can't examine this picture", detail: 'The file could not be read.' }; continue; }
      const picture = { token: crypto.randomBytes(32).toString('hex'), file: path.resolve(file), folder: path.dirname(path.resolve(file)), name: path.basename(file), ext: extOf(file), size: stat.size, ...more };
      pictures.set(picture.token, picture);
      shown.push(picture);
    }
    if (refusal) notify(refusal);
    if (!shown.length) return;
    if (!win) { createWindow(); return; }
    win.webContents.send('forensics:opened', shown.map(info));
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function openDropped(paths) {
    const files = Array.isArray(paths) ? paths.filter((file) => typeof file === 'string' && path.isAbsolute(file) && examines(file)) : [];
    if (files.length) return open(files);
    notify({ title: 'Pictures only', detail: 'Drop a picture to examine it.' });
  }

  async function openDialog() {
    const files = await (choosePictures ?? (() => require('./forensics.window').choosePictures(win, EXAMINED)))();
    if (files.length) await openDropped(files);
  }

  // A file over the limit is refused here as well as in the page.
  function examined(token) {
    const picture = get(token);
    if (picture.size > MAX_FILE) throw new Error('too large to examine');
    return picture;
  }

  // Resolves { length, hashes }. The page asks again when it shows what the picture leaves out, and is told when the file is no longer the same.
  async function file(token) {
    const picture = examined(token), known = !!picture.sha256, { data, hashes, failed } = await scan.read(picture);
    if (failed) {
      if (known) { scan.release(picture); notify({ title: "Can't show this", detail: CHANGED }); }
      return { failed };
    }
    picture.bytes = data;
    return { length: data.length, hashes };
  }

  // Node can keep the memory of what nothing uses any more for minutes.
  function giveBack(data) {
    if (data.length === data.buffer.byteLength) data.buffer.transfer(0);
  }

  // Every time after the first it has to be the same file, because the page puts what it gets together.
  async function decoded(picture, options) {
    const identity = await fileIdentity(picture.file);
    if (picture.identity && !sameFile(identity, picture.identity)) throw Object.assign(new Error('the file changed'), { code: 'CHANGED' });
    const found = await readImage(picture.file, { maxEdge: MAX_EDGE, ...options });
    picture.identity = identity;
    return found;
  }

  // Resolves { length, width, height, alpha, pages, exact } of the decoded picture, or { failed: true } for one that cannot be shown. exact: the
  // values as they are in the file, for the views; the answer says whether they are, as they always are without a colour profile. page: which one
  // of several, from 0. most: about how many pixels it may have, for a copy; `size` is then what the picture has.
  async function pixels(token, exact, page, most) {
    if (!Number.isInteger(page) || page < 0) throw new Error('unknown page');
    if (most !== undefined && !(Number.isInteger(most) && most > 0 && most <= MAX_COPY)) throw new Error('unknown size');
    const picture = examined(token), started = Date.now(), again = !!picture.identity;
    try {
      const { data, width, height, hasAlpha, pages, profile, cut } = await decoded(picture, { exact, page, part: most && { most } });
      if (!most) log(`forensic: ${exact ? 'exact pixels' : 'picture'} decoded in ${took(started)}: ${width}x${height}`);
      picture.pixels = data;
      return { length: data.length, width, height, alpha: hasAlpha, pages, exact: exact || !profile, size: cut && { width: cut.width, height: cut.height } };
    } catch (e) {
      log(`forensic: picture not decoded after ${took(started)}:`, e.code || e.name);
      if (again && !most) notify({ title: exact ? "Can't show this view" : "Can't show this page", detail: e.code === 'CHANGED' ? CHANGED : 'The file could not be read.' });
      return { failed: true };
    }
  }

  async function video(token) {
    const picture = examined(token);
    try {
      picture.video = await scan.video(picture);
      return { length: picture.video.length };
    } catch (e) {
      log('forensic: video not read:', e.code || e.name);
      notify({ title: "Can't play this", detail: e.code === 'CHANGED' ? CHANGED : 'The file could not be read.' });
      return { failed: true };
    }
  }

  const held = (what) => { if (!['bytes', 'pixels', 'video', 'found'].includes(what)) throw new Error('unknown part'); return what; };

  function done(token, what) {
    const picture = get(token);
    const data = picture[held(what)];
    picture[what] = null;
    if (what === 'bytes') scan.release(picture);
    else if (data) giveBack(data);
  }

  function tool(name) {
    if (!TOOLS.includes(name)) throw new Error('unknown program');
    return fs.promises.readFile(inApp('native', 'bin', 'forensic', name));
  }

  // Something that was found: by its id in scan.offers, or as scan.handed takes it.
  async function offerOf(picture, what) {
    const offer = what && typeof what === 'object' ? scan.handed(picture, what) : (await scan.offers(picture)).get(what);
    if (!offer) throw new Error('nothing there');
    return offer;
  }

  // Resolves { length } of something that was found, for the page to look into.
  async function found(token, what) {
    const picture = examined(token);
    try {
      picture.found = await scan.extract(picture, await offerOf(picture, what));
      return { length: picture.found.length };
    } catch (e) {
      log('forensic: something found was not read:', e.code || e.name);
      if (e.code === 'CHANGED') notify({ title: "Can't open this", detail: CHANGED });
      return { failed: true };
    }
  }

  const targetFor = (picture, offer) => (chooseTarget ?? ((file) => require('./forensics.window').chooseTarget(win, file)))(path.join(picture.folder, savedName(path.parse(picture.name).name, offer)));

  // Saves something that was found where the user says. Resolves whether it was saved.
  async function save(token, what) {
    const picture = examined(token), offer = await offerOf(picture, what), target = await targetFor(picture, offer);
    return !!target && write(picture, target, async () => { const bytes = await scan.extract(picture, offer); await fs.promises.writeFile(target, bytes); return bytes.length; });
  }
  // put(): writes the target and resolves its size.
  async function write(picture, target, put) {
    const started = Date.now();
    try {
      const there = await fileIdentity(target).catch(() => null);
      if (there && sameFile(there, await fileIdentity(picture.file))) throw Object.assign(new Error('the picture itself'), { code: 'SAME' });
      const size = await put();
      // A USB stick with FAT cannot hold the mark.
      await fs.promises.writeFile(`${target}:Zone.Identifier`, DOWNLOADED).catch((e) => log('forensic: saved without the downloaded-file mark:', e.code));
      log(`forensic: something found was saved in ${took(started)}: ${size} bytes`);
      return true;
    } catch (e) {
      log(`forensic: nothing saved after ${took(started)}:`, e.code || e.name);
      if (e.code !== 'STOPPED') notify({ title: "Can't save this", detail: { CHANGED, SAME: 'That is the picture itself. Choose another name.', PART: 'Not all of it could be read.', ENOSPC: 'There is not enough room on this drive.' }[e.code] ?? 'The file could not be written.' });
      return false;
    }
  }

  const registerIpc = () => registerForensicsIpc({
    state: () => ({ pictures: [...pictures.values()].map(info), piece: PIECE, most: MAX_TABS }),
    file, pixels, video, found, done, save, tool, identify,
    codes: (token, lowBits) => codes.look(examined(token), lowBits),
    stopCodes: (token) => codes.stop(pictures.get(token)),
    details: (token) => scan.details(examined(token)),
    carried: (token) => scan.carried(examined(token)),
    piece: (token, what, begin, end) => pieceOf(get(token)[held(what)], begin, end),
    close, pour,
    pourPiece: pours.add,
    pourEnd: (id, whole, stopped) => pours.end(id, whole === true, stopped === true),
    openDropped, openDialog,
    copy: (text) => { if (typeof text === 'string' && text.length <= MAX_HANDED) copyText(text); },
    timings: (times) => log('forensic window:', pageTimes(times, OPENING_STEPS, asked)),
    took: (what, ms, count) => { if (Object.hasOwn(TOOK, what) && Number.isFinite(ms) && Number.isFinite(count)) log(`forensic: ${TOOK[what]} in ${Math.round(ms)} ms: ${Math.round(count)}`); },
    isForensics: (sender) => !!win && !win.isDestroyed() && win.webContents === sender,
  });

  return { open, registerIpc, examines, sweep: () => sweepLeftDirs(TEMP_TAG), closeAll: () => { pictures.clear(); dropOwnDirs(TEMP_TAG); } };
}

module.exports = { createForensics };
