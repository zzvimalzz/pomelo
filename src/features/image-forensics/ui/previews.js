// SPDX-License-Identifier: AGPL-3.0-or-later
// Shows a file that came out of a picture as what it is: a picture, a sound, a web page or the pages of a PDF. It is only ever shown, never run.
// A classic script that adds window.forensicsPreviews.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines;
  const MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', flac: 'audio/flac' };
  const PIXELS = 50e6, STILL = ['jpg', 'png', 'bmp'];
  const WAVE_S = 180, WAVE_BARS = 220, WAVE_RATE = 8000, SLICE = 524288, TILE_BARS = 44, TILE_SIDE = 240, STEP = .05;
  // The start of a WAV: the name of its first part, whole numbers and fractions, and the long form, which says the same further on.
  const FMT = 0x666d7420, PLAIN = [1, 3], LONG_FORM = 0xfffe;
  const PAGE_W = 720, PAGE_GAP = 20, PAGE_SIDE = 56, TALLEST = 3;
  const say = (words, large) => ({ say: words, large });
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // took(what, ms, count): for the log.
  function create({ took }) {
    // Its size is known from its first bytes, before any of it is unpacked.
    async function loaded(bytes, kind) {
      const url = URL.createObjectURL(new Blob([bytes], { type: MIME[kind] ?? '' })), img = el('img'), end = () => { img.removeAttribute('src'); URL.revokeObjectURL(url); };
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
    async function picture({ bytes, kind, name }) {
      const { img, end, fine, large } = await loaded(bytes, kind);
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

    // Whether a WAV is short and not packed. It can hold an MP3 as well, and its header can be wrong about how long that is.
    function isPlain(bytes) {
      const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      if (bytes.length < 44 || head.getUint32(12) !== FMT) return false;
      const [tag, sides, bits] = [20, 22, 34].map((at) => head.getUint16(at, true));
      return (PLAIN.includes(tag) || (tag === LONG_FORM && bytes.length > 45 && PLAIN.includes(head.getUint16(44, true)))) && bytes.length / (sides * bits / 8) / head.getUint32(24, true) <= WAVE_S;
    }

    // How loud a sound is from its start to its end, or null. Only a WAV and an MP3: a few bytes of the others can stand for hours, whatever they
    // say of their length. An MP3 is unpacked in slices for the same reason.
    async function waveOf(bytes, kind, many) {
      if (kind !== 'mp3' && !(kind === 'wav' && isPlain(bytes))) return null;
      const ctx = new OfflineAudioContext(1, 1, WAVE_RATE), size = kind === 'mp3' ? SLICE : bytes.length, loud = [];
      for (let at = 0; at < bytes.length; at += size) {
        const part = await ctx.decodeAudioData(bytes.slice(at, at + size).buffer).catch(() => null), data = part?.getChannelData(0) ?? [];
        for (let i = 0; i < data.length; i += 80) { let top = 0; for (let k = i; k < i + 80 && k < data.length; k++) top = Math.max(top, Math.abs(data[k])); loud.push(top); }
        if (loud.length > WAVE_S * WAVE_RATE / 80) return null;
      }
      if (!loud.length) return null;
      const top = Math.max(.05, loud.reduce((a, b) => Math.max(a, b), 0));
      return Array.from({ length: many }, (_, i) => loud.slice(Math.floor(i * loud.length / many), Math.max(1, Math.ceil((i + 1) * loud.length / many))).reduce((a, b) => Math.max(a, b), 0) / top);
    }

    async function sound({ bytes, kind }) {
      const url = URL.createObjectURL(new Blob([bytes], { type: MIME[kind] })), audio = new Audio(), started = performance.now();
      const known = await new Promise((resolve) => { audio.onloadedmetadata = () => resolve(true); audio.onerror = () => resolve(false); audio.src = url; });
      const end = () => { audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); };
      if (!known) { end(); return say("This sound can't be played"); }
      const wave = audio.duration <= WAVE_S ? await waveOf(bytes, kind, WAVE_BARS) : null;
      if (wave) took('wave', performance.now() - started, audio.duration);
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

    async function pages({ bytes }) {
      const started = performance.now(), lib = await window.pomeloPdf.load(), task = lib.getDocument(window.pomeloPdf.options({ data: bytes.slice() })), end = () => { task.destroy().catch(() => {}); };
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

    async function face({ bytes, kind, group, text }) {
      if (group === 'text') return el('p', '', text.slice(0, 400));
      if (group === 'picture') {
        const { img, end, fine, large } = await loaded(bytes, kind);
        if (!fine || large) return null;
        const small = await shrunk(img, Math.min(1, TILE_SIDE / Math.min(img.naturalWidth, img.naturalHeight)), 'medium');
        end();
        small?.classList.add('small');
        return small;
      }
      const wave = group === 'sound' && await waveOf(bytes, kind, TILE_BARS);
      if (!wave) return null;
      const canvas = el('canvas', 'wave');
      new ResizeObserver(() => draw(canvas, wave, 0)).observe(canvas);
      return canvas;
    }

    return { Picture: picture, Sound: sound, Page: page, Pages: pages, face };
  }

  window.forensicsPreviews = { create };
})();
