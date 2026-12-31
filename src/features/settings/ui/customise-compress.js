// SPDX-License-Identifier: AGPL-3.0-or-later
// A part of Customise: how small Compress makes a file, one slider for each kind. The values behind the five steps are in
// src/features/conversion/catalog/compress-levels.js.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const { PARTS, group } = window.pomeloCustomise;
  const STEPS = ['Smallest file', 'Smaller file', 'Balanced', 'Better quality', 'Best quality'];
  const BALANCED = 3;
  const SLIDERS = [
    ['compressImageLevel', 'Images', 'JPG, WEBP, AVIF, HEIC and GIF', 'images'],
    ['compressPdfLevel', 'Documents', 'PDF, Word, Excel, PowerPoint, OpenDocument and EPUB', 'pdf'],
    ['compressAudioLevel', 'Audio', 'MP3, M4A, AAC, OGG, OPUS and FLAC', 'audio'],
    ['compressVideoLevel', 'Video', 'MP4, MOV, M4V, MKV and WEBM', 'video'],
  ];
  const share = (n) => (n - 1) / (STEPS.length - 1);

  function slider([key, title, formats, kind], { get, save }) {
    const box = el('div', 'level');
    box.title = formats;
    box.innerHTML = `<div class="level-head"><b>${title}</b><span class="level-value"><span class="rec" id="${key}Rec">Recommended</span><output id="${key}Name"></output></span></div>` +
      `<span id="${key}Formats" hidden>${formats}</span>` +
      `<div class="track"><input type="range" class="slider" data-level="${key}" min="1" max="5" step="1" aria-label="${title}" aria-describedby="${key}Formats">` +
      `<span class="ticks" aria-hidden="true">${'<i></i>'.repeat(STEPS.length)}</span><span class="bubble" aria-hidden="true"></span></div>` +
      `<div class="ends" aria-hidden="true"><span>${STEPS[0]}</span><span>${STEPS.at(-1)}</span></div>`;
    const input = box.querySelector('.slider'), track = box.querySelector('.track'), bubble = box.querySelector('.bubble');

    // The bubble is centred over the handle, moved in only as far as keeps a 2 px gap to the edge of the page, which is 22 px beyond the track.
    function place() {
      const half = bubble.offsetWidth / 2;
      bubble.style.setProperty('--x', `${Math.min(Math.max(track.offsetWidth * share(+input.value), half - 20), track.offsetWidth - half + 20)}px`);
    }

    function paint(n) {
      input.value = n;
      track.style.setProperty('--p', share(n));
      input.setAttribute('aria-valuetext', STEPS[n - 1]);
      box.querySelector('output').textContent = STEPS[n - 1];
      box.querySelector('.rec').hidden = n !== BALANCED;
      bubble.textContent = get().compressQualities[kind]?.[n - 1] ?? '';
      box.querySelectorAll('.ticks i').forEach((tick, i) => { tick.classList.toggle('past', i < n - 1); tick.classList.toggle('at', i === n - 1); });
    }

    track.onpointerenter = place;
    input.onfocus = place;
    input.oninput = () => { paint(+input.value); place(); };
    input.onchange = () => save({ [key]: +input.value });
    return { el: box, paint: () => paint(get().settings[key]) };
  }

  function fruit({ settings }) {
    const box = el('span', 'bars');
    box.append(...SLIDERS.map(([key]) => {
      const bar = el('i'), handle = el('img');
      handle.src = 'logo.png';
      bar.dataset.at = share(settings[key]);
      bar.style.setProperty('--roll', bar.dataset.at);
      bar.append(handle);
      return bar;
    }));
    return box;
  }

  function roll(scene, at) {
    if (reducedMotion()) return;
    const box = scene.firstElementChild, edge = (1 - box.offsetWidth / scene.offsetWidth) / 2;
    const to = at && !at.keys ? Math.min(Math.max((at.x - edge) / (1 - 2 * edge), 0), 1) : null;
    for (const bar of box.children) bar.style.setProperty('--roll', to ?? bar.dataset.at);
  }

  PARTS.compress = {
    small: fruit,
    react: roll,
    fill(pane, ctx) {
      const sliders = SLIDERS.map((one) => slider(one, ctx)), box = group(...sliders.map((one) => one.el));
      pane.append(box);
      return { hero: () => box, paint: () => sliders.forEach((one) => one.paint()) };
    },
  };
})();
