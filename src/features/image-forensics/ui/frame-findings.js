// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that looks for a frame of an animated picture that has something too faint to see. First it gets { bytes, kind }, then { id }. It
// answers with { id, answer }: { faint: { frame, more, channel, bit } or null }, or { off } for frames that cannot be decoded.
(() => {
  const FAINT = 2, LEAST = 200, SHARE = 4;
  let decoder;

  async function pixelsOf(frame, into) {
    const { image } = await decoder.decode({ frameIndex: frame });
    try {
      const size = image.displayWidth * image.displayHeight * 4, data = into?.length === size ? into : new Uint8Array(size);
      await image.copyTo(data, { format: 'RGBA' });
      return data;
    } finally { image.close(); }
  }

  function stepIn(before, frame, after) {
    const [a, b, c] = [before, frame, after].map(({ buffer }) => new Uint32Array(buffer));
    let step = null, count = 0;
    for (let i = 0; i < b.length; i++) {
      if (a[i] !== c[i] || a[i] === b[i]) continue;
      const at = i * 4;
      let channel = 0;
      while (channel < 4 && Math.abs(frame[at + channel] - before[at + channel]) <= FAINT) channel++;
      if (channel < 4) continue;
      const by = [0, 1, 2, 3].map((one) => frame[at + one] - before[at + one]);
      step ??= by;
      if (by.some((one, channel) => one !== step[channel])) return 'mixed';
      count++;
    }
    return !count ? 'none' : count < LEAST ? 'mixed' : step;
  }

  async function look() {
    await decoder.tracks.ready;
    await decoder.completed;
    const { frameCount: many } = decoder.tracks.selectedTrack, faint = [];
    if (many < SHARE) return null;
    let [before, frame] = [await pixelsOf(0), await pixelsOf(1)], spare = null;
    for (let i = 1; i <= many; i++) {
      const after = await pixelsOf((i + 1) % many, spare), step = stepIn(before, frame, after);
      if (step === 'mixed') return null;
      if (step !== 'none') faint.push({ frame: i % many, step });
      if (faint.length * SHARE > many) return null;
      [spare, before, frame] = [before, frame, after];
    }
    if (!faint.length) return null;
    const [{ frame: at, step }] = faint.sort((a, b) => a.frame - b.frame), channel = step.findIndex((one) => one);
    return { frame: at, more: faint.length - 1, channel, bit: Math.abs(step[channel]) - 1 };
  }

  self.onmessage = async ({ data }) => {
    if (data.bytes) {
      decoder = new ImageDecoder({ data: data.bytes, type: `image/${data.kind}`, transfer: [data.bytes] });
      return;
    }
    self.postMessage({ id: data.id, answer: await look().then((faint) => ({ faint }), () => ({ off: 'Not looked through' })) });
  };
})();
