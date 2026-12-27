// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel on the left for a picture with several frames or pages: a film with a small picture of each, to go to one or to scroll through, and
// Play over it. A classic script that adds window.forensicsFrames.
(() => {
  const { el, icon } = window.pomeloUi;
  const { seconds } = window.forensicsFindings;
  const WIDE = 104, LOWEST = 32, HIGHEST = 112;
  const EDGE = 5, UNDER = 36;
  const KEPT = 30, SHORT = 120;
  const DRAGGED = 4;
  // Chromium, and other browsers, show a frame that asks for less than this for a tenth of a second.
  const TOO_SHORT = 10, INSTEAD = 100;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  function create({ panel, play, film, roll, number, many: total, time, go, small, rest, took }) {
    let of = null, many = 0, at = 0, times = null, playing = null, dragged = null, filling = false, told = false, high = 0;
    const cells = new Map(), side = window.pomeloSidePanel.create(panel);

    const step = () => high + UNDER;
    const first = () => Math.max(0, Math.floor((film.scrollTop - EDGE) / step()));
    const last = () => Math.min(many - 1, Math.floor((film.scrollTop + film.clientHeight - EDGE) / step()));
    const inView = (one) => one * step() >= film.scrollTop - 1 && (one + 1) * step() <= film.scrollTop + film.clientHeight + 1;
    const place = (one) => `${times ? 'Frame' : 'Page'} ${one + 1}${times ? `, ${seconds(times[one])}` : ''}`;

    function cellOf(one) {
      const box = el('div', one === at ? 'shot on' : 'shot'), canvas = el('canvas'), d = window.devicePixelRatio || 1;
      [canvas.width, canvas.height] = [WIDE * d, high * d].map(Math.round);
      Object.assign(canvas.style, { width: `${WIDE}px`, height: `${high}px` });
      box.style.top = `${EDGE + one * step()}px`;
      box.title = place(one);
      box.append(canvas, String(one + 1));
      roll.append(box);
      return { box, canvas, drawn: false };
    }

    const isShort = () => !!times && many <= SHORT;
    const reach = (more) => (isShort() ? [0, many - 1] : [Math.max(0, first() - more), Math.min(many - 1, last() + more)]);

    function missing() {
      const from = first(), [, to] = reach(last() - from + 1);
      for (let one = from; one <= to; one++) if (cells.get(one)?.drawn === false) return one;
      return isShort() ? [...cells.values()].findIndex(({ drawn }) => !drawn) : -1;
    }

    async function fill() {
      if (filling) return;
      filling = true;
      const mine = of, started = performance.now();
      let made = 0;
      for (let one = missing(); one >= 0; one = missing()) {
        const cell = cells.get(one), { canvas } = cell, bitmap = await small(one, { width: canvas.width, height: canvas.height }).catch(() => null);
        cell.drawn = true;
        if (!bitmap) continue;
        const k = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height), w = bitmap.width * k, h = bitmap.height * k;
        canvas.getContext('2d').drawImage(bitmap, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        bitmap.close();
        made++;
      }
      filling = false;
      if (isShort()) rest();
      if (told || !made || mine !== of) return;
      told = true;
      took('film', performance.now() - started, made);
    }

    function unroll() {
      if (!many || !film.clientHeight) return;
      const [low, top] = reach(KEPT), [from, to] = reach(last() - first() + 1);
      for (const [one, { box }] of cells) if (one < low || one > top) { box.remove(); cells.delete(one); }
      for (let one = from; one <= to; one++) if (!cells.has(one)) cells.set(one, cellOf(one));
      fill();
    }

    function bring(from) {
      const way = (at - from) * step(), far = Math.abs(way) > 3 * film.clientHeight;
      const top = far ? (at + .5) * step() - film.clientHeight / 2 : way > 0 ? at * step() : (at + 1) * step() - film.clientHeight;
      film.scrollTo({ top, behavior: far || calm.matches ? 'instant' : 'smooth' });
    }

    function load(shown) {
      ({ of, many, at, times } = shown);
      told = false;
      high = Math.round(Math.min(HIGHEST, Math.max(LOWEST, WIDE / shown.shape)));
      cells.clear();
      roll.replaceChildren();
      roll.style.height = `${many * step()}px`;
      number.maxLength = String(many).length;
      film.scrollTop = (at + .5) * step() - film.clientHeight / 2;
      unroll();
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

    play.onclick = () => { if (playing) pause(); else start(); };
    film.onscroll = unroll;
    film.onpointerdown = (e) => {
      if (e.button !== 0 || e.clientX >= film.getBoundingClientRect().left + film.clientWidth) return;
      dragged = { y: e.clientY, from: film.scrollTop, far: false };
      film.setPointerCapture(e.pointerId);
    };
    film.onpointermove = (e) => {
      if (!dragged) return;
      dragged.far ||= Math.abs(e.clientY - dragged.y) > DRAGGED;
      if (dragged.far) film.scrollTop = dragged.from - (e.clientY - dragged.y);
    };
    film.onpointerup = (e) => {
      if (dragged && !dragged.far) turnTo(Math.min(many - 1, Math.max(0, Math.floor((e.clientY - film.getBoundingClientRect().top + film.scrollTop - EDGE) / step()))));
      dragged = null;
    };
    film.onpointercancel = () => { dragged = null; };
    const page = () => Math.max(1, Math.floor(film.clientHeight / step()));
    film.onkeydown = (e) => {
      const next = { ArrowLeft: at - 1, ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, PageDown: at + page(), PageUp: at - page(), Home: 0, End: many - 1 }[e.key];
      if (next === undefined || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      turnTo(Math.min(many - 1, Math.max(0, next)));
    };
    number.onmousedown = (e) => {
      if (document.activeElement === number) return;
      // Without this Chromium puts the caret where the click is and takes the selection away.
      e.preventDefault();
      number.focus();
    };
    number.onfocus = () => {
      pause();
      number.select();
    };
    number.onblur = () => { number.value = String(at + 1); };
    number.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      const asked = parseInt(number.value, 10);
      number.blur();
      if (e.key === 'Enter' && asked) turnTo(Math.min(many, Math.max(1, asked)) - 1);
    };
    new ResizeObserver(unroll).observe(film);
    drawPlay();

    function press(key) {
      const step = { ',': -1, '.': 1 }[key];
      if (!many) return false;
      if (step) turnTo((at + step + many) % many);
      else if (key === ' ' && times) play.click();
      else return false;
      return true;
    }

    function paint(shown, smooth) {
      if (side.isOpen() !== !!shown) (smooth ? (run) => run() : side.still)(() => side.set(!!shown));
      if (!shown) {
        [of, many] = [null, 0];
        cells.clear();
        roll.replaceChildren();
        return;
      }
      const was = at;
      play.hidden = !shown.times;
      if (shown.of !== of) load(shown);
      else if (shown.at !== was) {
        const followed = !playing || inView(was);
        ({ at } = shown);
        cells.get(was)?.box.classList.remove('on');
        cells.get(at)?.box.classList.add('on');
        if (followed && !inView(at)) bring(was);
      }
      if (document.activeElement !== number) number.value = String(at + 1);
      total.textContent = `/ ${many}`;
      time.textContent = times ? seconds(times[at]) : '';
      number.title = `Go to a ${times ? 'frame' : 'page'}`;
      number.setAttribute('aria-label', number.title);
      film.setAttribute('aria-label', times ? 'Frame' : 'Page');
      film.setAttribute('aria-valuemax', String(many));
      film.setAttribute('aria-valuenow', String(at + 1));
      film.setAttribute('aria-valuetext', `${times ? 'Frame' : 'Page'} ${at + 1} of ${many}${times ? `, ${seconds(times[at])}` : ''}`);
    }

    return { paint, press, pause };
  }

  window.forensicsFrames = { create };
})();
