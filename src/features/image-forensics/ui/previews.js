// SPDX-License-Identifier: AGPL-3.0-or-later
// Shows a file that came out of a picture as what it is: a picture, a sound, a web page or the pages of a PDF. It is only ever shown, never run.
// A classic script that adds window.forensicsPreviews.
(() => {
  const { el } = window.pomeloUi, { partsOf, topOf, create: waveOf, draw } = window.forensicsWave;
  const MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', flac: 'audio/flac' };
  const PIXELS = 50e6, STILL = ['jpg', 'png', 'bmp'];
  const TILE_BARS = 44, TILE_SIDE = 240;
  const PAGE_W = 720, PAGE_GAP = 20, PAGE_SIDE = 56, TALLEST = 3;
  const say = (words, large) => ({ say: words, large });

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

    async function sound(made) {
      return await window.forensicsSound.create(made, MIME[made.kind], took) ?? say("This sound can't be played");
    }

    async function page({ text, name }, pressed) {
      const box = el('div', 'sight page');
      box.append(await window.forensicsSealed.create(text, name, pressed));
      return { el: box };
    }

    async function pages({ contents }) {
      const started = performance.now(), lib = await window.pomeloPdf.library(), task = lib.getDocument(window.pomeloPdf.loadOptions(null, { data: await contents.whole() ?? new Uint8Array(0) })), end = () => { task.destroy().catch(() => {}); };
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
      const parts = group === 'sound' && partsOf(contents.now(0), contents.size, kind), wave = parts && await waveOf(await contents.blob(), parts).whole(TILE_BARS);
      if (!wave) return null;
      const canvas = el('canvas', 'wave'), top = topOf(wave);
      new ResizeObserver(() => draw(canvas, { span: TILE_BARS, each: 1, at: (i) => wave[i] / top })).observe(canvas);
      return canvas;
    }

    return { Picture: picture, Sound: sound, Page: page, Pages: pages, face };
  }

  window.forensicsPreviews = { create };
})();
