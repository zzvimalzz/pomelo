// SPDX-License-Identifier: AGPL-3.0-or-later
// The file explorer: a ZIP that was found in a picture, or a file that was hidden in it, opened over the window. Its files are on the left, the
// chosen one is on the right, and a ZIP in the ZIP is a level further in. A classic script that adds window.forensicsExplorer.
(() => {
  const { el, icon } = window.pomeloUi, { button } = window.forensicsLines, { shownName, zipSays, zipText } = window.forensicsFindings, { groupByName } = window.forensicsDescribe;
  const { WHOLE, create: contentsOf } = window.forensicsContents;
  // HELD: the most that ZIPs in one another may take together. AWAKE: how many of them keep their worker. PASSED: how many are gone through at once.
  const HELD = 256 * 1048576, AWAKE = 3, PASSED = 50;
  const CRUMBS = 4, MINIATURE = 48;

  // host: the element it covers. bytesOf(t, what): the bytes of something that was found. changed(t): what
  // is known of a picture is different. small(): the picture on show as an ImageBitmap, when it can be shown.
  function create({ host, api, bytesOf, changed, small }) {
    const previews = window.forensicsPreviews.create({ took: api.took });
    const strip = window.forensicsStrip.create({ choose: (file) => { choose(file); list.focus(); } });
    const list = window.forensicsExplorerList.create({ choose, enter: () => file.enter(), faceOf });
    const file = window.forensicsExplorerFile.create({ api, previews, tokenOf: () => now.t.token, inside, locked, pressed: press });
    let now = null;

    // One ZIP, or one file that is by itself. source: see opened-zip.js. opened: a passphrase was right. stuck: the files that it does not open.
    function levelOf(source, { count, files }, { name, sign, method, place, size = 0 }) {
      const made = files.map((one, n) => { const path = one.path.replaceAll('\\', '/'), at = path.lastIndexOf('/'); return { ...one, n, path, folder: path.slice(0, Math.max(0, at)), name: path.slice(at + 1) || path }; });
      const chosen = made.find((one) => !one.folder) ?? made[0];
      return { source, count, files: made, name, sign, method, place, size, chosen, opened: false, stuck: new Set(), folded: new Set(), faces: new Map() };
    }

    async function listOf(source) {
      const started = performance.now(), found = await source.list();
      if (found && !found.why) api.took('unzip', performance.now() - started, found.count);
      return found;
    }

    // The ZIP `one` as a level of its own, or { say } when it does not open.
    async function childOf(level, one) {
      if (one.size > WHOLE || now.levels.reduce((sum, { size }) => sum + size, one.size) > HELD) return { say: 'Too large to open here' };
      const { source, method } = level, load = async () => { const taken = await source.take(one.n); return taken?.bytes && contentsOf(one, source, taken).whole(); };
      const child = window.forensicsZip.open(load), found = await listOf(child), says = zipSays(found ?? { why: 'damaged' });
      if (says) { child.end(); return { say: says }; }
      return levelOf(child, found, { name: one.name, sign: 'box', method: 'ZIP', place: method === 'ZIP' ? `In “${one.name}”` : 'In the hidden file', size: one.size });
    }
    function push(level) {
      now.levels.push(level);
      now.levels.at(-1 - AWAKE)?.source.rest?.();
    }
    // Goes on through ZIPs that hold nothing but another ZIP. Resolves whether the last of them is still the one to show.
    async function onward() {
      for (let i = 0; i < PASSED; i++) {
        const level = top(), [only] = level.files;
        if (level.files.length > 1 || only.why || only.lock || groupByName(only.path) !== 'zip') return true;
        const next = await childOf(level, only);
        if (!now || top() !== level) { next.source?.end(); return false; }
        if (next.say) return true;
        push(next);
      }
      return true;
    }
    async function inside(level, one, signal) {
      const child = await childOf(level, one);
      if (child.say) return child;
      if (signal.aborted) { child.source.end(); return { say: '' }; }
      let entered = false;
      return { count: child.count, end: () => { if (!entered) child.source.end(); }, enter: async () => { if (entered) return; entered = true; push(child); if (await onward()) show(); } };
    }

    async function faceOf(level, one) {
      const taken = await level.source.take(one.n), { bytes } = taken ?? {};
      return bytes ? previews.face({ contents: contentsOf(one, level.source, taken), ...window.forensicsDescribe.describe(bytes, (await api.identify(bytes)).kind) }) : null;
    }

    const top = () => now.levels.at(-1);
    function choose(one) {
      const level = top();
      if (level.chosen === one && file.el.childElementCount > 1) return;
      level.chosen = one;
      list.renew();
      strip.mark(one);
      file.show(level, one);
    }
    async function locked() {
      const level = top();
      level.just = level.opened && !level.stuck.has(level.chosen.n);
      list.renew();
      level.just = false;
      await file.show(level, level.chosen);
      if (now && top() === level) { if (file.asks()) file.focus(); else rest(); }
    }
    const alone = () => top().files.length === 1;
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
      const last = now.levels.length - 1;
      now.levels.forEach(({ name, sign }, i) => {
        const cut = last >= CRUMBS && i === last - 2;
        if (last >= CRUMBS && i > 0 && i < last - 2) return;
        const step = button('', '', '', () => { if (i < last) { leave(i + 1); show(); } }), words = el('span', '', cut ? '…' : shownName(name));
        step.innerHTML = icon(sign);
        step.append(words);
        step.title = shownName(name);
        if (i === last) { words.id = 'dialog-title'; step.setAttribute('aria-current', 'page'); }
        path.insertAdjacentHTML('beforeend', icon('right'));
        path.append(step);
      });
      return path;
    }
    function leave(keep) {
      for (const { source } of now.levels.splice(keep)) source.end();
    }

    async function show(first) {
      const { box } = now, level = top(), shutter = button('sm', 'close', 'Close', close), head = el('header');
      head.append(crumbs(), shutter);
      box.classList.toggle('alone', alone());
      box.replaceChildren(head, strip.el, list.el, file.el);
      strip.show(level.files);
      strip.mark(level.chosen);
      list.show(level, first);
      rest();
      await file.show(level, level.chosen);
      if (now?.box === box && top() === level && (alone() || file.asks())) file.focus();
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
      now = { t, levels: [level], box, lower, from };
      box.parentElement.addEventListener('mousedown', (e) => { if (e.target !== box && !box.contains(e.target)) close(); });
      document.addEventListener('keydown', press);
      show(true);
    }
    function close() {
      if (!now) return;
      const { lower, from } = now;
      document.removeEventListener('keydown', press);
      file.end();
      list.show(null);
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

    function openFile(t, { name, bytes, method, place }, from) {
      const one = { path: name || shownName(name), lock: '', size: bytes.length, packed: bytes.length, place: 0, mixed: 1 };
      open(t, levelOf({ take: async (_n, signal) => (signal?.aborted ? null : { bytes: bytes.slice() }), end: () => {} }, { count: 1, files: [one] }, { name: method, sign: 'fingerprint', method, place }), from);
    }

    return { openZip, openFile, close };
  }

  window.forensicsExplorer = { create };
})();
