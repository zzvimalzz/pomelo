// SPDX-License-Identifier: AGPL-3.0-or-later
// Compare: the panel with the other open pictures, each with how much of it differs from the one on show, and the chosen one beside that one.
// A classic script that adds window.forensicsCompare.
(() => {
  const { el, icon } = window.pomeloUi;
  const { contain, free } = window.forensicsPictures;
  // The small picture of each, and the room over a picture that its name takes.
  const WIDE = 106, HIGH = 71, OVER = 26, LEAST = 6;
  const PARTS = {
    side: { name: 'Side by side', about: 'Two pictures that move and zoom together.' },
    difference: { name: 'Difference', about: 'Where the two pictures differ, made as strong as it gets. Black is the same.', limit: 'A JPG that was saved again differs everywhere.' },
  };
  const MISSING = "Can't be shown", OTHER_SIZE = 'Different size';

  function toldOf(count, all) {
    if (!count) return 'The same';
    if (count / all >= .01) return `${Math.round(count * 100 / all)} % differs`;
    return count === 1 ? '1 pixel differs' : `${count.toLocaleString('en')} pixels differ`;
  }
  const sizeOf = ({ width, height }) => `${width.toLocaleString('en')} × ${height.toLocaleString('en')}`;

  // panel, pile: the panel and its list. well: what holds the picture on show and `twin`, the place for the other one, with its canvas and what
  // lies under it; `empty` stands there when there is none. names: the words over each. tabs(): all of them. shown(): the one on show.
  // pictures: see pictures.js. pic: the picture on show, of picture.js. close(t), open(): a tab, and the Open dialog. ask(what, transfer): the
  // worker of the views. want(part): the views are to show that one of PARTS. told(): something more is known. took(what, ms, count): for the log.
  function create({ panel, pile, well, twin, canvas, under, empty, names, tabs, shown, pictures, pic, close, open, ask, want, told, took }) {
    const side = window.pomeloSidePanel.create(panel), tiles = new Map(), add = button('th', 'Open…', open), lack = el('span'), opener = el('button', 'btn', 'Open…');
    const second = window.forensicsPicture.create({ well: twin, canvas, frames: [under], zoomed: () => {}, moved: (at) => pic.follow(at), placed: (at) => label(names[1], at) });
    // on: which of the PARTS is shown, or null. known: what is said of each. held: the one whose difference the worker has.
    let on = null, other = null, order = [], known = new Map(), held = null, measuring = null, working = false;
    // beside: what stands beside, and own: the same when no tab has it.
    let beside = null, own = null;

    const others = () => tabs().filter((t) => t !== shown() && !t.tooLarge);
    const fits = () => !!other && ![MISSING, OTHER_SIZE].includes(known.get(other));

    function button(cls, name, run) {
      const made = Object.assign(el('button', cls), { type: 'button', onclick: run });
      made.setAttribute('aria-label', name);
      return made;
    }

    // The words stand over the picture, or on it once that is larger than its place.
    function label(box, { y, h }) {
      box.style.top = `${Math.max(LEAST, y - OVER)}px`;
      box.classList.toggle('over', y - OVER < LEAST);
      if (box === names[0]) Object.assign(empty.style, { top: `${y}px`, height: `${h}px` });
    }

    function tileOf(t) {
      if (tiles.has(t)) return tiles.get(t);
      const box = el('div', 'other'), made = button('th', t.name, () => choose(t)), face = el('canvas'), words = el('small'), cross = button('off', `Close ${t.name}`, () => remove(t)), d = window.devicePixelRatio || 1;
      [face.width, face.height] = [WIDE * d, HIGH * d].map(Math.round);
      made.setAttribute('role', 'radio');
      made.title = t.name;
      made.append(face, el('span', '', t.name), words);
      cross.title = 'Close (Delete)';
      cross.innerHTML = icon('close');
      box.append(made, cross);
      tiles.set(t, { box, made, face, words, drawn: false });
      return tiles.get(t);
    }

    function paintPile(list) {
      for (const t of tiles.keys()) if (!list.includes(t) && t !== shown()) tiles.delete(t);
      const boxes = [...list.map((t) => tileOf(t).box), add];
      if (boxes.length !== pile.children.length || boxes.some((box, i) => box !== pile.children[i])) pile.replaceChildren(...boxes);
      for (const t of list) {
        const { made, words } = tileOf(t), said = known.get(t) ?? '';
        words.textContent = said;
        made.setAttribute('aria-checked', String(t === other));
        made.setAttribute('aria-label', [t.name, said].filter(Boolean).join(', '));
      }
    }

    function paint() {
      if (side.isOpen() !== (!!on && !!other)) side.set(!!on && !!other);
      const halves = on === 'side', said = known.get(other) ?? '';
      well.classList.toggle('halves', halves);
      twin.hidden = !halves;
      names[0].hidden = !on;
      names[1].hidden = !halves || !other;
      under.hidden = !beside;
      empty.hidden = !halves || (!!other && said !== MISSING);
      if (!on) return;
      paintPile(others());
      lack.textContent = other ? MISSING : 'Drop a picture to compare';
      opener.hidden = !!other;
      const say = (box, name, more) => box.replaceChildren(el('b', '', name), el('span', '', more));
      say(names[0], halves ? shown().name : `${shown().name} and ${other.name}`, halves ? sizeOf(shown().picture) : said);
      if (halves && other) say(names[1], other.name, beside ? sizeOf(beside.full) : '');
    }

    // Reads another picture and says how much of it differs. Of the chosen one the worker keeps the difference.
    async function measure(t) {
      const keep = t === other, mine = known, { width, height } = shown().picture, started = performance.now(), found = await pictures.exact(t, 'other').catch(() => null);
      pictures.end('other');
      if (mine !== known) return;
      let said = MISSING;
      if (found) {
        await draw(tileOf(t), found);
        said = OTHER_SIZE;
        if (found.width === width && found.height === height) {
          const count = await ask({ compare: found.data.buffer, keep }, [found.data.buffer]);
          if (mine !== known) return;
          if (count === null) said = MISSING;
          else {
            if (keep) held = t;
            said = toldOf(count, width * height);
          }
        }
      }
      if (mine !== known) return;
      known.set(t, said);
      took('compared', performance.now() - started, width * height);
      if (on) told();
    }
    async function draw(tile, { data, width, height }) {
      if (tile.drawn) return;
      tile.drawn = true;
      const small = await createImageBitmap(new ImageData(new Uint8ClampedArray(data.buffer), width, height), { ...(width / height > WIDE / HIGH ? { resizeWidth: tile.face.width } : { resizeHeight: tile.face.height }), resizeQuality: 'medium' });
      contain(tile.face, small);
      small.close();
    }

    // The chosen one goes first. One picture is in memory at a time.
    const next = () => (!on ? null : fits() && held !== other ? other : others().find((t) => !known.has(t)));
    async function work() {
      if (working) return;
      working = true;
      for (let t = next(); t; t = next()) {
        measuring = measure(t).catch(() => { known.set(t, MISSING); });
        await measuring;
      }
      working = false;
    }

    // Resolves whether the worker has the difference to the chosen picture, once it is known.
    async function ready() {
      const t = other;
      work();
      while (on && t === other && held !== t && fits()) await measuring;
      return t === other && held === t;
    }

    async function showBeside() {
      const t = other, was = own;
      if (!t || on !== 'side') { leave(); return; }
      if (beside && beside === t.picture) return;
      let found = t.picture?.full ? t.picture : null;
      own = beside = null;
      second.show(null);
      if (was) free(was);
      if (!found) {
        found = await pictures.decode(t, t.frame).catch(() => null);
        if (t !== other || on !== 'side' || beside) { if (found?.full) free(found); return; }
        if (!found?.full) return;
        own = found;
      }
      beside = found;
      under.classList.toggle('clear', !!found.alpha);
      second.show(found);
      pic.redraw();
      paint();
    }
    function leave() {
      second.show(null);
      if (own) free(own);
      own = beside = null;
    }

    function choose(t) {
      if (!others().includes(t)) return;
      other = t;
      want(on === 'difference' && fits() ? on : 'side');
    }
    function remove(t) {
      const inside = pile.contains(document.activeElement);
      close(t);
      if (inside && other) tileOf(other).made.focus();
    }

    // Shows one of the PARTS, or for null none.
    function show(part) {
      if (!part && !on) return;
      on = part;
      const list = others();
      if (!list.includes(other)) other = list[0] ?? null;
      order = list;
      paint();
      showBeside();
      work();
    }

    // The open pictures have changed, or what is known of them. In the place of a chosen one that was closed comes the one after it.
    function renew() {
      if (!on || !shown()?.picture?.full) return;
      const list = others(), at = order.indexOf(other);
      if (other && !list.includes(other)) other = order.slice(at + 1).find((t) => list.includes(t)) ?? list.at(-1) ?? null;
      else if (!other && !list.length) return;
      else if (list.length === order.length) { paint(); return; }
      other ??= list[0];
      order = list;
      want(other && fits() ? on : 'side');
    }

    // Another picture is on show, or another frame of it.
    function forget() {
      known = new Map();
      held = null;
    }

    // Whether the key was for this.
    function press(key) {
      const list = others(), step = { arrowup: -1, arrowdown: 1 }[key];
      if (!on || !other) return false;
      if (step) {
        choose(list[(list.indexOf(other) + step + list.length) % list.length]);
        tileOf(other).box.scrollIntoView({ block: 'nearest' });
      } else if (key === 'delete') remove([...tiles].find(([, { box }]) => box.contains(document.activeElement))?.[0] ?? other);
      else return false;
      return true;
    }

    const sign = el('i');
    sign.innerHTML = icon('picplus');
    add.append(sign, el('span', '', 'Open…'));
    empty.innerHTML = icon('picplus');
    Object.assign(opener, { type: 'button', onclick: open });
    empty.append(lack, opener);

    return { show, renew, forget, press, ready, choose, prefer: (t) => { other = t; }, hasOther: () => !!other, fits, placed: (at) => { if (on) label(names[0], at); }, moved: (at) => { if (on === 'side') second.follow(at); } };
  }

  window.forensicsCompare = { create, PARTS };
})();
