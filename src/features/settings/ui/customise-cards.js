// SPDX-License-Identifier: AGPL-3.0-or-later
// A card of Customise: one button with a picture of its part and its name. It leans towards a pointer that stays
// on it and tells the picture where that is. One that only passes by leaves it asleep.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const WAKES_AFTER = 90, PASSING = 0.9, GLIDE_MS = 70;
  const within = (n) => Math.min(Math.max(n, 0), 1);

  // The box of a card that leans is measured leaning, and the card shakes at its edges. Its parent stands still.
  function placeOf(card) {
    const home = card.parentNode, box = home.getBoundingClientRect();
    return { left: box.left + card.offsetLeft - home.offsetLeft, top: box.top + card.offsetTop - home.offsetTop };
  }

  function create(label, react, open) {
    const card = el('button', 'door'), scene = el('span', 'scene'), name = el('b', '', label);
    let frame = 0, at = null, goal = null, last = 0, waking = 0, passed = null;

    function feel(time) {
      const part = 1 - Math.exp(-Math.max(time - last, 0) / GLIDE_MS);
      frame = 0;
      last = time;
      if (goal?.left === undefined || at?.left === undefined || reducedMotion()) at = goal;
      else {
        at = Object.fromEntries(Object.keys(goal).map((key) => [key, at[key] + (goal[key] - at[key]) * part]));
        if (Math.hypot(goal.left - at.left, goal.top - at.top) < 0.5) at = goal;
        else frame = requestAnimationFrame(feel);
      }
      const lean = at && !at.keys && !reducedMotion();
      card.classList.toggle('awake', !!at);
      card.style.setProperty('--px', lean ? at.x * 2 - 1 : 0);
      card.style.setProperty('--py', lean ? at.y * 2 - 1 : 0);
      react?.(scene, at);
    }
    function move(to) {
      clearTimeout(waking);
      waking = 0;
      goal = to;
      if (!frame) { last = performance.now(); frame = requestAnimationFrame(feel); }
    }
    function pass(to, time) {
      const fast = passed && Math.hypot(to.left - passed.left, to.top - passed.top) > PASSING * (time - passed.time);
      passed = { ...to, time };
      if (goal) { move(to); return; }
      if (fast) clearTimeout(waking);
      if (fast || !waking) waking = setTimeout(() => move(passed), WAKES_AFTER);
    }
    const rest = () => move(card.matches(':focus-visible') ? { keys: true } : null);

    card.type = 'button';
    scene.setAttribute('aria-hidden', 'true');
    name.append(el('i', 'chev'));
    card.append(scene, name);
    card.onpointermove = (e) => {
      const { left, top } = placeOf(card);
      pass({ x: within((e.clientX - left) / card.offsetWidth), y: within((e.clientY - top) / card.offsetHeight), left: e.clientX, top: e.clientY }, e.timeStamp);
    };
    card.onpointerleave = () => { passed = null; rest(); };
    card.onfocus = rest;
    card.onblur = () => move(null);
    card.onclick = () => { open(); move(null); };

    return { el: card, picture: () => scene.firstElementChild, draw: (picture) => scene.replaceChildren(...[picture].flat()) };
  }

  window.pomeloDoor = { create };
})();
