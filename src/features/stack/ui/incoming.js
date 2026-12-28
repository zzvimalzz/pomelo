// SPDX-License-Identifier: AGPL-3.0-or-later
// What is dropped on the stack or pasted into it: files by their path, and pictures that have none as PNG.
window.pomeloIncoming = (() => {
  const api = window.stack;

  async function asPng(file) {
    const picture = await createImageBitmap(file);
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    canvas.getContext('2d').drawImage(picture, 0, 0);
    picture.close();
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  }

  function take(data) {
    const files = [...data.files], paths = files.map((file) => api.pathFor(file)).filter(Boolean);
    if (paths.length) { api.add(paths); return; }
    for (const file of files) if (file.type.startsWith('image/')) asPng(file).then(api.addPicture, () => {});
  }

  return { take };
})();
