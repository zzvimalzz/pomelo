// SPDX-License-Identifier: AGPL-3.0-or-later
// The lines between the pictures of a grid, which are dragged or moved with the arrow keys to share out the room. A classic script that adds window.editorCollageLines.
(() => {
  const { el } = window.pomeloUi;
  const { sizeOf, linesOf, pulled } = window.editorCollageModel;
  const STEP = 0.01;
  const GRIP = 7;

  function create({ root, tab, follow, pointAt, live, commit, settle }) {
    const seams = [];
    let held = false;

    const now = () => tab().edit.collage;
    const across = (axis, size) => size[axis] - now().gap / 1000 * Math.max(...size);
    function seamAt(n) {
      const seam = el('div', 'seam');
      seam.tabIndex = 0;
      seam.setAttribute('role', 'separator');
      seam.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        settle();
        const start = now(), line = linesOf(start.boxes)[n], from = pointAt(e)[line.axis], room = across(line.axis, sizeOf(start));
        held = true;
        seam.classList.add('held');
        follow(seam, e, (m) => live({ ...start, boxes: pulled(start.boxes, line, line.at + (pointAt(m)[line.axis] - from) / room) }), (same) => {
          held = false;
          seam.classList.remove('held');
          if (same) commit(now(), null);
        });
      });
      seam.addEventListener('keydown', (e) => {
        const line = linesOf(now().boxes)[n], by = (line.axis ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 })[e.key];
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        settle();
        commit({ ...now(), boxes: pulled(now().boxes, line, line.at + by * STEP) }, 'collage-line');
      });
      return seam;
    }

    function paint(on, size, px, turned) {
      const { boxes, gap } = now(), lines = on ? linesOf(boxes) : [], between = gap / 1000 * Math.max(...size), wide = Math.max(between, 2 * GRIP * px);
      // Taking the one that is dragged out of the page would end its pointer capture.
      if (!held) {
        while (seams.length < lines.length) { seams.push(seamAt(seams.length)); root.append(seams.at(-1)); }
        for (const seam of seams.splice(lines.length)) seam.remove();
      }
      lines.slice(0, seams.length).forEach(({ axis, at, from, to, low, high }, n) => {
        const middle = between / 2 + at * across(axis, size), start = between + from * across(1 - axis, size), long = (to - from) * across(1 - axis, size) - between;
        const [x, y, w, h] = axis ? [start, middle - wide / 2, long, wide] : [middle - wide / 2, start, wide, long];
        Object.assign(seams[n].style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
        seams[n].classList.toggle('upright', turned === !!axis);
        seams[n].classList.toggle('across', !!axis);
        for (const [name, value] of Object.entries({ label: 'Line between pictures. Move it with the arrow keys', orientation: axis ? 'horizontal' : 'vertical', valuenow: Math.round(at * 100), valuemin: Math.round(low * 100), valuemax: Math.round(high * 100) })) seams[n].setAttribute(`aria-${name}`, value);
      });
    }
    return { paint };
  }

  window.editorCollageLines = { create };
})();
