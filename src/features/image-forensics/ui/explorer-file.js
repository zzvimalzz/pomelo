// SPDX-License-Identifier: AGPL-3.0-or-later
// The right side of the file explorer: the chosen file with the views that fit it, its bytes and its details, or why it cannot be shown. A classic
// script that adds window.forensicsExplorerFile.
(() => {
  const { el, icon, fileSize } = window.pomeloUi, { button, copier } = window.forensicsLines, { shownName } = window.forensicsFindings, { describe, groupByName, signOf } = window.forensicsDescribe;
  const { PIECE, WHOLE, create: contentsOf } = window.forensicsContents;
  const { shut, files } = window.forensicsExplorerList;
  const VIEWS = { text: ['Text'], web: ['Page', 'Text'], pdf: ['Pages'], picture: ['Picture'], sound: ['Sound'] };
  const ALL_OF_IT = ['Pages', 'Picture', 'Sound'];
  const SEALED = { web: 'No scripts, no internet', program: 'Never run' };
  const SUMS = [['MD5', 'md5'], ['SHA-1', 'sha1'], ['SHA-256', 'sha256']];
  const WHY = { large: 'Over 1 GB, too large to open', damaged: 'This file is damaged', kind: "Pomelo can't open this kind of file", slow: 'ZIP did not finish in time.' };
  const WRONG = 'Could not extract with this passphrase.';
  const LINE_H = 22, ACROSS = 16;
  // A page of a text ends at the first line end behind this many bytes, or between two letters when there is none near.
  const PAGE = 262144, NEAR = 4096;
  const PATIENCE_MS = 300;

  function borderIn(bytes, from) {
    const end = bytes.indexOf(10, from);
    if (end >= 0 && end < from + NEAR) return end + 1;
    while ((bytes[from] & 0xc0) === 0x80) from++;
    return from;
  }
  async function pageOf(contents, k, count) {
    const from = k * PAGE, bytes = await contents.part(from, k + 1 < count ? from + PAGE + NEAR : contents.size);
    return bytes && new TextDecoder().decode(bytes.subarray(k ? borderIn(bytes, 0) : 0, k + 1 < count ? borderIn(bytes, PAGE) : bytes.length));
  }

  // api: see preload.js. tokenOf(): the picture that all of it came from. inside(level, file): resolves { count, enter } or { say } for
  // a ZIP in the ZIP. locked(): the locks are other ones. pressed(e): a key was pressed inside a web page.
  function create({ api, previews, tokenOf, inside, locked, pressed }) {
    const box = el('section', 'read'), busy = el('div', 'scanline busy'), saves = window.forensicsExplorerSave.create();
    let stop = new AbortController(), on = null, making = false, eager = false;
    busy.hidden = true;
    box.append(busy);

    function middle(sign, title, ...more) {
      const made = el('div', 'sight middle'), badge = el('span');
      badge.innerHTML = icon(sign);
      made.append(badge, el('h3', '', title), ...more);
      return made;
    }

    function unlock(level, file) {
      const field = Object.assign(el('input', 'tfield'), { type: 'password', autocomplete: 'off', placeholder: 'Passphrase' }), said = el('div', 'said bad'), many = level.files.filter((one) => shut(level, one)).length;
      const go = button('btn primary', '', 'Unlock', async () => {
        const { signal } = stop, passphrase = new TextEncoder().encode(field.value);
        go.disabled = field.readOnly = true;
        const { why } = await patient(level.source.unlock(file.n, passphrase)) ?? {};
        if (signal.aborted) return;
        go.disabled = field.readOnly = false;
        field.value = '';
        if (why === 'locked' || why === 'slow') { said.textContent = why === 'slow' ? WHY.slow : WRONG; field.focus(); return; }
        file.why = why ?? file.why;
        level.opened = true;
        level.stuck.delete(file.n);
        locked();
      });
      field.setAttribute('aria-label', 'Passphrase');
      field.oninput = () => { said.textContent = ''; };
      field.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go.click(); } };
      said.setAttribute('role', 'status');
      return { nodes: [middle('lock', `${many.toLocaleString('en')} locked ${many === 1 ? 'file' : 'files'}`, field, go, said)], focus: () => field.focus() };
    }

    function headOf(file, group, words, ...tools) {
      const head = el('div', 'top'), who = el('div', 'who'), sub = el('span', '', [words, fileSize(file.size)].filter(Boolean).join(' · ')), name = el('b', '', shownName(file.name));
      if (SEALED[group]) { sub.insertAdjacentHTML('beforeend', ` · ${icon('shield')}`); sub.append(SEALED[group]); }
      name.title = shownName(file.path);
      who.append(name, sub);
      head.append(who, ...tools);
      return head;
    }

    async function text({ contents }) {
      const sight = el('div', 'sight words slimbar'), count = Math.max(1, Math.ceil((contents.size - NEAR) / PAGE)), { all } = contents;
      let at = -1;
      async function go(k) {
        if (k === at || !(k >= 0 && k < count)) return;
        at = k;
        const words = await patient(pageOf(contents, k, count));
        if (at !== k) return;
        sight.textContent = words ?? WHY.damaged;
        sight.scrollTop = 0;
      }
      await go(0);
      const more = [copier(() => (all ? new TextDecoder().decode(all) : sight.textContent), all ? 'Copy text' : 'Copy this page', 'ib grab')];
      if (count > 1) {
        const bar = el('div', 'turner', 'Page');
        bar.append(window.pomeloUi.numberField({ label: 'Page', min: 1, max: count, value: 1, onInput: (typed) => go(Number(typed) - 1) }).el, `of ${count.toLocaleString('en')}`);
        more.push(bar);
      }
      return { el: sight, more };
    }

    function hex({ contents }) {
      const { size } = contents, sight = el('div', 'sight bytes slimbar'), digits = Math.max(4, (size - 1).toString(16).length), lines = Math.ceil(size / ACROSS);
      const kindOf = (byte) => (byte === 0 ? 'z' : byte > 31 && byte < 127 ? 'p' : ''), shown = () => roll.show(lines, (i) => i * LINE_H, lines * LINE_H);
      let wanted = -1, bringing = false;
      async function bring(k) {
        wanted = k;
        if (bringing) return;
        bringing = true;
        let piece = null;
        while (wanted >= 0) { const next = wanted; wanted = -1; piece = await patient(contents.load(next)); }
        bringing = !piece;
        if (piece) shown();
      }
      const roll = window.forensicsRoll.create(sight, { draw(i) {
        const line = el('div'), at = i * ACROSS, k = Math.floor(at / PIECE), piece = contents.now(k), part = [...piece?.subarray(at - k * PIECE, at - k * PIECE + ACROSS) ?? []];
        if (!piece) bring(k);
        line.append(el('i', '', at.toString(16).padStart(digits, '0')), ...part.map((byte) => el('s', kindOf(byte), byte.toString(16).padStart(2, '0'))), ...Array.from({ length: ACROSS + 1 - part.length }, () => el('i')), ...part.map((byte) => el('s', kindOf(byte), byte > 31 && byte < 127 ? String.fromCharCode(byte) : '·')));
        return line;
      } });
      sight.onpointerover = ({ target }) => {
        for (const one of sight.querySelectorAll('.lit')) one.classList.remove('lit');
        if (target.localName !== 's') return;
        const cells = [...target.parentNode.querySelectorAll('s')], half = cells.length / 2, i = cells.indexOf(target) % half;
        for (const one of [cells[i], cells[i + half]]) one.classList.add('lit');
      };
      return { el: sight, shown };
    }

    // The hashes of a large file are made when they are asked for, and they are null when it is damaged.
    function details(known) {
      const { file, words, contents, level } = known, sight = el('div', 'sight about slimbar');
      function list() {
        const { hashes } = known, made = el('dl');
        const fact = (label, value, sum) => { const end = el('span'); if (sum && value) end.append(copier(value, `Copy ${label}`, 'ib')); made.append(el('dt', '', label), el('dd', sum ? 'sum' : '', value), end); };
        fact('Kind', words);
        fact('Exact size', `${contents.size.toLocaleString('en')} bytes`);
        if (file.folder) fact('Folder', shownName(file.folder));
        fact('Method', level.method);
        fact('Place', shownName(level.place));
        if (level.method === 'ZIP') fact('Encryption', file.lock || 'None');
        for (const [label, value] of Object.entries(file.facts ?? {})) fact(label, value);
        if (!file.facts?.Integrity) fact('Integrity', hashes ? 'Verified' : hashes === null ? 'Damaged' : '…');
        if (hashes !== null) made.append(el('hr'));
        if (hashes !== null) for (const [label, key] of SUMS) fact(label, hashes?.[key] ?? '…', true);
        sight.replaceChildren(made);
      }
      list();
      if (known.hashes === undefined) patient(known.hashing ??= contents.pour(tokenOf(), 'hashes', { kind: 'data' }, stop.signal)).then((hashes) => { known.hashes = hashes; list(); });
      return { el: sight };
    }

    const DRAW = { Text: text, Hex: hex, Details: details, Picture: previews.Picture, Sound: previews.Sound, Pages: previews.Pages, Page: (made) => previews.Page(made, pressed) };

    async function patient(work) {
      const { signal } = stop, late = setTimeout(() => { busy.hidden = signal.aborted; }, PATIENCE_MS);
      try { return await work; } finally { clearTimeout(late); if (!signal.aborted) busy.hidden = true; }
    }

    function rest() {
      stop.abort();
      stop = new AbortController();
      on?.quiet?.();
      busy.hidden = true;
      eager = false;
    }
    function swap(made) {
      on?.end?.();
      on = made;
      box.replaceChildren(...made.nodes, busy);
      made.shown?.();
    }

    async function zipIn(level, file, signal, tools) {
      const found = await inside(level, file, signal), enter = found.enter && (() => patient(found.enter())), go = enter && button('btn primary', '', 'Open', enter);
      return { nodes: [headOf(file, 'zip', 'ZIP file', ...tools), middle('box', found.say ?? files(found.count), ...(go ? [go] : []))], end: found.end, enter };
    }

    async function make(level, file, signal) {
      const guessed = groupByName(file.path), stuck = (why) => ({ nodes: [headOf(file), middle(signOf(guessed), WHY[why])] });
      if (file.why && file.why !== 'large') return stuck(file.why);
      const answer = await level.source.take(file.n, signal);
      if (!answer) return null;
      if (answer.why === 'locked') { level.stuck.add(file.n); locked(); return null; }
      if (answer.why) return stuck(answer.why);
      const { bytes, more } = answer, { kind: told, hashes } = await api.identify(bytes);
      if (signal.aborted) return null;
      const contents = contentsOf(file, level.source, answer, signal), known = { ...describe(bytes, told), file, contents, hashes: more ? undefined : hashes, level, name: shownName(file.name) }, { kind, group, words } = known;
      const handOver = (purpose, ...how) => contents.pour(tokenOf(), purpose, { kind: kind === 'web' ? 'text' : kind, name: file.path }, ...how), tooLarge = contents.size > WHOLE;
      const keep = saves.buttonFor(file, (...how) => handOver('save', ...how));
      if (file.why) return { nodes: [headOf(file, group, words, keep), middle(signOf(group), WHY[file.why])] };
      if (group === 'zip') return zipIn(level, file, signal, [keep]);
      const views = [...VIEWS[group] ?? [], 'Hex', 'Details'], pick = el('div', 'seg3'), sight = el('div', 'stage'), look = group === 'picture' && !tooLarge && window.forensicsCard.starter(box, 'btn soft', 'Examine', () => handOver('examine'));
      let shown = null, asked = 0;
      async function turn(name) {
        const mine = ++asked, before = shown;
        for (const one of pick.children) one.setAttribute('aria-checked', String(one.textContent === name));
        before?.quiet?.();
        let next = tooLarge && ALL_OF_IT.includes(name) ? { say: 'Too large to show here' } : await DRAW[name](known);
        if (mine !== asked || signal.aborted) { next.end?.(); return; }
        if (next.say) next = { el: middle(signOf(group), next.say) };
        next.el.tabIndex = 0;
        next.el.setAttribute('role', 'region');
        next.el.setAttribute('aria-label', name);
        shown = next;
        sight.replaceChildren(next.el, ...(next.more ?? []));
        before?.end?.();
        if (sight.isConnected) next.shown?.();
      }
      pick.style.setProperty('--n', views.length);
      pick.setAttribute('role', 'radiogroup');
      pick.setAttribute('aria-label', 'Shown as');
      pick.append(...views.map((name, i) => { const one = button('', '', name, () => { pick.style.setProperty('--i', i); patient(turn(name)); }); one.setAttribute('role', 'radio'); return one; }));
      if (look) look.title = 'Open it in a tab of its own';
      await turn(views[0]);
      return { nodes: [headOf(file, group, words, pick, ...(look ? [look] : []), keep), sight], end: () => shown?.end?.(), quiet: () => shown?.quiet?.(), shown: () => shown?.shown?.(), toggle: () => { if (!shown?.toggle) return false; shown.toggle(); return true; } };
    }

    async function show(level, file) {
      rest();
      const { signal } = stop, started = performance.now();
      if (shut(level, file)) { swap(unlock(level, file)); return; }
      making = true;
      const made = await patient(make(level, file, signal));
      if (signal.aborted) { made?.end?.(); return; }
      making = false;
      if (!made) return;
      swap(made);
      api.took('shown', performance.now() - started, file.size);
      if (eager) made.enter?.();
    }

    return {
      el: box, show,
      focus: () => { if (on?.focus) on.focus(); else box.querySelector('.sight')?.focus(); },
      asks: () => !!on?.focus,
      enter() { if (making) eager = true; else on?.enter?.(); },
      toggle: () => !!on?.toggle?.(),
      end() { rest(); on?.end?.(); on = null; box.replaceChildren(busy); },
    };
  }

  window.forensicsExplorerFile = { create };
})();
