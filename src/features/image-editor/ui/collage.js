// SPDX-License-Identifier: AGPL-3.0-or-later
// The Collage tab of the Edit panel. On a picture it gathers the pictures for a new collage, on a collage it changes the one on show. Files dropped on the window while it is
// open come here. A classic script that adds window.editorCollage.
(() => {
  const { el, icon } = window.pomeloUi;
  const { radio, group } = window.pomeloMarkupBar;
  const { PAGES, RANGES, LAYOUTS, LEAST, MOST, cell, laidOut, withCells, start, swapped } = window.editorCollageModel;
  const api = window.editorApi;

  const inOrder = (list, from, to) => list.toSpliced(from, 1).toSpliced(to, 0, list[from]);
  function shuffled(cells) {
    const rest = [...cells], mixed = [];
    while (rest.length) mixed.push(...rest.splice(Math.floor(Math.random() * rest.length), 1));
    return mixed.some((one, i) => one !== cells[i]) ? mixed : swapped(cells, 0, 1);
  }

  // tabs: the open tabs. tab(): the one on show. isOpen(): whether this tab of the panel is on show. live(collage): shows a collage for the tab without a history step.
  // commit(collage, key): makes it a step. read(info): as in collage-sources.js. open(info, collage, sources): a tab for a new collage. show(): opens this tab of the panel.
  function create({ tabs, tab, isOpen, live, commit, read, open, show }) {
    const root = document.getElementById('view-collage'), sources = window.editorCollageSources.create({ read });
    const now = () => tab()?.edit.collage;
    // The pictures for a new collage that are in no tab, by id; the order of them all, null while it is that of the tabs; and the tabs that were taken out.
    const files = new Map(), out = new Set();
    let order = null, busy = false, held = null;

    function gathered() {
      const open = tabs.filter((t) => !t.edit.collage && !out.has(t.token)).sort((a, b) => (b === tab()) - (a === tab())).map((t) => t.token), all = [...open, ...files.keys()];
      return [...(order ?? []).filter((id) => all.includes(id)), ...all.filter((id) => !order?.includes(id))].slice(0, MOST);
    }
    const ids = () => (now() ? now().cells.map(({ id }) => id) : gathered());

    function arrange(next, key) {
      if (now()) commit(withCells(now(), next.map((id) => now().cells.find((one) => one.id === id))), key);
      else { order = next; paint(); }
    }
    const tray = window.editorCollageTray.create({
      scroller: root,
      grab() { settle(); held = ids(); },
      moved(from, to) {
        held = inOrder(held, from, to);
        if (now()) live({ ...now(), cells: held.map((id) => now().cells.find((one) => one.id === id)) });
      },
      drop({ ms, slowest }) {
        arrange(held, null);
        api.took('collage changed', ms, held.length, slowest);
      },
      move: (from, to) => { settle(); arrange(inOrder(ids(), from, to), 'collage-order'); },
      take(i) {
        settle();
        const next = ids(), [id] = next.splice(i, 1);
        if (!now()) {
          files.get(id)?.small.close();
          if (!files.delete(id)) out.add(id);
        }
        arrange(next, null);
      },
      add: async () => { if (!busy) await gather(await api.chooseForCollage(ids().length)); },
      draw: async (id) => (tab()?.sources ?? files).get(id)?.small ?? sources.faceOf(tabs.find((t) => t.token === id)),
    });

    async function working(run) {
      busy = true;
      paint();
      try { return await run(); } finally {
        busy = false;
        paint();
      }
    }
    // Reads the pictures behind these tokens one after the other, and resolves [id, source] for each that could be read. count: how many the collage will have.
    async function sourcesOf(tokens, count) {
      const made = [];
      for (const token of tokens) {
        const source = await sources.fromFile(token, count).catch(() => null);
        if (source) made.push([token, source]);
      }
      return made;
    }
    function gather(tokens, at = Infinity) {
      const t = tab(), there = () => tabs.includes(t) && (t.sources ? t === tab() : !now());
      if (!tokens.length || !t) return null;
      return working(async () => {
        const made = await sourcesOf(tokens, ids().length + tokens.length);
        if (!made.length || !there()) { for (const [, { small }] of made) small.close(); return; }
        settle();
        const next = ids().toSpliced(at, 0, ...made.map(([id]) => id));
        for (const [id, source] of made) (t.sources ?? files).set(id, source);
        if (now()) commit(withCells(now(), next.map((id) => now().cells.find((one) => one.id === id) ?? cell(id))), null);
        else order = next;
      });
    }

    async function make(entries, began) {
      if (entries.length < LEAST) return false;
      const info = await api.createCollage();
      if (!info) return false;
      open(info, start(entries.map(([id, { width, height }]) => ({ id, width, height }))), new Map(entries));
      api.took('collage made', performance.now() - began, entries.length);
      return true;
    }
    async function makeHere() {
      const began = performance.now();
      settle();
      await working(async () => {
        // Lets the button say what it is doing before the first picture is drawn.
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        const entries = [], list = gathered();
        for (const id of list) {
          const source = files.get(id) ?? await sources.fromTab(tabs.find((t) => t.token === id), list.length).catch(() => null);
          if (source) entries.push([id, source]);
        }
        if (!await make(entries, began)) return;
        files.clear();
        out.clear();
        order = null;
      });
    }
    // A collage of the pictures behind these tokens, as the wheel asks for. A window that was opened for it alone goes when there is nothing to make it of.
    async function makeOf(tokens) {
      const began = performance.now();
      show();
      const made = await working(async () => make(await sourcesOf(tokens, tokens.length), began));
      if (!made && !tabs.length) api.closeWindow();
    }

    const heading = (text) => el('h3', 'grouphead', text);
    const shuffle = el('button', 'btn soft');
    shuffle.type = 'button';
    shuffle.innerHTML = icon('shuffle');
    shuffle.append('Shuffle');
    shuffle.onclick = () => { settle(); commit({ ...now(), cells: shuffled(now().cells) }, null); };
    const top = heading('Pictures');
    top.append(shuffle);
    const makeButton = el('button', 'btn primary wide', 'Make collage'), wait = el('div', 'waiting');
    makeButton.type = 'button';
    makeButton.onclick = makeHere;
    wait.setAttribute('role', 'status');

    const layouts = group('Layout', 'layouts'), settings = el('div');
    let laid = '';
    function paintLayouts({ cells, layout }) {
      if (laid !== String(cells.length)) {
        laid = String(cells.length);
        layouts.replaceChildren(...LAYOUTS[cells.length].map((boxes, i) => {
          const tile = radio('lay', `Layout ${i + 1}`, false, () => { settle(); commit(laidOut(now(), i), 'collage-layout'); }), page = el('span');
          for (const [left, top, right, bottom] of boxes) {
            const box = el('i');
            Object.assign(box.style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%` });
            page.append(box);
          }
          tile.append(page);
          return tile;
        }));
      }
      [...layouts.children].forEach((tile, i) => tile.setAttribute('aria-checked', String(i === layout)));
    }
    const pages = window.editorChoices.pages(Object.keys(PAGES), (page) => { settle(); commit({ ...now(), page }, 'collage-page'); });
    const sliders = [['Gap', 'gap'], ['Corners', 'corners']].map(([label, key]) => window.editorSliders.create({
      label, min: RANGES[key][0], max: RANGES[key][1], step: 1, show: String,
      get: () => now()?.[key] ?? 0, set: (value) => live({ ...now(), [key]: value }), done: () => { if (now()) commit(now(), `collage-${key}`); },
    }));
    const colours = window.editorChoices.colours({
      pick: (colour) => { settle(); commit({ ...now(), colour }, 'collage-colour'); },
      live: (colour) => live({ ...now(), colour }),
      done: () => commit(now(), 'collage-colour'),
    });
    settings.append(heading('Layout'), layouts, heading('Page'), pages.el, heading('Spacing'), ...sliders.map((made) => made.el), heading('Colour'), colours.el);
    root.append(top, tray.el, makeButton, wait, settings);

    window.editorView.onDraw(({ zoom }) => window.editorCollagePaint.look(tab(), zoom * devicePixelRatio));
    const place = window.editorCollagePlace.create({ tab, isOpen, live, commit, settle: () => settle() });

    function paint() {
      place.paint();
      if (!isOpen()) return;
      const collage = now(), list = ids();
      shuffle.hidden = settings.hidden = !collage;
      makeButton.hidden = !!collage || !tab();
      makeButton.disabled = busy || list.length < LEAST;
      wait.hidden = !busy || !!collage;
      wait.replaceChildren(el('i', 'spin'), 'Reading the pictures…');
      tray.paint(list, { least: collage ? LEAST : 1, most: MOST, busy });
      if (!collage) return;
      paintLayouts(collage);
      pages.paint(collage.page);
      colours.paint(collage.colour);
      for (const slider of sliders) slider.paint();
    }
    function settle() {
      tray.settle();
      place.settle();
      for (const slider of sliders) slider.flush();
    }

    // The files go from here to the main process, which knows where they are. The preload's own listener would open each as a picture of its own.
    const isFiles = (e) => isOpen() && !!tab() && e.dataTransfer?.types.includes('Files');
    const cells = () => [...document.querySelectorAll('.cells .cell')];
    function hint(on, target) {
      document.body.classList.toggle('dropping', on);
      for (const cell of cells()) cell.classList.toggle('over', on && cell === target);
    }
    const leave = () => hint(false);
    window.addEventListener('dragover', (e) => { if (isFiles(e)) hint(true, e.target); });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) leave(); });
    window.addEventListener('drop', async (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      leave();
      if (busy) return;
      const at = cells().indexOf(e.target);
      await gather(await api.dropOnCollage([...e.dataTransfer.files], ids().length), at < 0 ? Infinity : at);
    }, true);

    return { paint, settle, makeOf };
  }

  window.editorCollage = { create };
})();
