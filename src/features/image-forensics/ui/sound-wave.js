// SPDX-License-Identifier: AGPL-3.0-or-later
// The wave of a sound: how loud each part of it is, read in slices so that one of hours costs no more than a short one, and drawing it with a time line.
// Adds window.forensicsWave.
(() => {
  // RATE: samples a second are plenty for a wave. LEVEL: that many of them are one hundredth of a second.
  const RATE = 8000, LEVEL = 80, SLICE = 524288, SAMPLE = 32768, REDRAWN = 8, NEAR_S = 20, NEAR_KEPT = 12, LEAST = .05;
  // The start of a WAV: the names of its parts, whole numbers and fractions, and the long form, which says the same further on.
  const FMT = 0x666d7420, DATA = 0x64617461, PLAIN = [1, 3], LONG_FORM = 0xfffe;
  // An MP3 whose quality varies says after how many of its bytes each hundredth of its time begins, in 256ths.
  const ID3 = 0x494433, VARIES = 'Xing', HEAD = 4096;
  const RULER_H = 26, LABEL_ROOM = 84, STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 36000];

  const clock = (s) => [...(s >= 3600 ? [Math.floor(s / 3600)] : []), String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0'), String(Math.floor(s % 60)).padStart(2, '0')].join(':');

  function mp3In(head, size) {
    const tag = (head[0] << 16 | head[1] << 8 | head[2]) === ID3 ? 10 + head.subarray(6, 10).reduce((sum, byte) => sum * 128 + (byte & 127), 0) : 0, from = tag < size ? tag : 0;
    const start = head.subarray(from, from + HEAD), at = String.fromCharCode(...start).indexOf(VARIES), flags = at < 0 ? 0 : start[at + 7], table = at + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0);
    return { lead: [], from, size: size - from, unit: 1, table: flags & 4 && table + 100 <= start.length ? [...start.subarray(table, table + 100), 256] : null };
  }
  // How to unpack a part of a sound by itself: what has to stand before it, where the sound begins, how long it is and what it may not be cut into. Null
  // for all but an MP3 and a plain WAV: a few bytes of the others can stand for hours.
  function partsOf(head, size, kind) {
    if (kind === 'mp3') return mp3In(head, size);
    const view = new DataView(head.buffer, head.byteOffset, head.length);
    if (kind !== 'wav' || head.length < 46 || view.getUint32(12) !== FMT) return null;
    const tag = view.getUint16(20, true), unit = view.getUint16(32, true);
    if (!unit || !PLAIN.includes(tag === LONG_FORM ? view.getUint16(44, true) : tag)) return null;
    let at = 12;
    while (at + 8 < head.length && view.getUint32(at) !== DATA) at += 8 + view.getUint32(at + 4, true) + view.getUint32(at + 4, true) % 2;
    const from = at + 8, said = from < head.length ? view.getUint32(at + 4, true) : 0;
    return from < head.length ? { lead: [head.slice(0, from)], from, size: Math.min(said || Infinity, size - from), unit } : null;
  }

  // The loudest of `loud` in each of `many` equal parts, when there will be `total` of it.
  const barsOf = (loud, total, many) => Array.from({ length: many }, (_, i) => loud.slice(Math.floor(i * total / many), Math.max(Math.floor(i * total / many) + 1, Math.ceil((i + 1) * total / many))).reduce((a, b) => Math.max(a, b), 0));
  const topOf = (bars) => Math.max(LEAST, ...bars);

  // blob: the whole sound. parts: see partsOf.
  function create(blob, { lead, from, size, unit, table }) {
    const ctx = new OfflineAudioContext(1, 1, RATE), near = new Map();
    let all = null;

    // How loud each hundredth of a second is, in `length` bytes of the sound from byte `at` on.
    async function loudIn(at, length) {
      const start = from + Math.floor(at / unit) * unit, bytes = await new Blob([...lead, blob.slice(start, Math.min(start + Math.max(unit, Math.floor(length / unit) * unit), from + size))]).arrayBuffer();
      const data = (await ctx.decodeAudioData(bytes).catch(() => null))?.getChannelData(0) ?? [], loud = [];
      for (let i = 0; i < data.length; i += LEVEL) { let top = 0; for (let j = i; j < i + LEVEL && j < data.length; j++) top = Math.max(top, Math.abs(data[j])); loud.push(top); }
      return loud;
    }
    // Where the part `k` of its time, from 0 to 1, begins in its bytes.
    function placeOf(k) {
      if (!table) return k * size;
      const i = Math.min(99, Math.floor(k * 100));
      return (table[i] + (table[i + 1] - table[i]) * (k * 100 - i)) / 256 * size;
    }

    // grown(bars): there is more of it. Resolves `many` bars, or null when there are none or stopped() says that nobody waits for them.
    async function whole(many, grown = () => {}, stopped = () => false) {
      const small = size <= many * SAMPLE, count = small ? Math.ceil(size / SLICE) : many, loud = [], tops = [];
      for (let k = 0; k < count; k++) {
        const some = await loudIn(small ? k * SLICE : placeOf(k / many), small ? SLICE : SAMPLE);
        if (stopped()) return null;
        if (small) loud.push(...some); else tops.push(some.reduce((a, b) => Math.max(a, b), 0));
        if (k % REDRAWN === REDRAWN - 1) grown(small ? barsOf(loud, loud.length / (k + 1) * count, many) : [...tops, ...Array(many - tops.length).fill(0)]);
      }
      if (small && loud.length) all = loud;
      const bars = small ? barsOf(loud, loud.length, many) : tops;
      return bars.some((bar) => bar) || loud.length ? bars : null;
    }

    // The part of a sound of `length` seconds that begins `k` times NEAR_S in, in bars of a fifth of a second, or undefined while it is read. then(): it is there.
    function part(k, length, then) {
      if (near.has(k)) return near.get(k);
      const begin = k * NEAR_S / length, end = Math.min(1, (k + 1) * NEAR_S / length), many = Math.ceil((end - begin) * length * 5);
      near.set(k, undefined);
      if (near.size > NEAR_KEPT) near.delete(near.keys().next().value);
      const found = all ? Promise.resolve(all.slice(Math.floor(begin * all.length), Math.ceil(end * all.length))) : loudIn(placeOf(begin), placeOf(end) - placeOf(begin));
      found.then((loud) => { if (near.has(k)) { near.set(k, barsOf(loud, loud.length, many)); then(); } });
      return undefined;
    }

    return { whole, part };
  }

  // Draws the bars of the time from `from` on, `span` seconds of it, each bar `each` seconds long. at(i): how high bar i is, from 0 to 1. now: up to where it
  // was played. length: how long the sound is, when it has a time line. told: that time stands in a label over it.
  function draw(canvas, { from = 0, span, each, at, now = 0, length = 0, told = null }) {
    const { clientWidth: w, clientHeight: h } = canvas, d = window.devicePixelRatio || 1, ctx = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), ink = (name) => css.getPropertyValue(name).trim();
    if (!w) return;
    canvas.width = w * d;
    canvas.height = h * d;
    ctx.scale(d, d);
    const xOf = (s) => (s - from) / span * w, high = h - (length ? RULER_H : 0), step = each / span * w;
    for (let i = Math.max(0, Math.floor(from / each)); i * each < Math.min(from + span, length || span); i++) {
      const tall = Math.max(3, at(i) * Math.min(high - 8, 200));
      ctx.fillStyle = ink((i + .5) * each < now ? '--accent' : '--wave');
      ctx.beginPath();
      ctx.roundRect(xOf(i * each), (high - tall) / 2, Math.max(1, step * .6), tall, 2);
      ctx.fill();
    }
    if (!length) return;
    const tick = STEPS.find((one) => one / span * w >= LABEL_ROOM) ?? STEPS.at(-1);
    ctx.font = `600 12px ${ink('--font')}`;
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = ink('--muted');
    for (let s = Math.max(0, Math.ceil(from / tick) * tick); s <= Math.min(length, from + span); s += tick) {
      const x = xOf(s), words = clock(s), wide = ctx.measureText(words).width;
      if (x + wide / 2 > w) break;
      ctx.fillRect(x, high, 1, 6);
      ctx.fillText(words, Math.max(0, x - wide / 2), h);
    }
    const x = Math.min(w - 5, Math.max(5, xOf(now)));
    ctx.fillStyle = ink('--accent');
    ctx.fillRect(x - 1, 0, 2, high);
    ctx.beginPath();
    ctx.arc(x, high, 5, 0, 7);
    ctx.fill();
    if (told === null) return;
    const words = clock(told), wide = ctx.measureText(words).width + 16, left = Math.min(w - wide, Math.max(0, xOf(told) - wide / 2));
    ctx.fillStyle = ink('--txt');
    ctx.beginPath();
    ctx.roundRect(left, 0, wide, 24, 7);
    ctx.fill();
    ctx.fillStyle = ink('--menu');
    ctx.fillText(words, left + 8, 19);
  }

  window.forensicsWave = { NEAR_S, clock, partsOf, topOf, create, draw };
})();
