// SPDX-License-Identifier: AGPL-3.0-or-later
// The Presets tool: the user's own looks (own-presets.js) and a grid of built-in ones, each drawn from the picture on show with its edits,
// and a card over the bottom of the panel with the Strength of the look chosen. The button on the chosen tile opens the card to the parts
// the look is made of, and the user's values for them are kept for the next time. A classic script that adds window.editorPresets.
(() => {
  const { el, icon } = window.pomeloUi;
  const { PRESETS, tuning, cleanValues } = window.editorModel;
  const REDRAW_MS = 300;
  // As long as the card takes to open (editor.css).
  const OPEN_MS = 300;
  // A tile in CSS pixels, as in editor.css.
  const TILE = [136, 102];
  const named = (id) => PRESETS.find((preset) => preset.id === id);
  const any = (values) => Object.keys(values ?? {}).length > 0;

  // tab(): the tab on show. live(patch): shows a change to the tab's edit without a history step. commit(edit, key): makes it a step.
  // sample(edit, size): a small copy of the picture as `edit` shows it, or null. fade(): melts the picture on screen into the next one.
  // kept: the user's values by preset, which this tool keeps up to date, and mine: the user's own looks. remember(patch): called with either
  // when it changes.
  function create({ tab, live, commit, sample, fade, kept, mine, remember }) {
    const root = document.getElementById('view-presets');
    const card = document.getElementById('strength');
    const grid = el('div', 'looks');
    const body = el('div', 'secbody');
    const clip = el('div');
    const panels = new Map();
    let open = false;
    let drawn = '';
    let token = null;
    let timer = 0;
    let frame = 0;

    const change = (patch) => { const preset = tab()?.edit.preset; if (preset) live({ preset: { ...preset, ...patch } }); };
    const strength = window.editorSliders.create({
      label: 'Strength', min: 0, max: 100, step: 1, neutral: 100, show: String,
      get: () => tab()?.edit.preset?.amount ?? 100,
      set: (amount) => change({ amount }),
      done: () => { if (tab()) commit(tab().edit, 'amount'); },
    });
    body.append(clip);
    card.append(body, strength.el);

    // The sliders of one look and its Revert, made the first time the look is chosen.
    function panel(look) {
      if (panels.has(look.id)) return panels.get(look.id);
      const box = el('div');
      const head = el('div', 'tunehead');
      const revert = el('button', 'revert');
      revert.type = 'button';
      revert.innerHTML = `${icon('rotl')}<span>Revert</span>`;
      revert.onclick = () => {
        settle();
        const t = tab();
        fade();
        commit({ ...t.edit, preset: { ...t.edit.preset, values: {} } }, null);
        keep(look.id, {});
      };
      head.append(el('b', '', look.name), revert);
      const sliders = tuning(look).map(({ key, label, value, range: [min, max, step] }) => window.editorSliders.create({
        label, min, max, step, decimals: step < 1 ? 2 : 0,
        get: () => tab()?.edit.preset?.values?.[key] ?? value,
        set: (next) => {
          const values = { ...tab()?.edit.preset?.values, [key]: next };
          if (next === value) delete values[key];
          change({ values });
        },
        done: () => {
          const t = tab();
          if (t?.edit.preset?.id !== look.id) return;
          commit(t.edit, `tune-${key}`);
          keep(look.id, t.edit.preset.values);
        },
      }));
      box.append(head, ...sliders.map((made) => made.el));
      clip.append(box);
      panels.set(look.id, { box, revert, sliders });
      return panels.get(look.id);
    }

    const settle = () => {
      strength.flush();
      for (const { sliders } of panels.values()) for (const made of sliders) made.flush();
    };

    function choose(id) {
      settle();
      const t = tab();
      if (t && !id && own.chosen()) { own.clear(); return; }
      if (!t || (t.edit.preset?.id ?? null) === id) return;
      fade();
      const preset = id && { id, amount: t.edit.preset?.amount ?? 100, values: cleanValues(named(id), kept[id]) };
      commit({ ...t.edit, preset }, 'preset');
    }

    function makeTile(name, run) {
      const tile = el('div', 'look');
      const pick = el('button', 'pick');
      pick.type = 'button';
      const shot = el('span', 'shot');
      const canvas = el('canvas');
      const tick = el('i', 'tick');
      const label = el('span', '', name);
      tick.innerHTML = icon('check');
      shot.append(canvas, tick);
      pick.append(shot, label);
      pick.onclick = run;
      tile.append(pick);
      return { tile, pick, canvas, label };
    }

    // Draws the picture on show as `edit` shows it, in the size of a tile; says whether it could.
    function drawTile(canvas, edit) {
      const size = TILE.map((side) => Math.round(side * devicePixelRatio));
      const picture = sample(edit, size);
      if (!picture) return false;
      [canvas.width, canvas.height] = size;
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(picture.rgba.buffer), ...size), 0, 0);
      canvas.classList.add('ready');
      return true;
    }

    const looks = [{ id: null, name: 'Original' }, ...PRESETS].map(({ id, name }) => {
      const { tile, pick, canvas } = makeTile(name, () => choose(id));
      let tune = null;
      if (id) {
        tune = el('button', 'tune');
        tune.type = 'button';
        tune.title = 'Adjust this preset';
        tune.setAttribute('aria-label', `Adjust ${name}`);
        tune.innerHTML = icon('sliders');
        tune.onclick = () => {
          settle();
          open = !open;
          paint();
          // The open card takes room from the grid, which can leave the tile behind it.
          if (open) setTimeout(() => tile.scrollIntoView({ block: 'nearest' }), OPEN_MS);
        };
        tile.append(tune);
      }
      grid.append(tile);
      return { id, tile, pick, tune, canvas };
    });
    const own = window.editorOwnPresets.create({
      tab, tile: makeTile, draw: drawTile, settle, fade, saved: mine,
      commit: (edit) => commit(edit, null),
      remember: (next) => remember({ mine: next }),
      changed: () => paint(),
    });
    root.append(el('h3', 'grouphead', 'Yours'), own.grid, el('h3', 'grouphead', 'Looks'), grid);

    // The grid ends where the card begins, so no tile is ever under it.
    const fit = () => { root.style.bottom = card.classList.contains('off') ? '' : `${card.offsetHeight + 6}px`; };
    new ResizeObserver(fit).observe(card);

    // What the tiles are drawn from: the picture, every edit but the preset, which each tile brings itself, the user's values and own looks.
    const source = (t) => `${t.token} ${JSON.stringify([{ ...t.edit, preset: null }, kept, own.tiles().map(({ look }) => look)])}`;

    // One tile a frame, so the panel never stalls. A tile of another picture is hidden until it is drawn again.
    function draw() {
      const t = tab();
      const from = source(t);
      const all = [...own.tiles(), ...looks.map(({ canvas, id }) => ({ canvas, look: { preset: id && { id, amount: 100, values: kept[id] } } }))];
      if (t.token !== token) for (const { canvas } of all) canvas.classList.remove('ready');
      token = t.token;
      // Until the last tile is done they are a mix, so even an Undo back to what they showed draws them again.
      drawn = '';
      let at = 0;
      const next = () => {
        if (root.hidden || tab() !== t || !t.texture || source(t) !== from) return;
        if (!drawTile(all[at].canvas, { ...t.edit, ...all[at].look })) return;
        if (++at < all.length) frame = requestAnimationFrame(next);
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

    // Shows the choice of the tab on show again, after it changed, another tab came or the tool was switched.
    function paint() {
      const preset = tab()?.edit.preset ?? null;
      if (!preset) open = false;
      own.paint();
      for (const { id, tile, pick, tune } of looks) {
        const on = !!tab() && (preset?.id ?? null) === id && (!!id || !own.chosen());
        tile.classList.toggle('on', on);
        pick.setAttribute('aria-pressed', String(on));
        tune?.setAttribute('aria-expanded', String(on && open));
      }
      const away = root.hidden || !preset;
      card.classList.toggle('off', away);
      card.classList.toggle('open', open);
      card.inert = away;
      body.inert = !open;
      if (preset) {
        const shown = panel(named(preset.id));
        for (const made of panels.values()) made.box.hidden = made !== shown;
        for (const made of shown.sliders) made.paint();
        // Undo can bring the picture back to the look's own values while the user's are still kept.
        shown.revert.disabled = !any(preset.values) && !any(kept[preset.id]);
      }
      strength.paint();
      fit();
      edited();
    }

    function keep(id, values) {
      if (any(values)) kept[id] = values;
      else delete kept[id];
      remember({ looks: kept });
      paint();
    }

    // settle() ends a change a key press started, before something else changes the picture or the tab.
    return { paint, edited, settle };
  }

  window.editorPresets = { create };
})();
