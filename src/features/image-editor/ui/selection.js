// SPDX-License-Identifier: AGPL-3.0-or-later
// The frame round what is chosen on the picture, with a handle at each corner, and the buttons beside it. A classic script that adds
// window.editorSelection.
(() => {
  const { el } = window.pomeloUi;
  const { fill } = window.editorKeys;
  // The corners of the well where Cancel and Done sit, in CSS pixels from its top.
  const TOP_ROOM = 48;
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // tool: the tool the frame belongs to. actions: the buttons, as [icon, name, key id, what it does]. dockRoom: the CSS pixels its docks take
  // from the bottom of the well. turns: whether what is chosen can be turned, with a handle under the frame.
  // Returns { frame, buttons, paint }.
  function create({ tool, actions, dockRoom, turns = false }) {
    const well = document.getElementById('well');
    const frame = el('div', 'sel');
    frame.tabIndex = 0;
    frame.setAttribute('role', 'group');
    for (let n = 0; n < 4; n++) { const handle = el('b', `c${n}`); handle.dataset.corner = String(n); frame.append(handle); }
    if (turns) { const handle = el('b', 'turn'); handle.dataset.turn = ''; handle.title = 'Turn (Alt+←, Alt+→)'; frame.append(handle); }
    const bar = el('div', 'selbar toolui');
    bar.dataset.for = tool;
    const buttons = actions.map(([glyph, text, id, run]) => {
      const button = el('button', 'ib');
      button.type = 'button';
      fill(button, glyph, text, id);
      button.onclick = run;
      return button;
    });
    bar.append(...buttons);
    document.getElementById('stage').append(frame, bar);

    // box: what the frame goes round, as { cx, cy, w, h, angle } in pixels of the shown picture, or null for no frame. layout: where that
    // picture is in the well (view.js). name: for a screen reader. around: what the buttons keep clear of when it is more than the box, as
    // [left, top, right, bottom].
    function paint(box, layout, name, around) {
      frame.hidden = bar.hidden = !box;
      if (!box) return;
      const k = layout.zoom, w = box.w * k, h = box.h * k, x = layout.x + box.cx * k, y = layout.y + box.cy * k;
      Object.assign(frame.style, { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${box.angle}deg)` });
      frame.setAttribute('aria-label', name);
      const turn = box.angle * Math.PI / 180, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
      const reachX = around ? (around[2] - around[0]) / 2 * k : (cos * w + sin * h) / 2, reachY = around ? (around[3] - around[1]) / 2 * k : (sin * w + cos * h) / 2;
      const above = y - reachY - 42;
      bar.style.left = `${clamp(x + reachX + 15 - bar.offsetWidth, 8, well.clientWidth - 8 - bar.offsetWidth)}px`;
      bar.style.top = `${clamp(above < TOP_ROOM ? y + reachY + (turns ? 40 : 12) : above, TOP_ROOM, well.clientHeight - dockRoom - 30)}px`;
    }

    return { frame, buttons, paint };
  }

  window.editorSelection = { create };
})();
