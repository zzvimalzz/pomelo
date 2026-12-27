// SPDX-License-Identifier: AGPL-3.0-or-later
// The left side of the file explorer: the files of one ZIP in their folders, as a list or as tiles, with a search. A classic script that adds
// window.forensicsExplorerList.
(() => {
  const { el, icon, fileSize } = window.pomeloUi, { button, seek } = window.forensicsLines, { shownName } = window.forensicsFindings, { groupByName, signOf } = window.forensicsDescribe;
  const ROW_H = 34, TILE_H = 129, FOLDER_END = 6;
  const MANY = 12;
  const FACE_MOST = 2e6, FACES = 100, FACELESS = ['zip', 'pdf', 'program', 'web'];
  const files = (n) => `${n.toLocaleString('en')} file${n === 1 ? '' : 's'}`;

  // A file still needs its passphrase. level: see explorer.js.
  const shut = (level, file) => !!file.lock && file.why !== 'kind' && (!level.opened || level.stuck.has(file.n));

  // choose(file): it was chosen. enter(): Enter or a double click on the chosen file. faceOf(level, file): resolves the element that its tile shows.
  function create({ choose, enter, faceOf }) {
    const box = el('aside', 'shelf'), head = el('div', 'head'), foot = el('footer'), told = el('span', 'told'), rows = el('div', 'rows slimbar'), none = el('div', 'nope', 'No match'), looks = el('div', 'seg3 looks');
    const search = seek('Search files', () => { rows.scrollTop = 0; lay(); });
    const roll = window.forensicsRoll.create(rows, { draw, drew: () => fill() });
    let level = null, tiles = false, items = [], at = 0, filling = false;

    function lay() {
      const wanted = search.wanted(), folders = new Map([['', []]]);
      let top = 0, many = 0;
      for (const file of level.files) {
        if (wanted && !file.path.toLowerCase().includes(wanted)) continue;
        if (!folders.has(file.folder)) folders.set(file.folder, []);
        folders.get(file.folder).push(file);
        many++;
      }
      items = [];
      for (const [folder, some] of folders) {
        const folded = level.folded.has(folder) && !wanted;
        if (folder) { items.push({ folder, folded, many: some.length, top, side: 0 }); top += ROW_H; }
        if (folded) continue;
        some.forEach((file, i) => items.push({ file, i, of: some.length, top: top + (tiles ? Math.floor(i / 2) * TILE_H : i * ROW_H), side: tiles ? i % 2 : 0 }));
        if (some.length) top += tiles ? Math.ceil(some.length / 2) * TILE_H + FOLDER_END : some.length * ROW_H;
      }
      const chosen = items.findIndex(({ file }) => file === level.chosen);
      at = chosen < 0 ? 0 : chosen;
      none.hidden = many > 0;
      told.textContent = wanted ? `${many.toLocaleString('en')} of ${level.files.length.toLocaleString('en')}` : level.count > level.files.length ? `${level.files.length.toLocaleString('en')} of ${files(level.count)}` : `${files(level.count)}, ${fileSize(level.files.reduce((sum, { size }) => sum + size, 0))}`;
      roll.show(items.length, (i) => items[i].top, top);
      point();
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
    function fileRow(file) {
      const made = el('div', `item${file.folder ? ' in' : ''}`), end = el('small');
      made.innerHTML = icon(signOf(groupByName(file.path)));
      if (shut(level, file) || (level.just && file.lock)) end.innerHTML = icon('lock');
      end.append(fileSize(file.size));
      made.append(nameParts(shownName(file.name)), end);
      return made;
    }
    function fileTile(file, side) {
      const made = el('div', `tile${side ? ' right' : ''}`), face = el('span', 'face'), name = el('b'), known = level.faces.get(file.n);
      if (known) face.append(known); else face.innerHTML = icon(shut(level, file) ? 'lock' : signOf(groupByName(file.path)));
      name.append(marked(shownName(file.name)));
      made.append(face, name, el('small', '', fileSize(file.size)));
      return made;
    }
    function draw(i) {
      const { file, side, i: place, of, folder } = items[i], made = !file ? folderRow(items[i]) : tiles ? fileTile(file, side) : fileRow(file);
      made.id = `file-${i}`;
      made.dataset.at = i;
      made.setAttribute('role', 'treeitem');
      made.setAttribute('aria-level', file?.folder ? '2' : '1');
      if (folder) return made;
      made.title = shownName(file.path);
      made.classList.toggle('on', file === level.chosen);
      made.setAttribute('aria-selected', String(file === level.chosen));
      made.setAttribute('aria-setsize', of);
      made.setAttribute('aria-posinset', place + 1);
      if (shut(level, file)) made.setAttribute('aria-description', 'Locked');
      return made;
    }

    async function fill() {
      if (filling || !tiles || !level) return;
      filling = true;
      for (;;) {
        const of = level, next = tiles && of && [...roll.rows.keys()].sort((a, b) => a - b).map((i) => items[i]?.file).find((file) => file && !of.faces.has(file.n) && !shut(of, file) && !file.why && file.size <= FACE_MOST && !FACELESS.includes(groupByName(file.path)));
        if (!next) break;
        const face = await faceOf(of, next).catch(() => null) ?? el('i');
        if (!face.className && face.tagName === 'I') face.innerHTML = icon(signOf(groupByName(next.path)));
        of.faces.set(next.n, face);
        if (of.faces.size > FACES) of.faces.delete(of.faces.keys().next().value);
        const row = of === level && roll.rows.get(items.findIndex(({ file }) => file === next));
        if (row && tiles) row.firstChild.replaceChildren(face);
      }
      filling = false;
    }

    function fold(i, on) {
      const { folder } = items[i];
      if (on) level.folded.add(folder); else level.folded.delete(folder);
      lay();
      at = items.findIndex((one) => one.folder === folder);
      point();
    }
    function moveTo(i) {
      if (!items[i]) return;
      at = i;
      roll.reveal(i, highOf(items[i]));
      if (items[i].file) choose(items[i].file);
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
      else if (here?.folder) fold(at, key === 'ArrowLeft');
      else if (key === 'ArrowLeft' && here?.file.folder) moveTo(items.findIndex(({ folder }) => folder === here.file.folder));
      return true;
    }

    const itemAt = (e) => { const row = e.target.closest('[data-at]'); return row ? Number(row.dataset.at) : -1; };
    rows.onclick = (e) => { const i = itemAt(e); if (i < 0) return; if (items[i].file) moveTo(i); else fold(i, !items[i].folded); };
    rows.ondblclick = (e) => { const i = itemAt(e); if (items[i]?.file) enter(); };
    rows.onkeydown = (e) => { if (!e.ctrlKey && press(e)) e.preventDefault(); };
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
      show(of, first) {
        level = of;
        if (!level) { roll.show(0, () => 0, 0); return; }
        const many = level.files.length > MANY;
        if (first) look(false);
        search.reset();
        head.replaceChildren(many ? search.box : told, looks);
        foot.replaceChildren(...(many ? [told] : []));
        foot.hidden = !many;
        rows.scrollTop = 0;
        lay();
        if (items[at]) roll.reveal(at, highOf(items[at]));
      },
      renew() {
        const { file } = items[at] ?? {};
        if (level.chosen !== file && level.folded.has(level.chosen.folder)) level.folded.delete(level.chosen.folder);
        rows.classList.toggle('freed', !!level.just);
        lay();
        if (items[at]?.file === level.chosen) roll.reveal(at, highOf(items[at]));
      },
    };
  }

  window.forensicsExplorerList = { create, shut, files };
})();
