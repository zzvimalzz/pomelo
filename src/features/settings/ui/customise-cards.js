// SPDX-License-Identifier: AGPL-3.0-or-later
// A card of Customise: one button with a picture of its part and its name. It leans towards the pointer and tells the picture where that is.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const within = (n) => Math.min(Math.max(n, 0), 1);

  // The box of a card that leans is measured leaning, and the card shakes at its edges. Its parent stands still.
  function placeOf(card) {
    const home = card.parentNode, box = home.getBoundingClientRect();
    return { left: box.left + card.offsetLeft - home.offsetLeft, top: box.top + card.offsetTop - home.offsetTop };
  }

  function create(label, react, open) {
    const card = el('button', 'door'), scene = el('span', 'scene'), name = el('b', '', label);
    let frame = 0, at = null;

    function feel() {
      frame = 0;
      const lean = at && !at.keys && !reducedMotion();
      card.classList.toggle('awake', !!at);
      card.style.setProperty('--px', lean ? at.x * 2 - 1 : 0);
      card.style.setProperty('--py', lean ? at.y * 2 - 1 : 0);
      react?.(scene, at);
    }
    const move = (to) => { at = to; frame ||= requestAnimationFrame(feel); };
    const rest = () => move(card.matches(':focus-visible') ? { keys: true } : null);

    card.type = 'button';
    scene.setAttribute('aria-hidden', 'true');
    name.append(el('i', 'chev'));
    card.append(scene, name);
    card.onpointermove = (e) => {
      const { left, top } = placeOf(card);
      move({ x: within((e.clientX - left) / card.offsetWidth), y: within((e.clientY - top) / card.offsetHeight), left: e.clientX, top: e.clientY });
    };
    card.onpointerleave = rest;
    card.onfocus = rest;
    card.onblur = () => move(null);
    card.onclick = () => { open(); move(null); };

    return { el: card, picture: () => scene.firstElementChild, draw: (picture) => scene.replaceChildren(...[picture].flat()) };
  }

  window.pomeloDoor = { create };
})();
