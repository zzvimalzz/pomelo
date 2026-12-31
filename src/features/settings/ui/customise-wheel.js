// SPDX-License-Identifier: AGPL-3.0-or-later
// Two parts of Customise: the tools on the wheel of a file, and the wheel that opens without a file.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const { PARTS } = window.pomeloCustomise;
  const { drawIcon } = window.pomeloCarry;
  const { svg, MOST } = window.pomeloWheelShapes;
  const ring = window.pomeloRing;
  const KEYS = [['both', 'Ctrl or Shift twice'], ['ctrl', 'Ctrl twice'], ['shift', 'Shift twice'], ['off', 'Off']];
  const ANYWHERE_AROUND = [58, Infinity];

  function toolRow({ wheels }) {
    const line = el('span', 'toolrow'), shown = wheels.tools.on;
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
    const size = tools[0].offsetWidth, step = tools[1] ? tools[1].offsetLeft - tools[0].offsetLeft : size;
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

  function light(scene, at) {
    const segments = [...scene.querySelectorAll('.seg')];
    const hot = at?.keys ? 0 : at ? ring.segmentAt(scene.firstElementChild, { x: at.left, y: at.top }, segments.length, ANYWHERE_AROUND) : -1;
    segments.forEach((segment, i) => segment.classList.toggle('hot', i === hot));
  }

  function editor(pane, title, key, { get, save }, ...above) {
    const box = el('section', 'group arrange'), aside = el('div', 'aside');
    const dial = ring.create(title, (wheel) => save({ wheels: { ...get().settings.wheels, [key]: wheel } }));
    aside.append(...above, dial.tray);
    box.append(dial.wheel, aside, dial.said);
    pane.append(box);
    return { hero: () => dial.wheel, paint: () => dial.show(get().wheels[key]) };
  }

  PARTS.tools = { small: toolRow, react: swell, fill: (pane, ctx) => editor(pane, 'Tools', 'tools', ctx) };

  PARTS.wheel = {
    small: ({ wheels }) => ring.small(wheels.desktop.on.slice(0, MOST)),
    react: light,
    fill(pane, ctx) {
      const list = window.pomeloDropdown.create('Open the wheel', (value) => ctx.save({ desktopKey: value }));
      const { hero, paint } = editor(pane, 'Wheel', 'desktop', ctx, list.el);
      return { hero, paint() { list.set(KEYS, ctx.get().settings.desktopKey); paint(); } };
    },
  };
})();
