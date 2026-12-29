// SPDX-License-Identifier: AGPL-3.0-or-later
// The pill of a new song: the cover rolls out of the edge with the ink and lays the words down behind it, and on its way back it rolls over them.
window.pomeloSong = (() => {
  const DISC = 21, TUCK = 6, HIGH = 48, AROUND = 71, SHORT = 132, LONG = 236, REST = { depth: 28, half: 30 }, GROWS = 34;
  const node = document.getElementById('song'), words = node.querySelector('.words'), face = node.querySelector('.face'), img = node.querySelector('img');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
  let flat = false, side = 'right', long = LONG, wanted = false, out = false;

  function measure() {
    long = clamp(Math.ceil(words.offsetWidth) + AROUND, SHORT, LONG);
    node.style.setProperty('--long', `${long}px`);
  }

  function lay(now) {
    const grown = flat ? now.half - REST.half : now.depth - REST.depth, part = clamp(grown / GROWS, 0, 1);
    if (wanted) out = true; else if (out && part === 0) out = false;
    document.body.classList.toggle('out', out);
    if (!out) return;
    const left = flat ? long / 2 - now.half : long - now.depth, hidden = Math.max(0, left - TUCK), away = side === 'left' ? -left : left;
    const deep = flat ? (now.depth - HIGH) * (side === 'top' ? 1 : -1) : 0;
    face.style.translate = `${away.toFixed(2)}px ${deep.toFixed(2)}px`;
    face.style.scale = (0.5 + 0.5 * part).toFixed(3);
    face.style.opacity = clamp(part * 4, 0, 1).toFixed(2);
    img.style.rotate = `${(away / DISC).toFixed(3)}rad`;
    words.style.translate = `0 ${deep.toFixed(2)}px`;
    words.style.clipPath = `inset(0 ${flat || side === 'left' ? hidden.toFixed(1) : 0}px 0 ${side === 'left' ? 0 : hidden.toFixed(1)}px)`;
  }

  return {
    get out() { return out; },
    get size() { return flat ? { depth: HIGH, half: long / 2, corner: HIGH / 2, shoulder: 16 } : { depth: long, half: HIGH / 2, corner: HIGH / 2, shoulder: 16 }; },
    say({ title, detail }, on, edge) {
      const other = words.children[0].textContent !== title;
      wanted = on;
      side = edge;
      flat = side === 'top' || side === 'bottom';
      words.children[0].textContent = title;
      words.children[1].textContent = detail;
      measure();
      return on && out && other;
    },
    turn() {
      if (still.matches) return;
      img.animate([{ transform: 'rotate(-360deg)' }, {}], { duration: 700, easing: 'cubic-bezier(.3, .7, .2, 1)' });
      [...words.children].forEach((one, k) => one.animate([{ opacity: 0, translate: '0 7px' }, {}], { duration: 340, delay: 60 + k * 70, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' }));
    },
    show(src) {
      if (img.src === src) return;
      img.src = src;
      if (out && !still.matches) img.animate([{ opacity: 0.2 }, {}], 260);
    },
    lay,
  };
})();
