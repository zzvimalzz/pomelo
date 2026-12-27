// SPDX-License-Identifier: AGPL-3.0-or-later
// The strip over the file explorer: every file of a ZIP from its first byte to its last, as the ribbon in Findings shows the picture. A classic
// script that adds window.forensicsStrip.
(() => {
  const { el } = window.pomeloUi, { shownName } = window.forensicsFindings;
  const BARS = 170, LEAST_H = 4, TIP_ROOM = 60;

  function barsOf(files) {
    const all = [...files].sort((a, b) => a.place - b.place), { length } = all;
    if (length > BARS) return Array.from({ length: BARS }, (_, i) => { const some = all.slice(Math.floor(i * length / BARS), Math.floor((i + 1) * length / BARS)); return { files: some, height: some[0].mixed }; });
    const sizes = all.map(({ packed }) => Math.cbrt(packed)), total = sizes.reduce((sum, size) => sum + size, 0) || 1;
    return all.flatMap((file, i) => {
      const many = 1 + Math.floor((BARS - length) * sizes[i] / total);
      return Array.from({ length: many }, () => ({ files: [file], height: file.mixed }));
    });
  }

  function create({ choose }) {
    const box = el('div', 'map'), canvas = el('canvas'), tip = el('output');
    let bars = [], chosen = null, over = null;

    function paint() {
      const { clientWidth: w, clientHeight: h } = canvas, d = window.devicePixelRatio || 1, ctx = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), step = w / bars.length;
      if (!w || !bars.length) return;
      canvas.width = w * d;
      canvas.height = h * d;
      ctx.scale(d, d);
      bars.forEach((bar, i) => {
        const lit = bar.files.includes(chosen), tall = Math.max(LEAST_H, bar.height ** 3 * h);
        ctx.fillStyle = css.getPropertyValue(lit ? '--accent' : '--wave').trim();
        ctx.globalAlpha = lit || bar.files.includes(over) ? 1 : .5;
        ctx.beginPath();
        ctx.roundRect(i * step, (h - tall) / 2, Math.max(1.2, step - (step > 4 ? 2 : .8)), tall, 1.5);
        ctx.fill();
      });
    }
    const barAt = (e) => bars[Math.min(bars.length - 1, Math.max(0, Math.floor(e.offsetX / canvas.clientWidth * bars.length)))];

    canvas.onpointermove = (e) => {
      [over] = barAt(e).files;
      tip.hidden = false;
      tip.textContent = shownName(over.name);
      tip.style.left = `${Math.min(canvas.clientWidth - TIP_ROOM, Math.max(TIP_ROOM, e.offsetX))}px`;
      paint();
    };
    canvas.onpointerleave = () => { over = null; tip.hidden = true; paint(); };
    canvas.onclick = (e) => choose(barAt(e).files[0]);
    box.setAttribute('aria-hidden', 'true');
    tip.hidden = true;
    box.append(canvas, tip);
    new ResizeObserver(paint).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint);

    return {
      el: box,
      show(files) { bars = barsOf(files); over = null; tip.hidden = true; },
      mark(file) { chosen = file; paint(); },
    };
  }

  window.forensicsStrip = { create, barsOf };
})();
