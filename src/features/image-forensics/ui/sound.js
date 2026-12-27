// SPDX-License-Identifier: AGPL-3.0-or-later
// Plays a sound that came out of a picture: its wave with a time line to drag along, and for a long one a part of it close up. Adds
// window.forensicsSound.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines, { NEAR_S, clock, partsOf, topOf, create: waveOf, draw } = window.forensicsWave;
  const BARS = 220, NEAR_BAR = .2, NEAR_PX = 24;
  // A sound is long when a pixel of its wave is more than about a tenth of a second.
  const LONG_S = 90, STEP_S = 5, STEP = .05;

  // Drags along `line`. at(e, start): where the pointer is now, and where it went down.
  function draggable(line, { begin, at, end }) {
    let start = null;
    line.onpointerdown = (e) => {
      if (e.button) return;
      start = e;
      line.setPointerCapture(e.pointerId);
      begin();
      at(e, start);
    };
    line.addEventListener('pointermove', (e) => { if (start) at(e, start); });
    line.onpointerup = line.onpointercancel = () => { if (start) { start = null; end(); } };
  }

  // type: its MIME type. took(what, ms, count): for the log. Resolves what a view of the explorer is, or null when it cannot be played.
  async function create({ contents, kind }, type, took) {
    const blob = await contents.blob(type) ?? new Blob(), url = URL.createObjectURL(blob), audio = new Audio(), started = performance.now();
    const known = await new Promise((resolve) => { audio.onloadedmetadata = () => resolve(true); audio.onerror = () => resolve(false); audio.src = url; });
    let ended = false;
    const end = () => { ended = true; audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); };
    if (!known) { end(); return null; }
    const length = Number.isFinite(audio.duration) ? audio.duration : 0, parts = length ? partsOf(contents.now(0), contents.size, kind) : null, wave = parts && waveOf(blob, parts), long = wave && length > LONG_S;
    const box = el('div', 'sight sound'), line = wave ? el('canvas') : Object.assign(el('input', 'range'), { type: 'range', min: 0, max: 1, step: 'any', value: 0 }), near = el('canvas', 'near'), bar = el('div'), time = el('span');
    const play = () => audio.play().catch(() => {}), toggle = () => { if (audio.paused) play(); else audio.pause(); }, go = button('go', 'play', 'Play', toggle);
    let bars = Array(BARS).fill(0), top = 1, pointed = null, held = false, resumed = false;

    function paint() {
      const now = audio.currentTime, name = audio.paused && !resumed ? 'Play' : 'Pause';
      if (wave) draw(line, { span: length, each: length / BARS, at: (i) => (bars[i] ?? 0) / top, now, length, told: pointed });
      else line.value = length ? now / length : 0;
      if (long) {
        const span = near.clientWidth / NEAR_PX, each = NEAR_S / NEAR_BAR;
        draw(near, { from: now - span / 2, span, each: NEAR_BAR, at: (i) => Math.min(1, (wave.part(Math.floor(i / each), length, soon)?.[i % each] ?? 0) / top), now, length });
      }
      time.textContent = `${clock(now)} / ${clock(Math.round(length))}`;
      if (go.title !== name) { go.innerHTML = icon(name.toLowerCase()); go.title = name; go.setAttribute('aria-label', name); }
      if (!audio.paused && box.isConnected) requestAnimationFrame(paint);
    }
    const soon = () => { if (audio.paused && !ended) paint(); };
    const seek = (s) => { audio.currentTime = Math.min(length, Math.max(0, s)); paint(); };

    const hold = { begin() { held = true; resumed = !audio.paused; audio.pause(); }, end() { held = false; if (resumed) play(); resumed = false; paint(); } };
    if (wave) {
      const timeAt = (e) => Math.min(1, Math.max(0, e.offsetX / line.clientWidth)) * length;
      draggable(line, { ...hold, at: (e) => { pointed = timeAt(e); seek(pointed); } });
      line.addEventListener('pointermove', (e) => { if (!held) { pointed = timeAt(e); soon(); } });
      line.onpointerleave = () => { if (!held) { pointed = null; soon(); } };
      let from = 0;
      draggable(near, { ...hold, begin() { hold.begin(); from = audio.currentTime; }, at: (e, start) => { if (e !== start) seek(from + (start.offsetX - e.offsetX) / NEAR_PX); } });
      box.onkeydown = (e) => {
        const step = Math.min(STEP_S, length * STEP), by = { ArrowLeft: -step, ArrowRight: step, PageUp: -60, PageDown: 60, Home: -length, End: length }[e.key];
        if (by) { e.preventDefault(); seek(audio.currentTime + by); }
      };
    } else { line.oninput = () => seek(line.valueAsNumber * length); line.setAttribute('aria-label', 'Sound'); }
    audio.onplay = audio.onpause = audio.onended = audio.onseeked = paint;
    audio.onerror = () => { audio.pause(); };
    const waved = (made) => { bars = made ?? bars; top = topOf(bars); paint(); };
    if (wave) wave.whole(BARS, waved, () => ended).then((made) => { if (ended) return; waved(made); took('wave', performance.now() - started, audio.duration); });
    bar.append(go, time);
    box.append(line, ...(long ? [near] : []), bar);
    new ResizeObserver(paint).observe(line);
    return { el: box, end, toggle, quiet: () => audio.pause() };
  }

  window.forensicsSound = { create };
})();
