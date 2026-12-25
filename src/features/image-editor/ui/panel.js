// SPDX-License-Identifier: AGPL-3.0-or-later
// Which side panels are open, Layers on the left and Edit, Background, Text, Info or Shapes on the right, their buttons in the title row, and full screen. A tool
// that works on the picture hides the others, and Layers unless it is Markup, and gives them back. The one that moves the image
// of a backdrop leaves them as they are. A classic script that adds window.editorPanel.
(() => {
  const { bind, fill } = window.editorKeys;
  const api = window.editorApi;
  const $ = (id) => document.getElementById(id);
  const left = $('layers'), right = $('panel'), layersButton = $('layersbtn'), editButton = $('editbtn'), body = document.body;
  // Below this the window has room for one panel, and the right one takes the place of Layers.
  const wide = matchMedia('(min-width: 1100px)');

  // The other parts of the right panel that have a button of their own: the glyph and the name of each.
  const PARTS = { background: ['background', 'Background'], text: ['scan', 'Text'], info: ['info', 'Info'] };

  // side: the part the right panel has while no tool hides it, 'inner' (Edit), one of PARTS or null.
  // back: the tab of the Background panel, by the id of its view.
  let side = 'inner', layers = false, shapes = false, back = 'backview';
  let tool = null, off = false, leaveTool = null, placed = () => {};
  const slides = {
    left: window.pomeloSidePanel.create(left, { button: layersButton, closer: $('layersclose'), shut: () => { toggleLayers(); layersButton.focus({ preventScroll: true }); } }),
    right: window.pomeloSidePanel.create(right, { closer: $('editclose'), shut: () => { toggleEdit(); editButton.focus({ preventScroll: true }); } }),
  };

  const hides = () => tool && tool !== 'image';
  // The part of the right panel that is on show, or null.
  const rightPart = () => (!hides() ? side : tool === 'markup' && shapes && 'shapes') || null;
  const layersOpen = () => layers && (!hides() || tool === 'markup') && (wide.matches || !rightPart());

  function place() {
    const part = rightPart(), up = layersOpen();
    slides.right.set(!!part, part ? $(part) : undefined);
    slides.left.set(up);
    right.inert = off || !part;
    left.inert = off || !up;
    editButton.setAttribute('aria-pressed', String(part === 'inner'));
    for (const id of Object.keys(PARTS)) $(`${id}btn`).setAttribute('aria-pressed', String(part === id));
    placed();
  }
  const remember = () => api.setView({ panel: side === 'inner' });

  function showEdit() {
    side = 'inner';
    place();
    remember();
  }
  // These leave a tool that hides the panel, with what it changed.
  function toggleSide(part) {
    side = rightPart() === part ? null : part;
    if (tool) leaveTool();
    place();
  }
  function toggleEdit() {
    toggleSide('inner');
    remember();
  }
  function toggleLayers() {
    layers = !layersOpen();
    if (tool && tool !== 'markup') leaveTool();
    if (layers && !wide.matches) { if (tool) shapes = false; else side = null; }
    place();
  }
  fill(layersButton, 'layers', 'Layers', 'layers');
  fill(editButton, 'sliders', 'Edit', 'adjust');
  for (const [id, [glyph, text]] of Object.entries(PARTS)) {
    const button = $(`${id}btn`), closer = $(`${id}close`);
    fill(button, glyph, text, id);
    fill(closer, 'close', 'Hide panel');
    button.onclick = () => toggleSide(id);
    closer.onclick = () => { toggleSide(id); button.focus({ preventScroll: true }); };
    bind(id, () => toggleSide(id));
  }
  const backTabs = $('backtabs');
  function showBack(next) {
    $('backviews').dataset.turn = next === 'backview' ? 'prev' : 'next';
    back = next;
    for (const button of backTabs.children) {
      button.setAttribute('aria-checked', String(button.dataset.view === back));
      $(button.dataset.view).hidden = button.dataset.view !== back;
    }
    placed();
  }
  backTabs.addEventListener('click', (e) => { const button = e.target.closest('button'); if (button && button.dataset.view !== back) showBack(button.dataset.view); });
  layersButton.onclick = toggleLayers;
  editButton.onclick = toggleEdit;
  bind('layers', toggleLayers);
  bind('panel', toggleEdit);
  wide.addEventListener('change', place);

  // view: the remembered view. leave(): ends the tool in use and keeps what it changed. placed(): a panel may have opened or shut.
  function start(view, { leave, placed: told }) {
    side = view.panel === false ? null : 'inner';
    leaveTool = leave;
    placed = told;
    slides.left.still(() => slides.right.still(place));
  }

  // In CSS pixels: only the very top of the screen brings the title row down, not the way to the buttons in the corners of the well.
  const TOP_EDGE = 4;
  const isFull = () => body.classList.contains('full');
  function paintFullScreen(on) {
    body.classList.toggle('full', on);
    body.classList.remove('reveal-top');
    fill($('fullscreen'), on ? 'shrink' : 'expand', on ? 'Exit full screen' : 'Full screen', 'fullScreen');
  }
  $('fullscreen').onclick = () => api.fullScreen(!isFull());
  api.onFullScreen(paintFullScreen);
  paintFullScreen(false);
  document.addEventListener('pointermove', (e) => { if (isFull()) body.classList.toggle('reveal-top', e.clientY < TOP_EDGE || !!e.target.closest('.titlerow')); });
  document.documentElement.addEventListener('mouseleave', () => body.classList.remove('reveal-top'));
  bind('fullScreen', () => api.fullScreen(!isFull()));

  window.editorPanel = {
    start, isFull, showEdit, toggleEdit, layersOpen,
    editOpen: () => rightPart() === 'inner',
    shapesOpen: () => rightPart() === 'shapes',
    cutOutOpen: () => rightPart() === 'background' && back === 'cutview',
    backdropOpen: () => rightPart() === 'background' && back === 'backview',
    showBackdrop() { showBack('backview'); backTabs.children[0].focus({ preventScroll: true }); },
    textOpen: () => rightPart() === 'text',
    infoOpen: () => rightPart() === 'info',
    setShapes(on) { shapes = on; place(); },
    // Whether Shapes can open without taking the place of Layers.
    roomForShapes: () => wide.matches || !layersOpen(),
    setTool(next) { tool = next; place(); },
    // With no picture that can be shown there is nothing for the panels to change.
    setOff(on) { off = on; for (const panel of [left, right]) panel.classList.toggle('off', on); place(); },
  };
})();
