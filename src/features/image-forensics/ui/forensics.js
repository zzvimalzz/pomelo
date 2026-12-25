// SPDX-License-Identifier: AGPL-3.0-or-later
// The Forensic page: one tab for each picture. A picture is examined when its tab is first shown. Its checks run side by side, and each fills
// in its part of the panel when it is done.
(async () => {
  performance.mark('scripts');
  if (new URLSearchParams(location.search).has('solid')) document.documentElement.classList.add('solid');
  const { el, icon, times } = window.pomeloUi;
  const { shrunk, factorOf } = window.forensicsPicture;
  const api = window.forensicsApi;
  const $ = (id) => document.getElementById(id);
  const { nameOf } = window.forensicsFindings;
  const CHECK_MS = 10000;
  // The longest side of the copy the histogram counts.
  const SAMPLE = 512;
  const CHECKS = ['file', 'details', 'carried', 'layout', 'rows', 'strings', 'picture', 'inside', 'unseen'];
  // The formats that keep each pixel as it was, so that its low bits mean something.
  const LOSSLESS = ['png', 'bmp', 'tiff'];
  const tabs = [];
  let active = null, reported = false, piece = 0;

  const strip = window.pomeloTabs.create($('tabs'));
  const picture = window.forensicsPicture.create({ well: $('well'), canvas: $('canvas'), frames: [$('under'), $('sweep')], ring: $('ring'), zoomed: (text) => { $('zoomval').textContent = text; }, sharpen: (look, area) => views.sharpen(look, area) });
  const views = window.forensicsViews.create({ tools: $('tools'), strip: $('strip'), lens: $('lens'), what: $('what'), how: $('how'), pic: picture, load: () => exact(active), isJpg: () => !!active && kindOf(active) === 'jpg', opening: conceal, took: api.took });
  const side = window.pomeloSidePanel.create($('panel'), { button: $('panelbtn'), shut: () => side.set(false) });
  const panel = window.forensicsPanel.create({ findings: $('findings'), details: $('details'), strings: $('strings'), turn, reveal, goTo: stopAt, lookAt });
  const frames = window.forensicsFrames.create({ bar: $('frames'), play: $('play'), slider: $('slider'), count: $('count'), go: goTo, took: api.took });
  // Decodes the frames of the picture on show, once one is asked for.
  let reader = null;

  function turn(name) {
    const views = $('views'), order = [...views.children].map((box) => box.id), was = order.findIndex((id) => !$(id).hidden);
    for (const one of $('seg').children) one.setAttribute('aria-checked', String(one.dataset.view === name));
    if (!$(name).hidden) return;
    delete views.dataset.turn;
    views.getBoundingClientRect();
    views.dataset.turn = order.indexOf(name) < was ? 'prev' : 'next';
    for (const box of views.children) box.hidden = box.id !== name;
  }

  function middle(glyph, title, act) {
    const box = $('mid'), mark = el('span');
    mark.innerHTML = icon(glyph);
    box.classList.toggle('plain', !act);
    box.replaceChildren(mark, el('h1', '', title));
    if (act) {
      const go = el('button', 'btn primary', act);
      go.type = 'button';
      go.onclick = () => api.openDialog();
      box.append(go);
    }
    box.hidden = false;
  }

  function paint() {
    const t = active, lone = !t || t.tooLarge, own = !lone && !!t.picture && !t.picture.failed, shown = own || !!t?.whole;
    strip.render(tabs, t?.token);
    $('nameline').hidden = tabs.length !== 1;
    $('name').textContent = $('name').title = t?.name ?? '';
    $('panelbtn').hidden = lone;
    $('pill').hidden = $('under').hidden = $('canvas').hidden = !shown;
    $('pill').classList.toggle('plain', !own);
    $('under').classList.toggle('clear', own && t.picture.alpha);
    $('sweep').hidden = !shown || t.done;
    $('busy').hidden = lone || t.done;
    paintFrames();
    views.paint();
    $('mid').hidden = shown || (!lone && !t.picture);
    if (!t) middle('fingerprint', 'Drop a picture', 'Open…');
    else if (t.tooLarge) middle('image', 'Over 100 MB, too large to examine');
    else if (t.picture?.failed && !shown) middle('image', "This picture can't be shown");
    if (lone) return;
    $('busy').style.setProperty('--done', `${CHECKS.filter((name) => t[name]).length * 100 / CHECKS.length}%`);
    panel.paint(t);
  }

  const kindOf = (t) => t.details?.kind ?? t.ext;
  // The times of an animated picture, or null.
  const timesOf = (t) => (t?.carried?.times?.length > 1 ? t.carried.times : null);
  const manyOf = (t) => (t?.done && t.picture?.full ? timesOf(t)?.length ?? t.picture.pages : 1);

  function paintFrames() {
    const many = manyOf(active);
    picture.reserve('frames', many > 1);
    frames.paint(many > 1 ? { many, at: active.frame, times: timesOf(active) } : null);
  }

  function display(shown) {
    frames.pause();
    reader?.end();
    reader = null;
    picture.show(shown, manyOf(active) > 1);
    views.open(shown);
  }

  // Brings another frame or page of the picture on show in its place. While one is on its way only the last that was asked for is remembered.
  function goTo(frame) {
    const t = active;
    conceal();
    t.next = frame;
    t.going ??= (async () => {
      while (t === active && t.next !== null) {
        const at = t.next;
        t.next = null;
        const next = await (timesOf(t) ? frameOf(t, at) : decode(t, at)).catch(() => null);
        if (!next?.full || t !== active) { free(next); continue; }
        const before = t.picture;
        [t.picture, t.frame] = [next, at];
        picture.swap(next);
        free(before);
        paintFrames();
        panel.paint(t);
        await views.renew(next);
      }
      t.going = null;
    })();
    return t.going;
  }

  function stopAt(frame) {
    frames.pause();
    return goTo(frame);
  }

  // What was seen in the pixels is on the first page.
  async function lookAt(view) {
    const t = active;
    if (t.frame) await stopAt(0);
    if (t === active) views.show(view);
  }

  // Resolves what decode gives for a frame of an animated picture, or null.
  async function frameOf(t, frame) {
    const started = performance.now(), first = !reader, found = await readFrame(t, { frame });
    if (!found) return null;
    if (!found.bitmap) { views.say("This frame can't be shown"); return null; }
    const made = await pictured(found.bitmap, t.picture);
    if (first) api.took('frame', performance.now() - started, timesOf(t).length);
    return made;
  }
  function readFrame(t, what) {
    reader ??= window.forensicsWorker.open('frame-reader.js', async () => {
      const found = await api.file(t.token), bytes = found.failed ? null : await take(t, 'bytes', found.length);
      return bytes && [{ bytes: bytes.buffer, kind: kindOf(t) }, [bytes.buffer]];
    }, (told) => {
      reader?.end();
      reader = null;
      if (!told) views.say("This frame can't be shown");
    });
    return reader.ask(what);
  }

  // Takes what the file leaves out off the picture again.
  function conceal() {
    const { whole } = active;
    if (!whole) return;
    active.whole = null;
    if (active.picture.full) picture.grow(active.picture);
    else picture.show(null);
    free(whole);
    paint();
  }

  // Shows the picture with what its file leaves out, or as it was again. A picture that cannot be shown itself gives way to the frame that is.
  async function reveal() {
    const t = active;
    if (t.whole) { conceal(); return; }
    frames.pause();
    await t.examined;
    if (t.picture.full && t.carried.frame && t === active) await goTo(t.carried.frame - 1);
    const found = await api.file(t.token).catch(() => null);
    // The main process says why.
    if (!found || found.failed) return;
    const whole = await grown(t, found.length).catch(() => null);
    if (t !== active) { free(whole); return; }
    if (!whole) { views.say("The hidden rows can't be shown"); return; }
    views.close();
    t.whole = whole;
    paint();
    if (t.picture.full) picture.grow(whole);
    else picture.show(whole);
  }
  async function grown(t, length) {
    const bytes = await take(t, 'bytes', length), started = performance.now(), kind = kindOf(t);
    const full = await window.forensicsWhole.decode(bytes, kind, kind === 'jpg' ? t.rows : t.carried), small = await shrunk(full);
    api.took('whole', performance.now() - started, full.width * full.height);
    return { full, small, factor: factorOf(full.width, full.height) };
  }

  function select(t) {
    const before = active;
    if (before?.whole && before !== t) conceal();
    active = t;
    paint();
    if (before !== t || !t) {
      display(t?.picture?.full ? t.picture : null);
      side.still(() => side.set(!!t && !t.tooLarge));
      turn('findings');
    }
    if (t && !t.tooLarge && !t.started) { t.started = true; t.examined = examine(t); }
  }

  function free(picture) {
    if (picture?.small !== picture?.full) picture.small.close();
    picture?.full?.close();
  }

  async function take(t, what, length) {
    const bytes = new Uint8Array(length);
    for (let at = 0; at < length; at += piece) bytes.set(await api.piece(t.token, what, at, Math.min(at + piece, length)), at);
    await api.done(t.token, what);
    return bytes;
  }

  // The main process holds the pixels of a picture once, so they are asked for one after the other. Resolves { data, width, height, alpha, pages, exact }
  // or { failed: true }. The tab keeps only the turn: with the answer it would hold every pixel for as long as it is open.
  function pixels(t, exact, page) {
    const answer = (t.turn ?? Promise.resolve()).then(async () => {
      const found = await api.pixels(t.token, exact, page);
      return found.failed ? found : { ...found, data: await take(t, 'pixels', found.length) };
    }).catch(() => ({ failed: true }));
    t.turn = answer.then(() => {});
    return answer;
  }

  async function decode(t, page) {
    const found = await pixels(t, false, page);
    return found.failed ? found : shownOf(found);
  }
  async function shownOf(found) {
    return pictured(await createImageBitmap(new ImageData(new Uint8ClampedArray(found.data.buffer), found.width, found.height)), found);
  }

  // What a tab keeps of the picture on show.
  async function pictured(full, { alpha, pages }) {
    const small = await shrunk(full), { width, height } = full;
    const k = Math.min(1, SAMPLE / Math.max(full.width, full.height)), w = Math.max(1, Math.round(full.width * k)), h = Math.max(1, Math.round(full.height * k));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(small, 0, 0, w, h);
    return { width, height, alpha, pages, factor: factorOf(width, height), full, small, sample: ctx.getImageData(0, 0, w, h) };
  }

  // The pixels of the frame on show with the values they have in the file, or null. Chromium changes the colour of pixels that are not solid, so a
  // frame of a WebP that has any comes from the main process. That goes through all the frames before it, 1 s for the hundredth of 1000 x 1000
  // pixels, and it cannot read the frames of a PNG.
  async function exact(t) {
    if (timesOf(t)) {
      const found = await readFrame(t, { frame: t.frame, exact: true });
      if (!found?.data) return null;
      if (kindOf(t) !== 'webp' || new Uint32Array(found.data.buffer).every((pixel) => pixel >>> 24 === 255)) return found;
    }
    const found = await pixels(t, true, t.frame);
    return found.failed ? null : found;
  }

  // What layout.js finds in the bytes, as a promise for each of its answers. A worker of its own for each file, so one that takes too long can be
  // stopped.
  function readBytes(bytes, end, kind) {
    const started = performance.now(), { length } = bytes, worker = new Worker('layout.js'), answers = Object.fromEntries(['layout', 'rows', 'strings'].map((name) => [name, Promise.withResolvers()]));
    const fail = (why) => { for (const { resolve } of Object.values(answers)) resolve(why); };
    const late = setTimeout(() => fail({ failed: true, slow: true }), CHECK_MS);
    worker.onerror = () => fail({ failed: true });
    worker.onmessage = ({ data: { name, found } }) => {
      if (!found.off) api.took(name, performance.now() - started, found.list?.length ?? length);
      answers[name].resolve(found);
    };
    worker.postMessage({ bytes: bytes.buffer, end, kind }, [bytes.buffer]);
    answers.strings.promise.then(() => { clearTimeout(late); worker.terminate(); });
    return Object.fromEntries(Object.entries(answers).map(([name, { promise }]) => [name, promise]));
  }

  // Whether a file says that its pixels are numbers of colours in a list.
  const palette = ({ kind, rows = [] }) => rows.some(({ name, value }) => (/^(Color Type|Photometric Interpretation)$/.test(name) && /palette/i.test(value)) || (kind === 'bmp' && name === 'Bit Depth' && Number(value) <= 8));

  // What pixel-findings.js sees in the first picture of the file. own: a promise of its pixels, when they came with the values in the file, or of null.
  async function lookThrough(t, own) {
    const kind = kindOf(t);
    if (!LOSSLESS.includes(kind)) return { off: `Not for ${nameOf(kind)}` };
    if (timesOf(t)) return { off: 'Not for an animation' };
    if (t.picture.failed) return { off: 'Not looked through' };
    const { data, width, height } = await own ?? await pixels(t, true, 0), started = performance.now(), listed = palette(t.details);
    if (!data) return { failed: true };
    let slow = false;
    const worker = window.forensicsWorker.open('pixel-findings.js', async () => [{ pixels: data.buffer, width, height, palette: listed }, [data.buffer]], () => worker.end());
    const late = setTimeout(() => { slow = true; worker.end(); }, CHECK_MS), seen = await worker.ask({});
    clearTimeout(late);
    worker.end();
    if (!seen) return { failed: true, slow };
    api.took('unseen', performance.now() - started, width * height);
    return listed ? { ...seen, off: 'Not for a palette' } : seen;
  }

  async function compared(inside, decoded) {
    if (!inside) return { off: 'None' };
    const shown = await decoded, started = performance.now();
    if (shown.failed) return { off: 'Not compared' };
    const found = await window.forensicsInside.compare(inside, shown);
    api.took('inside', performance.now() - started, inside.length);
    return found;
  }

  async function examine(t) {
    const check = async (name, run) => {
      const found = await run().catch(() => ({ failed: true }));
      if (!tabs.includes(t)) { if (name === 'picture') free(found); return found; }
      t[name] = found;
      if (t === active) {
        if (name === 'picture' && found.full) display(found);
        paint();
      }
      return found;
    };
    const bytes = api.file(t.token).then(async (found) => (found.failed ? found : { ...found, bytes: await take(t, 'bytes', found.length) })).catch(() => ({ failed: true }));
    const own = Promise.withResolvers();
    const decoded = check('picture', async () => {
      const found = await pixels(t, false, 0), shown = found.failed ? found : await shownOf(found);
      const kept = found.exact && LOSSLESS.includes(kindOf(t));
      own.resolve(kept ? found : null);
      // Gives the memory back now, before the same picture is read a second time.
      if (!kept) found.data?.buffer.transfer(0);
      performance.mark('picture');
      return shown;
    });
    const details = check('details', () => api.details(t.token)), contents = check('carried', () => api.carried(t.token));
    await Promise.all([
      Promise.all([decoded, details, contents]).then(() => tabs.includes(t) && check('unseen', () => lookThrough(t, own.promise))),
      check('file', async () => { const { hashes, failed } = await bytes; performance.mark('file read'); return { hashes, failed }; }),
      contents.then(async (carried) => {
        performance.mark('findings');
        const { bytes: all } = await bytes;
        if (!tabs.includes(t)) return;
        const place = all && carried.thumbnail, inside = place && all.slice(place.at, place.at + place.size);
        const found = all ? readBytes(all, carried.end ?? null, kindOf(t)) : {};
        await Promise.all([...['layout', 'rows', 'strings'].map((name) => check(name, async () => found[name] ?? { failed: true })), check('inside', () => compared(inside, decoded))]);
      }),
    ]);
    if (!tabs.includes(t)) return;
    t.done = true;
    if (t === active) paint();
    performance.mark('checked');
    if (!reported) { reported = true; api.timings(times()); }
    // The first picture in a PNG does not have to be part of its animation.
    if (t === active && t.picture.full && timesOf(t) && kindOf(t) === 'png') await goTo(0);
  }

  function add(infos) {
    for (const info of infos) if (!tabs.some((t) => t.token === info.token)) tabs.push({ ...info, frame: 0 });
    const last = infos.at(-1);
    if (last) select(tabs.find((t) => t.token === last.token));
  }

  function close(token) {
    const at = tabs.findIndex((t) => t.token === token);
    if (at < 0) return;
    const [gone] = tabs.splice(at, 1);
    api.close(token);
    if (gone === active) select(tabs[at] ?? tabs[at - 1] ?? null);
    else paint();
    free(gone.picture);
  }

  function wire(id, glyph, text, run) {
    const made = $(id);
    if (glyph) made.innerHTML = icon(glyph);
    made.title = text;
    made.setAttribute('aria-label', text);
    made.onclick = run;
  }
  wire('zoomout', 'minus', 'Zoom out (-)', picture.further);
  wire('zoomin', 'plus', 'Zoom in (+)', picture.closer);
  wire('zoomval', '', 'Fit or 100% (0)', picture.toggle);
  wire('panelbtn', 'panel', 'Panel', () => side.set(!side.isOpen()));
  for (const one of $('seg').children) one.onclick = () => turn(one.dataset.view);
  function moveTab(from, to, { ms }) {
    tabs.splice(to, 0, ...tabs.splice(from, 1));
    paint();
    api.took('tab moved', ms, tabs.length);
  }
  $('well').addEventListener('pointerdown', (e) => { if (!e.target.closest('.pill, .how')) views.closeHow(); });
  strip.bind({ select: (token) => select(tabs.find((t) => t.token === token)), close, move: moveTab });

  // After a click any key, such as the shortcut for a screenshot, would draw the focus ring round what was clicked. Tab still goes on from there.
  document.addEventListener('click', (e) => { if (e.detail) e.target.closest('button, #slider')?.blur(); });
  document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.altKey || e.metaKey || e.defaultPrevented) return;
    if (e.ctrlKey && key === 'w') { if (active) close(active.token); }
    else if (e.ctrlKey && key === 'o') api.openDialog();
    else if (e.ctrlKey || e.target.matches('input') || !(active?.whole ?? active?.picture?.full)) return;
    else if (key === '0') picture.fit();
    else if (key === '+' || key === '=') picture.closer();
    else if (key === '-') picture.further();
    else if (key === ' ' && e.target.closest('button')) return;
    else if (!active.picture.full || !(frames.press(key) || views.press(key))) return;
    e.preventDefault();
  });

  api.onOpened(add);
  const state = await api.state();
  piece = state.piece;
  if (state.pictures.length) add(state.pictures);
  else select(null);
})();
