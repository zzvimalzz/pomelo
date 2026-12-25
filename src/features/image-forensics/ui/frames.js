// SPDX-License-Identifier: AGPL-3.0-or-later
// The bar over the tools for a picture with several frames or pages: a bar for each, as high as it is on show for long, to play them or to go to
// one. A classic script that adds window.forensicsFrames.
(() => {
  const { icon } = window.pomeloUi;
  const { seconds } = window.forensicsFindings;
  const WIDTH = 320, HEIGHT = 26, STEP = 18, LOWEST = 5;
  // Chromium, and other browsers, show a frame that asks for less than this for a tenth of a second.
  const TOO_SHORT = 10, INSTEAD = 100;
  const dark = matchMedia('(prefers-color-scheme: dark)');

  // The elements: bar, play, slider (a canvas) and count. go(at): resolves when that frame is on show. took(what, ms, count): for the log.
  function create({ bar, play, slider, count, go, took }) {
    let many = 0, at = 0, times = null, playing = null, dragged = false;

    function draw() {
      const width = Math.min(WIDTH, many * STEP), d = window.devicePixelRatio || 1, ctx = slider.getContext('2d'), css = getComputedStyle(document.documentElement);
      slider.width = width * d;
      slider.height = HEIGHT * d;
      slider.style.width = `${width}px`;
      ctx.scale(d, d);
      // With more frames than there is room for, one bar stands for several, and shows the shortest of them.
      const bars = Math.min(many, width), step = width / bars, gap = step > 6 ? 3 : step > 2 ? 1 : 0, most = times && Math.sqrt(Math.max(1, times.reduce((a, b) => Math.max(a, b))));
      const now = Math.floor(at * bars / many), wide = Math.max(2, step);
      ctx.fillStyle = css.getPropertyValue('--accent-soft').trim();
      ctx.beginPath();
      ctx.roundRect(now * step, 0, wide, HEIGHT, Math.min(4, wide / 2));
      ctx.fill();
      for (let i = 0; i < bars; i++) {
        let least = Infinity;
        for (let one = Math.ceil(i * many / bars); times && one < (i + 1) * many / bars; one++) least = Math.min(least, times[one]);
        const high = times ? LOWEST + (HEIGHT - LOWEST) * Math.sqrt(least) / most : HEIGHT, w = i === now ? Math.max(2, step - gap) : step - gap;
        ctx.fillStyle = css.getPropertyValue(i === now ? '--accent' : '--bars').trim();
        ctx.beginPath();
        ctx.roundRect(i * step + gap / 2, HEIGHT - high, w, high, Math.min(2.5, w / 2));
        ctx.fill();
      }
    }

    function drawPlay() {
      const tip = `${playing ? 'Pause' : 'Play'} (Space)`;
      play.innerHTML = icon(playing ? 'pause' : 'play');
      play.title = tip;
      play.setAttribute('aria-label', tip);
    }

    function pause() {
      if (!playing) return;
      took('played', performance.now() - playing.since, playing.shown);
      playing = null;
      drawPlay();
    }

    async function start() {
      const mine = playing = { since: performance.now(), shown: 0 };
      let due = performance.now();
      drawPlay();
      while (mine === playing) {
        const now = performance.now();
        // Counted from when the frame was due: Windows ends a wait up to 16 ms late, which adds up.
        due = Math.max(now, due + (times[at] <= TOO_SHORT ? INSTEAD : times[at]));
        await new Promise((done) => { setTimeout(done, due - now); });
        if (mine !== playing) return;
        const next = (at + 1) % many;
        await go(next);
        mine.shown++;
        if (mine === playing && at !== next) pause();
      }
    }

    function turnTo(next) {
      pause();
      if (next !== at) go(next);
    }
    function toPointer(e) {
      const { left, width } = slider.getBoundingClientRect();
      turnTo(Math.min(many - 1, Math.max(0, Math.floor((e.clientX - left) / width * many))));
    }

    play.onclick = () => { if (playing) pause(); else start(); };
    slider.onpointerdown = (e) => {
      if (e.button !== 0) return;
      dragged = true;
      slider.setPointerCapture(e.pointerId);
      toPointer(e);
    };
    slider.onpointermove = (e) => { if (dragged) toPointer(e); };
    slider.onpointerup = slider.onpointercancel = () => { dragged = false; };
    slider.onkeydown = (e) => {
      const next = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: many - 1 }[e.key];
      if (next === undefined || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      turnTo(Math.min(many - 1, Math.max(0, next)));
    };
    dark.addEventListener('change', () => { if (many) draw(); });
    drawPlay();

    // Whether the key was for the frames.
    function press(key) {
      const step = { ',': -1, '.': 1 }[key];
      if (!many) return false;
      if (step) turnTo((at + step + many) % many);
      else if (key === ' ' && times) play.click();
      else return false;
      return true;
    }

    // shown: { many, at, times }, with times in ms, or null for pages, which are not played. null: there is only one.
    function paint(shown) {
      bar.hidden = !shown;
      ({ many, at, times } = shown ?? { many: 0, at: 0, times: null });
      if (!shown) return;
      const place = `${at + 1} / ${many}`, name = times ? 'Frame' : 'Page';
      play.hidden = !times;
      count.firstChild.textContent = place;
      count.lastChild.textContent = times ? seconds(times[at]) : '';
      slider.setAttribute('aria-label', name);
      slider.setAttribute('aria-valuemax', String(many));
      slider.setAttribute('aria-valuenow', String(at + 1));
      slider.setAttribute('aria-valuetext', `${name} ${at + 1} of ${many}${times ? `, ${seconds(times[at])}` : ''}`);
      draw();
    }

    return { paint, press, pause };
  }

  window.forensicsFrames = { create };
})();
