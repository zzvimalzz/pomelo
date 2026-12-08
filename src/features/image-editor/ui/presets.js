// SPDX-License-Identifier: AGPL-3.0-or-later
// The Presets tool: a grid of looks, each drawn from the picture on show with the user's own edits, and the Amount of the look chosen,
// on a strip over the bottom of the panel. A classic script that adds window.editorPresets.
(() => {
  const { el, icon } = window.pomeloUi;
  const { PRESETS } = window.editorModel;
  const REDRAW_MS = 300;
  // A tile in CSS pixels, as in editor.css.
  const TILE = [136, 102];

  // tab(): the tab on show. live(patch): shows a change to the tab's edit without a history step. commit(edit, key): makes it a step.
  // sample(edit, size): a small copy of the picture as `edit` shows it, or null. fade(): melts the picture on screen into the next one.
  function create({ tab, live, commit, sample, fade }) {
    const root = document.getElementById('view-presets');
    const strip = document.getElementById('amount');
    const grid = el('div', 'looks');
    let drawn = '';
    let token = null;
    let timer = 0;
    let frame = 0;

    const amount = window.editorSliders.create({
      label: 'Amount', min: 0, max: 100, step: 1, neutral: 100, show: String,
      get: () => tab()?.edit.preset?.amount ?? 100,
      set: (value) => { const preset = tab()?.edit.preset; if (preset) live({ preset: { ...preset, amount: value } }); },
      done: () => { if (tab()) commit(tab().edit, 'amount'); },
    });
    strip.append(amount.el);

    function choose(id) {
      amount.flush();
      const t = tab();
      if (!t || (t.edit.preset?.id ?? null) === id) return;
      fade();
      commit({ ...t.edit, preset: id && { id, amount: t.edit.preset?.amount ?? 100 } }, 'preset');
    }

    const looks = [{ id: null, name: 'Original' }, ...PRESETS].map(({ id, name }) => {
      const button = el('button', 'look');
      button.type = 'button';
      const shot = el('span', 'shot');
      const canvas = el('canvas');
      const tick = el('i', 'tick');
      tick.innerHTML = icon('check');
      shot.append(canvas, tick);
      button.append(shot, el('span', '', name));
      button.onclick = () => choose(id);
      grid.append(button);
      return { id, button, canvas };
    });
    root.append(grid);

    // What the tiles are drawn from: the picture and every edit but the preset, which each tile brings itself.
    const source = (t) => `${t.token} ${JSON.stringify({ ...t.edit, preset: null })}`;

    // One tile a frame, so the panel never stalls. A tile of another picture is hidden until it is drawn again.
    function draw() {
      const t = tab();
      const from = source(t);
      if (t.token !== token) for (const { canvas } of looks) canvas.classList.remove('ready');
      token = t.token;
      // Until the last tile is done they are a mix, so even an Undo back to what they showed draws them again.
      drawn = '';
      const size = TILE.map((side) => Math.round(side * devicePixelRatio));
      let at = 0;
      const next = () => {
        if (root.hidden || tab() !== t || !t.texture || source(t) !== from) return;
        const { id, canvas } = looks[at];
        const picture = sample({ ...t.edit, preset: id && { id, amount: 100 } }, size);
        if (!picture) return;
        [canvas.width, canvas.height] = size;
        canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(picture.rgba.buffer), ...size), 0, 0);
        canvas.classList.add('ready');
        if (++at < looks.length) frame = requestAnimationFrame(next);
        else drawn = from;
      };
      frame = requestAnimationFrame(next);
    }

    // The tiles follow an edit 300 ms after the last change; another picture's are drawn at once.
    function edited() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      const t = tab();
      if (root.hidden || !t?.texture || source(t) === drawn) return;
      timer = setTimeout(draw, t.token === token ? REDRAW_MS : 0);
    }

    return {
      // Shows the choice of the tab on show again, after it changed, another tab came or the tool was switched.
      paint() {
        const preset = tab()?.edit.preset ?? null;
        for (const { id, button } of looks) {
          const on = !!tab() && (preset?.id ?? null) === id;
          button.classList.toggle('on', on);
          button.setAttribute('aria-pressed', String(on));
        }
        const away = root.hidden || !preset;
        strip.classList.toggle('off', away);
        strip.inert = away;
        amount.paint();
        edited();
      },
      edited,
      // Ends a change a key press started, before something else changes the picture or the tab.
      settle: () => amount.flush(),
    };
  }

  window.editorPresets = { create };
})();
