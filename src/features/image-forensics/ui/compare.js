// SPDX-License-Identifier: AGPL-3.0-or-later
// Compare: the list of the pictures that are compared with the one on show, each with how much of it differs, and which of them are chosen: one,
// or all. A classic script that adds window.forensicsCompare.
(() => {
  const { el, icon } = window.pomeloUi;
  const { contain } = window.forensicsPictures;
  const WIDE = 106, HIGH = 71, GAP = 2;
  const PARTS = {
    side: { name: 'Side by side', about: 'The pictures move and zoom together.' },
    difference: { name: 'Difference', about: 'Where a picture differs from the one on show, made as strong as it gets. Black is the same.', limit: 'A JPG that was saved again differs everywhere.' },
  };
  const MISSING = "Can't be shown", LARGE = 'Over 100 MB', OTHER_SIZE = 'Different size';
  // Stands in the list for all the pictures in it together.
  const ALL = { name: 'All' };

  function toldOf(count, all) {
    if (!count) return 'The same';
    if (count / all >= .01) return `${Math.round(count * 100 / all)} % differs`;
    return count === 1 ? '1 pixel differs' : `${count.toLocaleString('en')} pixels differ`;
  }

  // panel, pile: the panel and its list. well, name, empty, pic, beside: see beside.js. tabs(): the pictures with a tab. shown(): the one on show.
  // most(): how many pictures there can be. pictures: see pictures.js. close(token), open(): a picture, and the Open dialog. examine(t): show it in a
  // tab. ask(what, transfer): the worker of the views. want(part): the views are to show that one of PARTS. told(): something more is known.
  // took(what, ms, count): for the log.
  function create({ panel, pile, well, name, empty, beside, tabs, shown, most, pictures, close, open, examine, ask, want, told, took }) {
    const side = window.pomeloSidePanel.create(panel), tiles = new Map(), add = button('th', 'Drop or open…', open), lack = el('span'), light = (lit) => well.classList.toggle('over', lit), opener = el('button', 'btn', 'Open…');
    // on: which of the PARTS is shown, or null. pick: the chosen one, or ALL. order: the list as it was. extra: the pictures without a tab. out: the
    // tabs that were taken out. known: what is said of each. held: those whose difference the worker has, and any: in how many pixels one of them differs.
    // unseen: those that All leaves out.
    let on = null, pick = null, order = [], extra = [], known = new Map(), held = new Set(), unseen = new WeakSet(), any = 0, measuring = null, working = false;
    const out = new WeakSet();

    const others = () => [...tabs(), ...extra].filter((t) => t !== shown() && !out.has(t));
    const chosen = () => (pick === ALL ? others().filter((t) => !unseen.has(t)) : pick ? [pick] : []);
    const visible = () => chosen().filter((t) => !t.tooLarge && known.get(t) !== MISSING);
    const fitting = () => visible().filter((t) => known.get(t) !== OTHER_SIZE);
    const fits = () => fitting().length > 0;
    const isHeld = () => fits() && held.size === fitting().length && fitting().every((t) => held.has(t));

    function button(cls, label, run) {
      const made = Object.assign(el('button', cls), { type: 'button', onclick: run });
      made.setAttribute('aria-label', label);
      return made;
    }

    function tileOf(t) {
      if (tiles.has(t)) return tiles.get(t);
      const box = el('div', 'other'), made = button('th', t.name, () => choose(t)), acts = el('div', 'acts'), eye = button('eye', '', () => toggle(t)), face = el('canvas'), words = el('small'), d = window.devicePixelRatio || 1;
      [face.width, face.height] = [WIDE * d, HIGH * d].map(Math.round);
      made.setAttribute('role', 'radio');
      made.title = t.name;
      made.append(face, el('span', '', t.name), words);
      box.append(made);
      const does = (glyph, title, run) => { const one = button('', `${title} ${t.name}`, () => run(t)); one.title = title === 'Remove' ? 'Remove (Delete)' : title; one.innerHTML = icon(glyph); acts.append(one); };
      if (t !== ALL) {
        acts.append(eye);
        does('fingerprint', 'Examine', examine);
        does('close', 'Remove', remove);
        box.append(acts);
      }
      tiles.set(t, { box, made, eye, face, words, area: null });
      return tiles.get(t);
    }

    function paintPile(list) {
      const rows = list.length > 1 ? [ALL, ...list] : list;
      for (const t of tiles.keys()) if (!rows.includes(t) && t !== shown()) tiles.delete(t);
      const boxes = rows.map((t) => tileOf(t).box);
      if (tabs().length + extra.length < most()) boxes.push(add);
      if (boxes.length !== pile.children.length || boxes.some((box, i) => box !== pile.children[i])) pile.replaceChildren(...boxes);
      const seen = list.filter((t) => !unseen.has(t));
      for (const t of rows) {
        const { box, made, eye, words } = tileOf(t), said = t === ALL ? `${seen.length < list.length ? `${seen.length} of ` : ''}${list.length} pictures` : known.get(t) ?? '';
        words.textContent = said;
        made.setAttribute('aria-checked', String(t === pick));
        made.setAttribute('aria-label', [t.name, said].filter(Boolean).join(', '));
        box.classList.toggle('unseen', pick === ALL && unseen.has(t));
        paintEye(eye, t);
      }
      if (rows !== list) mosaic(seen);
    }
    // One has to stay, or there is nothing to compare with.
    const isLast = (t) => (on === 'difference' ? fitting() : visible()).every((one) => one === t);
    function paintEye(eye, t) {
      const off = unseen.has(t), last = !off && isLast(t), does = off ? 'Show' : 'Hide';
      Object.assign(eye, { hidden: pick !== ALL, disabled: last, title: last ? 'One has to stay' : does });
      eye.setAttribute('aria-label', `${does} ${t.name}`);
      eye.innerHTML = icon(off ? 'eye-off' : 'eye');
    }
    function toggle(t) {
      if (!unseen.delete(t)) unseen.add(t);
      stay();
    }
    function mosaic(list) {
      const { face } = tileOf(ALL), { width, height } = face, ctx = face.getContext('2d'), n = list.length, w = (width - GAP) / 2;
      ctx.clearRect(0, 0, width, height);
      list.slice(0, 4).map(tileOf).forEach(({ face: from, area }, i) => {
        const tall = n === 2 || (n === 3 && !i), h = tall ? height : (height - GAP) / 2, right = n === 3 ? i > 0 : i % 2, low = i > 1;
        if (!area) return;
        const [left, top, long, high] = area, k = Math.max(w / long, h / high);
        ctx.drawImage(from, left + (long - w / k) / 2, top + (high - h / k) / 2, w / k, h / k, right ? w + GAP : 0, low ? h + GAP : 0, w, h);
      });
    }

    function paint() {
      const list = others(), many = !!on && list.length > 0, seen = on === 'side' ? visible() : [], none = on === 'side' && !seen.length;
      if (side.isOpen() !== many) side.set(many);
      name.hidden = !on;
      empty.hidden = !none;
      if (on === 'side') beside.show(shown().picture, seen);
      else beside.hide();
      if (!on) return;
      paintPile(list);
      lack.textContent = pick ? known.get(chosen()[0]) : 'Drop pictures to compare';
      opener.hidden = !!pick;
      if (on === 'side') beside.say(shown().name, seen.length > 1 ? '' : beside.sizeOf(shown().picture));
      else beside.say(...compared(fitting().length, chosen().length));
    }
    function compared(used, n) {
      const { width, height } = shown().picture;
      return [`${shown().name} and ${n === 1 ? chosen()[0].name : `${used < n ? `${used} of ${n}` : n} others`}`, isHeld() ? toldOf(any, width * height) : 'Comparing…'];
    }

    async function measure(t) {
      const keep = fitting().includes(t) && (held.size ? 'next' : 'first'), mine = known, { width, height } = shown().picture, started = performance.now(), found = t.tooLarge ? null : await pictures.exact(t, 'other').catch(() => null);
      pictures.end('other');
      if (mine !== known) return;
      let said = t.tooLarge ? LARGE : MISSING;
      if (found) {
        await draw(tileOf(t), found);
        said = OTHER_SIZE;
        if (found.width === width && found.height === height) {
          const told = await ask({ compare: found.data.buffer, keep }, [found.data.buffer]);
          if (mine !== known) return;
          said = told ? toldOf(told.count, width * height) : MISSING;
          if (told && keep) {
            held.add(t);
            ({ any } = told);
          }
        }
      }
      if (mine !== known) return;
      known.set(t, said);
      took('compared', performance.now() - started, width * height);
      if (on) told();
    }
    async function draw(tile, { data, width, height }) {
      if (tile.area) return;
      const small = await createImageBitmap(new ImageData(new Uint8ClampedArray(data.buffer), width, height), { ...(width / height > WIDE / HIGH ? { resizeWidth: tile.face.width } : { resizeHeight: tile.face.height }), resizeQuality: 'medium' });
      tile.area = contain(tile.face, small);
      small.close();
    }

    function next() {
      if (!on) return null;
      const list = fitting();
      if ([...held].some((t) => !list.includes(t))) held = new Set();
      return list.find((t) => !held.has(t)) ?? others().find((t) => !known.has(t));
    }
    async function work() {
      if (working) return;
      working = true;
      for (let t = next(); t; t = next()) {
        measuring = measure(t).catch(() => { known.set(t, MISSING); });
        await measuring;
      }
      working = false;
    }

    async function ready() {
      const mine = pick;
      work();
      while (on && mine === pick && fits() && !isHeld()) await measuring;
      return mine === pick && isHeld();
    }

    const stay = () => want(on === 'difference' && fits() ? on : 'side');
    function choose(t) {
      pick = t;
      stay();
    }
    function settle() {
      const list = others(), at = order.indexOf(pick);
      if (pick === ALL ? list.length < 2 : !list.includes(pick)) pick = (at < 0 ? null : order.slice(at + 1).find((t) => list.includes(t)) ?? list.at(-1)) ?? (list.length > 1 ? ALL : list[0] ?? null);
      if (pick === ALL && !chosen().length) unseen = new WeakSet();
      order = list;
    }

    // keep: the choice is to stay, because another tab is about to be shown.
    function show(part, keep) {
      if (!part && !on) return;
      on = part;
      if (part) settle();
      else {
        order = [];
        if (!keep) {
          pick = null;
          unseen = new WeakSet();
        }
      }
      paint();
      work();
    }

    function renew() {
      if (!on || !shown()?.picture?.full) return;
      const [was, { length }] = [pick, order];
      settle();
      if (pick === was && order.length === length) paint();
      else stay();
    }

    function forget() {
      known = new Map();
      held = new Set();
    }

    function put(infos) {
      const all = [...tabs(), ...extra], mine = infos.map((info) => all.find(({ token }) => token === info.token) ?? { ...info, frame: 0 }).filter((t) => t !== shown());
      extra.push(...mine.filter((t) => !all.includes(t)));
      for (const t of mine) {
        out.delete(t);
        unseen.delete(t);
      }
      if (mine.length) choose(mine.length > 1 || pick === ALL ? ALL : mine[0]);
    }
    function take(token) {
      const t = extra.find((one) => one.token === token);
      extra = extra.filter((one) => one !== t);
      return t;
    }
    function remove(t) {
      const inside = pile.contains(document.activeElement);
      if (take(t.token)) close(t.token);
      else out.add(t);
      renew();
      if (inside && pick) tileOf(pick).made.focus();
    }
    function clear() { for (const { token } of extra.splice(0)) close(token); }

    function press(key) {
      const list = others().length > 1 ? [ALL, ...others()] : others(), step = { arrowup: -1, arrowdown: 1 }[key];
      if (!on || !pick) return false;
      if (step) {
        choose(list[(list.indexOf(pick) + step + list.length) % list.length]);
        tileOf(pick).box.scrollIntoView({ block: 'nearest' });
      } else if (key === 'delete') {
        const t = list.find((one) => tileOf(one).box.contains(document.activeElement)) ?? pick;
        if (t !== ALL) remove(t);
      } else return false;
      return true;
    }

    const sign = el('i');
    sign.innerHTML = icon('picplus');
    add.append(sign, el('span', '', 'Drop or open…'));
    empty.innerHTML = icon('picplus');
    Object.assign(opener, { type: 'button', onclick: open });
    empty.append(lack, opener);
    let quiet;
    window.addEventListener('dragover', (e) => {
      if (!on || !e.dataTransfer.types.includes('Files')) return;
      light(true);
      clearTimeout(quiet);
      // A drag that is stopped with Esc sends no dragleave, only no more dragover.
      quiet = setTimeout(light, 1000, false);
    });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) light(false); });
    window.addEventListener('drop', () => light(false));

    return { show, renew, forget, press, ready, put, take, clear, hasOther: () => !!pick, fits };
  }

  window.forensicsCompare = { create, PARTS };
})();
