// SPDX-License-Identifier: AGPL-3.0-or-later
// The right side of the file explorer: the chosen file with the views that fit it, its bytes and its details, or why it cannot be shown. A classic
// script that adds window.forensicsExplorerFile.
(() => {
  const { el, icon, fileSize } = window.pomeloUi, { button, copier } = window.forensicsLines, { shownName } = window.forensicsFindings, { READ, describe, groupByName, signOf } = window.forensicsDescribe;
  const { shut, files } = window.forensicsExplorerList;
  const VIEWS = { text: ['Text'], web: ['Page', 'Text'], pdf: ['Pages'], picture: ['Picture'], sound: ['Sound'] };
  const SEALED = { web: 'No scripts, no internet', program: 'Never run' };
  const SUMS = [['MD5', 'md5'], ['SHA-1', 'sha1'], ['SHA-256', 'sha256']];
  const WHY = { large: 'Over 16 MB, too large to open', damaged: 'This file is damaged', kind: "Pomelo can't open this kind of file", slow: 'ZIP did not finish in time.' };
  const WRONG = 'Could not extract with this passphrase.';
  const LINE_H = 22, ACROSS = 16;
  const PATIENCE_MS = 300;

  // api: see preload.js. save(what): resolves whether it is saved. examine(file): in a tab of its own. inside(level, file): resolves { count, enter } or { say } for
  // a ZIP in the ZIP. locked(): the locks are other ones. pressed(e): a key was pressed inside a web page.
  function create({ api, previews, save, examine, inside, locked, pressed }) {
    const box = el('section', 'read'), busy = el('div', 'scanline busy');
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

    function text({ text: words, bytes }) {
      const sight = el('div', 'sight words slimbar', words), all = copier(() => new TextDecoder().decode(bytes), 'Copy text', 'ib grab');
      return { el: sight, more: [all, ...(bytes.length > READ ? [el('div', 'cut', `The first 1 MB of ${fileSize(bytes.length)}`)] : [])] };
    }

    function hex({ bytes }) {
      const sight = el('div', 'sight bytes slimbar'), digits = Math.max(4, (bytes.length - 1).toString(16).length);
      const kindOf = (byte) => (byte === 0 ? 'z' : byte > 31 && byte < 127 ? 'p' : '');
      const roll = window.forensicsRoll.create(sight, { draw(i) {
        const line = el('div'), part = [...bytes.subarray(i * ACROSS, (i + 1) * ACROSS)];
        line.append(el('i', '', (i * ACROSS).toString(16).padStart(digits, '0')), ...part.map((byte) => el('s', kindOf(byte), byte.toString(16).padStart(2, '0'))), ...Array.from({ length: ACROSS + 1 - part.length }, () => el('i')), ...part.map((byte) => el('s', kindOf(byte), byte > 31 && byte < 127 ? String.fromCharCode(byte) : '·')));
        return line;
      } });
      sight.onpointerover = ({ target }) => {
        for (const one of sight.querySelectorAll('.lit')) one.classList.remove('lit');
        if (target.localName !== 's') return;
        const cells = [...target.parentNode.querySelectorAll('s')], half = cells.length / 2, i = cells.indexOf(target) % half;
        for (const one of [cells[i], cells[i + half]]) one.classList.add('lit');
      };
      const lines = Math.ceil(bytes.length / ACROSS);
      return { el: sight, shown: () => roll.show(lines, (i) => i * LINE_H, lines * LINE_H) };
    }

    function details({ file, words, bytes, hashes, level }) {
      const sight = el('div', 'sight about slimbar'), list = el('dl');
      const fact = (label, value, sum) => { const end = el('span'); if (sum) end.append(copier(value, `Copy ${label}`, 'ib')); list.append(el('dt', '', label), el('dd', sum ? 'sum' : '', value), end); };
      fact('Kind', words);
      fact('Exact size', `${bytes.length.toLocaleString('en')} bytes`);
      if (file.folder) fact('Folder', shownName(file.folder));
      fact('Method', level.method);
      fact('Place', shownName(level.place));
      if (level.method === 'ZIP') fact('Encryption', file.lock || 'None');
      fact('Integrity', 'Verified');
      list.append(el('hr'));
      for (const [label, key] of SUMS) fact(label, hashes[key], true);
      sight.append(list);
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
      const found = await inside(level, file, signal);
      const go = found.enter && button('btn primary', '', 'Open', found.enter);
      return { nodes: [headOf(file, 'zip', 'ZIP file', ...tools), middle('box', found.say ?? files(found.count), ...(go ? [go] : []))], end: found.end, enter: found.enter };
    }

    async function make(level, file, signal) {
      const guessed = groupByName(file.path), stuck = (why) => ({ nodes: [headOf(file), middle(signOf(guessed), WHY[why])] });
      if (file.why) return stuck(file.why);
      const answer = await level.source.take(file.n, signal);
      if (!answer) return null;
      if (answer.why === 'locked') { level.stuck.add(file.n); locked(); return null; }
      if (answer.why) return stuck(answer.why);
      const { bytes } = answer, { kind: told, hashes } = await api.identify(bytes);
      if (signal.aborted) return null;
      const known = { ...describe(bytes, told), file, bytes, hashes, level, name: shownName(file.name) }, { kind, group, words } = known;
      const keep = window.forensicsCard.saver(box, { label: 'Save as…', what: { kind: kind === 'web' ? 'text' : kind, bytes, name: file.path } }, save);
      if (group === 'zip') return zipIn(level, file, signal, [keep]);
      const views = [...VIEWS[group] ?? [], 'Hex', 'Details'], pick = el('div', 'seg3'), sight = el('div', 'stage'), look = group === 'picture' && window.forensicsCard.starter(box, 'btn soft', 'Examine', () => examine(known));
      let shown = null, asked = 0;
      async function turn(name) {
        const mine = ++asked, before = shown;
        for (const one of pick.children) one.setAttribute('aria-checked', String(one.textContent === name));
        before?.quiet?.();
        let next = await DRAW[name](known);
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
