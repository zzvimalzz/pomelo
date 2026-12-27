// SPDX-License-Identifier: AGPL-3.0-or-later
// The image editor: a window that shows pictures, one tab for each. The rest of the app uses only this file. The window code is loaded
// the first time a picture is opened, so a Pomelo that never opens one pays nothing for it.
const crypto = require('crypto');
const path = require('path');
const { PIECE } = require('#shared/core/pieces');
const { keepRecentColour } = require('#shared/core/colours');
const { took, pageTimes } = require('#shared/node/log');
const { sameFile } = require('#shared/node/fs');
const { createImages } = require('./images');
const { MAX_TABS, COLLAGE, SLOW, SLOW_KEPT, editable, isCollage } = require('./limits');
const { cleanView } = require('./view');
const { createSave } = require('./save');
const { createReader } = require('./read-text');
const { createCutter } = require('./cut-out');
const { createDetails, describe } = require('./details');
const { examine } = require('./hidden');
const { registerEditorIpc } = require('./editor.ipc');

const OPENING_STEPS = ['page', 'scripts', 'pixels', 'first picture'];

// What the page says took a while, as a line of the log: how many milliseconds, and what the numbers after it count.
const TOOK = {
  'layers drawn': (ms, count) => `layers drawn in ${ms} ms: ${count}`,
  'images added': (ms, count) => `images added as layers in ${ms} ms: ${count}`,
  'layer moved': (ms, count, slowest) => `layer dragged for ${ms} ms, longest frame ${slowest} ms, of ${count}`,
  'tab moved': (ms, count, slowest) => `tab dragged for ${ms} ms, longest frame ${slowest} ms, of ${count}`,
  'text read': (ms, lines, codes) => `text read in ${ms} ms: ${lines} lines, ${codes} codes`,
  'backdrop image added': (ms, width, height) => `backdrop image added in ${ms} ms: ${width}x${height}`,
  'backdrop tiles drawn': (ms, count) => `backdrop tiles drawn in ${ms} ms: ${count}`,
  'page resized': (ms, slowest) => `page dragged for ${ms} ms, longest frame ${slowest} ms`,
  'collage made': (ms, count) => `collage made in ${ms} ms: ${count} pictures`,
  'collage painted': (ms, count, long) => `collage painted in ${ms} ms: ${count} pictures, ${long} px`,
  'collage moved': (ms, count, slowest) => `collage moved in ${ms} ms, longest frame ${slowest} ms, of ${count}`,
  'collage changed': (ms, count, slowest) => `collage dragged for ${ms} ms, longest frame ${slowest} ms, of ${count}`,
  'background removed': (ms, width, height) => `background removed in ${ms} ms: ${width}x${height}`,
};

// The engines the page can ask to install, by what it wants to do.
const ENGINE_FOR = { __proto__: null, text: 'ocr', cutOut: 'cutout' };

const REASONS = {
  ENOENT: 'The file is no longer there.', ENOTFILE: 'This is not a file.',
  EACCES: "Windows won't let Pomelo read this file.", EPERM: "Windows won't let Pomelo read this file.", EBUSY: "Windows won't let Pomelo read this file.",
};

const TOO_MANY = { title: 'Too many images open', detail: 'Close one to open another.' };
const IMAGES_ONLY = { title: 'Images only', detail: 'Drop an image to edit it.' };
const REFUSALS = {
  TOO_LARGE: { title: 'This image is too large to edit', detail: 'Pomelo edits images up to 16,384 pixels on a side.' },
  ANIMATED: { title: "Can't edit an animated image", detail: 'Pomelo edits still images.' },
};

