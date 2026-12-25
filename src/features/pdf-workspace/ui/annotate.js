// SPDX-License-Identifier: AGPL-3.0-or-later
// The Select, Highlight, Draw, Text, Comment and Sign tools: buttons in the dock, an option bar for the tool in use, and the pdf.js annotation
// editor that does the drawing. What the editor holds is not written to the file as it is made. Before Save, before the Pages grid and before a
// copy is made it is flushed: with the PDF engine each entry becomes an operation (annot.add, annot.update, annot.delete) and the engine writes
// the next version; without it pdf.js saves the file itself, for files up to the save limit. Underline, Strike through and comments have no
// editor, so each is written at once, together with whatever the editor holds. Values typed into form fields are flushed with them, as
// form.fill. A classic script that adds window.workspaceAnnotate.
(() => {
  const { el, icon } = window.pomeloUi;
  const { label, bind } = window.workspaceKeys;
  const ui = window.pomeloMarkupBar;
  const { group, radio, option, action } = ui;
  const WIDTHS = [1, 2, 4];
  const MARKER_WIDTH = 6;
  const MARKER_OPACITY = 0.4;
  const SIZES = { min: 6, max: 72 };
  const FONTS = ['Helvetica', 'Times', 'Courier'];
  const TOO_LARGE = 'Saving changes to a file this large needs the PDF engine.';
  const CALCULATES = 'Some fields in this form calculate values. Pomelo does not run scripts in documents, so those fields are not updated.';
  const TOOLS = [['select', 'Select', 'cursor'], ['highlight', 'Highlight', 'highlight'], ['draw', 'Draw', 'pen'], ['text', 'Text', 'type'], ['comment', 'Comment', 'comment'], ['sign', 'Sign', 'sign'], ['eraser', 'Eraser', 'eraser']];
  const EDITORS = '.inkEditor, .freeTextEditor, .highlightEditor';
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  const options = { mark: 'highlight', highlight: ui.HIGHLIGHT.defaults[0][1], note: ui.HIGHLIGHT.defaults[0][1], kind: 'pen', ink: ui.INK.defaults[0][1], width: 2, size: 12, font: FONTS[0] };
  const listeners = [];
  let tool = null;
  let tab = null;
  let viewer = null;
  let eventBus = null;
  let lib = null;
  let limit = Infinity;
  let undoable = false;
  let redoable = false;
  let setTool = () => {};
  let setMode = () => {};
  let resume = null;
  let bar = null;
  let manager = null;
  let drawing = false;
  let selecting = false;
  let erasing = false;
  let pill = null;
  let dot = null;
  let rubber = null;
  const fonts = new Map();
  // For each open pdf.js document, the form widgets the person has set and the page of each.
  const filled = new WeakMap();
  const filling = (pdf) => !!pdf && filled.has(pdf);

  // pdf.js names the colours of the picker of a selected highlight; the option is a list of name=colour.
  const colours = ui.HIGHLIGHT.all.slice(0, 8).map(([name, value]) => `${name.toLowerCase()}=${value}`).join(',');

  // The entries of the editor that are markup: a form field's value is in the same storage and is not ours to write. A text box carries
  // the font chosen for it, which pdf.js does not keep. A mark that was in the file and is deleted is left with no type, only its id.
  function entries(pdf) {
    const { map } = pdf.annotationStorage.serializable;
    return map ? [...map].filter(([, entry]) => typeof entry.annotationType === 'number' || entry.deleted === true).map(([id, entry]) => ({ ...entry, font: fonts.get(id) ?? FONTS[0] })) : [];
  }

  // Each entry for a picture carries a copy of it, which is let go as soon as it has been counted.
  function held(pdf) {
    const list = entries(pdf);
    for (const entry of list) entry.bitmap?.close();
    return list.length;
  }

  function count() {
    tab.marked = !!tab.pdf && held(tab.pdf) > 0;
    tab.edited = tab.marked || filling(tab.pdf);
    for (const fn of listeners) fn();
  }

  // The values of form fields that differ from the file's, as operations. pdf.js keeps them in the same storage as the editor's entries,
  // along with values it fills in itself for fields nobody touched, so only the widgets the person set are read, and with them the other
  // widgets of a text or choice field, which pdf.js keeps in step.
  async function values(pdf) {
    if (!filling(pdf)) return [];
    const wanted = new Map(filled.get(pdf));
    for (const widgets of (await pdf.getFieldObjects())?.values() ?? []) {
      if (widgets.some((w) => wanted.has(w.id) && ['text', 'combobox', 'listbox'].includes(w.type))) for (const w of widgets) if (w.type) wanted.set(w.id, w.page + 1);
    }
    const { map } = pdf.annotationStorage.serializable;
    const ops = [];
    const read = new Map();
    for (const [id, page] of wanted) {
      if (!read.has(page)) read.set(page, await (await pdf.getPage(page)).getAnnotations());
      const field = read.get(page).find((a) => a.id === id);
      const given = map?.get(id)?.value;
      if (!field || given === undefined || field.pushButton) continue;
      let value;
      let was;
      if (field.fieldType === 'Btn') {
        value = !!given;
        was = field.fieldValue === (field.radioButton ? field.buttonValue : field.exportValue);
        if (field.radioButton && !value) continue;
      } else if (field.fieldType === 'Ch') {
        const chosen = [given].flat().filter((v) => v !== ' ');
        value = field.multiSelect ? chosen : chosen[0] ?? '';
        was = field.multiSelect ? [field.fieldValue].flat() : [field.fieldValue].flat()[0] ?? '';
      } else {
        value = String(given ?? '');
        was = field.fieldValue ?? '';
      }
      if (JSON.stringify(value) === JSON.stringify(was)) continue;
      // pdf.js names a widget by its object number; one written inside another object has none the engine could find.
      const object = /^(\d+)R/.exec(id);
      if (!object) throw new Error('This field cannot be filled in.');
      ops.push({ op: 'form.fill', page, xref: Number(object[1]), value });
    }
    return ops;
  }

  // Turns the entries of the editor into operations. pdf.js gives points in the page's own space, counted from the bottom left; the viewport
  // turns them into points of the page as it is shown, from the top left, which is what the engine takes.
  async function operations(pdf, list) {
    const kinds = lib.AnnotationEditorType;
    const pages = new Map();
    const ops = [];
    for (const entry of list) {
      if (!pages.has(entry.pageIndex)) pages.set(entry.pageIndex, await pdf.getPage(entry.pageIndex + 1));
      const page = pages.get(entry.pageIndex);
      const viewport = page.getViewport({ scale: 1 });
      const shown = (flat) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push(...viewport.convertToViewportPoint(flat[i], flat[i + 1])); return out; };
      const xref = Number(/^(\d+)R/.exec(entry.id ?? '')?.[1]);
      const type = entry.annotationType;
      if (xref && entry.deleted) {
        ops.push({ op: 'annot.delete', page: entry.pageIndex + 1, xref });
        continue;
      }
      if (xref) {
        const moved = { op: 'annot.update', page: entry.pageIndex + 1, xref };
        if (type === kinds.HIGHLIGHT || type === kinds.INK) moved.color = entry.color;
        if (type === kinds.INK) moved.paths = entry.paths.points.map((line) => shown(Array.from(line)));
        else if (type !== kinds.HIGHLIGHT) moved.rect = shown(entry.rect);
        if (type === kinds.FREETEXT) moved.contents = entry.value;
        ops.push(moved);
        continue;
      }
      const base = { op: 'annot.add', page: entry.pageIndex + 1, color: entry.color };
      const stroke = (points) => points.map((line) => shown(Array.from(line)));
      if (entry.annotationType === kinds.HIGHLIGHT && entry.quadPoints) {
        const flat = Array.from(entry.quadPoints);
        ops.push({ ...base, type: 'highlight', opacity: entry.opacity, quads: Array.from({ length: flat.length / 8 }, (_, i) => shown(flat.slice(i * 8, i * 8 + 8))) });
      } else if (entry.annotationType === kinds.HIGHLIGHT && entry.outlines) {
        ops.push({ ...base, type: 'ink', opacity: entry.opacity, thickness: entry.thickness, paths: stroke(entry.outlines.points) });
      } else if (entry.annotationType === kinds.INK) {
        ops.push({ ...base, type: 'ink', opacity: entry.opacity, thickness: entry.thickness, paths: stroke(entry.paths.points) });
      } else if (entry.annotationType === kinds.STAMP && entry.bitmap && !entry.isSvg) {
        // The picture is turned back by the page's turn, so it reads upright on the page as it is shown.
        ops.push({ op: 'annot.add', type: 'stamp', page: entry.pageIndex + 1, rect: shown(entry.rect), picture: await window.workspaceSignature.encode(entry.bitmap, (360 - viewport.rotation) % 360) });
        entry.bitmap.close();
      } else if (entry.annotationType === kinds.FREETEXT) {
        if (page.userUnit !== 1) throw new Error('A text box cannot be saved on a page that has its own scale.');
        ops.push({ ...base, type: 'freetext', rect: shown(entry.rect), text: entry.value, size: entry.fontSize, font: entry.font });
      } else {
        throw new Error('This kind of markup cannot be saved.');
      }
    }
    return ops;
  }

  function putDown() {
    if (!viewer || viewer.annotationEditorMode === lib.AnnotationEditorType.NONE) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { eventBus.off('annotationeditormodechanged', done); resolve(); };
      eventBus.on('annotationeditormodechanged', done);
      if (resume) viewer.annotationEditorMode = { mode: lib.AnnotationEditorType.NONE };
      else setTool(null);
      setTimeout(done, 400);
    });
  }

  // A picture that was just placed is read into its editor a moment later, and until then the editor has nothing of it to write.
  async function picturesReady() {
    for (let waited = 0; waited < 3000 && [...document.querySelectorAll('.stampEditor')].some((editor) => !editor.querySelector('canvas')); waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
  }

  // Makes what the editor holds a version of the document. Resolves true when nothing is left to write, false when it was not written (a card
  // or a notice says why) and the markup is still in the editor. A written version makes the page read the document again.
  // `extra` is more operations to write in the same version. The card of a comment that is still open is written with them.
  async function flush(target, extra = []) {
    if (!target?.pdf) return true;
    if (target === tab) {
      await putDown();
      await picturesReady();
      // The open card's words come first: flattening leaves no comment for them to change.
      extra = [...window.workspaceComments.take(), ...extra];
    }
    const list = entries(target.pdf);
    if (!list.length && !filling(target.pdf) && !extra.length) return true;
    const { token, size } = target.doc;
    const refuse = (why) => window.workspaceDialogs.choose("Can't save this markup", why, [{ label: 'OK', value: true, primary: true }]);
    let result;
    if (await window.workspaceApi.engine()) {
      try {
        const ops = [...(await values(target.pdf)), ...(list.length ? await operations(target.pdf, list) : []), ...extra];
        // Every field is back as the file has it.
        if (!ops.length) { filled.delete(target.pdf); if (target === tab) count(); return true; }
        result = await window.workspaceChanges.apply(token, ops);
      } catch (e) {
        await refuse(e.message);
        return false;
      }
      if (result?.stop === 'no-engine') await window.workspaceDialogs.engineCard();
    } else if (extra.length) {
      await window.workspaceDialogs.engineCard();
    } else if (size > limit) {
      await window.workspaceDialogs.engineCard(TOO_LARGE);
    } else {
      // Without the engine nothing can read what the signer allowed, so any signature gets the warning.
      if (!target.warned && (await target.pdf.getSignatures())?.length) {
        if (!(await window.workspaceDialogs.askSigned('changed'))) return false;
        target.warned = true;
      }
      try {
        result = await window.workspaceApi.putRevision(token, await target.pdf.saveDocument());
      } catch {
        await refuse('The new version could not be written.');
      }
    }
    return !!result?.info;
  }

  // Writes now, and puts the tool back in hand when the page has read the new version, which puts every tool down.
  async function commit(ops) {
    resume = tool;
    if (!(await flush(tab, ops))) { resume = null; setMode(); }
  }

  function markText() {
    const found = window.workspaceComments.selection();
    if (!found) return;
    getSelection().removeAllRanges();
    commit([{ op: 'annot.add', type: options.mark, page: found.page, color: rgb(options.highlight), quads: found.quads }]);
  }

  // Values still in form fields have no step of their own: Undo writes them as a version and takes that version back, so Redo has them.
  async function step(way) {
    if (way === 'undo' ? undoable : redoable) { eventBus.dispatch('editingaction', { source: viewer, name: way }); return; }
    const target = tab;
    const typed = filling(target?.pdf);
    const read = target?.pdf;
    if (typed && (way === 'redo' || !(await flush(target)))) return;
    // A written version is still being read: taking it back before its pages are there would cross the two reads.
    if (typed && target.pdf !== read) await new Promise((resolve) => eventBus.on('pagesinit', resolve, { once: true }));
    if (typed || target?.doc[way === 'undo' ? 'canUndo' : 'canRedo']) window.workspaceApi[way](target.doc.token);
  }

  const send = (type, value) => eventBus.dispatch('switchannotationeditorparams', { source: viewer, type, value });
  const dispatch = (name) => eventBus.dispatch('editingaction', { source: viewer, name });

  function apply() {
    const params = lib.AnnotationEditorParamsType;
    if (tool === 'highlight') send(params.HIGHLIGHT_COLOR, options.highlight);
    if (tool === 'text') { send(params.FREETEXT_COLOR, options.ink); send(params.FREETEXT_SIZE, options.size); }
    if (tool === 'draw') {
      const marker = options.kind === 'marker';
      send(params.INK_COLOR, options.ink);
      send(params.INK_OPACITY, marker ? MARKER_OPACITY : 1);
      send(params.INK_THICKNESS, marker ? options.width * MARKER_WIDTH : options.width);
    }
    dot.style.background = options.highlight;
  }

  // A new choice is for the marks still to come. pdf.js applies it to the stroke being drawn and to the selected marks, so for Draw they
  // are let go first: the first call ends the stroke, which selects it, and the second lets it go.
  const choose = (key, value) => () => {
    options[key] = value;
    ui.closePanel();
    if (key === 'font') {
      for (const box of document.querySelectorAll('.freeTextEditor.selectedEditor')) { fonts.set(box.id, value); box.dataset.font = value; }
    } else if (tool === 'draw') { manager?.unselectAll(); manager?.unselectAll(); }
    if (key === 'mark') setMode();
    draw();
    apply();
  };

  // The eraser takes the mark under the pointer. It goes through the editor's own delete, so Undo brings the mark back.
  function erase(box) {
    const editor = manager?.getEditor(box.id);
    if (!editor) return;
    manager.setSelected(editor);
    manager.delete();
  }

  function sync() {
    const grid = !tool && document.body.classList.contains('tooling');
    pill.hidden = !(tab?.pdf || window.workspaceViewer.reloading()) || grid;
    pill.undo.disabled = !(undoable || filling(tab?.pdf) || tab?.doc.canUndo);
    pill.redo.disabled = !(redoable || (tab?.doc.canRedo && !filling(tab.pdf)));
    pill.clear.disabled = !tab?.marked;
  }

  const colourRow = (set, key, label) => ui.colours({ set, name: tool, label, current: options[key], pick: (value) => choose(key, value)(), redraw: draw });

  const choice = (name, title, key, value) => option(name, title, options[key] === value, choose(key, value));

  function draw() {
    const parts = [];
    if (tool === 'highlight') {
      parts.push(choice('highlight', 'Highlight', 'mark', 'highlight'), choice('underline', 'Underline', 'mark', 'underline'), choice('strike', 'Strike through', 'mark', 'strikeout'), el('span', 'sep'), colourRow(ui.HIGHLIGHT, 'highlight', 'Highlight colour'));
    }
    if (tool === 'sign') {
      parts.push(...window.workspaceSignature.bar());
    }
    if (tool === 'comment') {
      const all = option('comment', 'All comments', false, () => window.workspaceSidebar.open('comments'));
      all.removeAttribute('aria-pressed');
      all.title = 'All comments';
      parts.push(colourRow(ui.HIGHLIGHT, 'note', 'Comment colour'), el('span', 'sep'), all);
    }
    if (tool === 'draw') {
      const widths = group('Thickness', 'swatches');
      for (const width of WIDTHS) {
        const b = radio('thick', `${width} pt`, options.width === width, choose('width', width));
        const blob = el('i');
        blob.style.width = blob.style.height = `${width * 2 + 3}px`;
        b.append(blob);
        widths.append(b);
      }
      parts.push(choice('pen', 'Pen', 'kind', 'pen'), choice('marker', 'Marker', 'kind', 'marker'), el('span', 'sep'), colourRow(ui.INK, 'ink', 'Ink colour'), el('span', 'sep'), widths);
    }
    if (tool === 'text') {
      const resize = (by) => () => { options.size = Math.min(SIZES.max, Math.max(SIZES.min, options.size + by)); draw(); apply(); };
      const faces = group('Font', 'swatches');
      for (const name of FONTS) {
        const b = radio('face', name, options.font === name, choose('font', name));
        b.dataset.font = name;
        b.textContent = 'Aa';
        faces.append(b);
      }
      parts.push(action('minus', 'Smaller', resize(-1)), el('span', 'size', `${options.size} pt`), action('plus', 'Larger', resize(1)), el('span', 'sep'), colourRow(ui.INK, 'ink', 'Text colour'), el('span', 'sep'), faces);
    }
    bar.replaceChildren(...parts);
  }

  function watch(pdfViewer, bus, container, viewerLib) {
    viewer = pdfViewer;
    eventBus = bus;
    lib = viewerLib;
    const modes = { select: lib.AnnotationEditorType.STAMP, highlight: lib.AnnotationEditorType.HIGHLIGHT, draw: lib.AnnotationEditorType.INK, text: lib.AnnotationEditorType.FREETEXT, sign: lib.AnnotationEditorType.STAMP, eraser: lib.AnnotationEditorType.STAMP };
    const painting = () => tool === 'highlight' && options.mark === 'highlight';
    setMode = () => { viewer.annotationEditorMode = { mode: tool && (tool === 'highlight' ? painting() : tool !== 'comment') ? modes[tool] : lib.AnnotationEditorType.NONE }; };
    window.workspaceSignature.bind({ redraw: draw, cancel: () => setTool(null) });
    bar = el('div', 'optbar');
    bar.hidden = true;
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    dot = el('div', 'hdot');
    dot.hidden = true;
    rubber = el('div', 'ecur');
    rubber.innerHTML = icon('eraser');
    rubber.hidden = true;
    pill = el('div', 'editpill');
    pill.hidden = true;
    pill.addEventListener('mousedown', (e) => e.preventDefault());
    const everything = () => { dispatch('selectAll'); dispatch('delete'); };
    for (const [way, name, text, run] of [['undo', 'undo', `Undo (${label('undo')})`, () => step('undo')], ['redo', 'redo', `Redo (${label('redo')})`, () => step('redo')], ['clear', 'trash', 'Clear all', everything]]) {
      pill[way] = action(name, text, run);
      pill.append(pill[way]);
    }
    document.querySelector('.well').append(bar, pill);
    document.body.append(dot, rubber);
    new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const remember = ({ source }) => { if (typeof source?.unselectAll === 'function') manager = source; };
    eventBus.on('editingstateschanged', remember);
    eventBus.on('annotationeditorparamschanged', remember);

    // Over a page the highlighter is a dot of its colour, except over the words, where pdf.js's own cursor shows that a drag selects them.
    // A drag that began on the dot keeps it, wherever it goes, and a drag that began on a word keeps the words' cursor.
    container.addEventListener('pointermove', (e) => {
      const aim = painting() && !selecting && !!e.target.closest?.('.textLayer') && !e.target.closest('.textLayer span:not([role="img"])');
      dot.hidden = !(drawing || aim);
      if (!dot.hidden) dot.style.transform = `translate(${e.clientX - 9}px, ${e.clientY - 9}px)`;
    }, true);
    container.addEventListener('pointerleave', () => { if (!drawing) dot.hidden = true; });
    const fill = (e) => {
      const box = e.target.closest?.('.annotationLayer [data-element-id]');
      if (!box || !tab?.pdf) return;
      const owner = tab;
      const { pdf } = owner;
      if (!filled.has(pdf)) {
        filled.set(pdf, new Map());
        pdf.getCalculationOrderIds().then((ids) => { if (ids?.length) window.workspaceChanges.note(owner, CALCULATES); });
      }
      filled.get(pdf).set(box.dataset.elementId, Number(box.closest('.page').dataset.pageNumber));
      count();
    };
    for (const type of ['input', 'change', 'resetform']) container.addEventListener(type, fill, true);
    // pdf.js writes every list box in 9 points, whatever the file asks. Where the file leaves the size open the engine draws 12.
    eventBus.on('annotationlayerrendered', async ({ source }) => {
      const lists = source.div.querySelectorAll('.choiceWidgetAnnotation select[size]');
      if (!lists.length) return;
      const annotations = await source.pdfPage.getAnnotations();
      for (const list of lists) {
        const size = annotations.find((a) => a.id === list.dataset.elementId)?.defaultAppearanceData?.fontSize || 12;
        list.style.fontSize = `calc(${size}px * var(--total-scale-factor))`;
      }
    });
    container.addEventListener('pointerdown', (e) => {
      const left = painting() && e.button === 0;
      drawing = left && !dot.hidden;
      selecting = left && !drawing && !!e.target.closest?.('.textLayer span:not([role="img"])');
      if (selecting) document.body.dataset.selecting = '';
      // On a page with fields a press on the paper does not reach the editor's layer, which would have let go of the picked mark.
      if (tool === 'select' && e.target.closest?.('.page') && !e.target.closest('.annotationEditorLayer')) manager?.unselectAll();
    }, true);
    window.addEventListener('pointerup', () => {
      const erased = erasing ? window.workspaceComments.erasures() : [];
      drawing = selecting = erasing = false;
      delete document.body.dataset.selecting;
      if (erased.length) commit(erased);
    });
    container.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || e.target.closest?.('.cmark, .ccard')) return;
      if (tool === 'comment') window.workspaceComments.begin(e, rgb(options.note));
      else if (tool === 'highlight' && options.mark !== 'highlight') markText();
      else if (tool === 'sign' && window.workspaceSignature.place(viewer, e)) setTool('select');
    });
    container.addEventListener('pointerdown', (e) => {
      if (tool !== 'eraser' || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      erasing = true;
      const box = e.target.closest?.(EDITORS);
      if (box) erase(box);
      else window.workspaceComments.erase(e.clientX, e.clientY);
    }, true);
    container.addEventListener('pointerleave', () => { rubber.hidden = true; });
    container.addEventListener('pointermove', (e) => {
      rubber.hidden = tool !== 'eraser';
      if (!rubber.hidden) rubber.style.transform = `translate(${e.clientX - 5}px, ${e.clientY - 25}px)`;
      const box = erasing && document.elementFromPoint(e.clientX, e.clientY)?.closest(EDITORS);
      if (box) erase(box);
      else if (erasing) window.workspaceComments.erase(e.clientX, e.clientY);
    }, true);
    document.addEventListener('pointerdown', (e) => {
      if (ui.panelUp() && !e.target.closest('.palette, .sw.more')) { ui.closePanel(); draw(); }
    }, true);

    const tag = (node) => {
      if (node.nodeType !== 1) return;
      for (const box of node.matches(EDITORS) ? [node] : node.querySelectorAll(EDITORS)) {
        if (box.matches('.freeTextEditor')) {
          if (!fonts.has(box.id)) fonts.set(box.id, options.font);
          box.dataset.font = fonts.get(box.id);
        }
      }
      for (const remove of node.matches('.deleteButton') ? [node] : node.querySelectorAll('.deleteButton')) remove.innerHTML = icon('trash');
    };
    new MutationObserver((records) => { for (const r of records) r.addedNodes.forEach(tag); }).observe(container, { childList: true, subtree: true });
    const buttons = new Map();
    for (const [id, title, name] of TOOLS) {
      const b = el('button', 'tool');
      b.type = 'button';
      b.innerHTML = `${icon(name)}<span class="lbl">${title}</span>`;
      b.title = `${title} (${label(id)})`;
      b.setAttribute('aria-label', title);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.onclick = () => setTool(tool === id ? null : id);
      buttons.set(id, b);
      bind(id, () => { if (!tab?.pdf) return false; setTool(tool === id ? null : id); });
    }
    document.querySelector('.dock .tools').prepend(...buttons.values(), el('span', 'sep'));

    setTool = (next) => {
      if (next && !tab?.pdf) return;
      if (next) window.workspaceOrganise.leave();
      tool = next;
      window.workspaceSignature.leave();
      drawing = selecting = erasing = false;
      delete document.body.dataset.selecting;
      rubber.hidden = true;
      dot.hidden = true;
      ui.closePanel();
      for (const [id, b] of buttons) {
        b.classList.toggle('on', id === tool);
        b.setAttribute('aria-pressed', String(id === tool));
      }
      document.body.classList.toggle('tooling', !!tool);
      if (tool) document.body.dataset.tool = tool;
      else delete document.body.dataset.tool;
      setMode();
      window.workspaceComments.unpick();
      if (tool === 'eraser') manager?.unselectAll();
      if (tool) { apply(); draw(); } else container.focus();
      if (tool === 'sign') window.workspaceSignature.enter();
      bar.hidden = !tool || !bar.children.length;
    };
    bind('escape', () => {
      if (ui.panelUp()) { ui.closePanel(); draw(); return; }
      if (!tool) return false;
      setTool(null);
    });
    eventBus.on('editingstateschanged', ({ details }) => {
      undoable = !!details.hasSomethingToUndo;
      redoable = !!details.hasSomethingToRedo;
      if (details.hasSelectedEditor && tool === 'highlight') manager?.unselectAll();
      sync();
      setTimeout(() => { if (tab?.pdf) count(); });
    });
    eventBus.on('pagesinit', () => {
      if (resume && tab?.pdf) setTool(resume);
      resume = null;
    });
    // pdf.js puts the tool down when it loads another document.
    eventBus.on('pagesdestroy', () => {
      erasing = selecting = false;
      delete document.body.dataset.selecting;
      undoable = redoable = false;
      fonts.clear();
      ui.closePanel();
      if (resume && window.workspaceViewer.reloading()) { sync(); return; }
      tool = null;
      window.workspaceSignature.leave();
      for (const b of buttons.values()) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }
      document.body.classList.remove('tooling');
      delete document.body.dataset.tool;
      dot.hidden = rubber.hidden = true;
      bar.hidden = true;
      sync();
    });
  }

  window.workspaceAnnotate = {
    watch,
    colours,
    use: (next) => { tab = next; sync(); },
    sync,
    setLimit: (bytes) => { limit = bytes; },
    pending: (target) => !!target?.edited,
    held: () => (tab?.pdf ? held(tab.pdf) : 0),
    flush,
    commit,
    tool: () => tool,
    listen: (fn) => listeners.push(fn),
  };
})();
