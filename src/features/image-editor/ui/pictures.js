// SPDX-License-Identifier: AGPL-3.0-or-later
// Brings pictures from the main process into the page: the pixels of one that was opened, and those added as a layer or put behind another. A classic script that adds
// window.editorPictures.
(() => {
  const api = window.editorApi;
  // The most pixels kept of the longer side of a picture used as a backdrop, which is seen past the edges of another.
  const BACKDROP_SIDE = 4096;

  // piece: the most bytes in one message.
  function create(piece) {
    // The pixels come in pieces, so no single message holds either process for long. The main process lets go of its copy when told.
    async function read(info) {
      const pixels = new Uint8Array(info.width * info.height * 4);
      for (let at = 0; at < pixels.length; at += piece) pixels.set(await api.pixels(info.token, at, Math.min(at + piece, pixels.length)), at);
      await api.pixelsDone(info.token);
      return pixels;
    }

    async function bitmapOf(info, longest) {
      const pixels = new ImageData(new Uint8ClampedArray((await read(info)).buffer), info.width, info.height);
      const k = Math.min(1, longest / Math.max(info.width, info.height)), side = (v) => Math.max(1, Math.round(v * k));
      return createImageBitmap(pixels, { resizeWidth: side(info.width), resizeHeight: side(info.height), resizeQuality: 'high' });
    }

    // Asks for a picture to put behind the one on show, and resolves its id. It is kept while the window is open, for every tab.
    async function addBackdrop() {
      const [info, ...rest] = await api.addImages(), started = performance.now();
      for (const { token } of rest) await api.pixelsDone(token);
      if (!info) return null;
      window.editorBackdropDraw.pictures.set(info.token, await bitmapOf(info, BACKDROP_SIDE));
      api.took('backdrop image added', performance.now() - started, info.width, info.height);
      return info.token;
    }

    return { read, bitmapOf, addBackdrop };
  }

  window.editorPictures = { create };
})();
