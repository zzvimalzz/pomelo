// SPDX-License-Identifier: AGPL-3.0-or-later
// The frame round what is chosen on the picture, with a handle at each corner, and the buttons beside it. A classic script that adds
// window.editorSelection.
(() => {
  const { el } = window.pomeloUi;
  const { fill } = window.editorKeys;
  // The corners of the well where Cancel and Done sit, in CSS pixels from its top.
  const TOP_ROOM = 48;
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  // tool: the tool the frame belongs to. actions: the buttons, as [icon, name, key id, what it does]. dockRoom(): the CSS pixels its docks take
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
    // picture is in the well (view.js). name: for a screen reader. ends: for a line, the highest and the lowest point of it, which the buttons
    // stand over or under in place of the corner of the box.
    function paint(box, layout, name, ends) {
      frame.hidden = bar.hidden = !box;
      if (!box) return;
      const k = layout.zoom, w = box.w * k, h = box.h * k, x = layout.x + box.cx * k, y = layout.y + box.cy * k;
      Object.assign(frame.style, { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px`, transform: `rotate(${box.angle}deg)` });
      frame.setAttribute('aria-label', name);
      const turn = box.angle * Math.PI / 180, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
      const wide = bar.offsetWidth, lowest = well.clientHeight - dockRoom() - 30, reachX = (cos * w + sin * h) / 2, reachY = (sin * w + cos * h) / 2;
      const [high, low] = ends ? ends.map(([px, py]) => [layout.x + px * k - wide / 2, layout.y + py * k]) : [-reachY, reachY].map((by) => [x + reachX + 15 - wide, y + by]);
      let [left, top] = [high[0], high[1] - 42];
      if (top < TOP_ROOM) [left, top] = [low[0], low[1] + (turns && !ends ? 40 : 12)];
      // A line from the top to the bottom has no room over or under it: beside its upper end, on the side it does not go to.
      if (ends && top > lowest) [left, top] = [high[0] + (low[0] < high[0] ? 1 : -1) * (wide / 2 + 22), high[1] - 15];
      bar.style.left = `${clamp(left, 8, well.clientWidth - 8 - wide)}px`;
      bar.style.top = `${clamp(top, TOP_ROOM, lowest)}px`;
    }

    return { frame, buttons, paint };
  }

  window.editorSelection = { create };
})();
