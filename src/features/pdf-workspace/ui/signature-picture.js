// SPDX-License-Identifier: AGPL-3.0-or-later
// Pictures of signatures: a PNG on a transparent ground, made on a canvas from a typed name, a drawing or a picture. A classic script that adds window.workspaceSignaturePicture.
(() => {
  const INK = '#1c1c1e';
  const SCALE = 4;
  const LIMIT = { width: 180 * SCALE, height: 72 * SCALE };
  const MAX_SIDE = 4096;
  const PICTURE_SIDE = 1600;
  const PAPER = { white: 240, grey: 150 };

  async function base64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
  }

  const blobOf = (png) => new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' });

  async function encode(source, turn) {
    const k = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    const [w, h] = [Math.round(source.width * k), Math.round(source.height * k)];
    const sideways = turn % 180 !== 0;
    const canvas = new OffscreenCanvas(sideways ? h : w, sideways ? w : h);
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
    return base64(await canvas.convertToBlob({ type: 'image/png' }));
  }

  async function finish(source) {
    const scratch = new OffscreenCanvas(source.width, source.height);
    const read = scratch.getContext('2d', { willReadFrequently: true });
    read.drawImage(source, 0, 0);
    const { data, width, height } = read.getImageData(0, 0, source.width, source.height);
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] <= 8) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) return null;
    const [w, h] = [right - left + 1, bottom - top + 1];
    const k = Math.min(LIMIT.width / w, LIMIT.height / h);
    const out = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(scratch, left, top, w, h, 0, 0, out.width, out.height);
    return { blob: await out.convertToBlob({ type: 'image/png' }), width: out.width / SCALE, height: out.height / SCALE };
  }

  function typed(name, face) {
    const size = 160;
    const font = `${size}px "${face}"`;
    const probe = new OffscreenCanvas(1, 1).getContext('2d');
    probe.font = font;
    const canvas = new OffscreenCanvas(Math.ceil(probe.measureText(name).width) + size, size * 2);
    const ctx = canvas.getContext('2d');
    ctx.font = font;
    ctx.fillStyle = INK;
    ctx.fillText(name, size / 2, size * 1.3);
    return canvas;
  }

  async function fromPicture(file) {
    const bitmap = await createImageBitmap(file);
    const k = Math.min(1, PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = pixels;
    for (let i = 0; i < data.length; i += 4) {
      const darkest = Math.min(data[i], data[i + 1], data[i + 2]);
      data[i + 3] *= Math.min(1, Math.max(0, (PAPER.white - darkest) / (PAPER.white - PAPER.grey)));
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  async function fromPng(png) {
    const bitmap = await createImageBitmap(blobOf(png));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas;
  }

  async function thumbnail(canvas, png) {
    const bitmap = await createImageBitmap(blobOf(png));
    const k = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (canvas.width - bitmap.width * k) / 2, (canvas.height - bitmap.height * k) / 2, bitmap.width * k, bitmap.height * k);
    bitmap.close();
  }

  async function placeable(png, id) {
    const bitmap = await createImageBitmap(blobOf(png));
    const made = { id, blob: blobOf(png), width: bitmap.width / SCALE, height: bitmap.height / SCALE };
    bitmap.close();
    return made;
  }

  window.workspaceSignaturePicture = { INK, base64, encode, finish, typed, fromPicture, fromPng, thumbnail, placeable };
})();
