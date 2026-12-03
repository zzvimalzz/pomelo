// SPDX-License-Identifier: AGPL-3.0-or-later
// The Comments tab of the left panel (sidebar.js): a card for every comment and highlight in the document, found by reading the pages in
// turn the first time the tab is shown, with a search field and a filter. A comment's card scrolls to it and opens it beside the page; a
// highlight's card goes to it. A classic script that adds window.workspaceCommentList.
(() => {
  const { el, icon } = window.pomeloUi;
  const MARKS = { Highlight: 'Highlight', Underline: 'Underline', Squiggly: 'Underline', StrikeOut: 'Strike through' };
  const GLYPHS = { Highlight: 'highlight', Underline: 'underline', Squiggly: 'underline', StrikeOut: 'strike' };
  const FILTERS = { all: () => true, comments: (entry) => entry.comment, highlights: (entry) => !entry.comment };

  // Dark ink or white, whichever reads better on the colour of a mark (the point where black and white are equally far from it).
  function inkOn(colour) {
    const [r, g, b] = colour.match(/\d+/g).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#1c1c1e' : '#fff';
  }

  async function readPage(pdf, n) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const found = (await page.getAnnotations()).map((a) => window.workspaceComments.describe(a, viewport)).filter((note) => note && (note.text || MARKS[note.subtype]));
    page.cleanup();
    return found.sort((a, b) => a.centre - b.centre);
  }

  function watch(viewer, eventBus, container) {
    const list = document.getElementById('comments');
    const field = document.getElementById('commentfind');
    const chips = [...document.querySelectorAll('#commentsview [data-show]')];
    const progress = document.getElementById('commentprogress');
    const empty = el('div', 'sideempty');
    const emptyIcon = el('i');
    emptyIcon.innerHTML = icon('comment');
    const emptyText = el('p');
    empty.append(emptyIcon, emptyText);
    const rows = el('div', 'crows');
    list.append(empty, rows);
    let filter = 'all';
    let shown = false;
    let started = false;
    let finished = false;
    let run = 0;
    let scanned = 0;
    let current = null;
    let held = 0;

    const matches = ({ entry }) => FILTERS[filter](entry) && entry.search.includes(field.value.trim().toLocaleLowerCase());

    function state() {
      const any = !!rows.querySelector('.crow:not([hidden])');
      empty.hidden = any;
      if (!any) emptyText.textContent = !finished ? 'Looking for comments…' : rows.querySelector('.crow') ? 'No matches' : 'No comments or highlights';
      progress.hidden = finished || !started;
      progress.title = `Reading page ${Math.min(scanned + 1, viewer.pagesCount)} of ${viewer.pagesCount}`;
      progress.style.setProperty('--done', `${(100 * scanned) / Math.max(viewer.pagesCount, 1)}%`);
    }

    function sift() {
      for (const row of rows.querySelectorAll('.crow')) row.hidden = !matches(row);
      state();
    }

    function card(n, note) {
      const comment = !!note.text;
      const row = el('button', 'crow');
      row.type = 'button';
      row.dataset.kind = comment ? 'comment' : MARKS[note.subtype] === 'Strike through' ? 'strike' : MARKS[note.subtype].toLowerCase();
      if (note.colour) {
        row.style.setProperty('--mark', note.colour);
        row.style.setProperty('--on-mark', inkOn(note.colour));
      }
      const badge = el('i', 'cbadge');
      badge.innerHTML = icon(comment ? 'comment' : GLYPHS[note.subtype]);
      const title = el('span', 'ctitle');
      title.append(el('b', '', comment ? 'Comment' : MARKS[note.subtype]));
      if (note.when) title.append(el('small', '', note.when));
      const head = el('span', 'chead');
      head.append(badge, title, el('span', 'cwhere', `Page ${n}`));
      row.append(head);
      if (comment) {
        row.append(el('span', 'cbody', note.text));
        if (note.words) row.append(el('q', 'cquote', note.words));
      } else {
        const body = el('span', 'cbody');
        if (note.words) body.append(el('span', 'cword', note.words));
        row.append(body);
      }
      row.entry = { n, id: note.id, centre: note.centre, comment, search: `${note.text} ${note.words}`.toLocaleLowerCase() };
      row.hidden = !matches(row);
      if (current === note.id) pick(row);
      return row;
    }

    // The cards of one page stand together, so a page read again after a change takes the place of what it had and the list does not move.
    function put(n, found) {
      const old = rows.querySelector(`[data-page="${n}"]`);
      if (!found.length) { old?.remove(); return; }
      const made = el('div', 'cpage');
      made.dataset.page = String(n);
      made.append(...found.map((note) => card(n, note)));
      if (old) old.replaceWith(made);
      else rows.insertBefore(made, [...rows.children].find((other) => Number(other.dataset.page) > n) ?? null);
    }

    async function scan() {
      const pdf = viewer.pdfDocument;
      const mine = ++run;
      started = true;
      finished = false;
      scanned = 0;
      state();
      for (let n = 1; n <= pdf.numPages; n++) {
        const found = await readPage(pdf, n).catch(() => []);
        if (mine !== run) return;
        put(n, found);
        scanned = n;
        state();
      }
      for (const group of [...rows.children]) if (Number(group.dataset.page) > pdf.numPages) group.remove();
      finished = true;
      state();
    }

    // Marks the editor still holds are not in the file, so they are written while the list is on show: when it is shown, and after each
    // new highlight. Only with the engine, because showing a list must not ask for it.
    async function catchUp() {
      held = window.workspaceAnnotate.held();
      if (held && await window.workspaceApi.engine()) window.workspaceAnnotate.commit([]);
    }

    function pick(row) {
      const before = rows.querySelector('.crow.now');
      before?.classList.remove('now');
      before?.removeAttribute('aria-current');
      row.classList.add('now');
      row.setAttribute('aria-current', 'true');
      current = row.entry.id;
    }

    // Called by sidebar.js when the tab comes on show or goes off it.
    function show(on) {
      const was = shown;
      shown = on;
      if (!on) return;
      if (!started && viewer.pdfDocument) scan();
      if (!was) catchUp();
    }

    rows.addEventListener('mousedown', (e) => e.preventDefault());
    rows.addEventListener('click', (e) => {
      const row = e.target.closest('.crow');
      if (!row) return;
      pick(row);
      window.workspaceOrganise.leave();
      window.workspaceComments.go(row.entry);
      container.focus();
    });
    rows.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const all = [...rows.querySelectorAll('.crow:not([hidden])')];
      all[all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
      e.preventDefault();
    });
    field.addEventListener('input', sift);
    // pdf.js's own key handling, which in Select mode makes an empty stamp of a space, never sees what is typed here.
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (field.value) { field.value = ''; sift(); } else container.focus();
        e.preventDefault();
        e.stopPropagation();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
    });
    for (const chip of chips) {
      chip.onclick = () => {
        filter = chip.dataset.show;
        for (const other of chips) other.setAttribute('aria-checked', String(other === chip));
        sift();
      };
    }
    window.workspaceAnnotate.listen(() => {
      const now = window.workspaceAnnotate.held();
      if (shown && now > held && window.workspaceAnnotate.tool() === 'highlight') catchUp();
      else held = now;
    });
    eventBus.on('pagesinit', () => { if (shown && !started) scan(); });
    eventBus.on('pagesdestroy', () => {
      run++;
      started = false;
      held = 0;
      if (window.workspaceViewer.reloading()) return;
      rows.replaceChildren();
      field.value = '';
      chips[0].click();
      current = null;
      finished = false;
      state();
    });
    window.workspaceViewer.restScrollbar(list);
    api.show = show;
  }

  const api = { watch, show: () => {} };
  window.workspaceCommentList = api;
})();
