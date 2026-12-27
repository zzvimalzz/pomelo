// SPDX-License-Identifier: AGPL-3.0-or-later
// The edits of one picture and their history. An edit is a plain object whose neutral value leaves the picture as it is; the history is
// a list of snapshots with the one on show. Nothing here touches the page. A classic script that adds window.editorModel.
(() => {
  const MAX_ENTRIES = 100;
  const MAX_POINTS = 8;
  const backdrops = window.editorBackdropModel;
  // Each adjustment is [lowest, highest, step]. All of them are neutral at 0.
  const RANGES = {
    exposure: [-4, 4, 0.01],
    contrast: [-100, 100, 1], highlights: [-100, 100, 1], shadows: [-100, 100, 1], whites: [-100, 100, 1], blacks: [-100, 100, 1],
    temperature: [-100, 100, 1], tint: [-100, 100, 1], vibrance: [-100, 100, 1], saturation: [-100, 100, 1],
    clarity: [-100, 100, 1], dehaze: [-100, 100, 1], vignette: [-100, 100, 1],
    grain: [0, 100, 1], fade: [0, 100, 1], sharpen: [0, 100, 1], noise: [0, 100, 1],
  };
  // The name of each adjustment, and of the strength of each tint a preset can add.
  const NAMES = {
    exposure: 'Exposure', contrast: 'Contrast', highlights: 'Highlights', shadows: 'Shadows', whites: 'Whites', blacks: 'Blacks',
    temperature: 'Temperature', tint: 'Tint', vibrance: 'Vibrance', saturation: 'Saturation',
    clarity: 'Clarity', dehaze: 'Dehaze', vignette: 'Vignette', grain: 'Grain', fade: 'Fade', sharpen: 'Sharpen', noise: 'Noise reduction',
    shadowsTint: 'Shadows tint', highlightsTint: 'Highlights tint',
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
    backdrop: backdrops.NONE,
    // A look leaves out everything from here on, so whatever a look holds goes above: `adjusted` compares by order.
    geometry: window.editorGeometry.neutral(),
    redact: [],
    cutout: null,
    marks: [],
    details: {},
    collage: null,
  });
  const NEUTRAL = JSON.stringify({ ...neutral(), geometry: 0, redact: 0, cutout: 0, backdrop: 0, marks: 0, details: 0, collage: 0 });
  // Whether anything but the geometry, the redactions, the cut-out, the backdrop, the marks, the details and the collage is off its neutral value.
  const adjusted = (edit) => JSON.stringify({ ...edit, geometry: 0, redact: 0, cutout: 0, backdrop: 0, marks: 0, details: 0, collage: 0 }) !== NEUTRAL;

  // What a preset is made of, by name: its adjustments, and the amount of each region it tints.
  const parts = (look) => ({ ...look.add, ...Object.fromEntries(Object.entries(look.grading ?? {}).map(([region, tint]) => [`${region}Tint`, tint.amount])) });
  const limits = (key) => RANGES[key] ?? [0, 100, 1];
  const within = (key, value) => Math.min(Math.max(value, limits(key)[0]), limits(key)[1]);
  const tuning = (look) => Object.entries(parts(look)).map(([key, value]) => ({ key, label: NAMES[key], value, range: limits(key) }));
  // The user's own values for parts of a preset. They come from the settings file or from another edit, so only the preset's own
  // names with a number are kept, within range.
  const cleanValues = (look, values) => Object.fromEntries(Object.entries(values ?? {})
    .filter(([key, value]) => Object.hasOwn(parts(look), key) && Number.isFinite(value))
    .map(([key, value]) => [key, within(key, value)]));

  // The edit as it is drawn, with its preset worked into the adjustments by the preset's amount. The edit itself keeps the user's own
  // values, so choosing a look moves no slider.
  function effective(edit) {
    if (!edit.preset) return edit;
    const drawn = { ...edit, preset: null, grading: { ...edit.grading }, curve: { ...edit.curve } };
    const k = edit.preset.amount / 100;
    if (!k) return drawn;
    const look = PRESETS.find((preset) => preset.id === edit.preset.id);
    const use = { ...parts(look), ...cleanValues(look, edit.preset.values) };
    for (const key of Object.keys(look.add)) drawn[key] = within(key, edit[key] + use[key] * k);
    for (const [region, tint] of Object.entries(look.grading ?? {})) if (!edit.grading[region].amount) drawn.grading[region] = { hue: tint.hue, amount: use[`${region}Tint`] * k };
    if (look.curve) drawn.curve.after = look.curve.map(([x, y]) => [x, x + (y - x) * k]);
    return drawn;
  }

  // What Copy edits takes, as text: everything but the turn, flips, level, crop, redactions, cut-out, marks, details and collage, which belong to the
  // picture they were made on.
  const copy = (edit) => JSON.stringify({ ...edit, geometry: undefined, redact: undefined, cutout: undefined, marks: undefined, details: undefined, collage: undefined });
  const paste = (edit, taken) => ({ ...edit, ...JSON.parse(taken) });

  // The look of an edit: what it does to the colours and its backdrop, and nothing that belongs to the picture it was made on. A look may come from the
  // settings file, so it is built from the ranges, and a part that is missing or makes no sense is neutral.
  function cleanLook(raw) {
    const look = JSON.parse(copy(neutral()));
    const number = (value, [low, high]) => (Number.isFinite(value) ? Math.min(Math.max(value, low), high) : 0);
    const isCurve = (points) => Array.isArray(points) && points.length >= 2 && points.length <= MAX_POINTS && points[0]?.[0] === 0 && points.at(-1)?.[0] === 1
      && points.every((p, i) => Array.isArray(p) && p.length === 2 && p.every((v) => v >= 0 && v <= 1 && Number.isFinite(v)) && (i === 0 || p[0] > points[i - 1][0]));
    for (const key of Object.keys(RANGES)) look[key] = number(raw?.[key], RANGES[key]);
    for (const region of REGIONS) look.grading[region] = { hue: number(raw?.grading?.[region]?.hue, [0, 360]), amount: number(raw?.grading?.[region]?.amount, [0, 100]) };
    look.grading.balance = number(raw?.grading?.balance, [-100, 100]);
    for (const channel of CHANNELS) if (isCurve(raw?.curve?.[channel])) look.curve[channel] = raw.curve[channel].map(([x, y]) => [x, y]);
    for (const band of BANDS) for (const part of Object.keys(look.mixer[band])) look.mixer[band][part] = number(raw?.mixer?.[band]?.[part], [-100, 100]);
    const preset = PRESETS.find(({ id }) => id === raw?.preset?.id);
    look.backdrop = backdrops.clean(raw?.backdrop);
    if (preset) look.preset = { id: preset.id, amount: number(raw.preset.amount, [0, 100]), values: cleanValues(preset, raw.preset.values) };
    return look;
  }
  const hasLook = (edit) => adjusted(edit) || !backdrops.isNone(edit.backdrop);

  // Undo steps through results, not through every move. A change made with the same control as the last one folds into the last
  // entry, and arriving back at an earlier snapshot (four quarter turns) drops the entries in between, unless `keep`: a redaction or a mark
  // drawn and deleted can be brought back.
  const bare = (json, details = {}) => JSON.stringify({ ...JSON.parse(json), details });

  // collage: what the picture is painted from, for one that is a collage. It is in no file yet, so it begins with something to save.
  function createHistory(collage = null) {
    let shown = { ...neutral(), collage };
    let entries = [{ json: JSON.stringify(shown), key: null }];
    let at = 0;
    let saved = collage ? null : entries[0].json;

    const show = (i) => { at = i; shown = JSON.parse(entries[i].json); };

    function commit(edit, key = null, keep = false) {
      const json = JSON.stringify(edit);
      if (json === entries[at].json) return;
      entries = entries.slice(0, at + 1);
      const same = key && at > 0 && entries[at].key === key;
      const back = keep ? (same && entries[at - 1].json === json ? at - 1 : -1) : entries.findLastIndex((entry) => entry.json === json);
      if (back >= 0) entries.length = back + 1;
      else if (same) entries[at] = { json, key };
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
      // Whether the picture is drawn as it was: its details do not show in it.
      isNeutral: () => JSON.stringify({ ...shown, details: {}, collage: null }) === JSON.stringify(neutral()),
      dirty: () => entries[at].json !== saved && !(shown.collage?.cells.length < 2),
      // Whether what is on show differs from what was saved in no more than its details, so that the pixels in the file are right.
      onlyDetails: () => bare(entries[at].json) === bare(saved),
      // edit: what the file holds now, which is not what is on show when it was changed during the save. The file has the changed details, and an
      // entry holds only what differs from the file, so they leave the history. Those changed since stay with what is on show.
      markSaved: (edit) => {
        const since = Object.fromEntries(Object.entries(shown.details).filter(([name, value]) => JSON.stringify(value) !== JSON.stringify(edit.details[name])));
        const left = entries.map((entry, i) => ({ ...entry, json: bare(entry.json, i === at ? since : {}) })), fresh = (entry, i) => i === 0 || entry.json !== left[i - 1].json;
        const now = left.slice(0, at + 1).filter(fresh).length - 1;
        entries = left.filter(fresh);
        show(now);
        saved = bare(JSON.stringify(edit));
      },
    };
  }

  window.editorModel = { MAX_POINTS, RANGES, NAMES, BANDS, REGIONS, CHANNELS, PRESETS, tuning, cleanValues, cleanLook, neutral, adjusted, hasLook, effective, copy, paste, createHistory };
})();