// asset(name): path of a file shipped in assets/. getSettings(), setSettings(patch): the stored settings. notify({ title, detail }): the
// notice in the corner of the screen. log(...). readImage(file, { maxEdge, part }): decode a picture to upright RGBA. showInFolder(file):
// show a file in Explorer. writeImage(rgba, out, format, options) and uniquePath(dir, base, ext): the conversion feature's. qualities: its
// default quality for each format that has one. extOf(file): the format a file name stands for, with spellings like .jpeg folded in.
// solid: draw an opaque window; by default only before Windows 11. chooseSavePath(suggested, format): where a copy goes, or null; by
// default the Save dialog on the editor window. chooseImages(): the files to add as layers; by default the Open dialog on it. readPicture(jpg),
// openExternal(url), copyText(text): see read-text.js. findSubject(jpg, { signal }): see cut-out.js. installEngine(key, onNote): install an
// engine as the Engines page does, calling onNote(note, fraction) as it goes, and resolve { ok, message }.
function createEditor({ asset, getSettings, setSettings, notify, log, readImage, writeImage, uniquePath, qualities, showInFolder, extOf, solid, chooseSavePath, chooseImages, readPicture, findSubject, openExternal, copyText, installEngine }) {
  const images = createImages({ readImage, extOf });
  const canEdit = (file) => editable(extOf(file));
  const reader = createReader({ images, readPicture, openExternal, copyText, notify, log });
  const cutter = createCutter({ images, findSubject, log });
  let win = null;
  let asked = 0;
  let queue = Promise.resolve();
  let leaving = false;
  // The files of the pictures in collages, by token: { file, told, identity }, `told` being shared by those chosen together. The page reads each scaled for its
  // place, and again when it needs more of it, because the pixels of nine large ones would fill the memory.
  const collaged = new Map();
  // The collages to make as soon as the page is there, each a list of those tokens.
  let collages = [], pageReady = false;
  let folder = null;
  const saver = createSave({
    images, writeImage, uniquePath, notify, log,
    show: async (file) => { await open([file]); return !!images.find(file); },
    chooseSavePath: chooseSavePath ?? ((suggested, format) => require('./editor.window').chooseSavePath(win, suggested, format)),
  });

  // Writes only what is valid and what differs from what is stored, so a page that repeats itself does not rewrite the file.
  function rememberView(patch) {
    const stored = cleanView(getSettings().imageView);
    const changed = Object.entries(cleanView(patch)).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(stored[key]));
    if (changed.length) setSettings({ imageView: { ...getSettings().imageView, ...Object.fromEntries(changed) } });
  }

  const focus = () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); };

  // Opens each picture as a tab, in the open window or in a new one, and brings the window to the front. Calls are served one at a time,
  // so the files of one Explorer selection do not overtake each other. A file that is open already is shown, not opened twice.
  function open(paths) {
    const turn = queue.then(() => add(paths));
    queue = turn.catch(() => {});
    return turn;
  }

  function createWindow() {
    asked = Date.now();
    pageReady = false;
    win = require('./editor.window').create({
      asset, solid, saved: getSettings().imageView?.window,
      onBounds: (bounds) => setSettings({ imageView: { ...getSettings().imageView, window: bounds } }),
      onGone: () => notify({ title: 'The picture editor closed unexpectedly', detail: images.anyDirty() ? 'Changes that were not saved are lost.' : 'Open the picture again to go on.' }),
    });
    // The page asks about each picture with changes before it lets the window go.
    win.on('close', (e) => {
      if (leaving || !images.anyDirty()) return;
      e.preventDefault();
      win.webContents.send('imged:closing');
    });
    win.on('closed', () => { win = null; leaving = false; cutter.stopAll(); images.closeAll(); collaged.clear(); collages = []; });
    return win;
  }

  // Decodes one picture: { image }, or { refusal } with what to tell the user.
  async function read(file, options) {
    try {
      const started = Date.now();
      const image = await images.open(file, options);
      folder = path.dirname(file);
      log('image decoded in', took(started), `${image.width}x${image.height}`, image.ext);
      return { image };
    } catch (e) {
      log('cannot open image:', path.extname(file), e.code || e.message);
      return { refusal: REFUSALS[e.code] || { title: "Can't open this image", detail: REASONS[e.code] || 'The file could not be read.' } };
    }
  }

  async function add(paths) {
    // A new window comes up before its pictures are read, which can take seconds on a slow PC.
    const made = paths.length && (!win || win.isDestroyed()) ? createWindow() : null;
    const shown = [];
    let refusal = null;
    for (const file of paths) {
      const known = images.find(file);
      if (known) { shown.push(known); continue; }
      if (images.list().length >= MAX_TABS) { refusal = TOO_MANY; break; }
      const { image, refusal: why } = await read(file);
      if (image) shown.push(image);
      refusal ??= why;
    }
    if (refusal) notify(refusal);
    if (made) {
      // Closed while its pictures were being read: they go with it.
      if (made.isDestroyed()) for (const { token } of shown) images.close(token);
      else if (shown.length) made.webContents.send('imged:opened', shown);
      else if (!images.list().length) made.destroy();
    } else if (win && !win.isDestroyed()) {
      if (shown.length) win.webContents.send('imged:opened', shown);
      focus();
    } else if (shown.length) createWindow();
  }

  async function openDialog() {
    await open(await require('./editor.window').choosePictures(win && !win.isDestroyed() ? win : null));
  }

  // Asks for pictures to put on the one on show, and decodes them for the page. The dialog lists only what can be edited, but any name can
  // be typed into it.
  async function addImages() {
    const asker = win;
    const files = await (chooseImages ?? (() => require('./editor.window').choosePictures(asker, 'Add images')))();
    const added = [];
    let refusal = files.length > MAX_TABS ? { title: 'Too many images', detail: `Add up to ${MAX_TABS} at a time.` } : null;
    for (const file of files.slice(0, MAX_TABS)) {
      const { image, refusal: why } = canEdit(file) ? await read(file, { layer: true }) : { refusal: { title: "Can't add this file", detail: 'Pomelo adds images only.' } };
      if (image) added.push(image);
      refusal ??= why;
    }
    if (refusal) notify(refusal);
    // Closed while they were being read: they go with it.
    if (asker.isDestroyed()) for (const { token } of added) images.close(token);
    return added;
  }

  const picturesIn = (paths) => (Array.isArray(paths) ? paths : []).filter((file) => typeof file === 'string' && path.isAbsolute(file) && canEdit(file));
  function openDropped(paths) {
    const pictures = picturesIn(paths);
    if (pictures.length) return open(pictures);
    notify(IMAGES_ONLY);
  }

  // Gives the page tokens for the pictures among the paths, as many as there is room for, to read with readPart.
  function hold(paths, room) {
    const pictures = picturesIn(paths), told = { yet: false };
    if (pictures.length) folder = path.dirname(pictures[0]);
    else if (paths.length) notify(IMAGES_ONLY);
    const tokens = pictures.slice(0, Math.max(0, room)).map((file) => {
      const token = crypto.randomBytes(32).toString('hex');
      collaged.set(token, { file, told, identity: null });
      return token;
    });
    return { tokens, left: pictures.length - tokens.length };
  }
  // Null when the file cannot be read, or is no longer the one that was read first, which is only told the first time: the page goes on with what it has. quick: whether it can be read again without a wait.
  async function readPart(token, part) {
    const held = collaged.get(token), asker = win;
    if (!held) throw new Error('unknown image');
    if (!part || !Object.values(part).every(Number.isFinite)) throw new Error('bad part');
    const quick = !SLOW.includes(extOf(held.file));
    const { image, refusal } = await read(held.file, { layer: true, part: part.most && !quick ? { most: Math.max(part.most, SLOW_KEPT) } : part });
    if (refusal && !held.identity && !held.told.yet) { held.told.yet = true; notify(refusal); }
    if (!image) return null;
    const { identity } = images.get(image.token);
    held.identity ??= identity;
    if (!asker.isDestroyed() && sameFile(identity, held.identity)) return { ...image, quick };
    images.close(image.token);
    return null;
  }
  const roomFor = (count) => (Number.isInteger(count) ? COLLAGE[1] - Math.max(0, count) : 0);
  async function chooseForCollage(count) {
    return hold(await (chooseImages ?? (() => require('./editor.window').choosePictures(win, 'Add images')))(), roomFor(count));
  }

  // Makes a collage of these pictures, in the open window or in a new one.
  const canCollage = (paths) => isCollage(paths.length) && paths.every((file) => typeof file === 'string' && path.isAbsolute(file) && canEdit(file));
  function openCollage(paths) {
    if (!win || win.isDestroyed()) createWindow();
    else focus();
    const { tokens } = hold(paths, COLLAGE[1]);
    if (pageReady) win.webContents.send('imged:collage', tokens);
    else collages.push(tokens);
  }
  // A tab for a collage, or null when there are too many tabs.
  function createCollage() {
    if (images.list().length < MAX_TABS) return images.create(folder);
    notify(TOO_MANY);
    return null;
  }

  // Closes the window without asking when no picture has changes, and resolves whether the window is gone.
  function closeIfSaved() {
    if (!win || win.isDestroyed()) return Promise.resolve(true);
    if (images.anyDirty()) return Promise.resolve(false);
    return new Promise((resolve) => { win.once('closed', () => resolve(true)); leaving = true; win.close(); });
  }

  function closeImage(token) {
    cutter.stop(token);
    images.close(token);
    if (!images.list().length) win?.close();
  }

  async function installFor(purpose) {
    if (!ENGINE_FOR[purpose]) throw new Error('unknown engine');
    const { ok, message } = await installEngine(ENGINE_FOR[purpose], (note, fraction) => win?.webContents.send('imged:install-note', { note, fraction }));
    return { ok, message };
  }

  const registerIpc = () => registerEditorIpc({
    images,
    state: () => {
      pageReady = true;
      return { images: images.list(), collages: collages.splice(0), view: cleanView(getSettings().imageView), piece: PIECE, quality: qualities };
    },
    closeImage,
    openDropped,
    addImages,
    collage: { choose: chooseForCollage, drop: (paths, count) => hold(paths, roomFor(count)), read: readPart, create: createCollage },
    showInFolder: (token) => { const file = images.fileOf(token); if (file) showInFolder(file); },
    reader,
    cutter,
    details: createDetails({ images, log }),
    installFor,
    setView: rememberView,
    recentColours: (colour) => keepRecentColour({ getSettings, setSettings }, colour),
    setFullScreen: (on) => win?.setFullScreen(on),
    save: (token, options) => saver.save(token, images.received(token), options),
    setDirty: (token, dirty) => images.setDirty(token, dirty === true),
    closeWindow: () => { leaving = true; win?.close(); },
    timings: (times) => log('image window:', pageTimes(times, OPENING_STEPS, asked)),
    took: (what, numbers) => { if (Object.hasOwn(TOOK, what) && numbers.every((n) => n === undefined || Number.isFinite(n))) log(TOOK[what](...numbers.map(Math.round))); },
    isEditor:(sender) => !!win && !win.isDestroyed() && win.webContents === sender,
  });

  // readDetails(file, more) and findHidden(file, format) are for a file that is not open here: see describe in details.js and examine in hidden.js.
  return { readDetails: describe, findHidden: examine, open, openDialog, openDropped, openCollage, canCollage, registerIpc, editable: canEdit, unsaved: images.anyDirty, busy: images.anySaving, closeIfSaved, closeAll: images.closeAll };
}

module.exports = { createEditor };
