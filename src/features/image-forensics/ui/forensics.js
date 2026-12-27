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
  const { LOSSLESS } = window.forensicsPixels;
  // The longest side of the copy the histogram counts.
  const SAMPLE = 512;
  const CHECKS = ['file', 'details', 'carried', 'layout', 'rows', 'strings', 'picture', 'inside', 'unseen', 'files', 'bits'];
  const tabs = [];
  let active = null, reported = false, piece = 0;

  const strip = window.pomeloTabs.create($('tabs'));
  const picture = window.forensicsPicture.create({ well: $('well'), canvas: $('canvas'), frames: [$('under'), $('video'), $('sweep')], ring: $('ring'), zoomed: (text) => { $('zoomval').textContent = text; }, sharpen: (look, area) => views.sharpen(look, area) });
  const views = window.forensicsViews.create({ tools: $('tools'), strip: $('strip'), lens: $('lens'), what: $('what'), how: $('how'), pic: picture, load: () => exact(active), isJpg: () => !!active && kindOf(active) === 'jpg', opening, took: api.took });
  const side = window.pomeloSidePanel.create($('panel'), { button: $('panelbtn'), shut: () => side.set(false) });
  const byteChecks = window.forensicsBytes.create({ api, bytesOf, pixels, isOpen: (t) => tabs.includes(t) });
  const pixelChecks = window.forensicsPixels.create({ pixels, bytesOf, took: api.took });
  const panel = window.forensicsPanel.create({ findings: $('findings'), details: $('details'), strings: $('strings'), turn, reveal, goTo: stopAt, lookAt, save, extract: byteChecks.extract });
  const frames = window.forensicsFrames.create({ panel: $('frames'), play: $('play'), film: $('film'), roll: $('roll'), number: $('number'), many: $('many'), time: $('time'), go: goTo, small: smallOf, rest: () => endReader('small'), took: api.took });
  const movie = window.forensicsMovie.create({ bar: $('movie'), play: $('run'), seek: $('seek'), count: $('played'), video: $('video'), load: videoOf, starting: conceal, failed: () => views.say("This video can't be played here"), took: api.took });
  // To go back, ImageDecoder starts again from the first frame, so the small pictures have a decoder of their own.
  const readers = { shown: null, small: null };
  let shownBefore = null;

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
    $('busy').hidden = lone || t.complete;
    views.paint();
    paintFrames(shownBefore === t);
    paintMovie();
    shownBefore = t;
    $('mid').hidden = shown || (!lone && !t.picture);
    if (!t) middle('fingerprint', 'Drop a picture', 'Open…');
    else if (t.tooLarge) middle('image', 'Over 100 MB, too large to examine');
    else if (t.picture?.failed && !shown) middle('image', "This picture can't be shown");
    if (lone) return panel.paint(null);
    $('busy').style.setProperty('--done', `${CHECKS.filter((name) => t[name]).length * 100 / CHECKS.length}%`);
    panel.paint(t);
  }

  const kindOf = (t) => t.details?.kind ?? t.ext;
  // The times of an animated picture, or null.
  const timesOf = (t) => (t?.carried?.times?.length > 1 ? t.carried.times : null);
  const manyOf = (t) => (t?.done && t.picture?.full ? timesOf(t)?.length ?? t.picture.pages : 1);

  const hasMovie = (t) => !!t?.done && !!t.picture?.full && !!(t.carried?.video || t.carried?.live?.name) && views.isPlain();

  function paintFrames(smooth) {
    const t = active, many = manyOf(t);
    picture.setMany(many > 1);
    frames.paint(many > 1 ? { of: t, many, at: t.frame, times: timesOf(t), shape: t.picture.width / t.picture.height } : null, smooth);
  }
  function paintMovie() {
    const has = hasMovie(active);
    picture.reserve('movie', has);
    movie.paint(has ? active : null);
  }

  function opening(view) {
    paintMovie();
    if (view !== 'picture') conceal();
  }

  function display(shown) {
    views.open(shown);
    picture.show(shown);
    paintMovie();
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
        paintFrames(true);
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

  async function lookAt(view, frame) {
    const t = active;
    if (t.frame !== frame) await stopAt(frame);
    if (t === active) views.show(view);
  }

  // Resolves what decode gives for a frame of an animated picture, or null.
  async function frameOf(t, frame) {
    const started = performance.now(), found = await readFrame(t, 'shown', { frame });
    if (!found) return null;
    if (!found.bitmap) { views.say("This frame can't be shown"); return null; }
    const made = await pictured(found.bitmap, t.picture);
    if (!t.stepped) api.took('frame', performance.now() - started, timesOf(t).length);
    t.stepped = true;
    return made;
  }
  async function smallOf(frame, size) {
    const t = active;
    if (timesOf(t)) return (await readFrame(t, 'small', { frame, thumb: size }))?.bitmap ?? null;
    const found = await pixels(t, false, frame, size.width * size.height);
    return found.failed ? null : bitmapOf(found);
  }
  function readFrame(t, name, what) {
    readers[name] ??= window.forensicsWorker.open('frame-reader.js', async () => { const bytes = await bytesOf(t); return bytes && [{ bytes: bytes.buffer, kind: kindOf(t) }, [bytes.buffer]]; }, (told) => {
      endReader(name);
      if (!told) views.say("This frame can't be shown");
    });
    return readers[name].ask(what);
  }
  function endReader(name) {
    readers[name]?.end();
    readers[name] = null;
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
    const bytes = await bytesOf(t).catch(() => null);
    if (!bytes) return;
    const whole = await grown(t, bytes).catch(() => null);
    if (t !== active) { free(whole); return; }
    if (!whole) { views.say("The hidden rows can't be shown"); return; }
    views.close();
    t.whole = whole;
    paint();
    if (t.picture.full) picture.grow(whole);
    else picture.show(whole);
  }
  async function grown(t, bytes) {
    const started = performance.now(), kind = kindOf(t);
    const full = await window.forensicsWhole.decode(bytes, kind, kind === 'jpg' ? t.rows : t.carried), small = await shrunk(full);
    api.took('whole', performance.now() - started, full.width * full.height);
    return { full, small, factor: factorOf(full.width, full.height) };
  }

  function select(t) {
    const before = active;
    if (before !== t) {
      if (before?.whole) conceal();
      frames.pause();
      for (const name of Object.keys(readers)) endReader(name);
    }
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

  // The tab keeps only the turn: with the answer it would hold all the bytes for as long as it is open.
  function inTurn(t, run) {
    const answer = (t.turn ?? Promise.resolve()).then(run);
    t.turn = answer.then(() => {}, () => {});
    return answer;
  }
  const fetched = (t, what, ask) => inTurn(t, async () => { const found = await ask(t.token); return found.failed ? null : take(t, what, found.length); });
  function bytesOf(t) { return fetched(t, 'bytes', api.file); }
  function videoOf() { return fetched(active, 'video', api.video); }

  async function save(what) {
    const t = active, saved = await byteChecks.save(t, what);
    if (saved === null && t === active) views.say("This can't be saved");
    return saved;
  }

  function pixels(t, exact, page, most) {
    return inTurn(t, async () => {
      const found = await api.pixels(t.token, exact, page, most);
      return found.failed ? found : { ...found, data: await take(t, 'pixels', found.length) };
    }).catch(() => ({ failed: true }));
  }

  async function decode(t, page) {
    const found = await pixels(t, false, page);
    return found.failed ? found : shownOf(found);
  }
  const bitmapOf = ({ data, width, height }) => createImageBitmap(new ImageData(new Uint8ClampedArray(data.buffer), width, height));
  const shownOf = async (found) => pictured(await bitmapOf(found), found);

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
      const found = await readFrame(t, 'shown', { frame: t.frame, exact: true });
      if (!found?.data) return null;
      if (kindOf(t) !== 'webp' || new Uint32Array(found.data.buffer).every((pixel) => pixel >>> 24 === 255)) return found;
    }
    const found = await pixels(t, true, t.frame);
    return found.failed ? null : found;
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
    let read = {};
    await Promise.all([
      Promise.all([decoded, details, contents]).then(() => tabs.includes(t) && !timesOf(t) && check('unseen', () => pixelChecks.still(t, kindOf(t), own.promise))),
      check('file', async () => { const { hashes, failed } = await bytes; performance.mark('file read'); return { hashes, failed }; }),
      contents.then(async (carried) => {
        performance.mark('findings');
        const { bytes: all } = await bytes;
        if (!tabs.includes(t)) return;
        const place = all && carried.thumbnail, inside = place && all.slice(place.at, place.at + place.size);
        if (all) read = byteChecks.layout(all, carried.end ?? null, kindOf(t));
        await Promise.all([...['layout', 'rows', 'strings'].map((name) => check(name, async () => read[name] ?? { failed: true })), check('inside', () => pixelChecks.inside(inside, decoded))]);
      }),
    ]);
    if (!tabs.includes(t)) return;
    t.done = true;
    if (t === active) paint();
    performance.mark('checked');
    if (!reported) { reported = true; api.timings(times()); }
    // The first picture in a PNG does not have to be part of its animation.
    if (t === active && t.picture.full && timesOf(t) && kindOf(t) === 'png') await goTo(0);
    byteChecks.look(t, kindOf(t), await read.bytes ?? null, check, (left) => timesOf(t) && check('unseen', () => pixelChecks.moving(t, kindOf(t), left))).then(() => { t.complete = true; if (t === active) paint(); });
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
    byteChecks.close(gone);
    gone.looking?.end();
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
  document.addEventListener('click', (e) => { if (e.detail) e.target.closest('button, #film, #seek')?.blur(); });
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
    else if (!active.picture.full || !(frames.press(key) || movie.press(key) || views.press(key))) return;
    e.preventDefault();
  });

  api.onOpened(add);
  const state = await api.state();
  piece = state.piece;
  if (state.pictures.length) add(state.pictures);
  else select(null);
})();
