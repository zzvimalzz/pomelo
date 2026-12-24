// SPDX-License-Identifier: AGPL-3.0-or-later
// What the next mark of the Markup tool looks like, and the sliders that change it or the chosen mark. A classic script that adds
// window.editorMarkupLook.
(() => {
  const shaping = window.editorShaping;
  const { isBox, lookOf: shapeLook } = window.editorShapes;
  const { HIGHLIGHT, INK } = window.pomeloMarkupBar;
  // What Size at 100 is, as a share of the short side of the shown picture.
  const LARGEST = { pen: 0.06, marker: 0.15, shapes: 0.06, text: 0.3 };
  // The shape to draw next, as it starts: what was set for the one before stays with that one.
  const plain = (shape) => ({ shape, bend: shapeLook(shape).bend ?? 0, dash: 'solid', fill: null, strength: 100, corner: 'soft' });
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // mark(): the chosen mark, or undefined. short(): the short side of the shown picture. change(mark): shows the chosen mark changed. sizing(on):
  // whether the size is being changed. done(): a change is over.
  // Returns { now, of, renew, sliders, flush }: now holds the choices, of(tool) is the mark a tool makes next, without its place. renew(shape): a
  // shape was picked to draw.
  function create({ mark, short, change, sizing, done }) {
    const now = {
      tool: 'pen', ink: INK.defaults[1][1], marker: HIGHLIGHT.defaults[0][1], sizes: { pen: 15, marker: 30, shapes: 15, text: 27 },
      ...plain('arrow'), font: 'Segoe UI', bold: true, align: 'left', style: 'plain',
    };
    // Which size a mark or a tool has: every shape shares one.
    const sizeOf = (kind) => (kind in LARGEST ? kind : 'shapes');
    const width = (kind) => Math.max(1, short() * LARGEST[kind] * now.sizes[kind] / 100);

    function of(tool) {
      const look = { kind: tool, size: width(sizeOf(tool)), colour: tool === 'marker' ? now.marker : now.ink };
      if (tool === 'text') return { ...look, text: '', font: now.font, bold: now.bold, align: now.align, style: now.style };
      if (tool !== 'shapes') return look;
      const { kind } = shapeLook(now.shape), { dash, bend, fill, strength, corner } = now;
      return { ...look, kind, dash, ...(isBox(kind) ? { fill, strength, corner, flip: false } : { bend }) };
    }

    const size = (label) => window.editorSliders.create({
      label, min: 1, max: 100, step: 1, neutral: 1, show: String,
      get: () => { const one = mark(), kind = sizeOf(one?.kind ?? now.tool); return one ? clamp(Math.round(one.size / short() / LARGEST[kind] * 100), 1, 100) : now.sizes[kind]; },
      set: (v) => {
        const one = mark(), kind = sizeOf(one?.kind ?? now.tool);
        now.sizes[kind] = v;
        if (one) change(shaping.sized(one, width(kind)));
        sizing(true);
      },
      done: () => { sizing(false); done(); },
    });
    // times: how many steps of the slider one whole of the number is.
    const trait = (key, label, min, max, times = 1) => window.editorSliders.create({
      label, min, max, step: 1, neutral: Math.max(min, 0), ...(min < 0 ? {} : { show: String }),
      get: () => Math.round((mark()?.[key] ?? now[key]) * times),
      set: (v) => { now[key] = v / times; if (mark()) change({ ...mark(), [key]: v / times }); },
      done,
    });
    const sliders = { size: size('Size'), thickness: size('Thickness'), bend: trait('bend', 'Bend', -100 * shaping.MAX_BEND, 100 * shaping.MAX_BEND, 100), strength: trait('strength', 'Strength', 5, 100) };

    return { now, of, renew: (shape) => Object.assign(now, plain(shape)), sliders, flush: () => { for (const slider of Object.values(sliders)) slider.flush(); } };
  }

  window.editorMarkupLook = { create };
})();
