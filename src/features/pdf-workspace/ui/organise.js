// SPDX-License-Identifier: AGPL-3.0-or-later
// The Pages tool: a button in the dock that swaps the reading view for a grid of every page, and the changes made to the pages there. Each change is a list of operations
// for the PDF engine; the grid shows the result at once and keeps its pages while they are read again from the new version. A classic script that adds window.workspaceOrganise.
(() => {
  const { el, icon } = window.pomeloUi;
  const { label, bind } = window.workspaceKeys;
  const { span } = window.workspaceOrganiseGrid;
  const { noop } = window.workspaceOrganiseDrag;
  const SIZES = [120, 160, 200, 240];
  const QUEUE = 20;

  let escape = () => false;

  function watch(viewer, eventBus, container) {
    const well = document.querySelector('.well');
    const grid = window.workspaceOrganiseGrid.create(viewer, { waiting: () => !!pending, changed: () => enable(), added: () => tab?.doc.added });
    const { list, cell, pageOf, chosen, setSelection, focusCell, pick } = grid;
    const pull = window.workspaceOrganiseDrag.watch(grid, { busy: () => busy, drop: (pages, before) => drop(pages, before) });
    const options = window.workspaceOrganiseBar.create({
      files: (keyboard) => addFiles([], keyboard),
      blank: () => blank(),
      split: () => away(() => window.workspaceSplit.open(tab.doc.token, viewer)),
      clear: () => { setSelection(new Set()); grid.anchor = null; if (grid.focused) focusCell(grid.focused); },
      rotate: (by) => rotate(by),
      extract: () => extract(),
      remove: () => remove(),
      step: (way) => step(way),
    });
    const button = el('button', 'tool');
    button.type = 'button';
    button.innerHTML = `${icon('pages')}<span class="lbl">Pages</span><i class="engdot" hidden></i>`;
    button.title = `Pages (${label('pages')})`;
    button.setAttribute('aria-label', 'Pages');
    button.setAttribute('aria-pressed', 'false');
    well.append(list, options.bar);
    document.querySelector('.dock .tools').append(button);
    button.addEventListener('mousedown', (e) => e.preventDefault());

    let wanted = false;
    let size = 160;
    let tab = null;
    let busy = false;
    let adding = false;
    let pending = null;
    const queued = [];

    function enable() {
      options.update({ selected: grid.selected.size, adding, doc: tab?.doc });
      list.classList.toggle('busy', busy);
      list.setAttribute('aria-busy', String(busy));
    }

    list.addEventListener('click', (e) => { const n = pageOf(e.target); if (n && !pull.justDropped()) pick(n, e); });
    list.addEventListener('dblclick', (e) => { const n = pageOf(e.target); if (n) read(n); });
    list.addEventListener('keydown', (e) => {
      if (busy) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'a') { setSelection(new Set(span(1, viewer.pagesCount))); e.preventDefault(); return; }
      if (e.ctrlKey && e.shiftKey && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { nudge(e.key); e.preventDefault(); return; }
      const total = viewer.pagesCount;
      const across = grid.columns();
      const to = { ArrowLeft: grid.focused - 1, ArrowRight: grid.focused + 1, ArrowUp: grid.focused - across, ArrowDown: grid.focused + across, Home: 1, End: total }[e.key];
      if (to !== undefined) {
        if (to >= 1 && to <= total) pick(to, { shiftKey: e.shiftKey, ctrlKey: false });
        e.preventDefault();
      } else if (e.key === ' ') {
        pick(grid.focused, { shiftKey: false, ctrlKey: true });
        e.preventDefault();
      } else if (e.key === 'Enter') {
        read(grid.focused);
        e.preventDefault();
      }
    });

    function teardown() {
      grid.release();
      grid.empty();
      pending = null;
      busy = false;
      queued.length = 0;
      list.hidden = pull.band.hidden = options.bar.hidden = true;
      options.closeMenu();
      well.classList.remove('organising');
    }

    function retain({ select, focus }) {
      const total = grid.nodes.length;
      const kept = select.filter((n) => n <= total);
      setSelection(new Set(kept));
      grid.anchor = kept[0] ?? null;
      focusCell(Math.min(Math.max(focus, 1), total));
    }

    function show() {
      const back = pending?.token === tab?.doc.token ? pending : null;
      const kept = !!back && grid.nodes.length > 0;
      pending = null;
      busy = false;
      if (kept) grid.reconcile(size);
      else grid.build(size);
      list.hidden = options.bar.hidden = false;
      well.classList.add('organising');
      if (back) {
        if (back.grow) {
          const added = viewer.pagesCount - back.was;
          back.select = added > 0 ? span(back.grow, back.grow + added - 1) : [];
        }
        retain(back);
        if (!kept) list.scrollTop = back.top;
      } else {
        focusCell(viewer.currentPageNumber);
        cell(grid.focused).scrollIntoView({ block: 'center' });
      }
      enable();
      while (queued.length && !busy) step(queued.shift());
    }

    function rebuild({ select, focus }) {
      const top = list.scrollTop;
      grid.fill();
      retain({ select, focus });
      list.scrollTop = top;
    }

    // Asks the main process for a change. `apply` shows the result in the grid at once; the pages are read again from the new version
    // in the background, which show() ends. A change that does not happen is explained and leaves the grid as it was. `after` says what
    // to select and focus.
    async function run(call, after, apply) {
      if (busy || !tab) return;
      const { token, name } = tab.doc;
      const before = { select: chosen(), focus: grid.focused ?? 1 };
      busy = true;
      enable();
      pending = { token, top: list.scrollTop, ...after };
      if (apply) {
        setSelection(new Set());
        grid.unfocus();
        apply();
        retain(after);
      }
      const result = await call(token).catch(() => null);
      if (result?.info) return;
      // The change went with a copy, or was taken back: whatever is read next fills the grid, which is not rebuilt from pages already gone.
      if (result?.stop === 'copied') { if (pending) pending = { token, top: pending.top, ...before }; return; }
      pending = null;
      busy = false;
      queued.length = 0;
      if (apply) rebuild(before);
      enable();
      if (result?.stop === 'no-engine') await window.workspaceDialogs.engineCard();
      else if (result?.stop === 'changed') {
        const answer = await window.workspaceDialogs.choose(`${name} was changed by another program.`, '', [{ label: 'Cancel', value: null }, { label: 'Reload', value: 'reload', primary: true }]);
        if (answer) await window.workspaceApi.reload(token);
      }
      if (grid.focused && !list.hidden) focusCell(grid.focused);
    }

    function rotate(by) {
      const pages = chosen();
      if (pages.length) run((token) => window.workspaceChanges.apply(token, [{ op: 'pages.rotate', pages, by }]), { select: pages, focus: grid.focused ?? pages[0] }, () => grid.spin(pages, by));
    }

    async function remove() {
      const pages = chosen();
      if (!pages.length || busy) return;
      const total = viewer.pagesCount;
      if (pages.length === total) {
        await window.workspaceDialogs.choose('A PDF needs at least one page', '', [{ label: 'OK', value: true, primary: true }]);
        focusCell(grid.focused);
        return;
      }
      run((token) => window.workspaceChanges.apply(token, [{ op: 'pages.delete', pages }]), { select: [], focus: Math.min(pages[0], total - pages.length) }, () => grid.vanish(pages));
    }

    function drop(pages, before) {
      const first = before - pages.filter((n) => n < before).length;
      const moved = pages.map(cell);
      run((token) => window.workspaceChanges.apply(token, [{ op: 'pages.move', pages, before }]), { select: pages.map((_, i) => first + i), focus: first }, () => pull.settle(moved));
    }

    function nudge(key) {
      const pages = grid.selected.size ? chosen() : [grid.focused];
      const total = viewer.pagesCount;
      const before = { ArrowLeft: pages[0] - 1, ArrowRight: pages.at(-1) + 2, Home: 1, End: total + 1 }[key];
      if (before < 1 || before > total + 1 || noop(pages, before)) return;
      if (!grid.selected.size) setSelection(new Set(pages));
      pull.gap(pages, before, true);
      drop(pages, before);
    }

    function resize(steps) {
      const next = SIZES[Math.min(Math.max(SIZES.indexOf(size) + Math.sign(steps), 0), SIZES.length - 1)];
      if (next === size) return;
      size = next;
      grid.resize(size);
      sync();
    }

    function blank() {
      const before = grid.selected.size ? Math.max(...grid.selected) + 1 : viewer.pagesCount + 1;
      run((token) => window.workspaceChanges.apply(token, [{ op: 'pages.blank', before }]), { select: [before], focus: before });
    }

    // `found` is what the main process made of the files dropped: { id, kind, locked, needs } for each. They are put in front of page
    // `before`; a document that needs LibreOffice first opens the Add files card, which offers to install it.
    async function insertSources(found, before) {
      if (!found?.length || busy || !tab || !open()) return;
      if (found.some((s) => s.needs)) { addFiles(found); return; }
      for (const source of found) if (source.locked && !(await window.workspaceDialogs.askSource(source))) return;
      await run((token) => window.workspaceChanges.apply(token, [{ op: 'pages.insert', before, sources: found.map((s) => s.id) }]), { grow: before, was: viewer.pagesCount, select: [], focus: before });
    }

    // The files listed before the document go in front of its first page and the ones after it at its end, in one change, so one Undo
    // takes them all away. The inserts are made from the end so the first does not move the place of the second.
    async function addFiles(found = [], keyboard = false) {
      if (busy || !tab) return;
      const total = viewer.pagesCount;
      await window.workspaceAddFiles.open(tab.doc.name, total, found, keyboard, async ({ before, after }) => {
        if (busy || !tab || !open()) return;
        const ops = [...(after.length ? [{ op: 'pages.insert', before: total + 1, sources: after }] : []), ...(before.length ? [{ op: 'pages.insert', before: 1, sources: before }] : [])];
        if (!ops.length) return;
        const grow = before.length && after.length ? null : before.length ? 1 : total + 1;
        await run((token) => window.workspaceChanges.apply(token, ops), grow ? { grow, was: total, select: [], focus: grow } : { select: [], focus: 1 });
      });
      if (grid.focused && !list.hidden) focusCell(grid.focused);
    }

    // Makes new files from the document, which is not changed: `make` resolves what the main process answered.
    async function away(make) {
      if (busy || !tab) return;
      busy = true;
      enable();
      const result = await make().catch(() => null);
      busy = false;
      enable();
      if (result?.stop === 'no-engine') await window.workspaceDialogs.engineCard();
      if (grid.focused && !list.hidden) focusCell(grid.focused);
    }

    function extract() {
      const pages = chosen();
      if (pages.length && tab) away(() => window.workspaceApi.extract(tab.doc.token, pages));
    }

    // Files dropped on the grid go in front of the page the pointer is over, or after it in its right half; elsewhere in the grid, at the end.
    let droppedAt = null;
    list.addEventListener('drop', (e) => {
      if (!e.isTrusted || !e.dataTransfer?.types.includes('Files')) return;
      adding = true;
      enable();
      const n = pageOf(e.target);
      droppedAt = n ? n + (e.clientX < cell(n).getBoundingClientRect().left + cell(n).getBoundingClientRect().width / 2 ? 0 : 1) : viewer.pagesCount + 1;
    });
    window.workspaceApi.onFilesDropped((found, into) => {
      if (into !== 'grid') return;
      const before = droppedAt ?? viewer.pagesCount + 1;
      droppedAt = null;
      insertSources(found, before).finally(() => { adding = false; enable(); });
    });

    // A press while the last change is still being read back waits its turn, so a run of presses on Undo goes back one step for
    // each, and the buttons stay as they are meanwhile.
    function step(way) {
      if (busy) { if (queued.length < QUEUE) queued.push(way); return; }
      if (tab?.doc[way === 'undo' ? 'canUndo' : 'canRedo']) run((token) => window.workspaceApi[way](token), { select: [], focus: grid.focused ?? 1 });
    }

    function sync() {
      button.classList.toggle('on', wanted);
      button.setAttribute('aria-pressed', String(wanted));
      document.body.classList.toggle('tooling', wanted);
      window.workspaceDock.grid(wanted ? `${Math.round(size / 1.6)}%` : null);
    }

    function leave() {
      wanted = false;
      teardown();
      sync();
      container.focus();
    }

    function read(n) {
      leave();
      viewer.currentPageNumber = n;
    }

    const dot = button.querySelector('.engdot');
    const installed = async () => {
      const yes = await window.workspaceApi.engine();
      dot.hidden = yes;
      return yes;
    };

    async function toggle() {
      if (wanted) { leave(); return; }
      if (!(await installed()) && !(await window.workspaceDialogs.engineCard())) return;
      if (!(await window.workspaceAnnotate.flush(tab))) return;
      dot.hidden = true;
      wanted = true;
      sync();
      if (viewer.pagesCount) show();
    }

    button.onclick = toggle;
    bind('pages', () => { if (!viewer.pagesCount) return false; toggle(); });
    const open = () => wanted && !list.hidden;
    bind('undo', () => { if (!open()) return false; step('undo'); });
    bind('redo', () => { if (!open()) return false; step('redo'); });
    bind('deletePages', () => { if (!open() || !grid.selected.size) return false; remove(); });
    escape = () => {
      if (pull.cancel() || options.escapeMenu()) return;
      if (!open()) return false;
      leave();
    };
    eventBus.on('pagesinit', () => { installed(); if (wanted) show(); });
    eventBus.on('pagesdestroy', () => { if (pending) grid.release(); else teardown(); });
    api.leave = () => { if (wanted) leave(); };
    api.use = (next) => { tab = next; grid.markAdded(); enable(); };
    api.waiting = () => !!pending;
    // While the grid is up the dock's zoom buttons size the pages and its page buttons move through them.
    api.zoom = (steps) => { if (!open()) return false; resize(steps); return true; };
    api.go = (n) => {
      if (!open()) return false;
      if (!busy) pick(Math.min(Math.max(n, 1), grid.nodes.length), {});
      return true;
    };
    api.step = (by) => api.go((grid.focused ?? 1) + by);
  }

  bind('escape', () => escape());
  const api = { watch, leave: () => {}, use: () => {}, waiting: () => false, zoom: () => false, go: () => false, step: () => false };
  window.workspaceOrganise = api;
})();