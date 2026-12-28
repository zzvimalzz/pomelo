// SPDX-License-Identifier: AGPL-3.0-or-later
// A worker that looks for a frame of an animated picture that has something the others have not. First it gets { bytes, kind }, then { id } for what is too
// faint to see, or { id, any: true } for anything. It answers { id, answer }: { faint }, { alone }, each null for nothing, or { off } for frames that cannot be decoded.
(() => {
  const FAINT = 2, LEAST = 200, SHARE = 4;
  const FEW = 16, SELDOM = 8;
  let decoder;

  async function pixelsOf(frame, into) {
    const { image } = await decoder.decode({ frameIndex: frame });
    try {
      const size = image.displayWidth * image.displayHeight * 4, data = into?.length === size ? into : new Uint8Array(size);
      await image.copyTo(data, { format: 'RGBA' });
      return data;
    } finally { image.close(); }
  }

  const whole = (...frames) => frames.map(({ buffer }) => new Uint32Array(buffer));

  function stepIn(before, frame, after) {
    const [a, b, c] = whole(before, frame, after);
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

  async function* inTurn(many, last) {
    let [before, frame] = [await pixelsOf(0), await pixelsOf(1)], spare = null;
    for (let i = 1; i <= last; i++) {
      const after = await pixelsOf((i + 1) % many, spare);
      yield [i % many, before, frame, after];
      [spare, before, frame] = [before, frame, after];
    }
  }

  async function countOf() {
    await decoder.tracks.ready;
    await decoder.completed;
    return decoder.tracks.selectedTrack.frameCount;
  }

  async function look() {
    const many = await countOf(), faint = [];
    if (many < SHARE) return null;
    for await (const [i, before, frame, after] of inTurn(many, many)) {
      const step = stepIn(before, frame, after);
      if (step === 'mixed') return null;
      if (step !== 'none') faint.push({ frame: i, step });
      if (faint.length * SHARE > many) return null;
    }
    if (!faint.length) return null;
    const [{ frame: at, step }] = faint.sort((a, b) => a.frame - b.frame), channel = step.findIndex((one) => one);
    return { frame: at, more: faint.length - 1, channel, bit: Math.abs(step[channel]) - 1 };
  }

  function changedIn(...frames) {
    const [a, b, c] = whole(...frames);
    let count = 0;
    for (let i = 0; i < b.length; i++) if (a[i] === c[i] && a[i] !== b[i]) count++;
    return count;
  }

  // The first and the last frame of an ordinary animation often have pixels of their own.
  async function lookForAny() {
    const many = await countOf(), alone = [];
    if (many < SELDOM) return null;
    for await (const [frame, ...three] of inTurn(many, many - 2)) {
      const count = changedIn(...three);
      if (count >= FEW) alone.push({ frame, count });
      if (alone.length * SELDOM > many) return null;
    }
    if (!alone.length) return null;
    return { ...alone.reduce((most, one) => (one.count > most.count ? one : most)), more: alone.length - 1 };
  }

  self.onmessage = async ({ data }) => {
    if (data.bytes) {
      decoder = new ImageDecoder({ data: data.bytes, type: `image/${data.kind}`, transfer: [data.bytes] });
      return;
    }
    const answer = data.any ? lookForAny().then((alone) => ({ alone })) : look().then((faint) => ({ faint }));
    self.postMessage({ id: data.id, answer: await answer.catch(() => ({ off: 'Not looked through' })) });
  };
})();
