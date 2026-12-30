// SPDX-License-Identifier: AGPL-3.0-or-later
// The file explorer: a ZIP that was found in a picture, or a file that was hidden in it, opened over the window. Its files are on the left,
// the chosen one is on the right, and a ZIP in the ZIP is a level further in. A classic script that adds window.forensicsExplorer.
(() => {
  const { el, icon } = window.pomeloUi, { button, copier } = window.forensicsLines, { shownName, zipSays, zipText } = window.forensicsFindings, { groupByName } = window.forensicsDescribe;
  const { WHOLE, create: contentsOf } = window.forensicsContents;
  // HELD: the most that ZIPs in one another may take together. NEAR: how far from the one on show they keep their worker. PASSED: how many are gone through at once.
  const HELD = 256 * 1048576, NEAR = 1, PASSED = 50;
  const CRUMBS = 4, MINIATURE = 48;

  // host: the element it covers. bytesOf(t, what): the bytes of something that was found. changed(t): what
  // is known of a picture is different. small(): the picture on show as an ImageBitmap, when it can be shown.
  function create({ host, api, bytesOf, changed, small }) {
    const previews = window.forensicsPreviews.create({ took: api.took });
    const strip = window.forensicsStrip.create({ choose: (file) => { choose(file, here()); list.focus(); } });
    const list = window.forensicsExplorerList.create({ choose, enter: () => file.enter(), faceOf });
    const file = window.forensicsExplorerFile.create({ api, previews, tokenOf: () => now.t.token, inside, locked, pressed: press });
    let now = null;

    // One ZIP, or one file that is by itself. source: see opened-zip.js. opened: a passphrase was right. stuck: the files that it does not open. at: how many ZIPs it
    // lies in. of: the file of the one before that it is.
    function levelOf(source, { count, files }, { name, sign, method, place, size = 0 }) {
      const made = files.map((one, n) => { const path = one.path.replaceAll('\\', '/'), at = path.lastIndexOf('/'); return { ...one, n, path, folder: path.slice(0, Math.max(0, at)), name: path.slice(at + 1) || path }; });
      const chosen = made.find((one) => !one.folder) ?? made[0];
      return { source, count, files: made, name, sign, method, place, size, chosen, opened: false, stuck: new Set(), folded: new Set(), at: 0, of: null };
    }

    async function listOf(source) {
      const started = performance.now(), found = await source.list();
      if (found && !found.why) api.took('unzip', performance.now() - started, found.count);
      return found;
    }

    // The ZIP `one` as a level of its own, or { say } when it does not open.
    async function childOf(level, one) {
      if (one.size > WHOLE || now.levels.slice(0, level.at + 1).reduce((sum, { size }) => sum + size, one.size) > HELD) return { say: 'Too large to open here' };
      const { source, method } = level, load = async () => { const taken = await source.take(one.n); return taken?.bytes && contentsOf(one, source, taken).whole(); };
      const child = window.forensicsZip.open(load), found = await listOf(child), says = zipSays(found ?? { why: 'damaged' });
      if (says) { child.end(); return { say: says }; }
      return levelOf(child, found, { name: one.name, sign: 'box', method: 'ZIP', place: method === 'ZIP' ? `In “${one.name}”` : 'In the hidden file', size: one.size });
    }
    const here = () => now.levels[now.at], isFar = (level) => Math.abs(level.at - now.at) > NEAR;
    function go(at) {
      now.at = at;
      for (const level of now.levels) if (isFar(level)) level.source.rest?.();
    }
    function push(level, one) {
      leave(now.at + 1);
      now.levels.push(Object.assign(level, { at: now.at + 1, of: one }));
      go(level.at);
    }
    const openedOf = (level, one) => { const next = now.levels[level.at + 1]; return next?.of === one ? next : null; };
    // The levels that are one tree with the one on show: all of them but the last hold nothing but the next.
    function tree() {
      const { levels, at } = now;
      let from = at, to = at;
      while (levels[from - 1]?.files.length === 1) from--;
      while (levels[to].files.length === 1 && levels[to + 1]) to++;
      return levels.slice(from, to + 1);
    }
    // Goes on through ZIPs that hold nothing but another ZIP. Resolves whether the last of them is still the one to show.
    async function onward() {
      for (let i = 0; i < PASSED; i++) {
        const level = here(), [only] = level.files;
        if (level.files.length > 1 || only.why || only.lock || groupByName(only.path) !== 'zip') return true;
        if (openedOf(level, only)) { go(level.at + 1); continue; }
        const next = await childOf(level, only);
        if (!now || here() !== level) { next.source?.end(); return false; }
        if (next.say) return true;
        push(next, only);
      }
      return true;
    }
    async function inside(level, one, signal) {
      const known = openedOf(level, one), enter = async (into) => { into(); if (await onward()) show(); };
      if (known) return { count: known.count, enter: () => enter(() => go(known.at)) };
      const child = await childOf(level, one);
      if (child.say) return child;
      if (signal.aborted) { child.source.end(); return { say: '' }; }
      let entered = false;
      return { count: child.count, end: () => { if (!entered) child.source.end(); }, enter: async () => { if (entered) return; entered = true; await enter(() => push(child, one)); } };
    }

    async function faceOf(level, one) {
      const taken = await level.source.take(one.n), { bytes } = taken ?? {};
      const face = bytes ? await previews.face({ contents: contentsOf(one, level.source, taken), ...window.forensicsDescribe.describe(bytes, (await api.identify(bytes)).kind) }) : null;
      if (now && isFar(level)) level.source.rest?.();
      return face;
    }

    function choose(one, level) {
      const other = level !== here();
      if (!other && level.chosen === one && file.el.childElementCount > 1) return;
      level.chosen = one;
      if (other) { go(level.at); place(); }
      list.renew(level);
      strip.mark(one);
      file.show(level, one);
    }
    async function locked() {
      const level = here();
      level.just = level.opened && !level.stuck.has(level.chosen.n);
      list.renew(level);
      level.just = false;
      await file.show(level, level.chosen);
      if (now && here() === level) { if (file.asks()) file.focus(); else rest(); }
    }
    const alone = () => now.levels.length === 1 && here().files.length === 1;
    const rest = () => (alone() ? file : list).focus();

    function miniature(shown) {
      const canvas = Object.assign(el('canvas'), { width: MINIATURE, height: MINIATURE }), side = Math.min(shown.width, shown.height);
      canvas.getContext('2d').drawImage(shown, (shown.width - side) / 2, (shown.height - side) / 2, side, side, 0, 0, MINIATURE, MINIATURE);
      return canvas;
    }
    function crumbs() {
      const path = el('nav', 'crumbs'), home = button('', '', '', close), shown = small();
      if (shown) home.append(miniature(shown));
      home.append(el('span', '', now.t.name));
      home.title = now.t.name;
      path.setAttribute('aria-label', 'Path');
      path.append(home);
      const last = now.at;
      now.levels.slice(0, last + 1).forEach(({ name, sign }, i) => {
        const cut = last >= CRUMBS && i === last - 2;
        if (last >= CRUMBS && i > 0 && i < last - 2) return;
        const step = button('', '', '', () => { if (i < last) { go(i); show(); } }), words = el('span', '', cut ? '…' : shownName(name));
        step.innerHTML = icon(sign);
        step.append(words);
        step.title = shownName(name);
        if (i === last) { words.id = 'dialog-title'; step.setAttribute('aria-current', 'page'); }
        path.insertAdjacentHTML('beforeend', icon('right'));
        path.append(step);
      });
      return path;
    }
    const pathOf = ({ chosen, at }) => [now.t.name, ...now.levels.slice(0, at + 1).map(({ name }) => shownName(name)), shownName(chosen.path)].join(' > ');
    function leave(keep) {
      for (const { source } of now.levels.splice(keep)) source.end();
    }

    function place() {
      now.head.replaceChildren(crumbs(), copier(() => pathOf(here()), 'Copy path', 'sm'), button('sm', 'close', 'Close', close));
      strip.show(here().files);
    }

    async function show(first) {
      const { box } = now, level = here();
      box.classList.toggle('alone', alone());
      box.replaceChildren(now.head, strip.el, list.el, file.el);
      place();
      strip.mark(level.chosen);
      list.show(tree(), level, first);
      rest();
      await file.show(level, level.chosen);
      if (now?.box === box && here() === level && (alone() || file.asks())) file.focus();
    }

    function press(e) {
      const { target, key } = e;
      if (key === 'Escape') { e.preventDefault(); close(); } else if (key === ' ' && !target.closest('button, input') && file.toggle()) e.preventDefault();
    }

    // from(): the button it grows out of, and that has the keyboard again afterwards.
    function open(t, level, from) {
      close();
      const { box, close: lower } = window.pomeloCard.frame(host, 'case'), rect = from()?.getBoundingClientRect();
      if (rect) box.style.transformOrigin = `${rect.x + rect.width / 2 - box.offsetLeft}px ${rect.y + rect.height / 2 - box.offsetTop}px`;
      now = { t, levels: [level], at: 0, head: el('header'), box, lower, from };
      box.parentElement.addEventListener('mousedown', (e) => { if (e.target !== box && !box.contains(e.target)) close(); });
      document.addEventListener('keydown', press);
      show(true);
    }
    function close() {
      if (!now) return;
      const { lower, from } = now;
      document.removeEventListener('keydown', press);
      file.end();
      list.show([], null);
      leave(0);
      lower();
      now = null;
      from()?.focus();
    }

    async function openZip(t, { id, what, place }, here, from) {
      const source = window.forensicsZip.open(() => bytesOf(t, what).catch(() => null)), found = await listOf(source), says = zipSays(found);
      (t.zips ??= {})[id] = says ? { says: [says], shut: found.why !== 'slow' } : { text: zipText(found) };
      changed(t);
      if (says || !here()) { source.end(); return; }
      open(t, levelOf(source, found, { name: `ZIP ${place[0].toLowerCase()}${place.slice(1)}`, sign: 'box', method: 'ZIP', place }), from);
    }

    function openFile(t, { name, bytes, method, place, facts = {} }, from) {
      const one = { path: name || shownName(name), lock: '', size: bytes.length, packed: bytes.length, place: 0, mixed: 1, facts };
      open(t, levelOf({ take: async (_n, signal) => (signal?.aborted ? null : { bytes: bytes.slice() }), end: () => {} }, { count: 1, files: [one] }, { name: method, sign: 'fingerprint', method, place }), from);
    }

    return { openZip, openFile, close, isOpen: () => !!now };
  }

  window.forensicsExplorer = { create };
})();
