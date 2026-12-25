// SPDX-License-Identifier: AGPL-3.0-or-later
// The copy of a picture that a helper program is sent. A classic script that adds window.editorPictureCopy.
(() => {
  // The most a helper is sent. A larger copy takes longer and finds little more, and a canvas cannot be much longer than this side.
  const MAX_PIXELS = 16e6, MAX_SIDE = 16000;

  // The picture as a JPG, on white where it is clear, with its size, and mirrored if asked.
  async function create(tab, mirrored = false) {
    // A collage is painted in full a moment after its last change.
    await tab.painting;
    const { pixels, width, height } = tab;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height))), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const picture = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.buffer), width, height), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
    const canvas = new OffscreenCanvas(w, h), context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, w, h);
    if (mirrored) context.setTransform(-1, 0, 0, 1, w, 0);
    context.drawImage(picture, 0, 0);
    picture.close();
    return { jpg: new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer()), scale, width: w, height: h };
  }

  window.editorPictureCopy = { create };
})();
