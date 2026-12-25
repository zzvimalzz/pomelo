// SPDX-License-Identifier: AGPL-3.0-or-later
// Adjusts an image of the user's behind the picture, as a tool with Cancel and Done (tools.js): a drag anywhere on the page or the arrow keys move it, and the wheel or a
// slider makes it larger. It begins with the button on the image's tile or a double-click on the background, and a second one ends it. A classic script that adds
// window.editorBackdropImage.
(() => {
  const { el } = window.pomeloUi;
  const { coverOf } = window.editorBackdropModel;
  const { pictures } = window.editorBackdropDraw;
  const view = window.editorView;
  const LARGEST = 400, WHOLE = { zoom: 100, at: [0, 0] };
  // How far a key moves the image, as a share of the page.
  const STEP = 0.02;
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // As in backdrop.js. fill(): the image behind the picture on show, or null. change(fill): shows one without a history step, and commit(key) makes that a step.
  // start() and finish(): open the tool, and leave it with what it changed. changed(): the tab has to be painted again. ended(): the tool was left with the keyboard.
  function create({ tab, isOpen, fill, change, commit, settle, start, finish, changed, ended }) {
    const well = document.getElementById('well'), cover = el('button', 'mover behind'), drag = window.editorDrag.create(tab);
    cover.type = 'button';
    cover.hidden = true;
    cover.setAttribute('aria-label', 'Background image. Move it with the arrow keys');
    document.getElementById('stage').append(cover);
    let layout = null, on = false, entry = null;

    const zoom = window.editorSliders.create({
      label: 'Zoom', min: 100, max: LARGEST, step: 1, neutral: 100, show: (v) => `${Math.round(v)}%`, get: () => fill()?.zoom ?? 100,
      set: (value) => change({ ...fill(), zoom: value }), done: () => { if (fill()) commit('backdrop-image-zoom'); },
    });
    const card = el('div', 'secbody'), clip = el('div'), reset = document.getElementById('imagereset');
    reset.onclick = () => { settle(); change({ ...fill(), ...WHOLE }); commit(null); };
    clip.append(zoom.el);
    card.append(clip);

    // The image with its middle moved by a share of the page.
    function movedBy(from, [x, y]) {
      const { width, height } = pictures.get(from.value), { sheet } = layout, { share } = coverOf(from, { width: sheet.w, height: sheet.h }, [width, height]);
      return { ...from, at: from.at.map((v, i) => (share[i] < 0.9999 ? clamp(v + [x, y][i] * 2 * share[i] / (1 - share[i]), -1, 1) : 0)) };
    }

    cover.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      settle();
      const from = fill(), { sheet } = layout;
      drag.start(cover, e, (m) => change(movedBy(from, [(m.clientX - e.clientX) / sheet.w, (m.clientY - e.clientY) / sheet.h])), (still) => { if (still) commit(null); });
    });
    cover.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
      if (!by) return;
      e.preventDefault();
      settle();
      change(movedBy(fill(), by));
      commit('backdrop-image-place');
    });
    let turned = 0;
    cover.addEventListener('wheel', (e) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      // The view would move the picture.
      e.stopPropagation();
      change({ ...fill(), zoom: Math.round(clamp(fill().zoom * view.wheelZoom(e), 100, LARGEST) * 10) / 10 });
      zoom.paint();
      clearTimeout(turned);
      turned = setTimeout(turnedOut, 300);
    }, { passive: false });
    function turnedOut() {
      if (!turned) return;
      clearTimeout(turned);
      turned = 0;
      if (fill()) commit('backdrop-image-zoom');
    }

    const toggle = () => (on ? finish() : start());
    const flush = () => { zoom.flush(); turnedOut(); drag.end(); };
    const tool = {
      begin() {
        settle();
        entry = fill();
        on = true;
        changed();
        view.redraw();
        cover.focus({ preventScroll: true });
      },
      end() {
        const focused = document.activeElement === cover;
        on = false;
        view.redraw();
        if (focused) ended();
      },
      apply: flush,
      cancel() {
        flush();
        const now = fill();
        if (!entry || now?.value !== entry.value) return;
        change({ ...now, zoom: entry.zoom, at: entry.at });
        commit(null);
      },
    };
    // Before the view, which zooms the picture with a double-click. The background of a whole picture is what is round it; a cut-out may have it everywhere.
    well.addEventListener('dblclick', (e) => {
      if (!isOpen() || !fill() || !layout?.sheet || e.target.closest('.pill, .zmenu, .veil, .toolui, .sizetag')) return;
      const [x, y] = view.pointAt(e), { sheet, zoom: k } = layout, left = (sheet.x - layout.x) / k, top = (sheet.y - layout.y) / k;
      const [w, h] = window.editorGeometry.outputSize(tab().edit.geometry, tab().width, tab().height);
      if (!on && (x < left || y < top || x > left + sheet.w / k || y > top + sheet.h / k || (!tab().edit.cutout && x > 0 && y > 0 && x < w && y < h))) return;
      e.stopImmediatePropagation();
      toggle();
    }, true);

    function paint() {
      if (on && (!isOpen() || !fill())) { finish(); return; }
      card.classList.toggle('open', on);
      card.inert = !on;
      zoom.paint();
      const { zoom: size, at } = fill() ?? WHOLE;
      reset.disabled = size === 100 && !at[0] && !at[1];
      cover.hidden = !on || !tab()?.texture || !layout?.sheet || layout.comparing;
      if (!cover.hidden) Object.assign(cover.style, { left: `${layout.sheet.x}px`, top: `${layout.sheet.y}px`, width: `${layout.sheet.w}px`, height: `${layout.sheet.h}px` });
    }
    view.onDraw((next) => { layout = next; paint(); });

    return { el: card, WHOLE, paint, isOn: () => on, toggle, settle: flush, tool };
  }

  window.editorBackdropImage = { create };
})();
