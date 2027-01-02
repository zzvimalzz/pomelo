// SPDX-License-Identifier: AGPL-3.0-or-later
// The record: it turns while something plays, has the logo of the program in its middle and the sound around it. window.pomeloRecord(node) puts one in a node.
window.pomeloRecord = (node) => {
  const RADIUS = 54, TURNS = 0.05, CALMS = 240;
  const { el } = window.pomeloUi, waves = window.pomeloWaves, sound = window.pomeloSound, surfaces = window.pomeloSurfaces, { style } = document.body;
  const drop = node.appendChild(el('div', 'drop')), [disk, label, ring] = ['disk', 'label', 'ring'].map((name) => drop.appendChild(el('canvas', name)));
  let colours = window.pomeloCover.fruit, logo = null, whole = false, angle = 0, push = 0, drawn = false;

  return {
    drop,
    get colours() { return colours; },
    get spins() { return Math.abs(push) > 0.02; },
    async show({ kind, src, logo: mark, inPomelo }) {
      const [img, middle] = [src, mark ?? src].map((one) => Object.assign(new Image(), { src: one }));
      document.body.dataset.art = kind;
      if (!(await Promise.all([img, middle].map((one) => one.decode().then(() => true, () => false)))).every(Boolean)) return;
      logo = middle;
      whole = kind === 'cover' && !mark;
      colours = kind === 'fruit' || inPomelo ? window.pomeloCover.fruit : window.pomeloCover.coloursOf(img);
      drawn = false;
      ['lit', 'lit2'].forEach((name, k) => style.setProperty(`--${name}`, waves.css(waves.tint(colours.card, k / 2))));
    },
    push(by) { push = by; },
    roll(degrees) { angle += degrees; },
    paint(ms) {
      if (!drawn) { surfaces.record(disk); surfaces.label(label, colours, logo ?? {}, whole); drawn = true; }
      angle = (angle + ms * (TURNS * sound.energy + push)) % 360;
      push *= Math.exp(-ms / CALMS);
      label.style.rotate = `${angle.toFixed(1)}deg`;
      waves.orbit(ring, colours, RADIUS);
    },
    clear() {
      for (const canvas of [disk, label, ring]) canvas.width = 0;
      drawn = false;
    },
  };
};
