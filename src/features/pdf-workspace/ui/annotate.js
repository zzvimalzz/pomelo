// SPDX-License-Identifier: AGPL-3.0-or-later
// The Select, Highlight, Draw, Text, Comment and Sign tools: buttons in the dock, an option bar for the tool in use, and the pdf.js annotation editor that does the drawing.
// What the editor holds is written to the file by flush(), before Save, the Pages grid or a copy. A classic script that adds window.workspaceAnnotate.
(() => {
  const { el, icon } = window.pomeloUi;
  const { label, bind } = window.workspaceKeys;
  const ui = window.pomeloMarkupBar;
  const { action } = ui;
  const MARKER_WIDTH = 6;
  const MARKER_OPACITY = 0.4;
  const { FONTS, fonts, entries, held, operations } = window.workspaceMarks;
  const { filling, values, forget } = window.workspaceFields;
  const TOO_LARGE = 'Saving changes to a file this large needs the PDF engine.';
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

  // pdf.js names the colours of the picker of a selected highlight; the option is a list of name=colour.
  const colours = ui.HIGHLIGHT.all.slice(0, 8).map(([name, value]) => `${name.toLowerCase()}=${value}`).join(',');

  function count() {
    tab.marked = !!tab.pdf && held(tab.pdf) > 0;
    tab.edited = tab.marked || filling(tab.pdf);
    for (const fn of listeners) fn();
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
        const ops = [...(await values(target.pdf)), ...(list.length ? await operations(target.pdf, list, lib.AnnotationEditorType) : []), ...extra];
        // Every field is back as the file has it.
        if (!ops.length) { forget(target.pdf); if (target === tab) count(); return true; }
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

  function draw() {
    bar.replaceChildren(...window.workspaceAnnotateBar.parts({ tool, options, choose, redraw: draw }));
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
    window.workspaceFields.watch(container, eventBus, { current: () => tab, changed: count });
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
      window.pomeloColourCard.close();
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
      window.pomeloColourCard.close();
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
