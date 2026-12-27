// SPDX-License-Identifier: AGPL-3.0-or-later
// The Collage tab of the Edit panel, and how pictures get into a collage: from the open tabs, a file dialog, the wheel, and files dragged over the window while it is open.
// A classic script that adds window.editorCollage.
(() => {
  const { el, icon } = window.pomeloUi;
  const { PAGES, RANGES, LEAST, MOST, cell, laidOut, withCells, longOf, start, swapped } = window.editorCollageModel;
  const { expect, close: closeSource } = window.editorCollagePaint;
  const api = window.editorApi;
  const FULL = `A collage holds ${MOST} pictures`;
  const NOTE_MS = 3200;

  function shuffled(cells) {
    const rest = [...cells], mixed = [];
    while (rest.length) mixed.push(...rest.splice(Math.floor(Math.random() * rest.length), 1));
    return mixed.some((one, i) => one !== cells[i]) ? mixed : swapped(cells, 0, 1);
  }

  // tabs: the open tabs. tab(): the one on show. isOpen(): whether this tab of the panel is on show. live(collage): shows a collage for the tab without a history step.
  // commit(collage, key): makes it a step. begin(collage): makes it the first one. read(info): as in collage-sources.js. add(info, collage): a tab for a new collage.
  // show(tab): brings a collage back with this tab of the panel. activate(tab), close(token): as for any tab.
  function create({ tabs, tab, isOpen, live, commit, begin, read, add, show, activate, close }) {
    const root = document.getElementById('view-collage'), well = document.getElementById('well'), sources = window.editorCollageSources.create({ read });
    const now = () => tab()?.edit.collage, cells = () => now().cells;
    const marks = { from: -1, over: -1, selected: -1 };
    let busy = false, of = null;

    function mark(some) {
      Object.assign(marks, some);
      place.paint();
      tray.mark(marks);
    }
    function change(next, key = null) {
      settle();
      marks.selected = -1;
      commit(next, key);
    }
    const select = (i) => mark({ selected: marks.selected === i ? -1 : i });
    const take = (i) => change(withCells(now(), cells().toSpliced(i, 1)));
    const swap = (a, b) => change({ ...now(), cells: swapped(cells(), a, b) });
    const carry = window.editorCollageCarry.create({
      tab, mark, select,
      swap(a, b, at, target) {
        (target.closest('.tray') ? tray : place).release(a, at);
        swap(a, b);
      },
    });

    async function working(run) {
      busy = true;
      try { return await run(); } finally { busy = false; }
    }
    // Reads the pictures behind these tokens one after the other, and resolves [id, source] for each that could be read. count: how many the collage may have.
    async function sourcesOf(tokens, count) {
      const made = [];
      for (const token of tokens) {
        const source = await sources.fromFile(token, count).catch(() => null);
        if (source) made.push([token, source]);
      }
      return made;
    }
    // Puts the pictures behind these tokens at the end of the collage on show. at: the picture whose place the first of them takes, or -1.
    async function put({ tokens, left }, at = -1) {
      if (left) note();
      const t = tab(), old = cells()[at]?.id, more = tokens.length - (old ? 1 : 0);
      if (!tokens.length) { expect(t, null); paint(); return; }
      expect(t, { count: more, reading: true, at });
      paint();
      const made = await working(() => sourcesOf(tokens, MOST));
      if (!tabs.includes(t)) { for (const [, source] of made) closeSource(source); return; }
      if (!made.length) { expect(t, null); paint(); return; }
      if (tab() !== t) await show(t);
      settle();
      for (const [id, source] of made) t.sources.set(id, source);
      const fresh = made.map(([id]) => cell(id)), place = cells().findIndex(({ id }) => id === old), next = place < 0 ? [...cells(), ...fresh] : [...cells().with(place, fresh[0]), ...fresh.slice(1)];
      t.coming = null;
      const long = cells().length < LEAST ? longOf(next.map(({ id }) => t.sources.get(id))) : now().long;
      change({ ...withCells(now(), next), long });
    }
    const choose = async () => { if (!busy) await put(await api.chooseForCollage(cells().length)); };
    const replace = async (i) => { if (!busy) await put(await api.chooseForCollage(cells().length - 1), i); };

    async function make(count, readAll, from = null) {
      const began = performance.now(), info = await api.createCollage();
      if (!info) return;
      const t = add({ ...info, from, sources: new Map() }, start([]));
      await show(t);
      expect(t, { count, reading: true });
      paint();
      const made = await working(readAll);
      if (!tabs.includes(t)) { for (const [, source] of made) closeSource(source); return; }
      if (tab() !== t) await show(t);
      if (!made.length) {
        if (from) activate(from);
        close(t.token);
        return;
      }
      for (const [id, source] of made) t.sources.set(id, source);
      t.coming = null;
      begin(start(made.map(([id, { width, height }]) => ({ id, width, height }))));
      api.took('collage made', performance.now() - began, made.length);
    }
    const makeOf = (tokens) => make(tokens.length, () => sourcesOf(tokens, tokens.length));
    function makeHere() {
      const t = tab(), all = tabs.filter((other) => !other.edit.collage).sort((a, b) => (b === t) - (a === t)).slice(0, MOST);
      return make(all.length, async () => {
        const made = [];
        for (const one of all) {
          const source = await sources.fromTab(one, all.length).catch(() => null);
          if (source) made.push([one.token, source]);
        }
        return made;
      }, t);
    }
    function turned(next) {
      const t = tab();
      if (next === 'collage' && t && !now()) { if (!busy) working(makeHere); return true; }
      if (next !== 'collage' && waits(t)) activate(t.from);
      return false;
    }
    const waits = (t) => !!t?.from && tabs.includes(t.from) && !t.coming && t.edit.collage.cells.length < LEAST && !t.history.canUndo();

    const heading = (text) => el('h3', 'grouphead', text);
    const shuffle = el('button', 'btn soft');
    shuffle.type = 'button';
    shuffle.innerHTML = icon('shuffle');
    shuffle.append('Shuffle');
    shuffle.onclick = () => change({ ...now(), cells: shuffled(cells()) });
    const top = heading('Pictures'), settings = el('div', 'settings');
    top.append(shuffle);
    const tray = window.editorCollageTray.create({ press: (e, ...more) => { settle(); carry.press(e, ...more); }, move: swap, take, select, add: choose });
    const looks = window.editorCollageLooks.create((layout) => change(laidOut(now(), layout), 'collage-layout'));
    const pages = window.editorChoices.pages(Object.keys(PAGES), (page) => change({ ...now(), page }, 'collage-page'));
    const sliders = [['Gap', 'gap'], ['Corners', 'corners']].map(([label, key]) => window.editorSliders.create({
      label, min: RANGES[key][0], max: RANGES[key][1], step: 1, show: String,
      get: () => now()?.[key] ?? 0, set: (value) => live({ ...now(), [key]: value }), done: () => { if (now()) commit(now(), `collage-${key}`); },
    }));
    const colours = window.editorChoices.colours({
      pick: (colour) => change({ ...now(), colour }, 'collage-colour'),
      live: (colour) => live({ ...now(), colour }),
      done: () => commit(now(), 'collage-colour'),
    });
    settings.append(heading('Layout'), looks.el, heading('Page'), pages.el, heading('Spacing'), ...sliders.map((made) => made.el), heading('Colour'), colours.el);
    root.append(top, tray.el, settings);

    window.editorView.onDraw(({ zoom }) => window.editorCollagePaint.look(tab(), zoom * devicePixelRatio));
    const place = window.editorCollagePlace.create({ tab, carry, marks, isOpen, live, commit, settle: () => settle(), add: choose, replace, take, select });
    well.addEventListener('pointerdown', (e) => { if (marks.selected >= 0 && !e.target.closest('.cell, .selbar')) select(-1); });
    window.editorKeys.bind('escape', () => { if (marks.selected < 0) return false; select(-1); return true; });

    function paint() {
      if (of !== tab()) {
        const last = of;
        of = tab();
        Object.assign(marks, { from: -1, over: -1, selected: -1 });
        if (waits(last)) close(last.token);
      }
      place.paint();
      if (!isOpen() || !now()) return;
      const collage = now(), count = collage.cells.length, { sources: held, coming } = tab();
      shuffle.classList.toggle('away', count < LEAST);
      settings.classList.toggle('away', !count);
      shuffle.inert = count < LEAST;
      settings.inert = !count;
      tray.paint(collage.cells.map(({ id }) => id), held, coming);
      tray.mark(marks);
      if (count) looks.paint(collage, held);
      pages.paint(collage.page);
      colours.paint(collage.colour);
      for (const slider of sliders) slider.paint();
    }
    function settle() {
      place.settle();
      for (const slider of sliders) slider.flush();
    }

    const chip = el('div', 'chipnote', FULL);
    chip.setAttribute('role', 'status');
    let noted = 0;
    well.append(chip);
    function note() {
      chip.classList.add('on');
      clearTimeout(noted);
      noted = setTimeout(() => chip.classList.remove('on'), NOTE_MS);
    }

    // The files go from here to the main process, which knows where they are. The preload's own listener would open each as a picture of its own.
    const isFiles = (e) => !!now() && (isOpen() || !cells().length) && e.dataTransfer?.types.includes('Files');
    function dragged(e) {
      const count = [...e.dataTransfer.items].filter(({ kind }) => kind === 'file').length || 1, room = MOST - cells().length, one = !room && count === 1;
      return { room: Math.min(room, count), over: one ? Number(e.target.closest?.('[data-at]')?.dataset.at ?? -1) : -1, refused: !room && !one, more: count > room && !one };
    }
    function light({ room = 0, over = -1, refused = false, more = false }) {
      document.body.classList.toggle('refusing', refused);
      if (more) note();
      if ((tab().coming?.count ?? 0) !== room) { expect(tab(), room ? { count: room } : null); paint(); }
      if (over !== marks.over) mark({ over });
    }
    const leave = () => { if (now() && !busy) light({}); };
    // Places move under a pointer that is still, which then enters them.
    for (const type of ['dragenter', 'dragover']) window.addEventListener(type, (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      if (busy) return;
      const found = dragged(e);
      light(found);
      e.dataTransfer.dropEffect = found.room || found.over >= 0 ? 'copy' : 'none';
    });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) leave(); });
    window.addEventListener('drop', async (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (busy) return;
      const { room, over } = dragged(e);
      mark({ over: -1 });
      if (room || over >= 0) await put(await api.dropOnCollage([...e.dataTransfer.files], cells().length - (over >= 0 ? 1 : 0)), over);
      else leave();
    }, true);

    return { paint, settle, makeOf, turned };
  }

  window.editorCollage = { create };
})();
