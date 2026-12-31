// SPDX-License-Identifier: AGPL-3.0-or-later
// Two parts of Customise: the tools on the wheel of a file, and the wheel that opens without a file.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const { PARTS, group, row, choice, preview } = window.pomeloCustomise;
  const { CX, CY, R_OUT, R_IN, MOST, svg, pt, segmentPath } = window.pomeloWheelShapes;
  const KEYS = [['both', 'Ctrl or Shift twice'], ['ctrl', 'Ctrl twice'], ['shift', 'Shift twice'], ['off', 'Off']];

  function drawIcon(name, parent) {
    for (const d of window.pomeloToolIcons[name]) svg('path', { d }, parent);
  }

  function toolRow({ tools, settings }) {
    const shown = tools.file.filter(({ id }) => id !== 'forensic' || settings.forensics), line = el('span', 'toolrow');
    line.style.setProperty('--n', shown.length);
    line.append(...shown.map(({ label, icon }) => {
      const tool = el('i');
      drawIcon(icon, svg('svg', { viewBox: '0 0 24 24' }, tool));
      tool.append(el('span', '', label));
      return tool;
    }));
    return line;
  }

  function swell(scene, at) {
    const line = scene.firstElementChild, tools = [...line.children];
    const size = tools[0].offsetWidth, step = tools[1].offsetLeft - tools[0].offsetLeft;
    const x = at && (at.keys ? size / 2 : at.x * scene.offsetWidth - (scene.offsetWidth - line.offsetWidth) / 2);
    const near = at ? Math.min(Math.max(Math.floor(x / step), 0), tools.length - 1) : -1;
    const grow = tools.map((_, i) => (at && !reducedMotion() ? 1 + 0.42 * Math.exp(-(((i * step + size / 2 - x) / (step * 1.15)) ** 2)) : 1));
    const extra = grow.reduce((sum, by) => sum + (by - 1) * size, 0);
    let left = at ? -extra * Math.min(Math.max(x / line.offsetWidth, 0), 1) : 0;
    tools.forEach((tool, i) => {
      const wider = (grow[i] - 1) * size;
      tool.style.translate = `${left + wider / 2}px 0`;
      tool.style.scale = grow[i];
      tool.classList.toggle('hot', i === near);
      left += wider;
    });
  }

  function ring({ tools }) {
    const picture = svg('svg', { class: 'mini', viewBox: '30 30 340 340' }), shown = tools.desktop.slice(0, MOST), step = 360 / shown.length;
    svg('circle', { class: 'plate', cx: CX, cy: CY, r: 170 }, picture);
    shown.forEach(({ label, icon }, i) => {
      const mid = -90 + i * step, [x, y] = pt((R_OUT + R_IN) / 2, mid), [outX, outY] = pt(8, mid);
      const seg = svg('g', { class: 'seg' }, picture);
      seg.style.setProperty('--out-x', `${outX - CX}px`);
      seg.style.setProperty('--out-y', `${outY - CY}px`);
      svg('path', { d: segmentPath(mid, step) }, seg);
      drawIcon(icon, svg('g', { class: 'ticon', transform: `translate(${x - 11} ${y - 20}) scale(.92)` }, seg));
      svg('text', { class: 'label', x, y: y + 20 }, seg).textContent = label;
    });
    svg('circle', { class: 'disc', cx: CX, cy: CY, r: R_IN - 8 }, picture);
    svg('image', { href: 'logo.png', x: CX - 26, y: CY - 26, width: 52, height: 52 }, picture);
    return picture;
  }

  function light(scene, at) {
    const segments = [...scene.querySelectorAll('.seg')], box = scene.firstElementChild.getBoundingClientRect();
    let hot = at?.keys ? 0 : -1;
    if (at && !at.keys) {
      const dx = at.left - box.left - box.width / 2, dy = at.top - box.top - box.height / 2;
      const turn = (Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360;
      if (Math.hypot(dx, dy) > box.width * 0.17) hot = Math.round(turn / (360 / segments.length)) % segments.length;
    }
    segments.forEach((segment, i) => segment.classList.toggle('hot', i === hot));
  }

  PARTS.tools = {
    small: toolRow,
    react: swell,
    fill(pane, { get, save }) {
      const box = preview(), forensic = el('input', 'switch'), line = row('Forensic', forensic);
      forensic.type = 'checkbox';
      forensic.setAttribute('aria-label', 'Forensic');
      forensic.onchange = () => save({ forensics: forensic.checked });
      line.title = 'See what the file of a picture holds besides the picture';
      pane.append(box, group(line));
      return { hero: () => box.firstElementChild, paint() { box.replaceChildren(toolRow(get())); forensic.checked = get().settings.forensics; } };
    },
  };

  PARTS.wheel = {
    small: ring,
    react: light,
    fill(pane, ctx) {
      const box = preview(), key = choice('Open the wheel', 'desktopKey', KEYS, ctx);
      box.append(ring(ctx.get()));
      pane.append(box, group(key.el));
      return { hero: () => box.firstElementChild, paint: key.paint };
    },
  };
})();
