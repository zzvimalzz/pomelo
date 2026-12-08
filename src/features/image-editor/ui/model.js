// SPDX-License-Identifier: AGPL-3.0-or-later
// The edits of one picture and their history. An edit is a plain object whose neutral value leaves the picture as it is; the history is
// a list of snapshots with the one on show. Nothing here touches the page. A classic script that adds window.editorModel.
(() => {
  const MAX_ENTRIES = 100;
  // Each adjustment is [lowest, highest, step]. All of them are neutral at 0.
  const RANGES = {
    exposure: [-4, 4, 0.01],
    contrast: [-100, 100, 1], highlights: [-100, 100, 1], shadows: [-100, 100, 1], whites: [-100, 100, 1], blacks: [-100, 100, 1],
    temperature: [-100, 100, 1], tint: [-100, 100, 1], vibrance: [-100, 100, 1], saturation: [-100, 100, 1],
    clarity: [-100, 100, 1], dehaze: [-100, 100, 1], vignette: [-100, 100, 1],
    grain: [0, 100, 1], fade: [0, 100, 1], sharpen: [0, 100, 1], noise: [0, 100, 1],
  };
  const BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];
  const REGIONS = ['shadows', 'midtones', 'highlights'];
  const CHANNELS = ['rgb', 'r', 'g', 'b'];
  // `add` is put on top of the user's adjustments, `grading` tints the regions the user has not, and `curve` runs after the user's curves.
  const PRESETS = [
    { id: 'vivid', name: 'Vivid', add: { contrast: 18, vibrance: 35, saturation: 10, clarity: 10 } },
    { id: 'bright', name: 'Bright', add: { exposure: 0.35, shadows: 25, highlights: -15, vibrance: 10 } },
    { id: 'warm', name: 'Warm', add: { temperature: 28, tint: 4, vibrance: 8 } },
    { id: 'cool', name: 'Cool', add: { temperature: -26, tint: -3, highlights: -5 } },
    { id: 'golden', name: 'Golden', add: { temperature: 32, contrast: 8 }, grading: { highlights: { hue: 42, amount: 30 } } },
    { id: 'cinematic', name: 'Cinematic', add: { contrast: 14, saturation: -8 }, grading: { shadows: { hue: 190, amount: 35 }, highlights: { hue: 32, amount: 30 } } },
    { id: 'matte', name: 'Matte', add: { fade: 45, contrast: -10, saturation: -10 } },
    { id: 'film', name: 'Film', add: { fade: 25, grain: 30, temperature: 6 }, curve: [[0, 0.06], [0.25, 0.24], [0.75, 0.8], [1, 0.96]] },
    { id: 'pastel', name: 'Pastel', add: { exposure: 0.2, contrast: -25, saturation: -20, fade: 20, tint: 6 } },
    { id: 'moody', name: 'Moody', add: { exposure: -0.3, contrast: 20, highlights: -30, saturation: -25, vignette: -35 } },
    { id: 'dramatic', name: 'Dramatic', add: { contrast: 35, clarity: 40, highlights: -40, shadows: 20, vignette: -25 } },
    { id: 'mono', name: 'Mono', add: { saturation: -100 } },
    { id: 'noir', name: 'Noir', add: { saturation: -100, contrast: 40, blacks: -20, vignette: -30 } },
    { id: 'silver', name: 'Silver', add: { saturation: -100, exposure: 0.25, contrast: -10, fade: 20, temperature: -10 } },
    { id: 'sepia', name: 'Sepia', add: { saturation: -75, temperature: 45, tint: 8, fade: 15 } },
  ];
  const each = (names, value) => Object.fromEntries(names.map((name) => [name, value()]));
  const neutral = () => ({
    ...each(Object.keys(RANGES), () => 0),
    grading: { ...each(REGIONS, () => ({ hue: 0, amount: 0 })), balance: 0 },
    curve: each(CHANNELS, () => [[0, 0], [1, 1]]),
    mixer: each(BANDS, () => ({ hue: 0, sat: 0, lum: 0 })),
    preset: null,
    geometry: window.editorGeometry.neutral(),
  });
  const NEUTRAL = JSON.stringify({ ...neutral(), geometry: 0 });
  // Whether anything but the geometry is off its neutral value.
  const adjusted = (edit) => JSON.stringify({ ...edit, geometry: 0 }) !== NEUTRAL;

  // The edit as it is drawn, with its preset worked into the adjustments by the preset's amount. The edit itself keeps the user's own
  // values, so choosing a look moves no slider.
  function effective(edit) {
    if (!edit.preset) return edit;
    const drawn = { ...edit, preset: null, grading: { ...edit.grading }, curve: { ...edit.curve } };
    const k = edit.preset.amount / 100;
    if (!k) return drawn;
    const look = PRESETS.find((preset) => preset.id === edit.preset.id);
    for (const [key, value] of Object.entries(look.add)) drawn[key] = Math.min(Math.max(edit[key] + value * k, RANGES[key][0]), RANGES[key][1]);
    for (const [region, tint] of Object.entries(look.grading ?? {})) if (!edit.grading[region].amount) drawn.grading[region] = { hue: tint.hue, amount: tint.amount * k };
    if (look.curve) drawn.curve.after = look.curve.map(([x, y]) => [x, x + (y - x) * k]);
    return drawn;
  }

  // What Copy edits takes, as text: everything but the turn, flips, level and crop, which belong to the picture they were made on.
  const copy = (edit) => JSON.stringify({ ...edit, geometry: undefined });
  const paste = (edit, taken) => ({ ...edit, ...JSON.parse(taken) });

  // Undo steps through results, not through every move. A change made with the same control as the last one folds into the last
  // entry, and arriving back at an earlier snapshot (four quarter turns) drops the entries in between.
  function createHistory() {
    let entries = [{ json: JSON.stringify(neutral()), key: null }];
    let at = 0;
    let saved = entries[0].json;
    let shown = neutral();

    const show = (i) => { at = i; shown = JSON.parse(entries[i].json); };

    function commit(edit, key = null) {
      const json = JSON.stringify(edit);
      if (json === entries[at].json) return;
      entries = entries.slice(0, at + 1);
      const back = entries.findLastIndex((entry) => entry.json === json);
      if (back >= 0) entries.length = back + 1;
      else if (key && at > 0 && entries[at].key === key) entries[at] = { json, key };
      else entries.push({ json, key });
      if (entries.length > MAX_ENTRIES) entries.shift();
      show(entries.length - 1);
    }

    const step = (by) => { if (at + by >= 0 && at + by < entries.length) show(at + by); };

    return {
      current: () => shown,
      commit,
      undo: () => step(-1),
      redo: () => step(1),
      canUndo: () => at > 0,
      canRedo: () => at < entries.length - 1,
      isNeutral: () => entries[at].json === JSON.stringify(neutral()),
      dirty: () => entries[at].json !== saved,
      markSaved: () => { saved = entries[at].json; },
    };
  }

  window.editorModel = { RANGES, BANDS, REGIONS, CHANNELS, PRESETS, neutral, adjusted, effective, copy, paste, createHistory };
})();
