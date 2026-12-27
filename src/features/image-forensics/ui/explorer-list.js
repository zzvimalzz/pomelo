// SPDX-License-Identifier: AGPL-3.0-or-later
// The left side of the file explorer: the files of a ZIP in their folders, as a list or as tiles, with a search. ZIPs that hold nothing but the next one
// are a tree. A classic script that adds window.forensicsExplorerList.
(() => {
  const { el, icon, fileSize } = window.pomeloUi, { button, seek } = window.forensicsLines, { shownName } = window.forensicsFindings, { groupByName, signOf } = window.forensicsDescribe;
  const ROW_H = 34, TILE_H = 129, FOLDER_END = 6;
  const MANY = 12;
  // STEP: how far in a level of the tree stands, or less when that leaves no more than NAME_W for the deepest row on show.
  const STEP = 16, NAME_W = 140;
  const FACE_MOST = 2e6, FACES = 100, FACELESS = ['zip', 'pdf', 'program', 'web'];
  const files = (n) => `${n.toLocaleString('en')} file${n === 1 ? '' : 's'}`;

  // A file still needs its passphrase. level: see explorer.js.
  const shut = (level, file) => !!file.lock && file.why !== 'kind' && (!level.opened || level.stuck.has(file.n));

  // choose(file, level): it was chosen. enter(): Enter or a double click on the chosen file. faceOf(level, file): resolves the element that its tile shows.
  function create({ choose, enter, faceOf }) {
    const box = el('aside', 'shelf'), head = el('div', 'head'), foot = el('footer'), told = el('span', 'told'), rows = el('div', 'rows slimbar'), none = el('div', 'nope', 'No match'), looks = el('div', 'seg3 looks');
    const search = seek('Search files', () => { rows.scrollTop = 0; lay(); });
    const roll = window.forensicsRoll.create(rows, { draw, drew: () => fill() });
    let levels = [], level = null, tiles = false, items = [], at = 0, filling = false, tree = false, step = STEP;
    const faces = new Map();

    function lay() {
      const wanted = search.wanted();
      let top = 0, many = 0;
      items = [];
      tree = !tiles && !wanted && levels.length > 1;
      let base = 0;
      for (const of of tiles ? [level] : levels) {
        [top, many] = layLevel(of, base, wanted, top, many);
        if (tree) base += of.files[0].folder ? 2 : 1;
        if (of.files.length === 1 && of.folded.has(of.files[0].folder) && !wanted) break;
      }
      step = tree ? Math.min(STEP, Math.max(0, rows.clientWidth - NAME_W) / Math.min(base, rows.clientHeight / ROW_H)) : STEP;
      rows.style.setProperty('--step', `${step}px`);
      const chosen = items.findIndex(({ file, level: of }) => of === level && file === level.chosen), listed = levels.reduce((sum, { files }) => sum + files.length, 0), all = levels.reduce((sum, { count }) => sum + count, 0);
      at = chosen < 0 ? 0 : chosen;
      none.hidden = many > 0;
      told.textContent = wanted ? `${many.toLocaleString('en')} of ${listed.toLocaleString('en')}` : all > listed ? `${listed.toLocaleString('en')} of ${files(all)}` : levels.length > 1 ? files(all) : `${files(all)}, ${fileSize(level.files.reduce((sum, { size }) => sum + size, 0))}`;
      roll.show(items.length, (i) => items[i].top, top);
      slide();
      point();
    }
    // A deep tree moves to the left as it is scrolled down, so that the first row on show stands at the edge.
    function slide() {
      const row = rows.scrollTop / ROW_H, i = Math.floor(row), base = items[i]?.base ?? 0;
      rows.style.setProperty('--slid', `${tree ? (base + ((items[i + 1]?.base ?? base) - base) * (row - i)) * step : 0}px`);
    }
    // Adds the rows of one level from `top` on. Returns where they end, and how many files there are by then.
    function layLevel(of, base, wanted, top, many) {
      const folders = new Map([['', []]]);
      for (const file of of.files) {
        if (wanted && !file.path.toLowerCase().includes(wanted)) continue;
        if (!folders.has(file.folder)) folders.set(file.folder, []);
        folders.get(file.folder).push(file);
        many++;
      }
      const last = [...folders.keys()].at(-1);
      for (const [folder, some] of folders) {
        const folded = of.folded.has(folder) && !wanted;
        if (folder) { items.push({ folder, level: of, base, deep: base, folded, many: some.length, top, side: 0 }); top += ROW_H; }
        if (folded) continue;
        some.forEach((file, i) => items.push({ file, level: of, base, deep: base + (folder ? 1 : 0), more: !!folder && folder !== last, i, of: some.length, top: top + (tiles ? Math.floor(i / 2) * TILE_H : i * ROW_H), side: tiles ? i % 2 : 0 }));
        if (some.length) top += tiles ? Math.ceil(some.length / 2) * TILE_H + FOLDER_END : some.length * ROW_H;
      }
      return [top, many];
    }
    const highOf = ({ file }) => (tiles && file ? TILE_H : ROW_H);
    function point() {
      rows.querySelector('.at')?.classList.remove('at');
      const row = roll.rows.get(at);
      row?.classList.add('at');
      if (row) rows.setAttribute('aria-activedescendant', row.id); else rows.removeAttribute('aria-activedescendant');
    }

    function marked(name) {
      const made = el('span'), wanted = search.wanted(), hit = wanted ? name.toLowerCase().indexOf(wanted) : -1;
      if (hit < 0) made.textContent = name;
      else made.append(name.slice(0, hit), el('mark', '', name.slice(hit, hit + wanted.length)), name.slice(hit + wanted.length));
      return made;
    }
    function nameParts(name) {
      const dot = search.wanted() ? -1 : name.lastIndexOf('.'), made = el('span', 'nm');
      made.append(marked(dot > 0 ? name.slice(0, dot) : name));
      if (dot > 0) made.append(el('em', '', name.slice(dot)));
      return made;
    }

    function folderRow({ folder, folded, many }) {
      const made = el('div', 'item folder');
      made.innerHTML = icon('down');
      const name = shownName(folder), at = name.lastIndexOf('/') + 1, words = el('span', 'nm');
      words.append(el('span', '', name.slice(0, at)), el('em', '', name.slice(at)));
      made.append(words, el('small', '', many.toLocaleString('en')));
      made.title = name;
      made.setAttribute('aria-expanded', String(!folded));
      return made;
    }
    // The lines from row i to the one it lies in, and past it to the next folder of its ZIP.
    function ties(i) {
      const { deep, base, more } = items[i];
      return [...(deep ? [el('i', items[i - 1].deep < deep ? 'tie first' : 'tie')] : []), ...(base && more ? [el('i', 'tie past')] : [])];
    }
    function fileRow(file, of) {
      const made = el('div', 'item'), end = el('small');
      made.innerHTML = icon(signOf(groupByName(file.path)));
      if (shut(of, file) || (of.just && file.lock)) end.innerHTML = icon('lock');
      end.append(fileSize(file.size));
      made.append(nameParts(shownName(file.name)), end);
      return made;
    }
    function fileTile(file, of, side) {
      const made = el('div', `tile${side ? ' right' : ''}`), face = el('span', 'face'), name = el('b'), known = faces.get(file);
      if (known) face.append(known); else face.innerHTML = icon(shut(of, file) ? 'lock' : signOf(groupByName(file.path)));
      name.append(marked(shownName(file.name)));
      made.append(face, name, el('small', '', fileSize(file.size)));
      return made;
    }
    function draw(i) {
      const { file, level: of, deep, side, i: place, of: many } = items[i], made = !file ? folderRow(items[i]) : tiles ? fileTile(file, of, side) : fileRow(file, of), on = file && of === level && file === level.chosen;
      made.id = `file-${i}`;
      made.dataset.at = i;
      made.setAttribute('role', 'treeitem');
      made.setAttribute('aria-level', deep + 1);
      made.style.setProperty('--deep', deep);
      if (tree) made.append(...ties(i));
      if (!file) return made;
      made.title = shownName(file.path);
      made.classList.toggle('on', on);
      made.setAttribute('aria-selected', String(on));
      made.setAttribute('aria-setsize', many);
      made.setAttribute('aria-posinset', place + 1);
      if (shut(of, file)) made.setAttribute('aria-description', 'Locked');
      return made;
    }

    async function fill() {
      if (filling || !tiles || !level) return;
      filling = true;
      for (;;) {
        const { file: next, level: of } = (tiles && [...roll.rows.keys()].sort((a, b) => a - b).map((i) => items[i]).find(({ file, level: zip } = {}) => file && !faces.has(file) && !shut(zip, file) && !file.why && file.size <= FACE_MOST && !FACELESS.includes(groupByName(file.path)))) || {};
        if (!next) break;
        const face = await faceOf(of, next).catch(() => null) ?? el('i');
        if (!face.className && face.tagName === 'I') face.innerHTML = icon(signOf(groupByName(next.path)));
        if (!levels.includes(of)) continue;
        faces.set(next, face);
        if (faces.size > FACES) faces.delete(faces.keys().next().value);
        const row = roll.rows.get(items.findIndex(({ file }) => file === next));
        if (row && tiles) row.firstChild.replaceChildren(face);
      }
      filling = false;
    }

    function fold(i, on) {
      const { folder, level: of } = items[i];
      if (on) of.folded.add(folder); else of.folded.delete(folder);
      lay();
      at = headOf(of, folder);
      point();
    }
    const headOf = (of, folder) => items.findIndex((one) => one.level === of && one.folder === folder);
    // The row that row i lies in: its folder, or the ZIP before it.
    const outOf = ({ level: of, file }) => (file?.folder ? headOf(of, file.folder) : items.findIndex((one) => one.file && one.file === of.of));
    function moveTo(i) {
      if (!items[i]) return;
      at = i;
      roll.reveal(i, highOf(items[i]));
      if (items[i].file) choose(items[i].file, items[i].level);
      point();
    }
    function beside(by) {
      const { top, side } = items[at];
      let i = at + by;
      while (items[i]?.top === top) i += by;
      if (!items[i]) return i;
      const other = [i - 1, i, i + 1].find((one) => items[one]?.top === items[i].top && items[one].side === side);
      return other ?? i;
    }
    function press({ key }) {
      const here = items[at];
      if (key === 'Home' || key === 'End') moveTo(key === 'Home' ? 0 : items.length - 1);
      else if (key === 'ArrowDown' || key === 'ArrowUp') moveTo(beside(key === 'ArrowDown' ? 1 : -1));
      else if (key === 'Enter') { if (here?.file) enter(); else if (here) fold(at, !here.folded); } else if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
      else if (tiles) moveTo(at + (key === 'ArrowLeft' ? -1 : 1));
      else if (here && !here.file) fold(at, key === 'ArrowLeft');
      else if (key === 'ArrowLeft') moveTo(outOf(here));
      else if (items[at + 1]?.deep > here.deep) moveTo(at + 1);
      return true;
    }

    const itemAt = (e) => { const row = e.target.closest('[data-at]'); return row ? Number(row.dataset.at) : -1; };
    rows.onclick = (e) => { const i = itemAt(e); if (i < 0) return; if (items[i].file) moveTo(i); else fold(i, !items[i].folded); };
    rows.ondblclick = (e) => { const i = itemAt(e); if (items[i]?.file) enter(); };
    rows.onkeydown = (e) => { if (!e.ctrlKey && press(e)) e.preventDefault(); };
    rows.addEventListener('scroll', slide);
    rows.tabIndex = 0;
    rows.setAttribute('role', 'tree');
    rows.setAttribute('aria-label', 'Files');

    function look(on) {
      tiles = on;
      [...looks.children].forEach((one, i) => one.setAttribute('aria-checked', String(!!i === tiles)));
    }
    looks.setAttribute('role', 'radiogroup');
    looks.setAttribute('aria-label', 'Files shown as');
    looks.append(...['List', 'Tiles'].map((name, i) => {
      const made = button('', i ? 'pages' : 'list', name, () => { look(!!i); lay(); if (items[at]) roll.reveal(at, highOf(items[at])); });
      made.setAttribute('role', 'radio');
      return made;
    }));
    rows.append(none);
    box.append(head, rows, foot);

    return {
      el: box,
      focus: () => rows.focus({ preventScroll: true }),
      show(all, of, first) {
        [levels, level] = [all, of];
        if (!level) { faces.clear(); roll.show(0, () => 0, 0); return; }
        const many = levels.reduce((sum, { files }) => sum + files.length, 0) > MANY;
        if (first) look(false);
        search.reset();
        head.replaceChildren(many ? search.box : told, looks);
        foot.replaceChildren(...(many ? [told] : []));
        foot.hidden = !many;
        rows.scrollTop = 0;
        lay();
        if (items[at]) roll.reveal(at, highOf(items[at]));
      },
      renew(of) {
        level = of;
        if (level.chosen !== items[at]?.file) level.folded.delete(level.chosen.folder);
        rows.classList.toggle('freed', !!level.just);
        lay();
        if (items[at]?.file === level.chosen) roll.reveal(at, highOf(items[at]));
      },
    };
  }

  window.forensicsExplorerList = { create, shut, files };
})();
