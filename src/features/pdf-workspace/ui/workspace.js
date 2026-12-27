// SPDX-License-Identifier: AGPL-3.0-or-later
// The workspace page: asks the main process which documents the window was opened for, keeps one tab for each, and shows the tab
// on show in the one viewer. A tab that is not on show keeps its pdf.js document but holds no drawn pages. It also carries the
// Save button and the questions about unsaved changes.
(async () => {
  performance.mark('scripts');
  if (new URLSearchParams(location.search).has('solid')) document.documentElement.classList.add('solid');
  const viewer = window.workspaceViewer;
  const failure = document.getElementById('failure');
  const name = document.getElementById('docname');
  const line = document.getElementById('nameline');
  const dot = document.getElementById('docdot');
  const savedNote = document.getElementById('docsaved');
  const saveButton = document.getElementById('savebtn');
  const { choose, askSigned, chooseFormat, isOpen } = window.workspaceDialogs;
  const SIGNED_NOTE = 'This document is signed. Pomelo adds your changes after the signed part, so what you replace or delete can still be found in the file. It does not check signatures.';
  const REPAIRED_NOTE = 'Pomelo repaired this PDF. Save it to keep the repaired version.';
  const REPAIR_FAILED_NOTE = 'Pomelo could not repair this PDF.';
  const noteArea = window.pomeloUi.el('div', 'docnotes');
  noteArea.setAttribute('role', 'status');
  document.querySelector('.well').append(noteArea);
  const tabStrip = window.pomeloTabs.create(document.getElementById('tabs'));
  const tabs = [];
  let active = null;
  let turn = 0;

  // The loading task owns the document's memory: a document proxy has no destroy of its own.
  const release = (pdf) => pdf?.loadingTask.destroy();
  const find = (token) => tabs.find((t) => t.doc.token === token);
  const changed = (tab) => !!tab && (tab.doc.dirty || window.workspaceAnnotate.pending(tab));

  let told = false;
  function drawTabs() {
    line.hidden = tabs.length > 1;
    tabStrip.render(tabs.map((t) => ({ ...t.doc, dirty: changed(t) })), active?.doc.token);
    dot.hidden = saveButton.hidden = !changed(active);
    const unsaved = tabs.some(changed);
    if (unsaved !== told) window.workspaceApi.setUnsaved((told = unsaved));
    window.workspaceAnnotate.sync();
    drawNotes();
  }

  // The lines of information of the tab on show. Each is said once in a tab and stays until it is closed.
  let drawnNotes = '';
  function drawNotes() {
    const open = [...(active?.notes ?? [])].filter(([, shown]) => shown).map(([text]) => text);
    const key = JSON.stringify([active?.doc.token, open]);
    if (key === drawnNotes) return;
    drawnNotes = key;
    const owner = active;
    noteArea.replaceChildren(...open.map((text) => {
      const row = window.pomeloUi.el('div', 'docnote');
      const closer = window.pomeloUi.el('button');
      closer.type = 'button';
      closer.title = 'Close';
      closer.setAttribute('aria-label', 'Close');
      closer.innerHTML = window.pomeloUi.icon('close');
      closer.onclick = () => { owner.notes.set(text, false); drawNotes(); };
      row.append(window.pomeloUi.el('span', '', text));
      const action = owner.noteActions.get(text);
      if (action) {
        const run = window.pomeloUi.el('button', 'btn primary', action.label);
        run.type = 'button';
        run.onclick = () => { owner.notes.set(text, false); drawNotes(); action.run(); };
        row.append(run);
      }
      row.append(closer);
      return row;
    }));
  }

  function note(tab, text, action) {
    if (!tab || tab.notes.has(text)) return;
    tab.notes.set(text, true);
    if (action) tab.noteActions.set(text, action);
    drawNotes();
  }

  // Asks the PDF engine for a change, and first asks the person about one the signatures of the file have something to say about.
  // Resolves the result, { stop: 'cancelled' } for a no, or { stop: 'copied' } when the change was wanted only in a copy.
  async function applyChange(token, ops) {
    let result = await window.workspaceApi.apply(token, ops);
    if (result?.stop === 'signed') {
      const answer = await askSigned(result.rule);
      if (!answer) return { stop: 'cancelled' };
      result = await window.workspaceApi.apply(token, ops, result.rule);
      if (answer === 'copy' && result?.info) return moveToCopy(token);
    }
    if (result?.signed) note(find(token), SIGNED_NOTE);
    return result;
  }

  // The document holds a change that belongs in a new file: it is saved as one, and the document goes back to what it was.
  async function moveToCopy(token) {
    const saved = await window.workspaceApi.saveAs(token, true).catch(() => null);
    if (saved?.copied) close(token);
    // An answer without `copied` that has the document's state means the person chose the document's own file.
    else if (!saved?.info || 'copied' in saved) await window.workspaceApi.undo(token);
    return { stop: 'copied' };
  }

  function showFailure(tab) {
    window.workspaceOrganise.leave();
    window.workspaceDock.hide();
    viewer.thaw();
    viewer.clear();
    window.workspaceProperties.show(null);
    failure.textContent = tab.error === 'locked' ? 'This file is password-protected' : 'This file is damaged or is not a PDF';
    if (tab.error === 'locked') {
      const unlock = window.pomeloUi.el('button', 'btn primary', 'Unlock');
      unlock.onclick = () => { tab.error = null; display(tab); };
      failure.append(unlock);
    } else if (!tab.repairTried) {
      offerRepair(tab);
    } else if (tab.repairTried === 'applied') {
      giveUpRepair(tab);
    }
    failure.hidden = false;
  }

  // The PDF engine reads many files pdf.js cannot, so a file with at least one page for the engine can be offered a repair: the engine's
  // version of it becomes the next version of the document, which is saved like any other change.
  async function offerRepair(tab) {
    const found = await window.workspaceApi.properties(tab.doc.token).catch(() => null);
    if (!found?.facts?.pageCount || active !== tab || tab.error !== 'damaged' || failure.hidden) return;
    const button = window.pomeloUi.el('button', 'btn primary', 'Repair');
    button.onclick = async () => {
      button.disabled = true;
      if (!(await repair(tab))) button.disabled = false;
    };
    failure.append(window.pomeloUi.el('span', '', 'Do you want to try to repair this PDF?'), button);
  }

  async function repair(tab) {
    tab.repairTried = 'applied';
    const result = await window.workspaceChanges.apply(tab.doc.token, [{ op: 'repair' }]).catch(() => null);
    if (!result?.info) tab.repairTried = 'failed';
    else if (tab.repairTried === 'applied') note(tab, REPAIRED_NOTE);
    return !!result?.info;
  }

  // pdf.js rebuilds a file whose cross-reference table is missing or misplaced, and in a large one it can find only some of the pages
  // without saying so (18 608 of 40 000 in a 500 MB file), so the engine is asked how many there are.
  async function checkPageCount(tab) {
    const found = await window.workspaceApi.properties(tab.doc.token).catch(() => null);
    const counted = found?.facts?.pageCount;
    const shown = tab.pdf?.numPages;
    if (!(counted > shown)) return;
    const n = (v) => v.toLocaleString('en-GB');
    note(tab, `This PDF is damaged, and only ${n(shown)} of its ${n(counted)} pages are shown. Do you want to try to repair this PDF?`, { label: 'Repair', run: () => repair(tab) });
  }

  // Some files the engine reads without fault still fail in pdf.js, so a repair that leaves the pages unreadable is taken back.
  async function giveUpRepair(tab) {
    tab.repairTried = 'failed';
    tab.notes.delete(REPAIRED_NOTE);
    await window.workspaceApi.undo(tab.doc.token);
    note(tab, REPAIR_FAILED_NOTE);
  }

  // The pages are read again from the revision the main process now has, in the place the tab was left.
  function reopen(tab) {
    if (tab === active && tab.shown) { tab.left = viewer.where(); viewer.freeze(); viewer.clear(); }
    tab.shown = false;
    release(tab.pdf);
    tab.pdf = null;
    tab.edited = false;
    tab.error = null;
    if (tab === active) display(tab);
  }

  // What a tab has open at the sides is its own: the pages panel on the left, and Links or Document on the right. Search belongs to a find
  // and Signatures to the Sign tool, which both end when the tab is left, so neither is kept. A tab not seen before has the right closed
  // and the left as it is.
  const sidesNow = () => ({ rail: window.workspaceSidebar.state(), right: window.workspaceSide.state() === 'links' ? 'links' : window.workspaceProperties.isOpen() ? 'doc' : null });
  let arriving = null;
  function arrange(tab) {
    const want = tab.sides;
    if (want) window.workspaceSidebar.want(want.rail);
    const panels = document.querySelectorAll('.panel');
    for (const p of panels) p.classList.add('still');
    if (want?.right === 'links') window.workspaceSide.open('links'); else window.workspaceSide.shutTab('links');
    window.workspaceProperties.set(want?.right === 'doc');
    document.body.getBoundingClientRect();
    for (const p of panels) p.classList.remove('still');
  }

  function put(tab) {
    window.workspaceOrganise.use(tab);
    window.workspaceAnnotate.use(tab);
    viewer.show(tab.pdf, tab.left);
    tab.shown = true;
    window.workspaceProperties.show(tab);
    if (arriving === tab) { arriving = null; arrange(tab); }
  }

  async function display(tab) {
    const mine = ++turn;
    failure.hidden = true;
    if (tab.error) { showFailure(tab); return; }
    if (tab.pdf) { put(tab); return; }
    viewer.clear();
    let pdf;
    try {
      pdf = await viewer.openDocument(tab.doc);
      // pdf_viewer only logs a first page it cannot load, and the window would stay empty.
      await pdf.getPage(1);
      performance.mark('document');
    } catch (e) {
      release(pdf);
      if (mine === turn && tabs.includes(tab)) {
        tab.error = e && e.name === 'PasswordException' ? 'locked' : 'damaged';
        showFailure(tab);
      }
      return;
    }
    if (!tabs.includes(tab)) { release(pdf); return; }
    tab.pdf = pdf;
    if (mine === turn) put(tab);
    if (tab.doc.rebuilt && !tab.repairTried) checkPageCount(tab);
  }

  function showName(tab) {
    name.textContent = tab.doc.name;
    document.title = `${tab.doc.name} - Pomelo`;
  }

  // The editor draws nothing for a tab that was left and comes back, so markup still held for the tab is written before it is left.
  async function activate(tab) {
    if (tab === active) return;
    if (active && !(await window.workspaceAnnotate.flush(active))) return;
    if (tab === active) return;
    if (active) active.sides = sidesNow();
    arriving = tab;
    if (active?.shown) {
      active.left = viewer.where();
      active.shown = false;
    }
    window.workspaceOrganise.leave();
    viewer.thaw();
    active = tab;
    showName(tab);
    savedNote.classList.remove('on');
    window.workspaceProperties.show(null);
    drawTabs();
    display(tab);
  }

  function add(doc) {
    const tab = { doc, pdf: null, left: {}, shown: false, error: null, notes: new Map(), noteActions: new Map() };
    tabs.push(tab);
    return tab;
  }

  function close(token) {
    const at = tabs.findIndex((t) => t.doc.token === token);
    if (at < 0) return;
    const [tab] = tabs.splice(at, 1);
    window.workspaceApi.close(token);
    if (tab === active) {
      active = null;
      if (tabs.length) activate(tabs[Math.min(at, tabs.length - 1)]);
    } else drawTabs();
    release(tab.pdf);
  }

  // Saves the tab's document over its file, or as a copy. The first save over a file asks once whether to replace it. A copy is opened
  // in a tab and this document is closed, unless the window is closing (`closing`). Resolves the token of the document that now holds
  // what was saved (the copy's, after a copy), or null when it was not done (the user said no, or the main process said why in the corner
  // notice).
  async function save(tab, copy = false, closing = false) {
    if (!(await window.workspaceAnnotate.flush(tab))) return null;
    const { token, name: file } = tab.doc;
    if (!copy && tab.doc.rewrote) {
      const answer = await askSigned('rewrite');
      if (!answer) return null;
      if (answer === 'copy') return save(tab, true, closing);
      tab.replaceAsked = true;
    } else if (!copy && !tab.replaceAsked) {
      const answer = await choose('Replace the original?', `Save over ${file}, or keep it as it is and save a copy.`, [{ label: 'Cancel', value: null }, { label: 'Save a copy', value: 'copy' }, { label: 'Replace', value: 'replace', primary: true }]);
      if (!answer) return null;
      if (answer === 'copy') return save(tab, true, closing);
      tab.replaceAsked = true;
    }
    const result = await (copy ? window.workspaceApi.saveAs(token, !closing) : window.workspaceApi.save(token));
    if (result?.stop === 'changed') {
      const answer = await choose(`${file} was changed by another program.`, '', [{ label: 'Cancel', value: null }, { label: 'Reload', value: 'reload' }, { label: 'Save a copy', value: 'copy', primary: true }]);
      if (answer === 'reload') await window.workspaceApi.reload(token);
      return answer === 'copy' ? save(tab, true, closing) : null;
    }
    if (!result || result.stop) return null;
    if (result.copied) close(token);
    if (!copy && tab === active) {
      savedNote.textContent = 'Saved';
      savedNote.classList.add('on');
      clearTimeout(tab.savedTimer);
      tab.savedTimer = setTimeout(() => savedNote.classList.remove('on'), 1400);
    }
    return result.copyToken ?? token;
  }

  // Asks which format, then converts the tab's file, which the converter reads from disk: changes are saved first, and a copy made for
  // that is the file converted.
  async function convert(tab) {
    const targets = await window.workspaceApi.convertTargets(tab.doc.token);
    const to = targets.length ? await chooseFormat(targets) : null;
    if (!to) return;
    let token = tab.doc.token;
    if (changed(tab)) {
      const answer = await choose('Save your changes before converting?', '', [{ label: 'Cancel', value: null }, { label: 'Save a copy', value: 'copy' }, { label: 'Save', value: 'save', primary: true }]);
      token = answer && await save(tab, answer === 'copy');
      if (!token) return;
    }
    window.workspaceApi.convert(token, to);
  }

  async function flatten() {
    if (!(await window.workspaceApi.engine()) && !(await window.workspaceDialogs.engineCard())) return;
    const answer = await choose('Flatten all annotations?', 'Highlights, drawings and text boxes become part of the pages and can no longer be edited. Comments are removed. You can undo this until you save.', [{ label: 'Cancel', value: null }, { label: 'Flatten', value: true, primary: true }]);
    if (answer) window.workspaceAnnotate.commit([{ op: 'annot.flatten' }]);
  }

  // Resolves true when the tab's changes are saved or given up, false when the user cancels or saving fails.
  async function settle(tab) {
    const answer = await choose(`Save changes to ${tab.doc.name}?`, '', [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'discard' }, { label: 'Save', value: 'save', primary: true }]);
    return answer === 'discard' || (answer === 'save' && save(tab, false, true));
  }

  async function closeTab(token) {
    const tab = find(token);
    if (tab && (!changed(tab) || await settle(tab))) close(token);
  }

  window.workspaceChanges = { apply: applyChange, note };
  function moveTab(from, to, { ms, slowest }) {
    tabs.splice(to, 0, ...tabs.splice(from, 1));
    drawTabs();
    window.workspaceApi.tabMoved(ms, slowest, tabs.length);
  }
  tabStrip.bind({ select: (token) => activate(find(token)), close: closeTab, move: moveTab });
  window.workspaceAnnotate.listen(drawTabs);
  name.onclick = () => window.workspaceProperties.open();
  saveButton.title = `Save (${window.workspaceKeys.label('save')})`;
  saveButton.onclick = () => active && save(active);
  window.workspaceKeys.bind('save', () => { if (!changed(active)) return false; save(active); });
  window.workspaceKeys.bind('saveCopy', () => { if (!active) return false; save(active, true); });
  window.workspaceDock.setMore([
    { text: 'Convert to…', arrow: true, run: () => active && convert(active) },
    { text: 'Flatten annotations…', run: () => active && flatten() },
    { text: 'Save a copy', key: 'saveCopy', run: () => active && save(active, true) },
  ]);

  window.workspaceApi.onChanged(({ reload, ...doc }) => {
    const tab = find(doc.token);
    if (!tab) return;
    tab.doc = doc;
    if (tab === active) showName(tab);
    drawTabs();
    if (reload) reopen(tab);
    else if (tab === active && tab.shown) { window.workspaceProperties.show(tab); window.workspaceOrganise.use(tab); }
  });

  // The window was asked to close while a document has changes: each of those is asked about in turn, and the window goes only when
  // none was cancelled.
  let leaving = false;
  window.workspaceApi.onClosing(async () => {
    if (leaving || isOpen()) return;
    leaving = true;
    let go = true;
    try {
      for (const tab of tabs.filter(changed)) {
        await activate(tab);
        // A tab whose markup could not be written stays on show, and a card has said why.
        go = tab === active && await settle(tab);
        if (!go) break;
      }
    } finally {
      leaving = false;
    }
    if (go) window.workspaceApi.closeWindow();
  });

  // Files opened while the window is still starting wait for it, so none is lost between the first state and this listener.
  const ready = (async () => {
    const { documents, dock, view, saveLimit } = await window.workspaceApi.state();
    window.workspaceAnnotate.setLimit(saveLimit);
    window.pomeloColourCard.setUp({ recent: window.workspaceApi.recentColours });
    document.querySelector('.well').dataset.dock = dock;
    await viewer.start(document.getElementById('scroller'), document.getElementById('viewer'), view);
    for (const doc of documents) add(doc);
    if (tabs.length) activate(tabs[0]);
  })();

  // The first of the files just opened is shown, unless a card is asking something about the one on show.
  window.workspaceApi.onOpened((docs) => ready.then(() => {
    const shown = docs.map((doc) => find(doc.token) ?? add(doc));
    drawTabs();
    if (shown.length && !window.workspaceDialogs.isOpen()) activate(shown[0]);
  }));
})();
