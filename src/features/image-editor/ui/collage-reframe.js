// SPDX-License-Identifier: AGPL-3.0-or-later
// The whole of a picture, faint round its place in a collage, while it is moved in there. A classic script that adds window.editorCollageReframe.
(() => {
  const { el } = window.pomeloUi;
  const { seenIn } = window.editorCollageModel;

  // hold(e): the picture was pressed. end(): something else was, or it was clicked twice.
  function create({ hold, end }) {
    const layer = el('div', 'reframe'), sheet = el('div', 'cellsheet'), box = el('div', 'whole'), canvas = el('canvas');
    box.append(canvas);
    sheet.append(box);
    layer.append(sheet);
    layer.setAttribute('aria-hidden', 'true');
    layer.addEventListener('pointerdown', (e) => { if (e.target === canvas) hold(e); else end(); });
    canvas.addEventListener('dblclick', end);
    let drawn = null;

    function draw(source) {
      if (drawn === source) return;
      drawn = source;
      [canvas.width, canvas.height] = source ? [source.small.width, source.small.height] : [0, 0];
      if (source) canvas.getContext('2d').drawImage(source.small, 0, 0);
    }
    function hide() {
      layer.classList.remove('on');
      draw(null);
    }
    // hole: the outline of the place in the stage. transform: from the scene to the stage.
    function show({ cell, place }, source, hole, transform) {
      const seen = seenIn(cell, place, source), px = (v) => `${v}px`;
      layer.classList.add('on');
      layer.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${[...hole, hole[0]].map((point) => point.map(px).join(' ')).join()})`;
      sheet.style.transform = transform;
      Object.assign(box.style, { left: px(place.x), top: px(place.y), width: px(place.w), height: px(place.h), rotate: `${place.turn}deg` });
      Object.assign(canvas.style, { left: px(-seen.x * seen.k), top: px(-seen.y * seen.k), width: px(source.width * seen.k), height: px(source.height * seen.k) });
      draw(source);
    }
    return { el: layer, show, hide };
  }

  window.editorCollageReframe = { create };
})();
