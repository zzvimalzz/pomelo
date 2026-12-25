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
  const BYTES_MS = 10000;
  // The longest side of the copy the histogram counts.
  const SAMPLE = 512;
  const CHECKS = ['file', 'details', 'carried', 'layout', 'rows', 'strings', 'picture', 'inside'];
  const tabs = [];
  let active = null, reported = false, piece = 0;

  const strip = window.pomeloTabs.create($('tabs'));
  const picture = window.forensicsPicture.create({ well: $('well'), canvas: $('canvas'), frames: [$('under'), $('sweep')], ring: $('ring'), zoomed: (text) => { $('zoomval').textContent = text; }, sharpen: (look, area) => views.sharpen(look, area) });
  const views = window.forensicsViews.create({ tools: $('tools'), strip: $('strip'), lens: $('lens'), what: $('what'), how: $('how'), pic: picture, load: () => exact(active), opening: conceal, took: api.took });
  const side = window.pomeloSidePanel.create($('panel'), { button: $('panelbtn'), shut: () => side.set(false) });
  const panel = window.forensicsPanel.create({ findings: $('findings'), details: $('details'), strings: $('strings'), turn, reveal });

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
    $('mid').hidden = shown || (!lone && !t.picture);
    if (!t) middle('fingerprint', 'Drop a picture', 'Open…');
    else if (t.tooLarge) middle('image', 'Over 100 MB, too large to examine');
    else if (t.picture?.failed && !shown) middle('image', "This picture can't be shown");
    if (lone) return;
    $('busy').style.setProperty('--done', `${CHECKS.filter((name) => t[name]).length * 100 / CHECKS.length}%`);
    panel.paint(t);
  }

  function display(shown) {
    picture.show(shown);
    views.open(shown);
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
    await t.examined;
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
    const bytes = await take(t, 'bytes', length), started = performance.now(), kind = t.details.kind ?? t.ext;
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

  async function decode(t) {
    const found = await api.pixels(t.token);
    if (found.failed) return found;
    const pixels = await take(t, 'pixels', found.length);
    const full = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels.buffer), found.width, found.height)), small = await shrunk(full);
    const k = Math.min(1, SAMPLE / Math.max(full.width, full.height)), w = Math.max(1, Math.round(full.width * k)), h = Math.max(1, Math.round(full.height * k));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(small, 0, 0, w, h);
    return { width: found.width, height: found.height, alpha: found.alpha, factor: factorOf(found.width, found.height), full, small, sample: ctx.getImageData(0, 0, w, h) };
  }

  // The pixels with the values they have in the file, or null. They are not kept, only shared by those who ask while they are on their way.
  const exact = (t) => (t.exact ??= api.pixels(t.token, true)
    .then(async (found) => (found.failed ? null : { ...found, data: await take(t, 'pixels', found.length) }))
    .catch(() => null)
    .finally(() => { t.exact = null; }));

  // What layout.js finds in the bytes, as a promise for each of its answers. A worker of its own for each file, so one that takes too long can be
  // stopped.
  function readBytes(bytes, end, kind) {
    const started = performance.now(), { length } = bytes, worker = new Worker('layout.js'), answers = Object.fromEntries(['layout', 'rows', 'strings'].map((name) => [name, Promise.withResolvers()]));
    const fail = (why) => { for (const { resolve } of Object.values(answers)) resolve(why); };
    const late = setTimeout(() => fail({ failed: true, slow: true }), BYTES_MS);
    worker.onerror = () => fail({ failed: true });
    worker.onmessage = ({ data: { name, found } }) => {
      if (!found.off) api.took(name, performance.now() - started, found.list?.length ?? length);
      answers[name].resolve(found);
    };
    worker.postMessage({ bytes: bytes.buffer, end, kind }, [bytes.buffer]);
    answers.strings.promise.then(() => { clearTimeout(late); worker.terminate(); });
    return Object.fromEntries(Object.entries(answers).map(([name, { promise }]) => [name, promise]));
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
    const decoded = check('picture', async () => { const found = await decode(t); performance.mark('picture'); return found; });
    await Promise.all([
      decoded,
      check('file', async () => { const { hashes, failed } = await bytes; performance.mark('file read'); return { hashes, failed }; }),
      check('details', () => api.details(t.token)),
      check('carried', () => api.carried(t.token)).then(async (carried) => {
        performance.mark('findings');
        const { bytes: all } = await bytes;
        if (!tabs.includes(t)) return;
        const place = all && carried.thumbnail, inside = place && all.slice(place.at, place.at + place.size);
        const found = all ? readBytes(all, carried.end ?? null, t.details?.kind ?? t.ext) : {};
        await Promise.all([...['layout', 'rows', 'strings'].map((name) => check(name, async () => found[name] ?? { failed: true })), check('inside', () => compared(inside, decoded))]);
      }),
    ]);
    if (!tabs.includes(t)) return;
    t.done = true;
    if (t === active) paint();
    performance.mark('checked');
    if (!reported) { reported = true; api.timings(times()); }
  }

  function add(infos) {
    for (const info of infos) if (!tabs.some((t) => t.token === info.token)) tabs.push({ ...info });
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

  // After a click any key, such as the shortcut for a screenshot, would draw the focus ring round the button. Tab still goes on from there.
  document.addEventListener('click', (e) => { if (e.detail) e.target.closest('button')?.blur(); });
  document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.altKey || e.metaKey || e.defaultPrevented) return;
    if (e.ctrlKey && key === 'w') { if (active) close(active.token); }
    else if (e.ctrlKey && key === 'o') api.openDialog();
    else if (e.ctrlKey || e.target.matches('input') || !(active?.whole ?? active?.picture?.full)) return;
    else if (key === '0') picture.fit();
    else if (key === '+' || key === '=') picture.closer();
    else if (key === '-') picture.further();
    else if (!active.picture.full || !views.press(key)) return;
    e.preventDefault();
  });

  api.onOpened(add);
  const state = await api.state();
  piece = state.piece;
  if (state.pictures.length) add(state.pictures);
  else select(null);
})();
