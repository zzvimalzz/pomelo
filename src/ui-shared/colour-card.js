// SPDX-License-Identifier: AGPL-3.0-or-later
// The card any colour is chosen from: a field of shades, a hue, a pick from the screen, a code to type, colours of the picture and the ones chosen lately. A classic script
// that adds window.pomeloColourCard.
(() => {
  const { el, icon } = window.pomeloUi;
  const { FORMATS, toHsv, fromHsv, write, read } = window.pomeloColour;
  const AIR = 8, AWAY = 22;
  const hold = (v) => Math.max(0, Math.min(1, v));

  const card = el('div', 'colourcard'), field = el('div', 'shadefield'), ring = el('i', 'knob'), hue = el('div', 'huerail'), knob = el('i', 'knob');
  const screen = el('button', 'ib'), chip = el('i', 'chosen'), format = el('button', 'btn soft'), code = el('input', 'tfield'), near = el('div', 'colourset'), last = el('div', 'colourset');
  let kept = { recent: async () => [], shades: () => null };
  let now = [0, 0, 1], first = '', asked = null, kind = 0, stood = 0;

  function button(node, name) { node.type = 'button'; node.title = name; node.setAttribute('aria-label', name); }
  function slider(node, name) { node.tabIndex = 0; node.setAttribute('role', 'slider'); node.setAttribute('aria-label', name); }

  function paint(typing) {
    const hex = fromHsv(now), [h, s, v] = now;
    field.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
    knob.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
    Object.assign(ring.style, { left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: hex });
    knob.style.left = `${h / 360 * 100}%`;
    chip.style.background = hex;
    field.setAttribute('aria-valuetext', hex);
    hue.setAttribute('aria-valuenow', String(Math.round(h)));
    format.textContent = FORMATS[kind];
    format.setAttribute('aria-label', `Colour code: ${FORMATS[kind]}`);
    if (!typing) code.value = write(hex, FORMATS[kind]);
    for (const b of card.querySelectorAll('.sw')) b.setAttribute('aria-checked', String(b.dataset.colour === hex));
  }
  function set(next, typing) {
    now = next;
    paint(typing);
    asked.live(fromHsv(now));
  }
  // A grey has no hue of its own, so the one that was on stays.
  function take(hex, typing) {
    const next = toHsv(hex);
    set(next[1] ? next : [now[0], ...next.slice(1)], typing);
  }

  function follow(node, run) {
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const box = node.getBoundingClientRect(), go = (m) => run(hold((m.clientX - box.left) / box.width), hold((m.clientY - box.top) / box.height));
      node.setPointerCapture(e.pointerId);
      node.addEventListener('pointermove', go);
      node.addEventListener('lostpointercapture', () => node.removeEventListener('pointermove', go), { once: true });
      go(e);
    });
  }
  function keys(node, run) {
    node.addEventListener('keydown', (e) => {
      const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key] ?? [];
      if (x === undefined) return;
      e.preventDefault();
      run(x * (e.shiftKey ? 10 : 1), y * (e.shiftKey ? 10 : 1));
    });
  }

  function fill(node, title, list) {
    const line = el('div', 'swatches');
    line.setAttribute('role', 'radiogroup');
    line.setAttribute('aria-label', title);
    line.append(...list.map((hex) => {
      const b = el('button', 'sw');
      button(b, hex.toUpperCase());
      b.setAttribute('role', 'radio');
      b.dataset.colour = hex;
      b.style.background = hex;
      b.onclick = () => take(hex);
      return b;
    }));
    node.replaceChildren(el('span', '', title), line);
    node.hidden = !list.length;
  }

  function finish() {
    const hex = read(code.value, FORMATS[kind], true);
    if (hex && hex !== fromHsv(now)) take(hex);
    else paint();
  }

  function place(anchor) {
    const at = anchor.getBoundingClientRect(), [w, h] = [card.offsetWidth, card.offsetHeight], above = at.top - h - AWAY, below = at.bottom + AWAY;
    stood = at.top;
    const low = innerHeight - h - AIR, beside = above < AIR && below > low && at.left - w - AWAY >= AIR;
    const top = above >= AIR ? above : Math.max(AIR, Math.min(low, below)), left = beside ? at.left - w - AWAY : Math.max(AIR, Math.min(innerWidth - w - AIR, at.left + (at.width - w) / 2));
    Object.assign(card.style, { left: `${left}px`, top: `${top}px`, transformOrigin: `${at.left + at.width / 2 - left}px ${above >= AIR ? '100%' : '0'}` });
  }

  // anchor: the button it opens from, which may be replaced while it is open. id: tells it apart from the others for isOpen. live(colour): one is tried. shut(changed): it
  // has closed. back(): the button as it is by then, which gets the focus if it was in the card. byKey: it was opened with a key.
  async function open({ anchor, id, value, live, shut, back, byKey }) {
    close();
    asked = { id, live, shut, back };
    now = toHsv(value);
    first = fromHsv(now);
    const mine = asked, { title, colours } = kept.shades() ?? { title: '', colours: [] };
    fill(near, title, colours);
    fill(last, 'Recent', await kept.recent());
    if (asked !== mine) return;
    card.hidden = false;
    // A dialog makes all that is round it inert, this card too.
    card.inert = false;
    paint();
    place(anchor.isConnected ? anchor : back());
    if (byKey) field.focus({ preventScroll: true });
  }
  function close() {
    if (!asked) return;
    if (document.activeElement === code) finish();
    const { shut, back } = asked, hex = fromHsv(now), held = card.contains(document.activeElement);
    asked = null;
    card.hidden = true;
    if (hex !== first) kept.recent(hex);
    shut(hex !== first);
    if (held) back()?.focus({ preventScroll: true });
  }

  slider(field, 'Shade');
  slider(hue, 'Hue');
  hue.setAttribute('aria-valuemin', '0');
  hue.setAttribute('aria-valuemax', '360');
  follow(field, (x, y) => set([now[0], x, 1 - y]));
  follow(hue, (x) => set([Math.min(359.9, x * 360), now[1], now[2]]));
  keys(field, (x, y) => set([now[0], hold(now[1] + x / 100), hold(now[2] + y / 100)]));
  keys(hue, (x, y) => set([(now[0] + (x + y) * 2 + 360) % 360, now[1], now[2]]));
  button(screen, 'Pick from the screen');
  screen.innerHTML = icon('dropper');
  screen.onclick = async () => {
    const mine = asked, picked = await new EyeDropper().open().catch(() => null);
    if (picked && asked === mine) take(picked.sRGBHex.toLowerCase());
  };
  button(format, 'Change the kind of code');
  format.onclick = () => { kind = (kind + 1) % FORMATS.length; paint(); };
  code.maxLength = 24;
  code.spellcheck = false;
  code.setAttribute('aria-label', 'Colour code');
  code.oninput = () => { const hex = read(code.value, FORMATS[kind]); if (hex) take(hex, true); };
  code.onchange = () => { if (asked) finish(); };
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(); });

  const row = (...parts) => { const line = el('div', 'colourrow'); line.append(...parts); return line; };
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Colour');
  card.hidden = true;
  field.append(ring);
  hue.append(knob);
  card.append(field, row(screen, hue), row(chip, format, code), near, last);
  document.body.append(card);

  // What is being typed on the page goes on, unless the code is typed in.
  card.addEventListener('mousedown', (e) => { if (e.target !== code) e.preventDefault(); });
  card.addEventListener('keydown', (e) => e.stopPropagation());
  // A press on a button leaves the closing to its click: the bar it stands in is built again when the card shuts, and a replaced button gets no click.
  for (const type of ['pointerdown', 'click']) {
    window.addEventListener(type, (e) => {
      if (!asked || card.hidden || card.contains(e.target) || e.target.closest('.sw.more[aria-expanded="true"]') || (type === 'pointerdown' && e.target.closest('button'))) return;
      close();
    }, true);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !asked) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  }, true);
  window.addEventListener('resize', close);
  // The event of a scroll that was over before the card opened comes after it, so only a button that has moved counts.
  window.addEventListener('scroll', () => { if (asked && !card.hidden && Math.abs(asked.back().getBoundingClientRect().top - stood) > 1) close(); }, true);

  window.pomeloColourCard = {
    open, close,
    isOpen: (id) => !!asked && (id === undefined || asked.id === id),
    // recent(colour): adds one to those chosen lately, if there is one, and resolves with them. shades(): { title, colours } of what is on show, or null.
    setUp: (hooks) => { kept = { ...kept, ...hooks }; },
  };
})();
