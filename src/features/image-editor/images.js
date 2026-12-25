// SPDX-License-Identifier: AGPL-3.0-or-later
// The pictures the editor has open, one for each tab. A picture is decoded once, when it is opened; the page reads the pixels in pieces
// and then says it has them, which frees the main process's copy. An entry also keeps what Save needs: the file, what it was when it
// was read, and whether the page has changes to save. A picture put on another one as a layer has no tab and is kept only until the page
// has its pixels. A collage has a tab but no file, until a copy of it is saved. The page never gets a path. No Electron in here.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PIECE, pieceOf } = require('#shared/core/pieces');
const { fileIdentity } = require('#shared/node/fs');
const { MAX_EDGE, WRITABLE } = require('./limits');
const { holds } = require('./metadata');

const keyOf = (file) => path.resolve(file).toLowerCase();
const info = ({ token, name, ext, width, height, density, alpha, cut }) => ({ token, name, ext, width, height, density, alpha, cut, writable: WRITABLE.includes(ext), holdsDetails: holds(ext) });

// readImage(file, { maxEdge, part }): decodes a picture, or a part of it, to upright sRGB RGBA, resolving { data, width, height, density, hasAlpha, cut } (the conversion
// feature's, handed in by the app; it throws code TOO_LARGE for a picture with a side over maxEdge). extOf(file): the
// format a file name stands for. `writable` tells the page whether Save can write over the file, and
// `holdsDetails` whether its format has a place for a title, a location and so on.
function createImages({ readImage, extOf }) {
  const byToken = new Map();

  // The entry itself, with the path: for the main process only.
  const get = (token) => {
    const image = typeof token === 'string' ? byToken.get(token) : null;
    if (!image) throw new Error('unknown image');
    return image;
  };

  const tabs = () => [...byToken.values()].filter((i) => !i.layer);
  // Windows paths are not case-sensitive, so two spellings of one file are one picture.
  const find = (file) => { const image = tabs().find((i) => i.key === keyOf(file)); return image ? info(image) : null; };
  const list = () => tabs().map(info);

  // part: see readImage.
  async function open(file, { layer = false, part } = {}) {
    if (!(await fs.promises.stat(file)).isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOTFILE' });
    const identity = await fileIdentity(file);
    const { data, width, height, density, hasAlpha, cut } = await readImage(file, { maxEdge: MAX_EDGE, part });
    const image = {
      token: crypto.randomBytes(32).toString('hex'), file, key: keyOf(file), name: path.basename(file), ext: extOf(file),
      width, height, density, alpha: hasAlpha, cut, data, identity, layer, dirty: false, saving: false,
    };
    byToken.set(image.token, image);
    return info(image);
  }

  // A tab for a collage, whose pixels the page makes. folder: where Save suggests to put it.
  function create(folder) {
    const names = tabs().map((image) => image.name);
    let name = 'Collage';
    for (let n = 2; names.includes(name); n++) name = `Collage ${n}`;
    const image = { token: crypto.randomBytes(32).toString('hex'), file: null, key: null, name, ext: null, folder, density: 96, alpha: false, data: null, identity: null, layer: false, dirty: true, saving: false };
    byToken.set(image.token, image);
    return info(image);
  }

  const pixels = (token, begin, end) => pieceOf(get(token).data, begin, end);

  // The page sends the picture it rendered for Save in pieces too, in order: a message of hundreds of megabytes crashed the page. With room put
  // round it, it is larger than the one that was opened.
  function receive(token, total, begin, piece) {
    const image = get(token);
    if (begin === 0) image.incoming = Number.isInteger(total) && total > 0 && total % 4 === 0 && total <= MAX_EDGE * MAX_EDGE * 4 ? { data: new Uint8Array(total), at: 0 } : null;
    const { incoming } = image;
    if (!incoming || total !== incoming.data.length || begin !== incoming.at || !(piece instanceof Uint8Array) || !piece.length || piece.length > PIECE || begin + piece.length > total) {
      image.incoming = null;
      throw new Error('bad range');
    }
    incoming.data.set(piece, begin);
    incoming.at += piece.length;
  }

  // The whole picture the page sent, once, or null when some of it is missing.
  function received(token) {
    const image = get(token);
    const { incoming } = image;
    image.incoming = null;
    return incoming && incoming.at === incoming.data.length ? incoming.data : null;
  }

  const pixelsDone = (token) => { const image = get(token); image.data = null; if (image.layer) byToken.delete(token); };
  const fileOf = (token) => get(token).file;
  const setDirty = (token, dirty) => { get(token).dirty = dirty; };
  const close = (token) => { byToken.delete(get(token).token); };

  return { find, list, open, create, pixels, pixelsDone, receive, received, fileOf, setDirty, anyDirty: () => [...byToken.values()].some((i) => i.dirty), anySaving: () => [...byToken.values()].some((i) => i.saving), get, close, closeAll: () => byToken.clear() };
}

module.exports = { createImages };
