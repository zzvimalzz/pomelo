// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that decodes the frames of an animated picture, one at a time. First it gets { bytes, kind }, then { id, frame, exact, thumb } for
// each, counted from 0. It answers with { id, answer }: { bitmap }, no larger than thumb if that is given, with exact { data, width, height }, or {}.
// { id, mix } asks for that many frames in one, as { average, brightest }, each { data, channels }.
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
      return { data: await valuesOf(image), width, height };
    } finally { image.close(); }
  }
  async function valuesOf(image, data = new Uint8Array(image.displayWidth * image.displayHeight * 4)) {
    await image.copyTo(data, { format: 'RGBA' });
    return data;
  }

  // The mean of each value over all frames, stretched from the least to the most there is, and its highest. Only one frame is in memory at a time.
  // The frames before the place where a damaged file breaks off count.
  async function mixed(many) {
    let sums, top, data;
    for (let frame = 0; frame < many; frame++) {
      const found = await decoder.decode({ frameIndex: frame }).catch(() => null);
      if (!found) break;
      data = await valuesOf(found.image, data);
      found.image.close();
      sums ??= new Float32Array(data.length / 4 * 3);
      top ??= new Uint8Array(sums.length);
      for (let i = 0, at = 0; i < sums.length; at += 4) for (let c = 0; c < 3; c++, i++) {
        const value = data[at + 3] === 255 ? data[at + c] : data[at + c] * data[at + 3] / 255;
        sums[i] += value;
        if (value > top[i]) top[i] = value;
      }
    }
    if (!sums) return {};
    let least = Infinity, most = 0;
    for (const sum of sums) { if (sum < least) least = sum; if (sum > most) most = sum; }
    const stretch = 255 / (most - least || 1);
    return { average: { data: Uint8Array.from(sums, (sum) => Math.round((sum - least) * stretch)), channels: 3 }, brightest: { data: top, channels: 3 } };
  }

  self.onmessage = ({ data }) => {
    if (data.bytes) {
      decoder = new ImageDecoder({ data: data.bytes, type: `image/${data.kind}`, transfer: [data.bytes] });
      return;
    }
    line = line.then(() => (data.mix ? mixed(data.mix) : read(data))).catch(() => ({})).then((answer) => {
      self.postMessage({ id: data.id, answer }, [answer.bitmap, answer.data?.buffer, answer.average?.data.buffer, answer.brightest?.data.buffer].filter(Boolean));
    });
  };
})();
