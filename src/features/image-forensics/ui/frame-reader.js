// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that decodes the frames of an animated picture, one at a time. First it gets { bytes, kind }, then { id, frame, exact, thumb } for
// each, counted from 0. It answers with { id, answer }: { bitmap }, no larger than thumb if that is given, with exact { data, width, height }, or {}.
(() => {
  let decoder, fresh = true, line = Promise.resolve();

  async function read({ frame, exact, thumb }) {
    // Chromium keeps every frame it decodes, unless they are asked for in order from the first.
    if (fresh && frame === 1) (await decoder.decode({ frameIndex: 0 })).image.close();
    fresh = false;
    const { image } = await decoder.decode({ frameIndex: frame }), { displayWidth: width, displayHeight: height } = image;
    try {
      if (thumb) {
        const k = Math.min(thumb.width / width, thumb.height / height);
        return { bitmap: await createImageBitmap(image, { resizeWidth: Math.max(1, Math.round(width * k)), resizeHeight: Math.max(1, Math.round(height * k)), resizeQuality: 'medium' }) };
      }
      if (!exact) return { bitmap: await createImageBitmap(image) };
      const data = new Uint8Array(width * height * 4);
      await image.copyTo(data, { format: 'RGBA' });
      return { data, width, height };
    } finally { image.close(); }
  }

  self.onmessage = ({ data }) => {
    if (data.bytes) {
      decoder = new ImageDecoder({ data: data.bytes, type: `image/${data.kind}`, transfer: [data.bytes] });
      return;
    }
    line = line.then(() => read(data)).catch(() => ({})).then((answer) => {
      self.postMessage({ id: data.id, answer }, [answer.bitmap ?? answer.data?.buffer].filter(Boolean));
    });
  };
})();
