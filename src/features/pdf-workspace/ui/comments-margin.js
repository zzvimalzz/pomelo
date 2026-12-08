// SPDX-License-Identifier: AGPL-3.0-or-later
// The comments of a PDF as small markers beside each page, level with what the comment is about. A marker opens a card with the comment,
// which can be typed in or deleted, and lights up its text, spot or annotation. It also makes new comments for the Comment tool, picks
// the annotations pdf.js's editor does not handle so Delete can remove them, and reads the text selection as the boxes of its lines for
// the markup tools. It takes the view to a comment chosen in the list. What a card asks to write is handed back as operations. A classic
// script that adds window.workspaceComments.
(() => {
  const { el, icon } = window.pomeloUi;
  const MARKUP = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly']);
  const COMMENTED = new Set([...MARKUP, 'Text', 'Ink', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Caret', 'Stamp']);
  const OWN_EDITOR = new Set(['Highlight', 'Ink', 'Stamp']);
  const EDITORS = '.inkEditor, .freeTextEditor, .highlightEditor, .stampEditor';
  const GAP = 28;
  const ROOM = 46;
  const CARD_ROOM = 300;
  const COMMENT_OPACITY = 0.4;
  const SPOT = 8;
  const CLICK = 4;

  // A box on the page as fractions of its width and height, so it follows every zoom without being worked out again.
  function fractions(viewport, points) {
    const at = points.map(([x, y]) => viewport.convertToViewportPoint(x, y));
    const xs = at.map((p) => p[0]);
    const ys = at.map((p) => p[1]);
    return [Math.min(...xs) / viewport.width, Math.min(...ys) / viewport.height, Math.max(...xs) / viewport.width, Math.max(...ys) / viewport.height];
  }

  const stamp = (date, withTime) => date.toLocaleString('en-GB', withTime ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' });

  // A PDF date is D:YYYYMMDDHHmmSS with a zone that may be missing, and every part after the year may be missing too.
  function written(text) {
    const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:([Zz+-])(\d\d)?'?(\d\d)?)?/.exec(text || '');
    if (!m) return '';
    const [year, month = 1, day = 1, hour = 0, minute = 0, second = 0] = m.slice(1, 7).map(Number);
    const offset = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8] || 0) * 60 + Number(m[9] || 0)) : null;
    const date = offset === null ? new Date(year, month - 1, day, hour, minute, second) : new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offset * 60000);
    return Number.isNaN(date.getTime()) ? '' : stamp(date, m[4] !== undefined);
  }

  function describe(a, viewport) {
    if (!COMMENTED.has(a.subtype)) return null;
    const boxes = [];
    const quads = MARKUP.has(a.subtype) && a.quadPoints ? Array.from(a.quadPoints) : [];
    for (let i = 0; i + 8 <= quads.length; i += 8) boxes.push(fractions(viewport, [[quads[i], quads[i + 1]], [quads[i + 2], quads[i + 3]], [quads[i + 4], quads[i + 5]], [quads[i + 6], quads[i + 7]]]));
    if (!boxes.length) boxes.push(fractions(viewport, [[a.rect[0], a.rect[1]], [a.rect[2], a.rect[3]]]));
    const when = written(a.creationDate) || written(a.modificationDate);
    const rect = boxes[0];
    const text = a.contentsObj?.str.trim() ?? '';
    return {
      id: a.id, xref: Number.parseInt(a.id, 10), subtype: a.subtype, text, own: OWN_EDITOR.has(a.subtype) && !(a.subtype === 'Highlight' && text), boxes, kind: a.subtype === 'Text' ? 'spot' : MARKUP.has(a.subtype) ? 'text' : 'box',
      when, byline: [a.titleObj?.str, when].filter(Boolean).join(' · '), colour: a.color ? `rgb(${Array.from(a.color).join(',')})` : '', words: a.overlaidText?.replace(/\s+/g, ' ').trim() ?? '',
      centre: (rect[1] + rect[3]) / 2,
    };
  }

  function watch(viewer, eventBus, container) {
    const pages = new Map();
    let open = null;
    let picked = null;
    let pressed = null;
    let saving = false;
    let closing = null;
    let sought = null;
    const erased = new Map();

    const onLeft = (n) => (viewer.spreadMode === 1 ? n % 2 === 1 : viewer.spreadMode === 2 ? n % 2 === 0 : false);
    const send = (ops) => {
      saving = true;
      return window.workspaceAnnotate.commit(ops).finally(() => { saving = false; });
    };

    function lights(note) {
      note.lights ??= note.boxes.map(([x0, y0, x1, y1]) => {
        const light = el('i', `clight ${note.kind}`);
        Object.assign(light.style, { left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` });
        return light;
      });
      return note.lights;
    }

    // Beside the page the card is level with its marker. Over the page it goes under what the comment is about, so it does not cover it.
    const cardTop = (note, card) => (card.classList.contains('in') ? `calc(${Math.max(...note.boxes.map((b) => b[3])) * 100}% + 8px)` : note.mark.style.top);

    function layout(pageNumber, page) {
      const area = container.getBoundingClientRect();
      const rect = page.div.getBoundingClientRect();
      const left = onLeft(pageNumber);
      const room = left ? rect.left - area.left : area.right - rect.right;
      let last = -Infinity;
      for (const note of page.notes.filter((n) => n.mark).sort((a, b) => a.centre - b.centre)) {
        last = Math.max(note.centre * rect.height - 12, last + GAP);
        note.mark.style.top = `${(last / rect.height) * 100}%`;
        note.mark.classList.toggle('left', left);
        note.mark.classList.toggle('inside', room < ROOM);
        if (open?.note === note) open.card.style.top = cardTop(note, open.card);
      }
    }

    const layoutAll = () => {
      for (const [n, page] of pages) {
        if (page.layer.isConnected) layout(n, page);
        else pages.delete(n);
      }
    };

    function attach(n, note) {
      const page = pages.get(n);
      if (!note.mark) {
        note.mark = el('button', 'cmark');
        note.mark.type = 'button';
        note.mark.title = 'Comment';
        note.mark.setAttribute('aria-label', 'Comment');
        note.mark.innerHTML = `${icon('comment')}<i></i>`;
        if (note.colour) note.mark.lastChild.style.background = note.colour;
        note.mark.onclick = () => { if (open?.note === note) settle(); else if (!settle()) show(n, note, note.text, false); };
      }
      page.layer.append(...lights(note), note.mark);
      if (!page.notes.includes(note)) page.notes.push(note);
    }

    function detach(n, note) {
      const page = pages.get(n);
      note.mark?.remove();
      note.lights?.forEach((l) => l.remove());
      note.mark = note.lights = null;
      if (page && note.draft) page.notes = page.notes.filter((x) => x !== note);
    }

    // A new comment, and one being changed, show a field with Delete and Done. A comment that was in the file shows its words, with Delete
    // and Edit.
    function show(n, note, typed, editing) {
      unpick();
      const { div } = pages.get(n);
      const rect = div.getBoundingClientRect();
      const area = container.getBoundingClientRect();
      const left = onLeft(n);
      const room = left ? rect.left - area.left : area.right - rect.right;
      const card = el('div', `ccard ${room > CARD_ROOM ? 'out' : 'in'}${left ? ' left' : ''}${note.mark.classList.contains('inside') ? ' inside' : ''}`);
      const byline = note.draft ? `You · ${stamp(new Date(), true)}` : note.byline;
      if (byline) card.append(el('small', '', byline));
      let field = null;
      if (editing) {
        field = el('textarea', 'cedit');
        field.rows = 3;
        field.maxLength = 5000;
        field.value = typed;
        field.setAttribute('aria-label', 'Comment');
        // pdf.js's own key handling, which in Select mode makes an empty stamp of a space, never sees what is typed here.
        field.onkeydown = (e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); settle(); } else if (!e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
        };
        card.append(field);
      } else {
        card.append(el('p', '', typed));
      }
      const button = (cls, glyph, title, run) => {
        const b = el('button', cls);
        b.type = 'button';
        b.innerHTML = icon(glyph);
        b.title = title;
        b.setAttribute('aria-label', title);
        b.onclick = run;
        return b;
      };
      const row = el('div', 'cbtns');
      row.append(button('cdel', 'trash', 'Delete', () => settle(true)), editing ? button('cok', 'check', 'Done', () => settle()) : button('cok', 'pen', 'Edit', () => change(n, note)));
      card.append(row);
      note.mark.after(card);
      note.mark.classList.add('on');
      lights(note).forEach((m) => m.classList.add('on'));
      open = { note, n, card, field };
      card.style.top = cardTop(note, card);
      field?.focus();
    }

    function closeCard() {
      const { note, card } = open;
      card.remove();
      note.mark.classList.remove('on');
      lights(note).forEach((m) => m.classList.remove('on'));
      open = null;
    }

    function change(n, note) {
      closeCard();
      show(n, note, note.text, true);
    }

    // Closes the open card and gives back what it asks to write, which is nothing for a new comment that was left empty or an old one
    // that was not changed. A transparent mark that carries only a comment goes with its comment; the engine decides that.
    function take(removed = false) {
      if (!open) return [];
      const { note, n, field } = open;
      const text = removed ? '' : field ? field.value.trim() : note.text;
      closeCard();
      let ops = [];
      if (note.draft === 'text' && text) {
        ops = [{ op: 'annot.add', type: 'highlight', page: n, color: note.rgb, opacity: COMMENT_OPACITY, quads: note.quads, contents: text }];
      } else if (note.draft && text) {
        const [x0, y0, x1, y1] = note.boxes[0];
        const size = viewer.getPageView(n - 1).pdfPage.getViewport({ scale: 1 });
        ops = [{ op: 'annot.add', type: 'note', page: n, color: note.rgb, at: [((x0 + x1) / 2) * size.width, ((y0 + y1) / 2) * size.height], contents: text }];
      } else if (!note.draft && text !== note.text) {
        ops = [note.subtype === 'Text' && !text ? { op: 'annot.delete', page: n, xref: note.xref } : { op: 'annot.update', page: n, xref: note.xref, contents: text }];
      }
      if (!ops.length && (note.draft || !note.text)) detach(n, note);
      return ops;
    }

    function settle(removed = false) {
      const ops = take(removed);
      if (ops.length) send(ops);
      return ops.length > 0;
    }

    function compose(n, note) {
      if (settle()) return;
      attach(n, note);
      layout(n, pages.get(n));
      show(n, note, note.text, true);
    }

    function aim({ n, centre }) {
      const area = container.getBoundingClientRect();
      const r = viewer.getPageView(n - 1).div.getBoundingClientRect();
      container.scrollTop += r.top - area.top + centre * r.height - container.clientHeight / 3;
    }

    // Opens the comment asked for once its page is drawn, and brings its card into view when the page is wider than the window.
    function arrive() {
      const page = sought && pages.get(sought.n);
      const note = page?.layer.isConnected && page.notes.find((x) => x.id === sought.id);
      if (!note) return;
      const asked = sought;
      sought = null;
      aim(asked);
      if (open?.note !== note) { settle(); show(asked.n, note, note.text, false); }
      const area = container.getBoundingClientRect();
      const card = open.card.getBoundingClientRect();
      container.scrollLeft += Math.max(0, card.right - area.right + 16) - Math.max(0, area.left - card.left + 16);
    }

    function seek() {
      aim(sought);
      if (sought.comment) arrive();
      else sought = null;
    }

    // Puts a comment or a mark a third of the way down the view and opens a comment. A card with unwritten words is written first, which
    // reads the file again, so the one asked for is then found on the new pages.
    function go(entry) {
      sought = entry;
      if (open?.note.id !== entry.id && settle()) return;
      seek();
    }

    function pageAt(x, y) {
      for (const [n, page] of pages) {
        const r = page.div.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { n, page, rect: r };
      }
      return null;
    }

    function hit(x, y, wanted = () => true) {
      const at = pageAt(x, y);
      if (!at) return null;
      const fx = (x - at.rect.left) / at.rect.width;
      const fy = (y - at.rect.top) / at.rect.height;
      let best = null;
      let area = Infinity;
      for (const note of at.page.notes) {
        for (const [x0, y0, x1, y1] of note.boxes) {
          const size = (x1 - x0) * (y1 - y0);
          if (wanted(note) && fx >= x0 && fx <= x1 && fy >= y0 && fy <= y1 && size < area) { best = note; area = size; }
        }
      }
      return best && { ...at, note: best };
    }

    function unpick() {
      if (!picked) return;
      picked.note.lights?.forEach((m) => m.classList.remove('on'));
      picked.chip.remove();
      picked = null;
    }

    function pick({ n, page, note }) {
      unpick();
      page.layer.append(...lights(note));
      lights(note).forEach((m) => m.classList.add('on'));
      const chip = el('button', 'cpick');
      chip.type = 'button';
      chip.innerHTML = `${icon('trash')}Delete`;
      chip.style.left = `${note.boxes[0][2] * 100}%`;
      chip.style.top = `${note.boxes[0][1] * 100}%`;
      chip.onclick = removePicked;
      page.layer.append(chip);
      picked = { n, note, chip };
    }

    // The eraser takes the marks the editor does not hold, except comments: they are hidden as the pointer passes over them and deleted
    // together when it is let go. A comment goes through its own card.
    function erase(x, y) {
      const target = hit(x, y, (note) => !note.own && !note.text && note.subtype !== 'Text' && !erased.has(note.id));
      if (!target || settle()) return;
      erased.set(target.note.id, target.n);
      for (const part of document.querySelectorAll(`[data-annotation-id="${target.note.id}"]`)) part.style.visibility = 'hidden';
      detach(target.n, target.note);
    }

    function erasures() {
      const ops = [...erased].map(([id, n]) => ({ op: 'annot.delete', page: n, xref: Number.parseInt(id, 10) }));
      erased.clear();
      return ops;
    }

    function removePicked() {
      if (!picked?.chip.offsetParent) return false;
      const { n, note } = picked;
      unpick();
      send([{ op: 'annot.delete', page: n, xref: note.xref }]);
    }

    // The lines of the text that is selected, joined where they touch, as boxes of the page in the points it is shown in and as fractions
    // of the page. Only the text of the first page it reaches is taken. A tagged page wraps its lines in spans of their own, which are skipped:
    // as a box one of those would cover every line inside it.
    function selection() {
      const found = getSelection();
      if (!found || found.isCollapsed || !found.rangeCount || !container.contains(found.anchorNode)) return null;
      const range = found.getRangeAt(0);
      let first = 0;
      const lines = [];
      for (const span of container.querySelectorAll('.textLayer span:not([role="img"])')) {
        if (span.firstElementChild || !range.intersectsNode(span)) continue;
        const part = document.createRange();
        part.selectNodeContents(span);
        if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
        if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
        const r = part.getBoundingClientRect();
        const n = Number(span.closest('.page')?.dataset.pageNumber);
        if (!n || r.width < 1 || r.height < 1) continue;
        first ||= n;
        if (n === first) lines.push(r);
      }
      if (!first) return null;
      lines.sort((a, b) => a.top - b.top || a.left - b.left);
      const joined = [];
      for (const r of lines) {
        const last = joined.at(-1);
        if (last && Math.abs(last.top - r.top) < r.height * 0.3 && r.left - last.right < 3) { last.right = Math.max(last.right, r.right); last.bottom = Math.max(last.bottom, r.bottom); } else joined.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      }
      const view = viewer.getPageView(first - 1);
      const box = view.div.getBoundingClientRect();
      const size = view.pdfPage.getViewport({ scale: 1 });
      const boxes = joined.map((r) => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, (r.right - box.left) / box.width, (r.bottom - box.top) / box.height]);
      const quads = boxes.map(([a, b, c, d]) => [a * size.width, b * size.height, c * size.width, b * size.height, a * size.width, d * size.height, c * size.width, d * size.height]);
      return { page: first, boxes, quads };
    }

    function begin(e, rgb) {
      if (saving || e.target.closest?.('.cmark, .ccard')) return;
      if (closing && Math.abs(e.clientX - closing[0]) < CLICK && Math.abs(e.clientY - closing[1]) < CLICK) return;
      const marked = selection();
      if (marked) {
        getSelection().removeAllRanges();
        const note = { draft: 'text', page: marked.page, quads: marked.quads, boxes: marked.boxes, kind: 'text', text: '', rgb, colour: `rgb(${rgb})`, centre: (marked.boxes[0][1] + marked.boxes[0][3]) / 2 };
        compose(marked.page, note);
        return;
      }
      const target = hit(e.clientX, e.clientY);
      if (target) { compose(target.n, target.note); return; }
      const at = pageAt(e.clientX, e.clientY);
      if (!at) return;
      const size = viewer.getPageView(at.n - 1).pdfPage.getViewport({ scale: 1 });
      const fx = (e.clientX - at.rect.left) / at.rect.width;
      const fy = (e.clientY - at.rect.top) / at.rect.height;
      const half = SPOT / size.width;
      const high = SPOT / size.height;
      compose(at.n, { draft: 'spot', boxes: [[fx - half, fy - high, fx + half, fy + high]], kind: 'spot', text: '', rgb, colour: `rgb(${rgb})`, centre: fy });
    }

    async function build({ source, pageNumber }) {
      const annotations = await source.pdfPage.getAnnotations();
      const kept = open?.n === pageNumber ? { note: open.note, typed: open.field ? open.field.value : open.note.text, editing: !!open.field } : null;
      pages.get(pageNumber)?.layer.remove();
      if (open && !open.card.isConnected) open = null;
      const layer = el('div', 'cmarks');
      const notes = annotations.map((a) => describe(a, source.viewport)).filter(Boolean);
      source.div.append(layer);
      pages.set(pageNumber, { div: source.div, layer, notes });
      for (const note of notes.filter((x) => x.text)) attach(pageNumber, note);
      if (picked?.n === pageNumber) picked = null;
      const again = kept && (kept.note.draft ? kept.note : notes.find((x) => x.xref === kept.note.xref));
      if (again) {
        if (kept.note.draft) again.mark = again.lights = null;
        attach(pageNumber, again);
      }
      layout(pageNumber, pages.get(pageNumber));
      if (again) show(pageNumber, again, kept.typed, kept.editing);
      arrive();
    }

    eventBus.on('pagesdestroy', () => {
      open = null;
      picked = null;
      pages.clear();
      if (!window.workspaceViewer.reloading()) sought = null;
    });
    // The viewer puts the place the tab was left back after this, so the one asked for is gone to once that is done.
    eventBus.on('pagesinit', () => setTimeout(() => { if (sought) seek(); }));
    eventBus.on('annotationlayerrendered', build);
    eventBus.on('scalechanging', layoutAll);
    eventBus.on('spreadmodechanged', layoutAll);
    new ResizeObserver(layoutAll).observe(container);
    container.addEventListener('pointerdown', (e) => {
      pressed = [e.clientX, e.clientY];
      sought = null;
      if (!e.target.closest('.cmark, .ccard, .cpick')) { closing = open ? [e.clientX, e.clientY] : null; settle(); unpick(); }
    });
    window.addEventListener('pointerup', () => { closing = null; });
    container.addEventListener('pointerup', (e) => {
      const click = pressed && Math.abs(e.clientX - pressed[0]) < CLICK && Math.abs(e.clientY - pressed[1]) < CLICK;
      pressed = null;
      if (!click || e.button !== 0 || window.workspaceAnnotate.tool() !== 'select' || e.target.closest(`.cmark, .ccard, .cpick, ${EDITORS}`)) return;
      const target = hit(e.clientX, e.clientY, (note) => !note.own);
      if (target) pick(target);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && (open || picked)) { settle(); unpick(); e.preventDefault(); }
    });
    window.workspaceKeys.bind('deletePages', removePicked);
    window.workspaceComments.take = take;
    window.workspaceComments.begin = begin;
    window.workspaceComments.selection = selection;
    window.workspaceComments.unpick = unpick;
    window.workspaceComments.erase = erase;
    window.workspaceComments.erasures = erasures;
    window.workspaceComments.go = go;
  }

  window.workspaceComments = { watch, describe };
})();
