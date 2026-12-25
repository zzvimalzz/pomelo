// SPDX-License-Identifier: AGPL-3.0-or-later
// The ways to look at a picture: one channel of it, one bit of a channel, and the lens that shows either only round the pointer. It has the
// tools, the strip of small views over them, and the words that explain a view. planes.js draws. A classic script that adds window.forensicsViews.
(() => {
  const { el, icon } = window.pomeloUi;
  const { free, factorOf } = window.forensicsPicture;
  const VIEWS = [
    { id: 'picture', glyph: 'image', name: 'Picture' },
    { id: 'channels', glyph: 'channels', name: 'Channels', about: 'One colour of the picture at a time. Bright means a lot of it.', limit: 'Look for something that shows in one colour only.' },
    { id: 'bits', glyph: 'bits', name: 'Bit planes', about: "A pixel is made of 8 bits. Changing bit 0 can't be seen, so messages are hidden there.", limit: 'In a photo, noise in bit 0 is normal. JPG makes the low bits meaningless.' },
  ];
  const CHANNELS = [['Red', '#f0524d'], ['Green', '#2fb567'], ['Blue', '#4386f5'], ['Alpha', 'linear-gradient(135deg, #fff 50%, #8e8e96 50%)']];
  const START = { view: 'picture', channel: 0, bit: 0 };
  // A small view has room for this many pixels, twice what it is drawn at.
  const THUMB = [176, 118];

  // The elements: tools, strip, lens, what (the button for the words) and how (the words). pic: picture.js. load(): resolves the exact pixels of
  // the picture on show as { data, width, height }, or null. opening(): a view is about to be laid over it. took(what, ms, count): for the log.
  function create({ tools, strip, lens, what, how, pic, load, opening, took }) {
    let picture = null, planes = null, at = START, next = null, drawing = false, filled = '', fills = 0, opened = 0;

    const button = (cls, name, run) => {
      const made = el('button', cls);
      made.type = 'button';
      made.title = name;
      made.setAttribute('aria-label', name);
      made.setAttribute('role', 'radio');
      made.onclick = run;
      return made;
    };

    async function makeLayer(look) {
      const area = pic.wanted(), [small, bitmap] = await Promise.all([planes.ask(look), area && planes.ask({ ...look, area })]);
      return small && { look, small, part: bitmap && { bitmap, area } };
    }

    // While one view is drawn only the last of those asked for is remembered, so holding an arrow key down does not fall behind.
    async function draw() {
      if (drawing) return;
      drawing = true;
      while (next) {
        const { look, smooth } = next, of = planes;
        next = null;
        const layer = await makeLayer(look);
        if (!layer) continue;
        if (of !== planes || at.view === 'picture') free(layer);
        else {
          pic.look(layer, smooth);
          if (opened) took('view', performance.now() - opened, picture.width * picture.height);
          opened = 0;
        }
      }
      drawing = false;
    }

    function show(patch, smooth = true) {
      at = { ...at, ...patch };
      closeHow();
      paint();
      if (at.view === 'picture') {
        next = null;
        pic.look(null, smooth);
        return;
      }
      opening();
      if (!planes) {
        opened = performance.now();
        planes = window.forensicsWorker.open('planes.js', pixels, (told) => {
          end();
          show({ view: 'picture' });
          if (!told) say("This view can't be shown");
        });
      }
      next = { look: at, smooth };
      draw();
      fill();
    }

    async function pixels() {
      const found = await load();
      return found && [{ pixels: found.data.buffer, width: found.width, height: found.height, factor: factorOf(found.width, found.height) }, [found.data.buffer]];
    }

    // Another frame or page of the picture is on show. The view that is on stays on and is drawn again. Resolves when its pixels are there.
    function renew(shown) {
      picture = shown;
      if (at.view === 'picture') { end(); return; }
      const ready = planes.renew();
      next = { look: at, smooth: false };
      draw();
      fill(true);
      return ready;
    }

    function end() {
      planes?.end();
      planes = null;
      next = null;
      filled = '';
    }

    function paint() {
      const plain = at.view === 'picture', words = VIEWS.find(({ id }) => id === at.view);
      for (const one of tools.children) {
        one.classList.toggle('on', one.dataset.view === at.view);
        one.setAttribute('aria-checked', String(one.dataset.view === at.view));
      }
      lens.disabled = what.hidden = plain;
      strip.hidden = plain;
      strip.setAttribute('aria-label', words.name);
      pic.reserve('strip', !plain);
      for (const one of strip.querySelectorAll('button')) one.setAttribute('aria-checked', String(Object.entries(one.look).every(([key, value]) => at[key] === value)));
    }

    // The strip is made again for another view or channel, and only drawn again for another frame. Its small views come one by one.
    async function fill(again) {
      const { width, height, alpha } = picture, key = [at.view, at.view === 'bits' && at.channel, width, height, alpha].join(), made = key !== filled, started = performance.now();
      if (!made && !again) return;
      if (made) makeStrip();
      filled = key;
      const look = at, mine = ++fills, views = strip.querySelectorAll('.th');
      for (const one of views) {
        const bitmap = await planes?.ask({ ...look, ...one.look, thumb: { width: one.firstChild.width, height: one.firstChild.height } });
        if (!bitmap) return;
        if (mine === fills) one.firstChild.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        if (mine !== fills) return;
      }
      if (made) took('strip', performance.now() - started, views.length);
    }

    function makeStrip() {
      const bits = at.view === 'bits', channels = CHANNELS.slice(0, picture.alpha ? 4 : 3), k = Math.min(1, THUMB[0] / picture.width, THUMB[1] / picture.height);
      const thumb = { width: Math.max(1, Math.round(picture.width * k)), height: Math.max(1, Math.round(picture.height * k)) };
      const choice = (cls, name, look) => Object.assign(button(cls, name, () => show(look)), { look });
      const small = (cls, name, label, look) => {
        const made = choice(cls, name, look);
        made.append(Object.assign(el('canvas'), thumb), label);
        return made;
      };
      const views = bits ? Array.from({ length: 8 }, (_, bit) => small('th', `Bit ${bit}`, String(bit), { bit })) : channels.map(([name], channel) => small('th wide', name, name, { channel }));
      strip.replaceChildren(...views);
      if (bits) {
        const dots = el('div', 'dots');
        dots.setAttribute('role', 'radiogroup');
        dots.setAttribute('aria-label', 'Colour');
        dots.append(...channels.map(([name, colour], channel) => { const dot = choice('sw', name, { channel }); dot.style.background = colour; return dot; }));
        strip.prepend(dots);
      }
      paint();
    }

    function closeHow() {
      how.hidden = true;
      what.setAttribute('aria-expanded', 'false');
    }
    function sayHow(...words) {
      how.replaceChildren(...words);
      how.hidden = false;
    }
    const say = (text) => sayHow(el('p', '', text));
    function toggleHow() {
      if (!how.hidden) { closeHow(); return; }
      const { name, about, limit } = VIEWS.find(({ id }) => id === at.view);
      sayHow(el('h2', '', name), el('p', '', about), el('p', '', limit));
      what.setAttribute('aria-expanded', 'true');
    }
    function toggleLens() {
      const on = lens.getAttribute('aria-pressed') !== 'true';
      lens.setAttribute('aria-pressed', String(on));
      pic.setLens(on);
    }

    // picture: { width, height, alpha, factor }, or null for none. It starts as itself, without the lens.
    function open(shown) {
      end();
      picture = shown;
      at = START;
      lens.setAttribute('aria-pressed', 'false');
      strip.replaceChildren();
      closeHow();
      paint();
    }

    // Whether the key was for a view.
    function press(key) {
      const view = VIEWS[Number(key) - 1], step = { arrowleft: -1, arrowright: 1 }[key];
      if (view) show({ view: view.id });
      else if (key === 'l' && !lens.disabled) toggleLens();
      else if (key === 'escape' && !how.hidden) closeHow();
      else if (step && at.view === 'bits') show({ bit: (at.bit + step + 8) % 8 }, false);
      else return false;
      return true;
    }

    VIEWS.forEach(({ id, glyph, name }, i) => {
      const made = button('tool', `${name} (${i + 1})`, () => show({ view: id }));
      made.dataset.view = id;
      made.innerHTML = icon(glyph);
      made.append(el('span', 'lbl', name));
      tools.append(made);
    });
    lens.innerHTML = icon('lens');
    lens.onclick = toggleLens;
    what.innerHTML = icon('help');
    what.onclick = toggleHow;

    return { open, renew, press, closeHow, say, close: () => { if (at.view !== 'picture') show({ view: 'picture' }, false); }, sharpen: async (look, area) => (planes ? planes.ask({ ...look, area }) : null) };
  }

  window.forensicsViews = { create };
})();
