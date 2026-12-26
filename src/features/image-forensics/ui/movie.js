// SPDX-License-Identifier: AGPL-3.0-or-later
// The short video that a phone saved with a photo, played in the place of the photo. At its end the photo comes back. A classic script that adds
// window.forensicsMovie.
(() => {
  const { icon } = window.pomeloUi;

  function create({ bar, play, seek, count, video, load, starting, failed, took }) {
    let of = null, ready = null, ticking = 0;

    function draw() {
      const tip = `${video.paused ? 'Play' : 'Pause'} (Space)`, long = video.duration || 0;
      if (play.title !== tip) {
        play.innerHTML = icon(video.paused ? 'play' : 'pause');
        play.title = tip;
        play.setAttribute('aria-label', tip);
      }
      seek.value = String(long ? video.currentTime / long : 0);
      count.textContent = long ? `${video.currentTime.toFixed(1)} / ${long.toFixed(1)} s` : '0.0 s';
      seek.setAttribute('aria-valuetext', count.textContent);
      cancelAnimationFrame(ticking);
      if (!video.paused) ticking = requestAnimationFrame(draw);
    }

    function forget() {
      ready = null;
      video.hidden = true;
      if (!video.src) return;
      video.pause();
      URL.revokeObjectURL(video.src);
      video.removeAttribute('src');
      video.load();
    }

    async function open() {
      const mine = of, started = performance.now(), bytes = await load().catch(() => null);
      if (!bytes || mine !== of) return false;
      const loaded = new Promise((done) => { video.onloadeddata = () => done(video.videoWidth > 0); video.onerror = () => done(false); });
      video.src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
      const works = await loaded;
      if (mine !== of) return false;
      if (works) took('movie', performance.now() - started, bytes.length);
      else failed();
      return works;
    }

    async function show() {
      const mine = ready ??= open();
      if (!await mine) {
        if (mine === ready) forget();
        return false;
      }
      if (mine !== ready) return false;
      starting();
      video.hidden = false;
      return true;
    }

    function stop() {
      if (video.hidden) return;
      video.pause();
      video.hidden = true;
      video.currentTime = 0;
      draw();
    }

    play.onclick = async () => {
      if (!video.paused) video.pause();
      else if (await show()) await video.play().catch(() => {});
    };
    seek.oninput = async () => {
      const to = Number(seek.value);
      video.pause();
      if (await show()) video.currentTime = to * video.duration;
    };
    video.onplay = video.onpause = video.onseeked = draw;
    video.onended = stop;

    function press(key) {
      if (!of || key !== ' ') return false;
      play.click();
      return true;
    }

    function paint(next) {
      bar.hidden = !next;
      if (next === of) return;
      of = next;
      forget();
      draw();
    }

    return { paint, press, stop };
  }

  window.forensicsMovie = { create };
})();
