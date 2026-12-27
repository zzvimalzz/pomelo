// SPDX-License-Identifier: AGPL-3.0-or-later
// The ways to look at a picture: one channel of it, one bit of a channel, what saving it again changes, its grain and its spectrum, and the lens
// that shows a view only round the pointer. It has the tools, the strip of small views over them, and the words that explain a view. More
// (more.js) and Compare (compare.js) are tools with views of their own. planes.js draws. A classic script that adds window.forensicsViews.
(() => {
  const { el, icon } = window.pomeloUi;
  const { free, factorOf } = window.forensicsPicture;
  const { CHANNELS } = window.forensicsFindings;
  const { PARTS } = window.forensicsCompare;
  // strip: it has something to choose from over the tools. quick: it takes no time worth a line in the log. jpg: it is for a JPG only. apart: it does not lie over the picture.
  const VIEWS = [
    { id: 'picture', glyph: 'image', name: 'Picture' },
    { id: 'channels', glyph: 'channels', name: 'Channels', strip: true, quick: true, about: 'One colour of the picture at a time. Bright means a lot of it.', limit: 'Look for something that shows in one colour only.' },
    { id: 'bits', glyph: 'bits', name: 'Bit planes', strip: true, quick: true, about: "A pixel is made of 8 bits. Changing bit 0 can't be seen, so messages are hidden there.", limit: 'In a photo, noise in bit 0 is normal. JPG makes the low bits meaningless.' },
    { id: 'levels', glyph: 'levels', name: 'Error levels', jpg: true, about: 'What changes when the picture is saved once more. A part that glows may come from elsewhere.', limit: 'Edges and texture always glow. It is a hint and never proof.' },
    { id: 'noise', glyph: 'grain', name: 'Noise', about: 'The fine grain. A pasted part can have a different grain.', limit: 'Light, sharpness and phone cameras change the grain too.' },
    { id: 'spectrum', glyph: 'wave', name: 'Spectrum', apart: true, about: 'Repeating patterns show as bright dots away from the centre.', limit: 'Resizing, screens and fabric make dots too.' },
    { id: 'compare', glyph: 'compare', name: 'Compare', strip: true },
    { id: 'more', glyph: 'more', name: 'More', strip: true },
  ];
  const DOTS = ['#f0524d', '#2fb567', '#4386f5', 'linear-gradient(135deg, #fff 50%, #8e8e96 50%)'];
  const toolOf = (view) => VIEWS.find(({ id }) => id === view);
  // more: which of the views under More, part: which one of Compare.
  const START = { view: 'picture', channel: 0, bit: 0, more: null, part: 'side' };
  // The strip begins 14 pixels inside the room of the tools and has 12 free over it.
  const OVER = 12 - 14;
  // A small view has room for this many pixels, twice what it is drawn at.
  const THUMB = [176, 118];

  // The elements: tools, strip, lens, what (the button for the words) and how (the words). pic: picture.js. load(): resolves the exact pixels of
  // the picture on show as { data, width, height }, or null. isJpg(): whether it is a JPG. more: see more.js.
  // compare: see compare.js. shown(): the tab on show. opening(view): that one is about to be shown.
  // took(what, ms, count): for the log.
  function create({ tools, strip, lens, what, how, pic, load, isJpg, more, compare, shown: tab, opening, took }) {
    let picture = null, planes = null, at = START, next = null, drawing = false, filled = '', fills = 0, opened = 0, stays = null;
    const busy = el('div', 'scanline busy');
    busy.hidden = true;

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
      const most = look.view === 'compare', area = toolOf(look.view).apart ? null : pic.wanted(most), [small, bitmap] = await Promise.all([planes.ask(look), area && planes.ask({ ...look, area })]);
      return small && { look, small, most, part: bitmap && { bitmap, area } };
    }

    // While one view is drawn only the last of those asked for is remembered, so holding an arrow key down does not fall behind.
    async function draw() {
      if (drawing) return;
      drawing = true;
      while (next) {
        const { look, smooth, asked } = next, of = planes, { apart, quick } = toolOf(look.view);
        next = null;
        const layer = await makeLayer(look);
        if (!layer) continue;
        if (of !== planes || !['view', 'more', 'part'].every((one) => look[one] === at[one])) free(layer);
        else {
          if (apart) pic.stand(layer.small);
          else pic.look(layer, smooth);
          if (asked && !quick) took(look.view, performance.now() - asked, picture.width * picture.height);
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
      if (at.view !== 'compare') compare.show(null);
      if (at.view !== 'more') more.stop();
      if (at.view === 'picture') {
        next = null;
        pic.look(null, smooth);
        return;
      }
      const first = !planes;
      if (first) {
        planes = window.forensicsWorker.open('planes.js', pixels, (told) => {
          end();
          if (told) show({ view: 'picture' });
          else fail();
        });
      }
      if (at.view === 'compare') compare.show(at.part);
      paint();
      fill();
      if (at.view === 'compare' && at.part === 'side') {
        next = null;
        pic.look(null, false);
        return;
      }
      if (first) opened = performance.now();
      queue(at, smooth);
    }

    // Draws a view, once what it needs besides the pixels is there. The one before stays until then.
    async function queue(look, smooth) {
      const asked = performance.now(), of = planes, got = look.view === 'compare' ? compare.ready() : look.view !== 'more' || more.ready(tab(), look.more, ask);
      busy.hidden = look.view !== 'more' || got === true;
      const ready = await got;
      if (of !== planes || look !== at) return;
      busy.hidden = true;
      if (!ready) {
        if (look.view === 'compare') show({ part: 'side' });
        else fail();
        return;
      }
      next = { look, smooth, asked };
      draw();
    }
    // Puts something to the worker of the views, and resolves null when it has ended.
    const ask = async (what, transfer) => (planes ? planes.ask(what, transfer) : null);
    function fail() {
      show({ view: 'picture' });
      say("This view can't be shown");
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
      if (at.view === 'compare') {
        compare.forget();
        show({}, false);
        return ready;
      }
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
      more.forget();
      compare.forget();
    }

    const offered = (view) => !view.jpg || isJpg();
    const wordsOf = ({ view, more: one, part }) => ({ more: () => more.wordsOf(one), compare: () => PARTS[part] }[view]?.() ?? toolOf(view));
    function paint() {
      const plain = at.view === 'picture', tool = toolOf(at.view), compared = at.view === 'compare';
      for (const one of tools.children) {
        one.hidden = !offered(toolOf(one.dataset.view));
        one.classList.toggle('on', one.dataset.view === at.view);
        one.setAttribute('aria-checked', String(one.dataset.view === at.view));
      }
      what.hidden = plain || (compared && !compare.hasOther());
      lens.disabled = plain || !!tool.apart || (compared && at.part === 'side');
      strip.hidden = !tool.strip || (compared && !compare.fits());
      strip.setAttribute('aria-label', tool.name);
      for (const one of strip.querySelectorAll('button')) one.setAttribute('aria-checked', String(Object.entries(one.look).every(([key, value]) => at[key] === value)));
      makeRoom();
    }
    const makeRoom = () => pic.reserve('strip', strip.hidden ? 0 : strip.offsetHeight + OVER);
    new ResizeObserver(makeRoom).observe(strip);

    // The strip is made again for another view or channel, and only drawn again for another frame. Its small views come one by one, those that
    // take long last.
    async function fill(again) {
      const { width, height, alpha } = picture, ids = at.view === 'more' && more.viewsOf(tab()).map(({ id }) => id);
      const key = [at.view, at.view === 'bits' && at.channel, ids, width, height, alpha].join(), made = key !== filled, started = performance.now();
      if (strip.hidden || (!made && !again)) return;
      if (made) makeStrip();
      filled = key;
      const look = at, mine = ++fills, views = [...strip.querySelectorAll('.th')].sort((a, b) => more.isSlow(a.look.more) - more.isSlow(b.look.more));
      for (const one of views) {
        const there = !one.look.more || await more.ready(tab(), one.look.more, ask);
        if (mine !== fills) return;
        if (at.view !== look.view) { filled = ''; return; }
        if (!there) continue;
        const bitmap = await planes?.ask({ ...look, ...one.look, thumb: { width: one.firstChild.width, height: one.firstChild.height } });
        if (!bitmap) return;
        if (mine === fills) one.firstChild.getContext('2d').drawImage(bitmap, 0, 0);
        bitmap.close();
        if (mine !== fills) return;
      }
      if (made && views.length) took('strip', performance.now() - started, views.length);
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
      const inStrip = {
        bits: () => Array.from({ length: 8 }, (_, bit) => small('th', `Bit ${bit}`, String(bit), { bit })),
        channels: () => channels.map(([name], channel) => small('th wide', name, name, { channel })),
        more: () => [...more.viewsOf(tab()).map(({ id, name }) => small('th', name, name, { more: id })), busy],
        compare: () => { const both = el('div', 'seg3'); both.append(...Object.entries(PARTS).map(([part, { name }]) => { const made = choice('', name, { part }); made.removeAttribute('title'); made.textContent = name; return made; })); return [both]; },
      };
      strip.replaceChildren(...inStrip[at.view]());
      strip.dataset.of = at.view;
      strip.classList.toggle('long', at.view === 'more' && strip.childElementCount > 6);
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
      const { name, about, limit } = wordsOf(at);
      sayHow(el('h2', '', name), ...[about, limit].filter(Boolean).map((words) => el('p', '', words)));
      what.setAttribute('aria-expanded', 'true');
    }
    function toggleLens() {
      const on = lens.getAttribute('aria-pressed') !== 'true';
      lens.setAttribute('aria-pressed', String(on));
      pic.setLens(on);
    }

    // picture: { width, height, alpha, factor }, or null for none. It starts as itself, without the lens, unless pictures are being compared.
    function open(shown) {
      if (at.view === 'compare') stays = at.part;
      end();
      compare.show(null);
      picture = shown;
      at = START;
      lens.setAttribute('aria-pressed', 'false');
      strip.replaceChildren();
      closeHow();
      paint();
      if (!shown || !stays) return;
      show({ view: 'compare', part: stays }, false);
      stays = null;
    }

    function choose(view) {
      if (view !== at.view) show({ view, part: 'side', more: view === 'more' ? moreOf(at.more) : at.more });
    }
    // That view under More when it is there, or the first one, or the one `step` further.
    function moreOf(id, step = 0) {
      const ids = more.viewsOf(tab()).map((one) => one.id);
      return ids[(Math.max(0, ids.indexOf(id)) + step + ids.length) % ids.length];
    }

    // Whether the key was for a view.
    function press(key) {
      const view = VIEWS[Number(key) - 1], step = { arrowleft: -1, arrowright: 1 }[key];
      if (view && offered(view)) choose(view.id);
      else if (key === 'l' && !lens.disabled) toggleLens();
      else if (key === 'escape' && !how.hidden) closeHow();
      else if (key === 'escape' && !busy.hidden) show({ view: 'picture' });
      else if (step && at.view === 'bits') show({ bit: (at.bit + step + 8) % 8 }, false);
      else if (step && at.view === 'more') show({ more: moreOf(at.more, step) }, false);
      else return at.view === 'compare' && compare.press(key);
      return true;
    }

    VIEWS.forEach(({ id, glyph, name }, i) => {
      const made = button('tool', `${name} (${i + 1})`, () => choose(id));
      made.dataset.view = id;
      made.innerHTML = icon(glyph);
      made.append(el('span', 'lbl', name));
      tools.append(made);
    });
    lens.innerHTML = icon('lens');
    lens.onclick = toggleLens;
    what.innerHTML = icon('help');
    what.onclick = toggleHow;

    return { open, isPlain: () => at.view === 'picture', isCompared: () => at.view === 'compare', show, renew, press, ask, paint: () => { paint(); compare.renew(); if (planes) fill(); }, closeHow, say, close: () => { if (at.view !== 'picture') show({ view: 'picture' }, false); }, sharpen: (look, area) => ask({ ...look, area }) };
  }

  window.forensicsViews = { create };
})();
