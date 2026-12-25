// SPDX-License-Identifier: AGPL-3.0-or-later
// The Backdrop tab of the Background panel: what is behind the picture and the room, corners, shadow and light round it, in one of the styles or set by hand. A new
// choice glides in; the sliders show what they do at once. A classic script that adds window.editorBackdrop.
(() => {
  const { el, icon } = window.pomeloUi;
  const { radio, group } = window.pomeloMarkupBar;
  const { RANGES, NONE, GRADIENTS, COLOURS, PAGES, STYLES, styled, styleOf, pageOf, freed, hasRoom } = window.editorBackdropModel;
  const { pictures } = window.editorBackdropDraw;
  const view = window.editorView;
  // The tiles of the styles in CSS pixels, as in tools.css, and of the fills, which are square.
  const TILE = [84, 60], SMALL = 52;
  // The faded end of a row, as in tools.css.
  const FADE = 26;
  const REDRAW_MS = 300;
  // The room a fill gets when there is none to see it in.
  const ROOM = 10;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // An image of the user's is the same one wherever it was moved to.
  const alike = (a, b) => a?.kind === b?.kind && a?.value === b?.value;

  // tab(): the tab on show. live(backdrop): shows a backdrop for the tab without a history step. commit(backdrop, key): makes it a step. addPicture(): asks for a picture
  // of the user's and resolves its id, or null. isOpen(): whether this tab of the panel is on show. startImage() and finishTool(): open the tool that moves an
  // image of the user's, and leave the tool that is open.
  function create({ tab, live, commit, addPicture, isOpen, startImage, finishTool }) {
    const root = document.getElementById('backview');
    const now = () => tab()?.edit.backdrop ?? NONE;
    const size = () => window.editorGeometry.outputSize(tab().edit.geometry, tab().width, tab().height);
    let gliding = null, timer = 0, frame = 0, drawn = '';

    // Goes to a backdrop, which becomes one step of the history when it is there.
    function glideTo(next, key) {
      settle();
      const from = now();
      if (!tab()?.texture || same(from, next)) return;
      if (reduced()) { commit(next, key); return; }
      const picture = tab(), started = performance.now();
      const finish = () => { cancelAnimationFrame(gliding.id); gliding = null; if (tab() === picture) commit(next, key); };
      const step = (at) => {
        const t = Math.min(1, Math.max(0, at - started) / view.glideMs);
        if (t === 1 || tab() !== picture) { finish(); return; }
        live({ ...next, from, share: view.ease(t) });
        gliding.id = requestAnimationFrame(step);
      };
      gliding = { next, finish, id: requestAnimationFrame(step) };
      paint();
    }
    // A backdrop on the way counts as chosen.
    const chosen = () => gliding?.next ?? now();
    const set = (patch, key) => glideTo({ ...chosen(), ...patch }, key);

    // A whole picture without room round it would hide all of the fill.
    function filled(fill) {
      return { ...chosen(), fill, ...(fill && !tab().edit.cutout && !hasRoom(chosen(), ...size()) && { pad: ROOM }) };
    }
    const fillWith = (fill) => glideTo(filled(fill), 'backdrop-fill');

    // face: what the tile shows, an element or the name of an icon. small: a square one, without its name under it.
    function tile(name, face, run, small) {
      const button = el('button', small ? 'sty small' : 'sty'), shot = el('span', 'shown');
      button.type = 'button';
      button.title = small ? name : '';
      button.setAttribute('aria-label', name);
      if (typeof face === 'string') shot.innerHTML = icon(face);
      else shot.append(face);
      button.append(shot, ...(small ? [] : [name]));
      button.onclick = run;
      return button;
    }
    // Shows whether a tile is chosen; one that just was is brought into sight in its row.
    function mark(button, on) {
      const row = button.closest('.strip, .pages'), before = button.getBoundingClientRect().left - row.getBoundingClientRect().left, left = before + row.scrollLeft;
      if (on && !button.classList.contains('on') && (before < FADE || before + button.offsetWidth > row.clientWidth - FADE)) row.scrollTo({ left: left - (row.clientWidth - button.offsetWidth) / 2, behavior: reduced() ? 'auto' : 'smooth' });
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    }

    const styles = STYLES.map((style) => {
      const face = style.id === 'none' ? 'ban' : el('canvas');
      return { style, face, button: tile(style.name, face, () => set(styled(chosen(), style), 'backdrop-style')) };
    });
    const looks = window.editorStrip.create('Style');
    looks.append(...styles.map(({ button }) => button));

    const painted = ([from, to, glow, x, y]) => {
      const face = el('i');
      face.style.background = `radial-gradient(circle at ${x * 100}% ${y * 100}%, ${glow}, transparent 75%), linear-gradient(135deg, ${from}, ${to})`;
      return face;
    };
    const blurs = { blur: el('canvas'), glow: el('canvas') };
    const fillTile = (name, face, fill) => { const made = { fill, button: tile(name, face, () => fillWith(made.fill), true) }; return made; };
    const capital = (id) => id[0].toUpperCase() + id.slice(1);
    const fills = [
      fillTile('None', 'ban', null), fillTile('Blur', blurs.blur, { kind: 'blur' }), fillTile('Glow', blurs.glow, { kind: 'glow' }),
      ...Object.entries(GRADIENTS).map(([id, gradient]) => fillTile(capital(id), painted(gradient), { kind: 'gradient', value: id })),
    ];
    const add = tile('Add an image', 'plus', addOwn, true);
    const backs = window.editorStrip.create('Fill');
    backs.append(add, ...fills.map(({ button }) => button));

    async function addOwn() {
      settle();
      const asked = tab(), id = await addPicture();
      if (!id) return;
      const face = el('canvas'), bitmap = pictures.get(id), side = Math.round(SMALL * devicePixelRatio), k = side / Math.min(bitmap.width, bitmap.height);
      face.width = face.height = side;
      face.getContext('2d').drawImage(bitmap, (side - bitmap.width * k) / 2, (side - bitmap.height * k) / 2, bitmap.width * k, bitmap.height * k);
      const name = `Your image ${pictures.size}`, own = fillTile(name, face, { kind: 'picture', value: id, ...image.WHOLE }), box = el('div', 'own'), tune = el('button', 'tune');
      tune.type = 'button';
      tune.title = 'Move or enlarge this image';
      tune.setAttribute('aria-label', `Adjust ${name}`);
      tune.innerHTML = icon('sliders');
      tune.onclick = image.toggle;
      box.append(own.button, tune);
      fills.push(Object.assign(own, { tune }));
      add.after(box);
      if (tab() === asked) fillWith(own.fill);
      else paint();
    }

    const image = window.editorBackdropImage.create({
      tab, isOpen, settle, start: startImage, finish: finishTool, commit: (key) => commit(now(), key),
      fill: () => (chosen().fill?.kind === 'picture' ? chosen().fill : null),
      change: (fill) => { finishGlide(); live({ ...now(), fill }); },
      changed: paint, ended: () => fills.find((made) => made.tune && alike(made.fill, now().fill))?.button.focus({ preventScroll: true }),
    });

    const colours = group('Colour', 'dots');
    const swatches = COLOURS.map(([name, value]) => {
      const button = radio('sw', name, false, () => fillWith({ kind: 'colour', value }));
      button.style.background = value;
      return { value, button };
    });
    const any = el('label', 'sw more'), picker = el('input');
    picker.type = 'color';
    any.title = 'Any colour';
    picker.setAttribute('aria-label', 'Any colour');
    any.append(picker);
    picker.addEventListener('input', () => {
      finishGlide();
      live(filled({ kind: 'colour', value: picker.value }));
    });
    picker.addEventListener('change', () => commit(now(), 'backdrop-colour'));
    colours.append(...swatches.map(({ button }) => button), any);

    const slider = (label, key) => window.editorSliders.create({
      label, min: RANGES[key][0], max: RANGES[key][1], step: 1, neutral: RANGES[key][2], show: String, get: () => chosen()[key],
      set: (value) => { finishGlide(); live({ ...now(), [key]: value }); pad.paint(); },
      done: () => { if (tab()) commit(now(), `backdrop-${key}`); },
    });
    const frames = [slider('Padding', 'pad'), slider('Corners', 'corners'), slider('Lift', 'lift'), slider('Edge', 'edge')];
    const shades = [slider('Softness', 'softness'), slider('Distance', 'distance'), slider('Strength', 'strength')];

    const pad = window.editorShadowPad.create({
      tab, look: chosen, colours: blurs.glow, tint: (tinted) => set({ tinted }, 'backdrop-tint'),
      turn: (direction) => { finishGlide(); live({ ...now(), direction }); pad.paint(); }, turned: () => commit(now(), 'backdrop-direction'),
    });

    const shadow = window.pomeloSection.create('Shadow');
    shadow.el.classList.add('sub');
    shadow.inner.append(...shades.map((made) => made.el), pad.el);

    const pages = el('div', 'pages');
    pages.setAttribute('role', 'group');
    pages.setAttribute('aria-label', 'Page');
    const shapes = Object.keys(PAGES).map((page) => {
      const button = el('button'), name = page[0].toUpperCase() + page.slice(1);
      button.type = 'button';
      button.append(window.editorCrop.glyphOf([page, null, page]), name);
      button.onclick = () => {
        settle();
        if (page !== 'free') set({ page, at: [0, 0], free: NONE.free }, 'backdrop-page');
        else if (now().page !== 'free') commit(freed(now(), ...size(), pageOf(now(), ...size())), 'backdrop-page');
      };
      pages.append(button);
      return { page, button };
    });

    const heading = (text) => el('h3', 'grouphead', text);
    root.append(heading('Style'), looks, heading('Fill'), backs, image.el, colours, heading('Frame'), ...frames.map((made) => made.el), shadow.el, heading('Page'), pages);
    const place = window.editorBackdropPlace.create({ tab, isOpen, live, commit, settle, adjusting: image.isOn });

    function drawInto(canvas, edit, size, filter = 'none') {
      const picture = view.sample(edit, size);
      if (!picture) return false;
      const { width, height, rgba } = picture, image = new ImageData(new Uint8ClampedArray(rgba.buffer), width, height);
      [canvas.width, canvas.height] = [width, height];
      const ctx = canvas.getContext('2d');
      ctx.putImageData(image, 0, 0);
      if (filter !== 'none') { ctx.filter = filter; ctx.drawImage(canvas, 0, 0); }
      return true;
    }
    // What the tiles are drawn from. A style brings its own backdrop, and the marks are left out.
    const source = (t) => `${t.token} ${JSON.stringify({ ...t.edit, backdrop: null, marks: null, details: null })}`;

    // One tile a frame, so the panel never stalls.
    async function draw() {
      const t = tab(), from = source(t), started = performance.now(), plain = { ...t.edit, backdrop: NONE };
      await view.warm();
      const small = [SMALL, SMALL].map((side) => Math.round(side * devicePixelRatio)), wide = TILE.map((side) => Math.round(side * devicePixelRatio));
      const jobs = [
        ...styles.filter(({ style }) => style.id !== 'none').map(({ style, face }) => () => drawInto(face, { ...plain, backdrop: { ...NONE, ...style.set, page: TILE[0] / TILE[1] } }, wide)),
        ...Object.entries({ blur: 'blur(2px) saturate(1.1)', glow: 'blur(7px) saturate(1.5)' }).map(([id, filter]) => () => drawInto(blurs[id], { ...plain, cutout: null }, small, filter)),
      ];
      const next = () => {
        if (!isOpen() || gliding || tab() !== t || !t.texture || source(t) !== from) return;
        if (!jobs.shift()()) return;
        if (jobs.length) { frame = requestAnimationFrame(next); return; }
        drawn = from;
        pad.coloured();
        window.editorApi.took('backdrop tiles drawn', performance.now() - started, styles.length);
      };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(next);
    }
    // The tiles follow an edit 300 ms after the last change, and come at once when the tab opens.
    function edited() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      const t = tab();
      if (isOpen() && t?.texture && !gliding && source(t) !== drawn) timer = setTimeout(draw, drawn ? REDRAW_MS : 0);
    }

    function paintControls() {
      for (const made of [...frames, ...shades]) made.paint();
      pad.paint();
    }

    function paint() {
      image.paint();
      if (!isOpen()) { place.paint(); return; }
      const look = chosen(), { fill, page } = look, style = styleOf(look), whole = !tab()?.edit.cutout;
      for (const made of styles) mark(made.button, made.style === style);
      for (const made of fills) {
        const on = alike(made.fill, fill);
        mark(made.button, on);
        if (!made.tune) continue;
        // An image keeps where it was moved to while another fill is tried.
        if (on) made.fill = fill;
        made.tune.setAttribute('aria-expanded', String(on && image.isOn()));
      }
      const plain = fill?.kind === 'colour' ? fill.value : null, listed = swatches.some(({ value }) => value === plain);
      for (const { value, button } of swatches) { button.classList.toggle('on', value === plain); button.setAttribute('aria-checked', String(value === plain)); }
      any.classList.toggle('on', !!plain && !listed);
      any.style.background = plain && !listed ? plain : '';
      if (plain) picker.value = plain;
      for (const made of shapes) mark(made.button, made.page === page);
      // The corners and the light on them belong to a whole picture; a cut-out has an outline of its own.
      for (const made of [frames[1], frames[3]]) { made.el.classList.toggle('off', !whole); made.el.inert = !whole; }
      paintControls();
      place.paint();
      edited();
    }

    const finishGlide = () => gliding?.finish();
    function settle() {
      finishGlide();
      for (const made of [...frames, ...shades]) made.flush();
      pad.settle();
      image.settle();
      place.settle();
    }

    return { paint, settle, imageTool: image.tool, freePage: () => isOpen() && now().page === 'free' && !image.isOn() };
  }

  window.editorBackdrop = { create };
})();
