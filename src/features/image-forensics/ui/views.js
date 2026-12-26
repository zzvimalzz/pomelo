// SPDX-License-Identifier: AGPL-3.0-or-later
// The ways to look at a picture: one channel of it, one bit of a channel, what saving it again changes, its grain and its spectrum, and the lens
// that shows a view only round the pointer. It has the tools, the strip of small views over them, and the words that explain a view. planes.js
// draws. A classic script that adds window.forensicsViews.
(() => {
  const { el, icon } = window.pomeloUi;
  const { free, factorOf } = window.forensicsPicture;
  const { CHANNELS } = window.forensicsFindings;
  // strip: it has small views to choose from. jpg: it is for a JPG only. apart: it does not lie over the picture.
  const VIEWS = [
    { id: 'picture', glyph: 'image', name: 'Picture' },
    { id: 'channels', glyph: 'channels', name: 'Channels', strip: true, about: 'One colour of the picture at a time. Bright means a lot of it.', limit: 'Look for something that shows in one colour only.' },
    { id: 'bits', glyph: 'bits', name: 'Bit planes', strip: true, about: "A pixel is made of 8 bits. Changing bit 0 can't be seen, so messages are hidden there.", limit: 'In a photo, noise in bit 0 is normal. JPG makes the low bits meaningless.' },
    { id: 'levels', glyph: 'levels', name: 'Error levels', jpg: true, about: 'What changes when the picture is saved once more. A part that glows may come from elsewhere.', limit: 'Edges and texture always glow. It is a hint and never proof.' },
    { id: 'noise', glyph: 'grain', name: 'Noise', about: 'The fine grain. A pasted part can have a different grain.', limit: 'Light, sharpness and phone cameras change the grain too.' },
    { id: 'spectrum', glyph: 'wave', name: 'Spectrum', apart: true, about: 'Repeating patterns show as bright dots away from the centre.', limit: 'Resizing, screens and fabric make dots too.' },
  ];
  const DOTS = ['#f0524d', '#2fb567', '#4386f5', 'linear-gradient(135deg, #fff 50%, #8e8e96 50%)'];
  const wordsOf = (view) => VIEWS.find(({ id }) => id === view);
  const START = { view: 'picture', channel: 0, bit: 0 };
  // A small view has room for this many pixels, twice what it is drawn at.
  const THUMB = [176, 118];

  // The elements: tools, strip, lens, what (the button for the words) and how (the words). pic: picture.js. load(): resolves the exact pixels of
  // the picture on show as { data, width, height }, or null. isJpg(): whether it is a JPG. opening(view): that one is about to be shown.
  // took(what, ms, count): for the log.
  function create({ tools, strip, lens, what, how, pic, load, isJpg, opening, took }) {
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
      const area = wordsOf(look.view).apart ? null : pic.wanted(), [small, bitmap] = await Promise.all([planes.ask(look), area && planes.ask({ ...look, area })]);
      return small && { look, small, part: bitmap && { bitmap, area } };
    }

    // While one view is drawn only the last of those asked for is remembered, so holding an arrow key down does not fall behind.
    async function draw() {
      if (drawing) return;
      drawing = true;
      while (next) {
        const { look, smooth, asked } = next, of = planes, { apart, strip: many } = wordsOf(look.view);
        next = null;
        const layer = await makeLayer(look);
        if (!layer) continue;
        if (of !== planes || look.view !== at.view) free(layer);
        else {
          if (apart) pic.stand(layer.small);
          else pic.look(layer, smooth);
          if (asked && !many) took(look.view, performance.now() - asked, picture.width * picture.height);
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
      opening(at.view);
      if (at.view === 'picture') {
        next = null;
        pic.look(null, smooth);
        return;
      }
      if (!planes) {
        opened = performance.now();
        planes = window.forensicsWorker.open('planes.js', pixels, (told) => {
          end();
          show({ view: 'picture' });
          if (!told) say("This view can't be shown");
        });
      }
      next = { look: at, smooth, asked: performance.now() };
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
      if (strip.hidden) filled = '';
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

    const offered = (view) => !view.jpg || isJpg();
    function paint() {
      const plain = at.view === 'picture', words = wordsOf(at.view);
      for (const one of tools.children) {
        one.hidden = !offered(wordsOf(one.dataset.view));
        one.classList.toggle('on', one.dataset.view === at.view);
        one.setAttribute('aria-checked', String(one.dataset.view === at.view));
      }
      what.hidden = plain;
      lens.disabled = plain || !!words.apart;
      strip.hidden = !words.strip;
      strip.setAttribute('aria-label', words.name);
      pic.reserve('strip', !!words.strip);
      for (const one of strip.querySelectorAll('button')) one.setAttribute('aria-checked', String(Object.entries(one.look).every(([key, value]) => at[key] === value)));
    }

    // The strip is made again for another view or channel, and only drawn again for another frame. Its small views come one by one.
    async function fill(again) {
      const { width, height, alpha } = picture, key = [at.view, at.view === 'bits' && at.channel, width, height, alpha].join(), made = key !== filled, started = performance.now();
      if (strip.hidden || (!made && !again)) return;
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
      const bits = at.view === 'bits', channels = CHANNELS.map((name, i) => [name, DOTS[i]]).slice(0, picture.alpha ? 4 : 3), k = Math.min(1, THUMB[0] / picture.width, THUMB[1] / picture.height);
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
      const { name, about, limit } = wordsOf(at.view);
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
      if (view && offered(view)) show({ view: view.id });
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

    return { open, isPlain: () => at.view === 'picture', show, renew, press, paint, closeHow, say, close: () => { if (at.view !== 'picture') show({ view: 'picture' }, false); }, sharpen: async (look, area) => (planes ? planes.ask({ ...look, area }) : null) };
  }

  window.forensicsViews = { create };
})();
