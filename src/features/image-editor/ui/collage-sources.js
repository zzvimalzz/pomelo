// SPDX-License-Identifier: AGPL-3.0-or-later
// The pictures a collage is made of: from the tabs that are open, as their edits show them, and from files. A classic script that adds window.editorCollageSources.
(() => {
  const { prepare, takeFrom } = window.editorCollagePaint;
  const { exportPixels } = window.editorRender;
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

    return { fromTab, fromFile };
  }

  window.editorCollageSources = { create };
})();
