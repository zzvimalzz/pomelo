// SPDX-License-Identifier: AGPL-3.0-or-later
// The Cut out tab of the Background panel: takes the background of the picture away, and touches up the result with two brushes and the edge. The mask the model makes stays with the
// tab, so undo, redo and a second go need no model. The edit holds the strokes, in pixels of the source, and the edge. A classic script that adds
// window.editorCutOut.
(() => {
  const { el, icon } = window.pomeloUi;
  const { places, outputSize } = window.editorGeometry;
  const { cutOutOpen, showBackdrop } = window.editorPanel;
  const view = window.editorView;
  const card = window.pomeloCard;
  const api = window.editorApi;
  const $ = (id) => document.getElementById(id);
  // How much of the removed background is seen while the brushes are out and nothing is put in its place, so one can tell what to bring back.
  const FAINT = 0.22;
  // The brush at 100, as a share of the picture's short side.
  const WIDEST = 0.2;
  const NOTES = { none: 'No clear subject found', failed: "The background couldn't be removed" };
  const tidy = (v) => Math.round(v * 100) / 100;

  // tab(): the tab on show. live(cutout): shows the cut-out for the tab without a history step. commit(cutout, key): makes it a step.
  // A tab's `mask` is { width, height, data } once it is made, and its `cutting` is 'busy', 'ready' (made while another tab was on show), a key of NOTES or null.
  function create({ tab, live, commit }) {
    const well = $('well'), panel = $('cutview');
    const now = { keep: false, size: 15, softness: 30 };
    const drag = window.editorDrag.create(tab);
    let layout = null, brushing = false;

    const cutout = () => tab()?.edit.cutout;
    const faint = () => (brushing && !tab().edit.backdrop.fill ? FAINT : 0);
    const brushWidth = () => Math.max(2, Math.min(tab().width, tab().height) * WIDEST * now.size / 100);
    const ring = window.editorBrushSize.create(() => (brushing && layout ? brushWidth() * layout.zoom : null));

    const sweeping = el('div', 'sweeping');
    sweeping.append(el('i', 'sweep'));
    $('stage').append(sweeping);

    async function find(t) {
      const started = performance.now(), { settled } = t;
      try {
        const { jpg } = await window.editorPictureCopy.create(t);
        const answer = await api.cutOut(t.token, jpg);
        if (!answer.data) return answer;
        // It is of a collage that was changed meanwhile.
        if (t.settled !== settled) return {};
        t.mask = answer;
        api.took('background removed', performance.now() - started, answer.width, answer.height);
        return answer;
      } catch {
        return { failed: true };
      }
    }

    async function remove() {
      const t = tab();
      if (!t?.texture || t.cutting === 'busy') return;
      if (!t.mask) {
        t.cutting = 'busy';
        paint();
        const answer = await find(t);
        // A question about saving was answered for the picture as it was.
        while (t.saving || card.isOpen()) await new Promise((resolve) => { setTimeout(resolve, 100); });
        t.cutting = answer.none ? 'none' : answer.failed ? 'failed' : null;
        if (answer.missing) { paint(); install(); return; }
        if (!t.mask) { paint(); return; }
      }
      t.cutting = 'ready';
      paint();
    }

    async function install() {
      if (!cutOutOpen() || card.isOpen()) return;
      const run = (onNote) => { const stop = api.onInstallNote(onNote); return api.installEngine('cutOut').finally(stop); };
      if (await card.engine(well, 'Removing a background needs a component', { install: run, back: () => $('cutremove').focus({ preventScroll: true }) })) remove();
    }

    function apply() {
      tab().cutting = null;
      commit({ strokes: [], edge: 0 }, null);
      view.showRemoved(faint(), 1);
    }

    function draw(e) {
      const before = cutout(), { toSource } = places(tab().edit.geometry, tab().width, tab().height), size = tidy(brushWidth()), apart = Math.max(1, size / 12);
      const at = (m) => toSource(view.pointAt(m)).map(tidy), points = [at(e)];
      const show = () => live({ ...before, strokes: [...before.strokes, { keep: now.keep, size, softness: now.softness, points: [...points] }] });
      show();
      drag.start(e.target, e, (m) => {
        const point = at(m), last = points.at(-1);
        if (Math.hypot(point[0] - last[0], point[1] - last[1]) < apart) return;
        points.push(point);
        show();
      }, (same) => { if (same) commit(cutout(), null); });
    }
    well.addEventListener('pointerdown', (e) => {
      if (!brushing || !layout || e.button !== 0 || e.target.closest('.pill, .zmenu, .veil, .gpu')) return;
      e.preventDefault();
      settle();
      draw(e);
    });

    const slider = (label, min, max, get, set, done = () => {}) => window.editorSliders.create({ label, min, max, step: 1, neutral: Math.max(0, min), ...(min < 0 ? {} : { show: String }), get, set, done });
    const sliders = [
      slider('Size', 1, 100, () => now.size, (v) => { now.size = v; ring.changing(true); }, () => ring.changing(false)),
      slider('Softness', 0, 100, () => now.softness, (v) => { now.softness = v; }),
      slider('Edge', -8, 8, () => cutout()?.edge ?? 0, (edge) => live({ ...cutout(), edge }), () => { if (cutout()) commit(cutout(), 'cut-edge'); }),
    ];
    const restore = el('button', 'btn soft wide', 'Restore background'), add = el('button', 'btn soft wide');
    restore.type = add.type = 'button';
    add.innerHTML = icon('picplus');
    add.append('Add a backdrop');
    add.onclick = showBackdrop;
    restore.onclick = () => { settle(); view.crossfade(240); commit(null, null); };
    $('cuttouch').append(...sliders.map((s) => s.el), add, restore);

    const brushes = [...$('cutbrush').children];
    for (const button of brushes) button.onclick = () => { now.keep = !!button.dataset.keep; paint(); };
    $('cutremove').innerHTML = icon('wand');
    $('cutremove').append('Remove background');
    $('cutremove').onclick = remove;
    $('cutstop').onclick = () => api.stopCutOut(tab().token);

    // The buttons of the panel take one another's place, and the focus goes on to the first of the new ones.
    function showPart(name) {
      const focused = panel.contains(document.activeElement);
      for (const id of ['cutstart', 'cutbusy', 'cuttouch']) $(id).hidden = id !== name;
      if (focused && document.activeElement.closest('[hidden]')) $(name).querySelector('button').focus({ preventScroll: true });
    }

    function placeSweep() {
      const t = tab();
      sweeping.hidden = !t?.texture || t.cutting !== 'busy' || !layout;
      if (sweeping.hidden) return;
      const [w, h] = outputSize(t.edit.geometry, t.width, t.height).map((side) => side * layout.zoom);
      Object.assign(sweeping.style, { left: `${layout.x}px`, top: `${layout.y}px`, width: `${w}px`, height: `${h}px` });
    }

    function paint() {
      const t = tab();
      if (t?.texture && t.cutting === 'ready') { apply(); return; }
      const out = !!cutout() && !!t.texture && cutOutOpen();
      if (out !== brushing) {
        brushing = out;
        view.setBrushing(out);
        if (cutout()) view.showRemoved(faint());
      }
      $('cutnote').textContent = NOTES[t?.cutting] ?? '';
      showPart(t?.cutting === 'busy' ? 'cutbusy' : cutout() ? 'cuttouch' : 'cutstart');
      for (const button of brushes) button.setAttribute('aria-checked', String(!!button.dataset.keep === now.keep));
      for (const s of sliders) s.paint();
      ring.paint();
      placeSweep();
    }
    view.onDraw((next) => { layout = next; ring.paint(); placeSweep(); });

    function settle() {
      for (const s of sliders) s.flush();
      drag.end();
    }

    return { paint, settle };
  }

  window.editorCutOut = { create };
})();
