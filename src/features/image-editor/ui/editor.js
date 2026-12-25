// SPDX-License-Identifier: AGPL-3.0-or-later
// The editor page: asks the main process which pictures the window was opened for, reads the pixels of each, keeps one tab for each and
// shows the tab on show in the well. It also runs the tool switch of the panel, and the edits and their history.
(async () => {
  performance.mark('scripts');
  if (new URLSearchParams(location.search).has('solid')) document.documentElement.classList.add('solid');
  const api = window.editorApi;
  const view = window.editorView;
  const geometry = window.editorGeometry;
  const panels = window.editorPanel;
  const { bind, fill, label } = window.editorKeys;
  const { el } = window.pomeloUi;
  const { images } = window.editorMarks;
  const $ = (id) => document.getElementById(id);
  const name = $('imgname');
  const line = $('nameline');
  const dot = $('imgdot');
  const savedNote = $('imgsaved');
  const saveButton = $('savebtn');
  const undoButton = $('undo');
  const redoButton = $('redo');
  const compare = $('compare');
  const tabStrip = window.pomeloTabs.create($('tabs'));
  const tabs = [];
  let active = null;

  const state = await api.state();
  const piece = state.piece;

  const find = (token) => tabs.find((t) => t.token === token);

  const resetButton = $('cropreset');

  const edited = (g) => ({ ...active.edit, geometry: { ...g, crop: geometry.tidy(g.crop) } });
  const crop = window.editorCrop.create({
    tab: () => active,
    live: (g) => { active.edit = edited(g); view.redraw(); paintGeometry(); },
    commit: (g, key) => commit(edited(g), key),
  });

  const redact = window.editorRedact.create({
    tab: () => active,
    live: (items) => { active.edit = { ...active.edit, redact: items }; view.redraw(); },
    commit: (items, key) => commit({ ...active.edit, redact: items }, key, null, true),
    restore: (items) => commit({ ...active.edit, redact: items }, null),
  });

  const markup = window.editorMarkup.create({
    tab: () => active,
    live: (marks) => { active.edit = { ...active.edit, marks }; view.redraw(); },
    commit: (marks, key) => commit({ ...active.edit, marks }, key, null, true),
    restore: (marks) => commit({ ...active.edit, marks }, null),
    painted: () => layers.paint(),
  });
  const layers = window.editorLayers.create({ tab: () => active, markup, open: () => tools.start('markup'), addImages, sample: view.sample, took: api.took });

  const cutOut = window.editorCutOut.create({
    tab: () => active,
    live: (cutout) => { active.edit = { ...active.edit, cutout }; view.redraw(); },
    commit: (cutout, key) => commit({ ...active.edit, cutout }, key, null, true),
  });
  const reader = window.editorReadText.create({ tab: () => active });
  const details = window.editorDetails.create({ tab: () => active, commit: (changes, key) => commit({ ...active.edit, details: changes }, key) });

  const adjust = window.editorAdjust.create({
    tab: () => active,
    live: (patch) => { active.edit = { ...active.edit, ...patch }; view.redraw(); adjust.paint(); },
    commit: (edit, key) => commit(edit, key),
    sample: view.sample,
    open: new Set(state.view.sections ?? ['light', 'colour']),
    remember: (sections) => api.setView({ sections }),
  });
  const presets = window.editorPresets.create({
    tab: () => active,
    live: (patch) => { active.edit = { ...active.edit, ...patch }; view.redraw(); presets.paint(); },
    commit: (edit, key) => commit(edit, key),
    sample: view.sample,
    fade: () => view.crossfade(180),
    kept: { ...state.view.looks },
    mine: state.view.mine ?? [],
    remember: api.setView,
  });
  const settleEdits = () => { layers.settle(); crop.settle(); markup.settle(); redact.settle(); cutOut.settle(); adjust.settle(); presets.settle(); };

  function paintGeometry() {
    resetButton.disabled = !active || geometry.isNeutral(active.edit.geometry);
    crop.paint();
  }

  function refresh() {
    const history = active?.history;
    undoButton.disabled = !history?.canUndo();
    redoButton.disabled = !history?.canRedo();
    compare.disabled = !history || history.isNeutral();
    paintGeometry();
    markup.paint();
    redact.paint();
    cutOut.paint();
    adjust.paint();
    presets.paint();
    reader.paint();
    details.paint();
    const changed = !!history?.dirty();
    dot.hidden = saveButton.hidden = !changed;
    saveButton.textContent = active && window.editorSaving.onlyCopy(active) ? 'Save a copy' : 'Save';
    saveButton.title = `${saveButton.textContent} (${label('save')})`;
    line.hidden = tabs.length > 1;
    name.textContent = active?.name ?? '';
    tabStrip.render(tabs.map((t) => ({ token: t.token, name: t.name, dirty: t.history.dirty() })), active?.token);
    if (active && changed !== active.reported) { active.reported = changed; api.setDirty(active.token, changed); }
  }

  // The pixels come in pieces, so no single message holds either process for long. The main process lets go of its copy when told.
  async function read(info) {
    const pixels = new Uint8Array(info.width * info.height * 4);
    for (let at = 0; at < pixels.length; at += piece) pixels.set(await api.pixels(info.token, at, Math.min(at + piece, pixels.length)), at);
    await api.pixelsDone(info.token);
    return pixels;
  }

  // Asks for pictures and puts them on the one on show. No more of their pixels are kept than its longer side can show.
  async function addImages() {
    const tab = active;
    if (!tab?.texture) return false;
    const added = await api.addImages(), started = performance.now();
    for (const info of added) {
      const pixels = new ImageData(new Uint8ClampedArray((await read(info)).buffer), info.width, info.height);
      const k = Math.min(1, Math.max(tab.width, tab.height) / Math.max(info.width, info.height)), side = (v) => Math.max(1, Math.round(v * k));
      images.set(info.token, await createImageBitmap(pixels, { resizeWidth: side(info.width), resizeHeight: side(info.height), resizeQuality: 'high' }));
      tab.images.push(info.token);
    }
    if (!tabs.includes(tab)) forget(tab);
    if (!added.length || !tabs.includes(tab)) return false;
    api.took('images added', performance.now() - started, added.length);
    if (active !== tab) await activate(tab);
    markup.addImages(added);
    return true;
  }
  function forget(tab) {
    for (const token of tab.images) { images.get(token).close(); images.delete(token); }
    tab.images = [];
  }

  // Shows a tab once its pixels are here; a tab that was closed or replaced as the one on show meanwhile is left alone.
  async function activate(tab) {
    settleEdits();
    active = tab;
    $('inner').inert = false;
    tools.begin();
    savedNote.classList.remove('on');
    refresh();
    await tab.loading;
    if (active !== tab || !tabs.includes(tab)) return;
    const first = !tabs.some((t) => t.shownBefore);
    tab.shownBefore = true;
    if (first) performance.mark('pixels');
    view.show(tab, first ? 'first' : 'switch');
    if (first) requestAnimationFrame(() => { performance.mark('first picture'); api.timings(window.pomeloUi.times()); });
    adjust.edited();
    presets.edited();
    layers.paint();
    cutOut.paint();
    reader.paint();
  }

  function close(token) {
    const tab = find(token);
    if (!tab) return;
    const at = tabs.indexOf(tab);
    tabs.splice(at, 1);
    view.dispose(tab);
    forget(tab);
    api.close(token);
    if (active === tab) {
      active = null;
      if (tabs.length) activate(tabs[Math.min(at, tabs.length - 1)]);
      else view.show(null);
    }
    refresh();
  }

  function add(info) {
    const history = window.editorModel.createHistory();
    const tab = { ...info, history, edit: history.current(), reported: false, replaceAsked: false, saving: false, pixels: null, images: [], found: {}, info: null, reading: false, mask: null, cutting: null, texture: null, view: { fit: true, zoom: 1, panX: 0, panY: 0 }, shownBefore: false };
    tab.loading = read(info).then((pixels) => { tab.pixels = pixels; }, () => close(info.token));
    tabs.push(tab);
    return tab;
  }

  function open(infos) {
    const shown = infos.map((info) => find(info.token) ?? add(info));
    if (shown.length) activate(shown[shown.length - 1]);
  }

  // A crop drag ends, a frame still easing to a new shape arrives, and a slider moved with the keys is done, before the next change
  // starts from it.
  const ready = () => { settleEdits(); return !!active?.texture && !window.pomeloCard.isOpen(); };

  // Changes with the same key in a row fold into one undo step.
  function commit(edit, key, how, keep) {
    view.change(() => { active.history.commit(edit, key, keep); active.edit = active.history.current(); }, how);
    refresh();
  }
  const turn = (dir) => { if (ready()) commit({ ...active.edit, geometry: geometry.rotate(active.edit.geometry, dir) }, 'rotate', { turn: dir }); };
  const flip = (axis) => { if (ready()) commit({ ...active.edit, geometry: geometry.flip(active.edit.geometry, axis) }, `flip-${axis}`, { flip: axis }); };
  const resetAll = () => { if (ready()) commit(window.editorModel.neutral(), null); };
  // Kept for the life of the window, so edits can be carried from one picture to another.
  let copied = null;
  const copyEdits = () => { if (ready()) copied = window.editorModel.copy(active.edit); };
  const pasteEdits = () => { if (copied && ready()) commit(window.editorModel.paste(active.edit, copied), null); };
  function step(way) {
    if (!ready()) return;
    view.change(() => { active.history[way](); active.edit = active.history.current(); });
    refresh();
  }

  fill(undoButton, 'undo', 'Undo', 'undo');
  fill(redoButton, 'redo', 'Redo', 'redo');
  undoButton.onclick = () => step('undo');
  redoButton.onclick = () => step('redo');
  bind('undo', () => (active ? step('undo') : false));
  bind('redo', () => (active ? step('redo') : false));
  bind('copyEdits', () => (active ? copyEdits() : false));
  bind('pasteEdits', () => (active ? pasteEdits() : false));
  bind('rotateLeft', () => (active ? turn(-1) : false));
  bind('rotateRight', () => (active ? turn(1) : false));
  bind('compare', () => { if (compare.disabled) return false; view.setCompare(true); });
  window.addEventListener('keyup', (e) => { if (e.key === '\\') view.setCompare(false); });

  const resetCrop = () => { if (ready()) commit({ ...active.edit, geometry: geometry.neutral() }, null); };
  const tools = window.editorTools.create({ crop, markup, redact, tab: () => active, turn, flip, resetCrop, closeMenu: () => closeMenu() });

  const { save, settle } = window.editorSaving.create({
    piece, qualities: state.quality, tabs, active: () => active, settleEdits, close,
    saved: (tab) => { tab.history.markSaved(); tab.edit = tab.history.current(); details.saved(tab); refresh(); },
  });

  async function closeTab(token) {
    const tab = find(token);
    if (tab && (!tab.history.dirty() || await settle(tab))) close(token);
  }

  function moveTab(from, to, { ms, slowest }) {
    tabs.splice(to, 0, ...tabs.splice(from, 1));
    refresh();
    api.took('tab moved', ms, tabs.length, slowest);
  }
  tabStrip.bind({ select: (token) => { const tab = find(token); if (tab && tab !== active) activate(tab); }, close: closeTab, move: moveTab });

  saveButton.onclick = () => active && save(active);
  bind('save', () => (active?.history.dirty() ? save(active) : false));
  bind('saveCopy', () => (active ? save(active, true) : false));

  // The window was asked to close while a picture has changes: each of those is asked about in turn, and the window goes only when none
  // was cancelled.
  let leaving = false;
  api.onClosing(async () => {
    if (leaving || window.pomeloCard.isOpen()) return;
    leaving = true;
    let go = true;
    for (const tab of tabs.filter((t) => t.history.dirty())) {
      await activate(tab);
      if (!(go = await settle(tab))) break;
    }
    leaving = false;
    if (go) api.closeWindow();
  });

  const more = $('more');
  const menu = $('mmenu');
  fill(more, 'more', 'More');
  more.setAttribute('aria-haspopup', 'menu');
  let pasteItem = null;
  const { toggle, close: closeMenu } = window.editorMenu.create(menu, () => { pasteItem.disabled = !copied; });
  more.onclick = () => toggle(more);
  for (const [text, keyId, run] of [['Save a copy…', 'saveCopy', () => active && save(active, true)], ['Copy edits', 'copyEdits', copyEdits], ['Paste edits', 'pasteEdits', pasteEdits], ['Reset all', null, resetAll], [], ['Show in folder', null, () => active && api.showInFolder(active.token)]]) {
    if (!run) { menu.append(el('hr')); continue; }
    const item = el('button', 'mi');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.append(el('span', '', text));
    if (keyId) item.append(el('kbd', '', label(keyId)));
    item.onclick = () => { closeMenu(); run(); };
    if (keyId === 'pasteEdits') pasteItem = item;
    menu.append(item);
  }

  const PANEL_TOOLS = ['adjust', 'presets'];
  const switcher = $('tools');
  const views = $('views');
  let tool = 'adjust';
  function setTool(next) {
    tools.end(true);
    panels.showEdit();
    if (next === tool) return;
    views.dataset.turn = PANEL_TOOLS.indexOf(next) > PANEL_TOOLS.indexOf(tool) ? 'next' : 'prev';
    tool = next;
    for (const button of switcher.children) button.setAttribute('aria-checked', String(button.dataset.tool === tool));
    for (const t of PANEL_TOOLS) $(`view-${t}`).hidden = t !== tool;
    if (tool === 'adjust') adjust.edited();
    presets.paint();
  }
  switcher.addEventListener('click', (e) => { const button = e.target.closest('button'); if (button) setTool(button.dataset.tool); });
  for (const id of PANEL_TOOLS) bind(id, () => (panels.editOpen() && tool === id ? panels.toggleEdit() : setTool(id)));

  panels.start(state.view, { leave: () => tools.end(true), placed: () => { layers.paint(); cutOut.paint(); reader.paint(); details.paint(); } });
  // A new window comes up before its first picture has been read, so there may be none yet, and the panel has nothing to change.
  $('inner').inert = !state.images.length;
  refresh();
  open(state.images);
  api.onOpened(open);
})();
