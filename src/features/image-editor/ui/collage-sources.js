// SPDX-License-Identifier: AGPL-3.0-or-later
// The pictures a collage is made of: from the tabs that are open, as their edits show them, and from files. A classic script that adds window.editorCollageSources.
(() => {
  const { prepare, takeFrom } = window.editorCollagePaint;
  const { exportPixels } = window.editorRender;
  // The longer side of the copy that the tile of an open picture is drawn from, and of the tile, in pixels.
  const COPY = 320, FACE = 160;
  // The most pixels kept of all the pictures of a collage together, when it is made: for nine photos, each somewhat larger than its cell in the largest collage.
  const KEPT = 32e6;

  // The whole of a picture, `k` times as large, but no larger than it is.
  const scaled = (picture, k) => takeFrom(picture, { x: 0, y: 0, w: picture.width, h: picture.height }, Math.min(1, k));

  // read(info): the pixels of a picture from the main process (pictures.js).
  function create({ read }) {
    // Null when the picture could not be read. count: how many pictures the collage has. An edited one is drawn again with its redactions burned in, as large as it
    // is needed; the others share the pixels of their tab.
    async function fromTab(tab, count) {
      await tab.loading;
      if (!tab.pixels) return null;
      if (tab.history.isNeutral()) return prepare(tab);
      const { width, height, pixels, mask, alpha, edit } = tab;
      const draw = () => { const drawn = exportPixels({ width, height, pixels, mask, alpha }, edit); return { width: drawn.width, height: drawn.height, pixels: drawn.rgba }; };
      const all = draw();
      return prepare(all, { held: await scaled(all, Math.sqrt(KEPT / count / (all.width * all.height))), cut: async (box, k) => takeFrom(draw(), box, k), quick: true });
    }

    async function fromFile(token, count) {
      const part = async (wanted) => {
        const info = await window.editorApi.readForCollage(token, wanted);
        return info && { ...info, pixels: await read(info), of: info.cut.of };
      };
      const all = await part({ most: KEPT / count });
      return all && prepare(all.cut, { held: all, cut: (box, k) => part({ ...box, k }), quick: all.quick });
    }

    // A small picture of an open tab for its tile, drawn again when its edit has changed.
    async function faceOf(tab) {
      await tab.loading;
      if (!tab.pixels) return null;
      const key = JSON.stringify(tab.edit);
      if (tab.face?.key === key) return tab.face.bitmap;
      tab.copy ??= scaled(tab, COPY / Math.max(tab.width, tab.height));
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
