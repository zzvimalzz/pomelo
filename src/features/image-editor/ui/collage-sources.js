// SPDX-License-Identifier: AGPL-3.0-or-later
// The pictures a collage is made of: from the tabs that are open, as their edits show them, and from files. A classic script that adds window.editorCollageSources.
(() => {
  const { LONGEST } = window.editorCollageModel;
  const { prepare } = window.editorCollagePaint;
  const { exportPixels } = window.editorRender;
  // The longer side of the copy that the tile of an open picture is drawn from, and of the tile, in pixels.
  const COPY = 320, FACE = 160;

  async function shrunk({ width, height, pixels }, longest) {
    const k = longest / Math.max(width, height), w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
    const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.buffer), width, height), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { width: w, height: h, pixels: new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer) };
  }

  // read(info): the pixels of a picture from the main process (pictures.js).
  function create({ read }) {
    // Null when the picture could not be read. An edited one gets pixels of its own, with its redactions burned in; the others share those of their tab.
    async function fromTab(tab) {
      await tab.loading;
      if (!tab.pixels) return null;
      if (tab.history.isNeutral()) return prepare(tab);
      const { width, height, rgba } = exportPixels(tab, tab.edit);
      return prepare({ width, height, pixels: rgba });
    }

    async function fromFile(token) {
      const info = await window.editorApi.readForCollage(token);
      if (!info) return null;
      const picture = { width: info.width, height: info.height, pixels: await read(info) };
      return prepare(Math.max(info.width, info.height) > LONGEST ? await shrunk(picture, LONGEST) : picture);
    }

    // A small picture of an open tab for its tile, drawn again when its edit has changed.
    async function faceOf(tab) {
      await tab.loading;
      if (!tab.pixels) return null;
      const key = JSON.stringify(tab.edit);
      if (tab.face?.key === key) return tab.face.bitmap;
      tab.copy ??= shrunk(tab, Math.min(COPY, Math.max(tab.width, tab.height)));
      const made = window.editorView.face(tab, await tab.copy, FACE);
      if (!made) return null;
      const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(made.rgba.buffer), made.width, made.height));
      tab.face = { key, bitmap };
      return bitmap;
    }

    return { fromTab, fromFile, faceOf };
  }

  window.editorCollageSources = { create };
})();
