// SPDX-License-Identifier: AGPL-3.0-or-later
// The pages of Customise: the cards of a page, the part that a card opens into, the way back and Reset.
(() => {
  const { el, reducedMotion } = window.pomeloUi;

  const PAGES = [
    { id: 'files', label: 'Files', parts: [
      { id: 'convert', label: 'Convert', keys: [], dragged: true },
      { id: 'tools', label: 'Tools', keys: ['fileTools'], wheel: 'tools', dragged: true },
      { id: 'compress', label: 'Compress', keys: ['compressImageLevel', 'compressPdfLevel', 'compressAudioLevel', 'compressVideoLevel'] },
    ] },
    { id: 'desktop', label: 'Desktop', parts: [
      { id: 'wheel', label: 'Wheel', keys: ['desktopWheel', 'desktopKey'], wheel: 'desktop' },
      { id: 'stack', label: 'Stack', keys: ['stackLook'] },
    ] },
  ];
  const PARTS = {};

  function group(...rows) {
    const box = el('section', 'group');
    box.append(...rows);
    return box;
  }

  function row(label, control) {
    const line = el('div', 'row'), info = el('span', 'info');
    info.append(el('b', '', label));
    line.append(info, control);
    return line;
  }

  function choice(label, key, choices, { get, save }) {
    const list = window.pomeloDropdown.create(label, (value) => save({ [key]: value }));
    return { el: row(label, list.el), paint: () => list.set(choices, get().settings[key]) };
  }

  function preview() {
    const box = el('div', 'preview');
    box.setAttribute('aria-hidden', 'true');
    return box;
  }

  let growing = null, moves = 0;
  function grow(node) {
    if (growing) growing.style.viewTransitionName = '';
    growing = node;
    if (node) node.style.viewTransitionName = 'picture';
  }

  function create(page, { id: here, label, parts }, { get, save, go }) {
    const head = el('header', 'page-head'), title = el('div', 'title'), body = el('div', 'page-body'), home = el('div', 'home');
    const up = el('button', 'up', label), arrow = el('i', 'chev'), name = el('h1'), reset = el('button', 'btn reset'), acts = el('div', 'acts');
    const dragKeys = parts.some(({ dragged }) => dragged) && window.pomeloCustomise.dragKeys({ get, save });
    let now = null;      // the part that is open
    let found = null;    // what a search shows in place of it

    const views = parts.map(({ id, label: words, keys, wheel, dragged }) => {
      const part = PARTS[id], view = { words, keys, wheel, dragged, part, pane: el('div', 'pane'), made: null };
      view.pane.dataset.words = `${label} ${words}`;
      view.card = window.pomeloDoor.create(words, part.react, () => open(view));
      view.card.el.dataset.part = id;
      return view;
    });
    const make = (view) => { view.made ??= view.part.fill(view.pane, { get, save, paint: render }); };
    const nowOf = ({ wheel, words, part }) => ({ wheel, reset: words, ...part.now?.(get()) });
    const changed = (view) => view.keys.some((key) => get().settings[key] !== get().defaults[key]) || !!get().wheels[nowOf(view).wheel]?.changed;

    up.type = 'button';
    reset.type = 'button';
    up.onclick = () => { if (found) go(here); else open(null); };
    reset.onclick = () => {
      const [view] = found ?? [now], wheels = { ...get().settings.wheels };
      delete wheels[nowOf(view).wheel];
      up.focus({ preventScroll: true });
      save({ ...Object.fromEntries(view.keys.map((key) => [key, get().defaults[key]])), wheels });
    };
    title.append(up, arrow, name);
    acts.append(reset, ...(dragKeys ? [dragKeys.el] : []));
    head.append(title, acts);
    home.append(...views.map((view) => view.card.el));
    body.append(home, ...views.map((view) => view.pane));
    page.append(head, body);

    function render() {
      const shown = found ?? (now ? [now] : []), one = shown.length === 1 ? shown[0] : null;
      for (const view of views) {
        view.pane.hidden = !shown.includes(view);
        if (!view.pane.hidden) { make(view); view.made.paint(); }
      }
      home.hidden = !!(found || now);
      if (!home.hidden) for (const view of views) view.card.draw(view.part.small(get()));
      up.hidden = arrow.hidden = !one;
      name.textContent = one?.words ?? label;
      reset.classList.toggle('away', !one || !changed(one));
      if (one) reset.textContent = `Reset ${nowOf(one).reset}`;
      if (!dragKeys) return;
      dragKeys.el.hidden = !!shown.length && !shown.some(({ dragged }) => dragged);
      dragKeys.paint();
    }

    function open(view) {
      const from = view ?? now;
      const picture = () => (now ? now.made.hero() : from.card.picture());
      const turn = () => {
        now = view;
        home.classList.remove('arrive');
        render();
        page.parentNode.scrollTop = 0;
        (view ? up : from.card.el).focus({ preventScroll: true });
      };
      if (reducedMotion()) { turn(); return; }
      grow(picture());
      const move = document.startViewTransition(() => { turn(); grow(picture()); });
      const mine = ++moves;
      move.ready.catch(() => {});
      move.finished.then(() => { if (mine === moves) grow(null); });
    }

    function enter() {
      now = found = null;
      home.classList.add('arrive');
      render();
    }

    return {
      enter,
      back: () => { if (now && !found) open(null); },
      make() { for (const view of views) if (!view.made) { make(view); view.made.paint(); } },
      paint: () => { if (!page.hidden) render(); },
      find(searching) {
        if (!searching && !found) return;
        found = searching ? views.filter(({ pane }) => pane.querySelector('.group:not([hidden])')) : null;
        if (!page.hidden) render();
      },
    };
  }

  window.pomeloCustomise = { PAGES, PARTS, create, group, choice, preview };
})();
