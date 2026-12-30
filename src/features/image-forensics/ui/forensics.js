// SPDX-License-Identifier: AGPL-3.0-or-later
// The Forensic page: one tab for each picture. A picture is examined when its tab is first shown. Its checks run side by side, and each fills
// in its part of the panel when it is done.
(async () => {
  performance.mark('scripts');
  if (new URLSearchParams(location.search).has('solid')) document.documentElement.classList.add('solid');
  const { el, icon, times } = window.pomeloUi;
  const { shrunk, factorOf } = window.forensicsPicture, { shownOf, free } = window.forensicsPictures;
  const api = window.forensicsApi;
  const $ = (id) => document.getElementById(id), { LOSSLESS } = window.forensicsPixels;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const MOVIE = 54;
  const tabs = [];
  let active = null, reported = false, piece = 0, most = 0, shownBefore = null;
  const isOpen = (t) => tabs.includes(t);
  const kindOf = (t) => t.details?.kind ?? t.ext;
  // The times of an animated picture, or null.
  const timesOf = (t) => (t?.carried?.times?.length > 1 ? t.carried.times : null);
  const { take, bytes: bytesOf, video, found, pixels } = window.forensicsFetch.create({ api, piece: () => piece });

  const strip = window.pomeloTabs.create($('tabs'));
  const picture = window.forensicsPicture.create({ well: $('stage'), canvas: $('canvas'), frames: [$('under'), $('video'), $('sweep')], ring: $('ring'), zoomed: (text) => { $('zoomval').textContent = text; }, sharpen: (look, area) => views.sharpen(look, area), placed: (at) => beside.placed(at), moved: (at) => beside.moved(at) });
  const pictures = window.forensicsPictures.create({ pixels, bytesOf, kindOf, timesOf, say: (text) => views.say(text), took: api.took });
  const side = window.pomeloSidePanel.create($('panel'), { button: $('panelbtn'), shut: () => side.set(false) });
  const byteChecks = window.forensicsBytes.create({ api, bytesOf, foundOf: found, pixels, isOpen });
  const extraction = window.forensicsExtraction.create({ api, extract: byteChecks.extract, bytesOf, isOpen });
  const explorer = window.forensicsExplorer.create({ host: document.querySelector('.window'), api, bytesOf: byteChecks.take, changed: (t) => { if (t === active) panel.paint(t); }, small: () => active.picture?.small });
  const pixelChecks = window.forensicsPixels.create({ pixels, bytesOf, took: api.took }), deep = window.forensicsDeep.create({ api, byteChecks, pixelChecks, kindOf, timesOf });
  const panel = window.forensicsPanel.create({ findings: $('findings'), details: $('details'), strings: $('strings'), turn, reveal, goTo: stopAt, lookAt, save, extraction, deep, explorer, working: () => shine() });
  const frames = window.forensicsFrames.create({ panel: $('frames'), play: $('play'), film: $('film'), roll: $('roll'), number: $('number'), many: $('many'), time: $('time'), go: goTo, small: (frame, size) => pictures.smallOf(active, frame, size), rest: () => pictures.end('small'), took: api.took });
  const movie = window.forensicsMovie.create({ bar: $('movie'), play: $('run'), seek: $('seek'), count: $('played'), video: $('video'), load: () => video(active), starting: conceal, failed: () => views.say("This video can't be played here"), took: api.took });

  const more = window.forensicsMore.create({ bytesOf, pictures, kindOf, timesOf, took: api.took });
  const places = { well: $('well'), stage: $('stage'), name: $('whose'), empty: $('empty') }, beside = window.forensicsBeside.create({ ...places, pic: picture, pictures });
  const compare = window.forensicsCompare.create({ ...places, beside, panel: $('others'), pile: $('pile'), tabs: () => tabs, shown: () => active, most: () => most, pictures, close: api.close, open: () => api.openDialog(), examine: (t) => { if (compare.take(t.token)) tabs.push(t); views.close(); select(t); }, ask: (...what) => views.ask(...what), want: (part) => views.show({ view: 'compare', part }), told: () => views.paint(), took: api.took });
  const views = window.forensicsViews.create({ tools: $('tools'), strip: $('strip'), lens: $('lens'), what: $('what'), how: $('how'), pic: picture, load: () => pictures.exact(active), isJpg: () => !!active && kindOf(active) === 'jpg', more, compare, shown: () => active, opening, took: api.took });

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
    $('under').classList.toggle('glass', own && t.picture.alpha);
    shine();
    views.paint();
    paintFrames(shownBefore === t);
    paintMovie();
    shownBefore = t;
    $('mid').hidden = shown || (!lone && !t.picture);
    if (!t) middle('fingerprint', 'Drop a picture', 'Open…');
    else if (t.tooLarge) middle('image', 'Over 100 MB, too large to examine');
    else if (t.picture?.failed && !shown) middle('image', "This picture can't be shown");
    panel.paint(lone ? null : t);
  }

  const manyOf = (t) => (t?.done && t.picture?.full ? timesOf(t)?.length ?? t.picture.pages : 1);
  const hasMovie = (t) => !!t?.done && !!t.picture?.full && !!(t.carried?.video || t.carried?.live?.name) && views.isPlain();
  const shine = () => { $('sweep').hidden = $('canvas').hidden || (active.done && active.played && !(active.job?.deep && views.isPlain())); };

  function paintFrames(smooth) {
    const t = active, many = manyOf(t);
    picture.setMany(many > 1);
    frames.paint(many > 1 && !views.isCompared() ? { of: t, many, at: t.frame, times: timesOf(t), shape: t.picture.width / t.picture.height } : null, smooth);
  }
  function paintMovie() {
    const has = hasMovie(active);
    picture.reserve('movie', has ? MOVIE : 0);
    movie.paint(has ? active : null);
  }

  function opening(view) {
    paintMovie();
    if (view === 'compare') frames.pause();
    paintFrames(true);
    if (view !== 'picture') conceal();
    shine();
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
        const next = await (timesOf(t) ? pictures.frameOf(t, at) : pictures.decode(t, at)).catch(() => null);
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
      explorer.close();
      if (before?.whole) conceal();
      frames.pause();
      pictures.endAll();
    }
    active = t;
    paint();
    if (before !== t || !t) {
      display(t?.picture?.full ? t.picture : null);
      side.still(() => side.set(!!t && !t.tooLarge));
      turn('findings');
    }
    if (t && !t.tooLarge && !t.started) { t.started = true; t.since = performance.now(); t.examined = examine(t); }
  }

  async function save(what) {
    const t = active, saved = await byteChecks.save(t, what);
    if (saved === null && t === active) views.say("This can't be saved");
    return saved;
  }

  async function examine(t) {
    const check = async (name, run) => {
      const found = await run().catch(() => ({ failed: true }));
      if (!tabs.includes(t)) { if (name === 'picture') free(found); return found; }
      t[name] = found;
      if (name === 'picture') setTimeout(() => { t.played = true; if (t === active) paint(); }, still.matches ? 0 : window.forensicsRibbon.LEAST_MS);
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
    if (views.isCompared() && !explorer.isOpen()) { compare.put(infos); return; }
    if (views.isCompared()) views.close();
    for (const info of infos) if (!tabs.some((t) => t.token === info.token)) tabs.push(compare.take(info.token) ?? { ...info, frame: 0 });
    select(tabs.find((t) => t.token === infos.at(-1).token));
  }

  function close(token) {
    const at = tabs.findIndex((t) => t.token === token);
    if (at < 0) return;
    const [gone] = tabs.splice(at, 1);
    api.close(token);
    gone.job?.stop.abort();
    byteChecks.close(gone);
    gone.looking?.end();
    if (!tabs.length) { views.close(); compare.clear(); }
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
    if (e.altKey || e.metaKey || e.defaultPrevented || window.pomeloCard.isOpen()) return;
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
  ({ piece, most } = state);
  if (state.pictures.length) add(state.pictures);
  else select(null);
})();
