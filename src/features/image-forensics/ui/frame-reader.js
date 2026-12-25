// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that decodes the frames of an animated picture, one at a time. First it gets { bytes, kind }, then { id, frame, exact } for each
// frame, counted from 0. It answers with { id, answer }: { bitmap }, with exact { data, width, height }, or {} for a frame that cannot be decoded.
(() => {
  let decoder, line = Promise.resolve();

  async function read({ frame, exact }) {
    const { image } = await decoder.decode({ frameIndex: frame });
    try {
      if (!exact) return { bitmap: await createImageBitmap(image) };
      const { displayWidth: width, displayHeight: height } = image, data = new Uint8Array(width * height * 4);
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
