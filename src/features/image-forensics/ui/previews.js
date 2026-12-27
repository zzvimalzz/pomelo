// SPDX-License-Identifier: AGPL-3.0-or-later
// Shows a file that came out of a picture as what it is: a picture, a sound, a web page or the pages of a PDF. It is only ever shown, never run.
// A classic script that adds window.forensicsPreviews.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines;
  const MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', flac: 'audio/flac' };
  const PIXELS = 50e6, STILL = ['jpg', 'png', 'bmp'];
  const WAVE_BARS = 220, WAVE_RATE = 8000, LEVEL = 80, SLICE = 524288, SAMPLE = 32768, REDRAWN = 8, TILE_BARS = 44, TILE_SIDE = 240, STEP = .05;
  // The start of a WAV: the names of its parts, whole numbers and fractions, and the long form, which says the same further on.
  const FMT = 0x666d7420, DATA = 0x64617461, PLAIN = [1, 3], LONG_FORM = 0xfffe;
  const PAGE_W = 720, PAGE_GAP = 20, PAGE_SIDE = 56, TALLEST = 3;
  const say = (words, large) => ({ say: words, large });
  const clock = (s) => [...(s >= 3600 ? [Math.floor(s / 3600)] : []), String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0'), String(Math.floor(s % 60)).padStart(2, '0')].join(':');

  // took(what, ms, count): for the log.
  function create({ took }) {
    // Its size is known from its first bytes, before any of it is unpacked.
    async function loaded(contents, kind) {
      const url = URL.createObjectURL(await contents.blob(MIME[kind] ?? '') ?? new Blob()), img = el('img'), end = () => { img.removeAttribute('src'); URL.revokeObjectURL(url); };
      const fine = await new Promise((resolve) => { img.onload = () => resolve(true); img.onerror = () => resolve(false); img.src = url; });
      const large = img.naturalWidth * img.naturalHeight > PIXELS;
      if (!fine || large) end();
      return { img, end, fine, large };
    }
    async function shrunk(img, k, resizeQuality) {
      const [width, height] = [img.naturalWidth, img.naturalHeight].map((side) => Math.max(1, Math.round(side * k)));
      const bitmap = await createImageBitmap(img, { resizeWidth: width, resizeHeight: height, resizeQuality }).catch(() => null);
      if (!bitmap) return null;
      const canvas = Object.assign(el('canvas'), { width, height });
      canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
      return canvas;
    }
    async function picture({ contents, kind, name }) {
      const { img, end, fine, large } = await loaded(contents, kind);
      if (large) return say('Too large to show here', true);
      const d = window.devicePixelRatio, k = Math.min(screen.width * d / img.naturalWidth, screen.height * d / img.naturalHeight);
      // Chromium keeps every large <img> that was shown, up to 300 MB of them, long after it is gone from the page.
      const shown = !fine ? null : k < 1 && STILL.includes(kind) ? await shrunk(img, k, 'high') : await img.decode().then(() => img, () => null);
      if (shown !== img) end();
      if (!shown) return say("This picture can't be shown");
      const box = el('div', 'sight pic');
      shown.role = 'img';
      shown.ariaLabel = name;
      box.append(shown);
      return { el: box, end };
    }

    function draw(canvas, wave, done) {
      const { clientWidth: w, clientHeight: h } = canvas, d = window.devicePixelRatio || 1, ctx = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), step = w / wave.length;
      if (!w) return;
      canvas.width = w * d;
      canvas.height = h * d;
      ctx.scale(d, d);
      wave.forEach((value, i) => {
        const tall = Math.max(3, value * Math.min(h, 200));
        ctx.fillStyle = css.getPropertyValue(i / wave.length < done ? '--accent' : '--wave').trim();
        ctx.beginPath();
        ctx.roundRect(i * step, (h - tall) / 2, Math.max(1, step * .6), tall, 2);
        ctx.fill();
      });
    }

    // How to unpack a part of a sound by itself: what has to stand before it, where the sound begins, how long it is and what it may not be cut into. Null
    // for all but an MP3 and a plain WAV: a few bytes of the others can stand for hours.
    function partsOf(head, size, kind) {
      if (kind === 'mp3') return { lead: [], from: 0, size, unit: 1 };
      const view = new DataView(head.buffer, head.byteOffset, head.length);
      if (kind !== 'wav' || head.length < 46 || view.getUint32(12) !== FMT) return null;
      const tag = view.getUint16(20, true), unit = view.getUint16(32, true);
      if (!unit || !PLAIN.includes(tag === LONG_FORM ? view.getUint16(44, true) : tag)) return null;
      let at = 12;
      while (at + 8 < head.length && view.getUint32(at) !== DATA) at += 8 + view.getUint32(at + 4, true) + view.getUint32(at + 4, true) % 2;
      const from = at + 8, said = from < head.length ? view.getUint32(at + 4, true) : 0;
      return from < head.length ? { lead: [head.slice(0, from)], from, size: Math.min(said || Infinity, size - from), unit } : null;
    }
    // loud: how loud it is, a hundredth of a second for each, of the `total` that there will be. The loudest bar is as high as can be.
    function barsOf(loud, total, many) {
      const bars = Array.from({ length: many }, (_, i) => loud.slice(Math.floor(i * total / many), Math.max(Math.floor(i * total / many) + 1, Math.ceil((i + 1) * total / many))).reduce((a, b) => Math.max(a, b), 0)), top = Math.max(.05, ...bars);
      return bars.map((bar) => bar / top);
    }
    // grown(bars): there is more of it. Resolves the bars, or null when there are none or stopped() says that nobody waits for them.
    async function waveOf(blob, { lead, from, size, unit }, many, grown = () => {}, stopped = () => false) {
      const whole = size <= many * SAMPLE, length = Math.max(unit, Math.floor((whole ? SLICE : SAMPLE) / unit) * unit), step = whole ? length : size / many, count = Math.ceil(size / step);
      const ctx = new OfflineAudioContext(1, 1, WAVE_RATE), loud = [];
      for (let k = 0; k < count; k++) {
        const at = from + Math.floor(k * step / unit) * unit, bytes = await new Blob([...lead, blob.slice(at, Math.min(at + length, from + size))]).arrayBuffer();
        const data = (await ctx.decodeAudioData(bytes).catch(() => null))?.getChannelData(0) ?? [];
        if (stopped()) return null;
        for (let i = 0; i < data.length; i += LEVEL) { let top = 0; for (let j = i; j < i + LEVEL && j < data.length; j++) top = Math.max(top, Math.abs(data[j])); loud.push(top); }
        if (k % REDRAWN === REDRAWN - 1) grown(barsOf(loud, loud.length / (k + 1) * count, many));
      }
      return loud.length ? barsOf(loud, loud.length, many) : null;
    }

    async function sound({ contents, kind }) {
      const blob = await contents.blob(MIME[kind]) ?? new Blob(), url = URL.createObjectURL(blob), audio = new Audio(), started = performance.now();
      const known = await new Promise((resolve) => { audio.onloadedmetadata = () => resolve(true); audio.onerror = () => resolve(false); audio.src = url; });
      let ended = false;
      const end = () => { ended = true; audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); };
      if (!known) { end(); return say("This sound can't be played"); }
      const parts = partsOf(contents.now(0), contents.size, kind);
      let wave = parts && Array(WAVE_BARS).fill(0);
      const box = el('div', 'sight sound'), line = wave ? el('canvas') : Object.assign(el('input', 'range'), { type: 'range', min: 0, max: 1, step: 'any', value: 0 }), bar = el('div'), time = el('span');
      const toggle = () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); }, go = button('go', 'play', 'Play', toggle), length = Number.isFinite(audio.duration) ? audio.duration : 0;
      function paint() {
        const done = length ? audio.currentTime / length : 0, name = audio.paused ? 'Play' : 'Pause';
        if (wave) draw(line, wave, done); else line.value = done;
        time.textContent = `${clock(audio.currentTime)} / ${clock(Math.round(length))}`;
        if (go.title !== name) { go.innerHTML = icon(name.toLowerCase()); go.title = name; go.setAttribute('aria-label', name); }
        if (!audio.paused && box.isConnected) requestAnimationFrame(paint);
      }
      const seek = (part) => { audio.currentTime = part * length; paint(); };
      if (wave) {
        line.onclick = (e) => seek(e.offsetX / line.clientWidth);
        box.onkeydown = ({ key }) => { const by = { ArrowLeft: -STEP, ArrowRight: STEP }[key]; if (by) seek(Math.min(1, Math.max(0, audio.currentTime / length + by))); };
      } else { line.oninput = () => seek(line.valueAsNumber); line.setAttribute('aria-label', 'Sound'); }
      audio.onplay = audio.onpause = audio.onended = paint;
      audio.onerror = () => { audio.pause(); };
      const waved = (bars) => { wave = bars ?? wave; paint(); };
      if (wave) waveOf(blob, parts, WAVE_BARS, waved, () => ended).then((bars) => { if (ended) return; waved(bars); took('wave', performance.now() - started, audio.duration); });
      box.classList.toggle('plain', !wave);
      bar.append(go, time);
      box.append(line, bar);
      new ResizeObserver(paint).observe(line);
      return { el: box, end, toggle, quiet: () => audio.pause() };
    }

    async function page({ text, name }, pressed) {
      const box = el('div', 'sight page');
      box.append(await window.forensicsSealed.create(text, name, pressed));
      return { el: box };
    }

    async function pages({ contents }) {
      const started = performance.now(), lib = await window.pomeloPdf.load(), task = lib.getDocument(window.pomeloPdf.options({ data: await contents.whole() ?? new Uint8Array(0) })), end = () => { task.destroy().catch(() => {}); };
      let first;
      const doc = await task.promise.then(async (made) => { first = (await made.getPage(1)).getViewport({ scale: 1 }); return made; }).catch((e) => { end(); return say(e?.name === 'PasswordException' ? 'This PDF is password-protected' : "This PDF can't be shown"); });
      if (doc.say) return doc;
      const box = el('div', 'sight pages slimbar'), running = new Map(), shape = Math.min(TALLEST, first.height / first.width);
      let width = 0, told = false;

      async function render(i, sheet) {
        const one = await doc.getPage(i + 1), whole = one.getViewport({ scale: 1 }), high = width * shape, scale = Math.min(width / whole.width, high / whole.height) * (window.devicePixelRatio || 1);
        if (!sheet.isConnected) return;
        const viewport = one.getViewport({ scale }), canvas = Object.assign(el('canvas'), { width: Math.max(1, Math.round(viewport.width)), height: Math.max(1, Math.round(viewport.height)) }), work = one.render({ canvas, viewport });
        running.set(i, work);
        await work.promise;
        sheet.replaceChildren(canvas);
        if (!told) { told = true; took('pages', performance.now() - started, doc.numPages); }
      }
      const roll = window.forensicsRoll.create(box, {
        draw(i) {
          const sheet = el('article');
          sheet.setAttribute('aria-label', `Page ${i + 1} of ${doc.numPages}`);
          sheet.style.width = `${width}px`;
          sheet.style.height = `${width * shape}px`;
          requestAnimationFrame(() => { if (sheet.isConnected) render(i, sheet).catch(() => {}); });
          return sheet;
        },
        gone(i) { running.get(i)?.cancel(); running.delete(i); },
      });
      new ResizeObserver(() => {
        const now = Math.min(PAGE_W, box.clientWidth - PAGE_SIDE);
        if (now === width || now <= 0) return;
        width = now;
        const step = width * shape + PAGE_GAP;
        roll.show(doc.numPages, (i) => i * step, doc.numPages * step);
      }).observe(box);
      return { el: box, end };
    }

    async function face({ contents, kind, group, text }) {
      if (group === 'text') return el('p', '', text.slice(0, 400));
      if (group === 'picture') {
        const { img, end, fine, large } = await loaded(contents, kind);
        if (!fine || large) return null;
        const small = await shrunk(img, Math.min(1, TILE_SIDE / Math.min(img.naturalWidth, img.naturalHeight)), 'medium');
        end();
        small?.classList.add('small');
        return small;
      }
      const parts = group === 'sound' && partsOf(contents.now(0), contents.size, kind), wave = parts && await waveOf(await contents.blob(), parts, TILE_BARS);
      if (!wave) return null;
      const canvas = el('canvas', 'wave');
      new ResizeObserver(() => draw(canvas, wave, 0)).observe(canvas);
      return canvas;
    }

    return { Picture: picture, Sound: sound, Page: page, Pages: pages, face };
  }

  window.forensicsPreviews = { create };
})();
