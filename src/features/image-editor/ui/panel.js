// SPDX-License-Identifier: AGPL-3.0-or-later
// The side panel that hides and what it shows, and full screen. A classic script that adds window.editorPanel.
(() => {
  const { bind, fill } = window.editorKeys;
  const api = window.editorApi;
  const $ = (id) => document.getElementById(id);
  const well = $('well'), panel = $('panel'), panelButton = $('panelbtn'), body = document.body;

  // What the panel shows when it is next open, the id of a part of it. It keeps what it shows while it slides away.
  let content = 'inner';
  const panelOpen = () => panel.classList.contains('open');
  function setPanel(on, { remember = true, still = false } = {}) {
    if (still) {
      panel.classList.add('still');
      well.classList.add('still');
      requestAnimationFrame(() => requestAnimationFrame(() => { panel.classList.remove('still'); well.classList.remove('still'); }));
    }
    if (on) for (const part of panel.children) part.hidden = part.id !== content;
    panel.classList.toggle('open', on);
    body.classList.toggle('shut', !on);
    panel.inert = !on || panel.classList.contains('off');
    fill(panelButton, 'panel', on ? 'Hide panel' : 'Show panel', 'panel');
    if (remember && content === 'inner') api.setView({ panel: on });
  }
  const setContent = (next) => { content = next; };
  panelButton.onclick = () => setPanel(!panelOpen());
  bind('panel', () => setPanel(!panelOpen()));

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

  window.editorPanel = { panelOpen, setPanel, setContent, isFull };
})();
