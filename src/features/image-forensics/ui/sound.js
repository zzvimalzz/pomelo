// SPDX-License-Identifier: AGPL-3.0-or-later
// Plays a sound that came out of a picture: its wave with a time line to drag along, and for a long one a part of it close up. Adds
// window.forensicsSound.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines, { NEAR_S, PAD, HIGH, clock, partsOf, topOf, create: waveOf, draw } = window.forensicsWave, { ripple } = window.forensicsRibbon;
  const BARS = 220, NEAR_BAR = .2, NEAR_PX = 24;
  // A sound is long when a pixel of its wave is more than about a tenth of a second.
  const LONG_S = 90, STEP_S = 5, STEP = .05;
  // The wave grows from its start: all of it in no less than GROW_MS, each bar in RISE_MS. AHEAD: a bar that nothing is near to.
  const GROW_MS = 900, FOLLOW_MS = 260, RISE_MS = 110, AHEAD = 99, FRAME_MS = 32;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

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
    // there: how much of the wave was read. front: how much of it is on show.
    let there = 0, front = 0, heights = Array(BARS).fill(0), last = 0, frame = 0, nearMoves = false;
    const came = new Map();

    // Moves the bars on. Returns whether they have further to go.
    function grow(at) {
      const ms = Math.min(50, at - last);
      last = at;
      front = still.matches ? there : Math.min(there, front + Math.min(ms / GROW_MS, (there - front) * ms / FOLLOW_MS + .003));
      const goals = bars.map((bar, i) => { const away = i - front * BARS; return front === 1 ? bar / top : Math.min(1, (away < 0 ? bar / top : 0) + (still.matches ? 0 : ripple(away, i, at) / HIGH)); });
      heights = goals.map((goal, i) => (still.matches || Math.abs(goal - heights[i]) < .002 ? goal : heights[i] + (goal - heights[i]) * Math.min(1, ms / RISE_MS)));
      return front < 1 || heights.some((height, i) => height !== goals[i]);
    }
    // How high bar i of the part close up is.
    function nearBar(i, at) {
      const each = NEAR_S / NEAR_BAR, k = Math.floor(i / each), part = wave.part(k, length, soon), waiting = still.matches ? 0 : ripple(AHEAD, i, at) / HIGH;
      if (!part) return waiting;
      if (!came.has(k)) came.set(k, at);
      const risen = still.matches ? 1 : Math.min(1, (at - came.get(k)) / FOLLOW_MS);
      return waiting * (1 - risen) + Math.min(1, part[i % each] / top) * risen;
    }

    // whole: all of it, not only what moves.
    function paint(whole = true) {
      const at = performance.now(), now = audio.currentTime, name = audio.paused && !resumed ? 'Play' : 'Pause';
      let moves = !audio.paused;
      if (wave) {
        moves = grow(at) || moves;
        draw(line, { span: length, each: length / BARS, at: (i) => heights[i] ?? 0, now, length, told: pointed, waits: (i) => i >= front * BARS });
      }
      else line.value = length ? now / length : 0;
      if (long && (whole || nearMoves || !audio.paused)) {
        nearMoves = false;
        const span = (near.clientWidth - PAD * 2) / NEAR_PX, risen = (i) => at - came.get(Math.floor(i * NEAR_BAR / NEAR_S)) >= FOLLOW_MS;
        draw(near, { from: now - span / 2, span, each: NEAR_BAR, at: (i) => { const height = nearBar(i, at); nearMoves ||= !risen(i); return height; }, now, length, waits: (i) => !came.has(Math.floor(i * NEAR_BAR / NEAR_S)) });
      }
      time.textContent = `${clock(now)} / ${clock(Math.round(length))}`;
      if (go.title !== name) { go.innerHTML = icon(name.toLowerCase()); go.title = name; go.setAttribute('aria-label', name); }
      if ((still.matches ? !audio.paused : moves || nearMoves) && box.isConnected && !ended) frame ||= requestAnimationFrame(next);
    }
    // While nothing is played it moves at half the pace, which leaves the time to read the sound.
    function next(at) {
      frame = 0;
      if (audio.paused && at - last < FRAME_MS) frame = requestAnimationFrame(next); else paint(false);
    }
    const soon = () => { if (!frame && !ended) paint(); };
    const seek = (s) => { audio.currentTime = Math.min(length, Math.max(0, s)); paint(); };

    const hold = { begin() { held = true; resumed = !audio.paused; audio.pause(); }, end() { held = false; if (resumed) play(); resumed = false; paint(); } };
    if (wave) {
      const timeAt = (e) => Math.min(1, Math.max(0, (e.offsetX - PAD) / (line.clientWidth - PAD * 2))) * length;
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
    audio.onplay = audio.onpause = audio.onended = audio.onseeked = () => paint();
    audio.onerror = () => { audio.pause(); };
    const waved = (made, part = 1) => { bars = made ?? bars; top = topOf(bars); there = part; soon(); };
    if (wave) wave.whole(BARS, waved, () => ended).then((made) => { if (ended) return; waved(made); took('wave', performance.now() - started, audio.duration); });
    bar.append(go, time);
    box.append(line, ...(long ? [near] : []), bar);
    new ResizeObserver(() => paint()).observe(line);
    return { el: box, end, toggle, quiet: () => audio.pause() };
  }

  window.forensicsSound = { create };
})();
