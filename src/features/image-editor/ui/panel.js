// SPDX-License-Identifier: AGPL-3.0-or-later
// Which side panels are open, Layers on the left and Edit, Text, Info or Shapes on the right, their buttons in the title row, and full screen. A tool
// that works on the picture hides the others, and Layers unless it is Markup, and gives them back. A classic script that adds window.editorPanel.
(() => {
  const { bind, fill } = window.editorKeys;
  const api = window.editorApi;
  const $ = (id) => document.getElementById(id);
  const left = $('layers'), right = $('panel'), layersButton = $('layersbtn'), editButton = $('editbtn'), textButton = $('textbtn'), infoButton = $('infobtn'), body = document.body;
  // Below this the window has room for one panel, and the right one takes the place of Layers.
  const wide = matchMedia('(min-width: 1100px)');

  // side: the part the right panel has while no tool hides it, 'inner' (Edit), 'text', 'info' or null.
  let side = 'inner', layers = false, shapes = false;
  let tool = null, off = false, leaveTool = null, placed = () => {};
  const slides = {
    left: window.pomeloSidePanel.create(left, { button: layersButton, closer: $('layersclose'), shut: () => { toggleLayers(); layersButton.focus({ preventScroll: true }); } }),
    right: window.pomeloSidePanel.create(right, { closer: $('editclose'), shut: () => { toggleEdit(); editButton.focus({ preventScroll: true }); } }),
  };

  // The part of the right panel that is on show, or null.
  const rightPart = () => (!tool ? side : tool === 'markup' && shapes && 'shapes') || null;
  const layersOpen = () => layers && (!tool || tool === 'markup') && (wide.matches || !rightPart());

  function place() {
    const part = rightPart(), up = layersOpen();
    slides.right.set(!!part, part ? $(part) : undefined);
    slides.left.set(up);
    right.inert = off || !part;
    left.inert = off || !up;
    editButton.setAttribute('aria-pressed', String(part === 'inner'));
    textButton.setAttribute('aria-pressed', String(part === 'text'));
    infoButton.setAttribute('aria-pressed', String(part === 'info'));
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
  const toggleText = () => toggleSide('text');
  const toggleInfo = () => toggleSide('info');
  function toggleLayers() {
    layers = !layersOpen();
    if (tool && tool !== 'markup') leaveTool();
    if (layers && !wide.matches) { if (tool) shapes = false; else side = null; }
    place();
  }
  fill(layersButton, 'layers', 'Layers', 'layers');
  fill(editButton, 'sliders', 'Edit', 'adjust');
  fill(textButton, 'scan', 'Text', 'text');
  fill(infoButton, 'info', 'Info', 'info');
  for (const id of ['textclose', 'infoclose']) fill($(id), 'close', 'Hide panel');
  layersButton.onclick = toggleLayers;
  editButton.onclick = toggleEdit;
  textButton.onclick = toggleText;
  infoButton.onclick = toggleInfo;
  $('textclose').onclick = () => { toggleText(); textButton.focus({ preventScroll: true }); };
  $('infoclose').onclick = () => { toggleInfo(); infoButton.focus({ preventScroll: true }); };
  bind('layers', toggleLayers);
  bind('panel', toggleEdit);
  bind('text', toggleText);
  bind('info', toggleInfo);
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
