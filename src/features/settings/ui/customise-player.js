// SPDX-License-Identifier: AGPL-3.0-or-later
// A part of Customise: which controls the player has and where they stand, its colours, and whether it shows a new song.
(() => {
  const { el, icon, reducedMotion } = window.pomeloUi;
  const { PARTS, group, row, radios, mark } = window.pomeloCustomise;
  const { carry, fly, glide, tray: createTray } = window.pomeloCarry;
  const CONTROLS = {
    shuffle: ['Shuffle', 'key small', icon('shuffle')],
    previous: ['Previous', 'key', icon('previous')],
    play: ['Play', 'key big', icon('pause')],
    next: ['Next', 'key', icon('next')],
    repeat: ['Repeat', 'key small', icon('repeat')],
    mute: ['Mute', 'key mute', icon('sound')],
    times: ['Time', 'times', '<span>1:11</span><span>3:34</span>'],
  };
  const COLOURS = [['cover', 'From the cover'], ['pomelo', 'Pomelo']];
  const FIXED = 'Always shown';
  const STEP = { ArrowRight: 1, ArrowLeft: -1 };
  const TAKES = { x: 10, above: 14, below: 10 };
  const TURN_MS = 3600, EASE_MS = 230;
  const ART = '<div class="cover fixed"><svg viewBox="0 0 96 96"><rect width="96" height="96" fill="#5b4a3c"/><circle cx="48" cy="42" r="29" fill="#ff9a3d"/><rect y="70" width="96" height="26" fill="#2b3250"/></svg></div>'
    + '<div class="meta fixed"><b>Slow Mornings</b><i>Hana Mori</i></div>'
    + '<div class="line fixed"><svg viewBox="0 0 204 26"><path class="wave" d="M0 13q5-9 10 0t10 0 10 0 10 0 10 0 10 0"/><path class="wave thin" d="M0 13q6 7 12 0t12 0 12 0 12 0 12 0"/><path class="rest" d="M68 13h136"/></svg><img src="logo.png" alt="" draggable="false"></div>'
    + '<div class="keys"></div>';
  const MINUS = '<svg class="mark" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8"/><path d="M4.800 8h6.400"/></svg>';
  const LOCK = '<svg class="mark lock" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8"/><rect x="4.700" y="7.200" width="6.600" height="4.600" rx="1.200"/><path d="M6 7V5.800a2 2 0 0 1 4 0V7"/></svg>';
  const inRow = (id) => id !== 'mute' && id !== 'times';
  const without = (ids, id) => ids.filter((one) => one !== id);

  function create(tag) {
    const box = el('div', 'playerbox'), deck = el('div', 'deck'), record = el('div', 'record fixed'), controls = {};
    deck.innerHTML = ART;
    record.append(el('i', 'orbit'), el('i', 'vinyl'), el('i', 'label'));
    for (const [id, [, cls, content]] of Object.entries(CONTROLS)) {
      controls[id] = el(tag, cls);
      controls[id].innerHTML = content;
      controls[id].dataset.id = id;
    }
    deck.append(controls.times, controls.mute);
    box.append(deck, record);
    const line = deck.querySelector('.keys');
    return {
      box, deck, line, controls,
      lay(keys) {
        line.replaceChildren(...keys.filter(inRow).map((id) => controls[id]));
        for (const id of ['times', 'mute']) controls[id].hidden = !keys.includes(id);
      },
      colour(name) { box.classList.toggle('pomelo', name === 'pomelo'); },
    };
  }

  function small({ settings }) {
    const player = create('div');
    player.lay(settings.playerKeys);
    player.colour(settings.playerColour);
    return player.box;
  }

  let turning = null, goal = 0, frame = 0, last = 0;
  function spin(scene, at) {
    const record = scene.querySelector('.record');
    goal = at && !reducedMotion() ? 1 : 0;
    if (turning?.effect.target !== record) {
      if (!goal) return;
      turning = record.animate({ rotate: ['0deg', '360deg'] }, { duration: TURN_MS, iterations: Infinity });
      turning.playbackRate = 0;
    }
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(ease); }
  }
  function ease(time) {
    const rate = goal + (turning.playbackRate - goal) * Math.exp(-Math.max(time - last, 0) / EASE_MS), there = Math.abs(goal - rate) < 0.015;
    last = time;
    turning.playbackRate = there ? goal : rate;
    if (there && !goal) turning.pause();
    else if (turning.playState === 'paused') turning.play();
    frame = there || !turning.effect.target.isConnected ? 0 : requestAnimationFrame(ease);
  }

  function fill(pane, { get, save }) {
    const stage = el('div', 'preview'), player = create('button'), { box, deck, line, controls } = player, tip = el('span', 'keytip'), said = el('p', 'said');
    const tray = createTray({ press, show: toggle });
    const colours = radios('seg3', 'Colour', COLOURS, (playerColour) => save({ playerColour })), songs = el('input', 'switch');
    const item = (id) => ({ id, label: CONTROLS[id][0] });
    let keys = [], gap = null, carried = false, stop = 'play', named = null;

    for (const [id, control] of Object.entries(controls)) {
      control.type = 'button';
      control.setAttribute('aria-label', id === 'play' ? 'Play, always shown' : `Hide ${CONTROLS[id][0]}`);
      control.insertAdjacentHTML('beforeend', id === 'play' ? LOCK : MINUS);
    }
    for (const fixed of box.querySelectorAll('.fixed')) fixed.setAttribute('aria-hidden', 'true');
    box.setAttribute('role', 'toolbar');
    box.setAttribute('aria-label', 'Controls');
    tip.setAttribute('aria-hidden', 'true');
    said.setAttribute('role', 'status');
    songs.type = 'checkbox';
    songs.dataset.bind = 'playerSongs';
    songs.setAttribute('aria-label', 'Show new songs');
    stage.append(box, tip);
    pane.append(stage, tray.el, group(row('Colour', colours), row('Show new songs', songs)), said);
    pane.dataset.words += ` ${Object.values(CONTROLS).map(([label]) => label).join(' ')}`;

    function draw() {
      const focused = document.activeElement;
      if (!keys.includes(stop)) stop = 'play';
      glide(line, () => player.lay(keys));
      for (const [id, control] of Object.entries(controls)) {
        control.tabIndex = id === stop ? 0 : -1;
        control.classList.toggle('gap', id === gap);
      }
      tray.draw(Object.keys(CONTROLS).filter((id) => !keys.includes(id)).map(item));
      tray.hold(gap);
      if (line.contains(focused)) focused.focus({ preventScroll: true });
    }

    function name(node, words) {
      const at = node.getBoundingClientRect(), { left, top } = stage.getBoundingClientRect();
      tip.textContent = words;
      tip.style.left = `${at.left - left + at.width / 2}px`;
      tip.style.top = `${Math.max(at.top - top - 8, 28)}px`;
      tip.classList.add('on');
      named = node;
    }
    const unname = () => tip.classList.remove('on');
    const nameOf = ({ dataset: { id } }) => (id && id !== 'play' ? CONTROLS[id][0] : FIXED);
    function refuse(node) {
      name(node, FIXED);
      said.textContent = FIXED;
      if (!reducedMotion()) node.animate({ rotate: ['0deg', '-5deg', '4deg', '-2deg', '0deg'] }, { duration: 320 });
    }

    function spot(id) {
      if (!keys.includes(id)) return tray.spot(id);
      const { offsetParent: holder, offsetLeft, offsetTop, offsetWidth, offsetHeight } = controls[id], at = holder.getBoundingClientRect(), by = at.width / holder.offsetWidth;
      return { x: at.left + (offsetLeft + offsetWidth / 2) * by, y: at.top + (offsetTop + offsetHeight / 2) * by };
    }
    function withControl(id, at) {
      const usual = get().defaults.playerKeys, rest = without(keys, id), stands = rest.filter(inRow);
      if (!inRow(id)) return [...stands, ...usual.filter((one) => one === id || (!inRow(one) && rest.includes(one)))];
      const next = stands.findIndex((one) => usual.indexOf(one) > usual.indexOf(id));
      return [...stands.toSpliced(at ?? (next < 0 ? stands.length : next), 0, id), ...rest.filter((one) => !inRow(one))];
    }
    function isOver({ x, y }) {
      const { left, right, top, bottom } = deck.getBoundingClientRect();
      return x > left - TAKES.x && x < right + TAKES.x && y > top - TAKES.above && y < bottom + TAKES.below;
    }

    function done(id) {
      const { label } = item(id), stands = keys.filter(inRow);
      said.textContent = !keys.includes(id) ? `${label} hidden` : inRow(id) ? `${label}, place ${stands.indexOf(id) + 1} of ${stands.length}` : `${label} shown`;
      save({ playerKeys: keys });
    }
    function focus(id) {
      if (!keys.includes(id)) { tray.focus(id); return; }
      stop = id;
      draw();
      controls[id].focus({ preventScroll: true });
    }
    function land(id, how) {
      const landed = () => {
        if (gap !== id) return;
        gap = null;
        draw();
        if ([document.body, controls[id]].includes(document.activeElement)) focus(id);
      };
      gap = id;
      draw();
      fly(item(id), { ...how, to: spot(id), landed });
    }
    function toggle(id) {
      const from = spot(id);
      unname();
      keys = keys.includes(id) ? without(keys, id) : withControl(id);
      land(id, { from });
      done(id);
    }

    function press(e, id) {
      if (id === gap) return;
      const before = keys;
      carry(e, item(id), {
        begun() { unname(); gap = id; carried = true; stage.classList.add('taking'); draw(); },
        moved(point) {
          const near = isOver(point), at = keys.filter((one) => inRow(one) && one !== id && spot(one).x < point.x).length;
          const next = near ? withControl(id, at) : without(keys, id);
          stage.classList.toggle('near', near);
          tray.near(!near);
          if (next.join() === keys.join()) return;
          keys = next;
          draw();
        },
        ended(chip, dropped) {
          stage.classList.remove('taking', 'near');
          tray.near(false);
          if (!chip) { if (dropped) toggle(id); return; }
          carried = false;
          if (!dropped) keys = before;
          land(id, { chip });
          if (keys.join() !== before.join()) done(id);
        },
      });
    }

    box.onpointerover = ({ target }) => {
      const node = target.closest('[data-id], .fixed');
      if (node && !gap) name(node, nameOf(node)); else unname();
    };
    box.onpointerleave = unname;
    box.onpointerdown = (e) => {
      const node = e.target.closest('[data-id], .fixed');
      if (!node || e.button !== 0) return;
      if (nameOf(node) === FIXED) refuse(node); else press(e, node.dataset.id);
    };
    box.addEventListener('focusin', ({ target }) => { if (target.matches(':focus-visible')) name(target, nameOf(target)); });
    box.addEventListener('focusout', ({ target }) => { if (target === named) unname(); });
    box.onkeydown = (e) => {
      const { id } = e.target.dataset, by = STEP[e.key];
      if (!id || e.altKey || !(by || ['Enter', ' ', 'Delete', 'Backspace'].includes(e.key))) return;
      e.preventDefault();
      if (by && !e.ctrlKey) focus(keys.at((keys.indexOf(id) + by) % keys.length));
      else if (id === 'play') refuse(e.target);
      else if (!by) toggle(id);
      else if (inRow(id)) {
        const stands = keys.filter(inRow), to = Math.min(Math.max(stands.indexOf(id) + by, 0), stands.length - 1);
        keys = withControl(id, to);
        draw();
        done(id);
      }
    };

    return {
      hero: () => box,
      paint() {
        const { playerKeys, playerColour, playerSongs } = get().settings;
        player.colour(playerColour);
        mark(colours, playerColour);
        songs.checked = playerSongs;
        if (carried || playerKeys.join() === keys.join()) return;
        keys = playerKeys;
        gap = null;
        draw();
      },
    };
  }

  PARTS.player = { small, react: spin, fill };
})();
