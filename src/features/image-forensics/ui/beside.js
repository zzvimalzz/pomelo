// SPDX-License-Identifier: AGPL-3.0-or-later
// What stands beside the picture on show in Compare: one picture in the other half, or several in a grid with it. All of them move and zoom
// together. A classic script that adds window.forensicsBeside.
(() => {
  const { el } = window.pomeloUi;
  const { free } = window.forensicsPictures, { grid } = window.forensicsPlacing;
  // How far over its picture a name is, and the least it stays from the top.
  const OVER = 26, LEAST = 2;
  // A picture is first a copy with this many pixels for each one of its place. The picture itself is there once it is zoomed further, but the
  // pictures of a grid have no more than MOST pixels together.
  const SPARE = 1.2, MOST = 48e6, SMALL = 2e6;

  const sizeOf = (picture) => picture.size ?? picture.full;
  const inWords = (picture) => { const { width, height } = sizeOf(picture); return `${width.toLocaleString('en')} × ${height.toLocaleString('en')}`; };
  const say = (box, name, more) => box.replaceChildren(el('b', '', name), ...(more ? [el('span', '', more)] : []));

  // well: what holds stage, the place of the picture on show, with its name. empty: stands in the other half when there is nothing to show. pic: the
  // picture on show, of picture.js. pictures: see pictures.js.
  function create({ well, stage, name, empty, pic, pictures }) {
    // at: how the pictures are seen, for follow() of picture.js.
    let cells = [], shown = null, at = {}, quiet = false, filling = false;

    function over(box, { y, h }) {
      box.style.top = `${Math.max(LEAST, y - OVER)}px`;
      box.classList.toggle('over', y - OVER < LEAST);
      if (box === name) Object.assign(empty.style, { top: `${y}px`, height: `${h}px` });
    }

    const isSame = (next) => Object.keys(next).every((key) => next[key] === at[key] || Math.abs(next[key] - at[key]) < 1e-6);
    function lead(next, from) {
      if (quiet || isSame(next)) return;
      const higher = next.foot !== at.foot;
      at = next;
      well.classList.toggle('zoomed', !at.fitted);
      for (const one of [pic, ...cells.map(({ view }) => view)]) if (one !== from) one.follow(at);
      if (higher) arrange();
    }

    // t: the picture's own, wide: how many pixels of the screen it has across, most: how many it was last asked for in.
    function make(t) {
      const box = el('div', 'half'), under = el('div', 'under'), canvas = el('canvas'), words = el('div', 'whose'), cell = { t, box, under, words, picture: null, own: false, wide: 0, most: 0 };
      box.append(under, canvas, words);
      empty.before(box);
      under.hidden = true;
      // Chromium keeps a second copy of every bitmap that the graphics card draws, also after it is closed. Up to a full HD window it is as fast without.
      canvas.getContext('2d', { willReadFrequently: well.clientWidth * well.clientHeight * (window.devicePixelRatio || 1) ** 2 < SMALL });
      cell.view = window.forensicsPicture.create({ well: box, canvas, frames: [under], zoomed: () => {}, moved: (next) => lead(next, cell.view), placed: (place) => { over(words, place); cell.wide = place.w * (window.devicePixelRatio || 1); fill(); } });
      return cell;
    }
    function drop({ box, view, picture, own }) {
      view.show(null);
      box.remove();
      if (own) free(picture);
    }

    function put(cell, picture, own) {
      Object.assign(cell, { picture, own });
      cell.under.classList.toggle('glass', !!picture.alpha);
      cell.under.hidden = false;
      quiet = true;
      cell.view.show(picture);
      quiet = false;
      cell.view.follow(at);
      arrange();
    }

    const limit = () => (cells.length > 1 ? Math.floor(MOST / cells.length) : Infinity);
    const isBlurred = ({ picture, wide, most }) => !!picture && wide > picture.full.width && picture.full.width < sizeOf(picture).width && limit() > most;
    async function load(cell) {
      const { t, box, picture } = cell, d = window.devicePixelRatio || 1, own = !picture && t.picture?.full;
      cell.most = own || picture ? limit() : Math.max(1, Math.ceil(box.clientWidth * box.clientHeight * d * d * SPARE));
      if (own) { put(cell, t.picture, false); return; }
      const found = await pictures.copy(t, cell.most === Infinity ? undefined : cell.most);
      if (!found || !cells.includes(cell)) { free(found); return; }
      if (picture && picture.full !== picture.small) picture.full.close();
      put(cell, picture ? { ...found, small: picture.small } : found, true);
    }
    async function fill() {
      if (filling) return;
      filling = true;
      const next = () => cells.find(({ most }) => !most) ?? cells.find(isBlurred);
      for (let cell = next(); cell; cell = next()) await load(cell).catch(() => {});
      filling = false;
    }

    function arrange() {
      const many = cells.length > 1, places = many ? grid([shown, ...cells.map(({ picture }) => picture ?? shown)].map(sizeOf).map(({ width, height }) => width / height), well.clientWidth, well.clientHeight - at.foot) : [];
      [stage, ...cells.map(({ box }) => box)].forEach((box, i) => { for (const side of ['left', 'top', 'width', 'height']) box.style[side] = many ? `${places[i][side]}px` : ''; });
      pic.setBeside(shown ? Math.max(1, cells.length) : 0);
      for (const { t, words, picture } of cells) say(words, t.name, picture && !many ? inWords(picture) : '');
    }
    new ResizeObserver(() => { if (cells.length > 1) arrange(); }).observe(well);

    // The picture on show with those of `list` beside it.
    function show(picture, list) {
      shown = picture;
      for (const cell of cells) if (!list.includes(cell.t)) drop(cell);
      cells = list.map((t) => cells.find((cell) => cell.t === t) ?? make(t));
      well.classList.add('halves');
      well.classList.toggle('grid', cells.length > 1);
      arrange();
      pic.redraw();
      fill();
    }
    function hide() {
      cells.forEach(drop);
      cells = [];
      well.classList.remove('halves', 'grid');
      if (!shown) return;
      shown = null;
      arrange();
    }

    return { show, hide, placed: (place) => over(name, place), moved: (next) => lead(next, pic), say: (...words) => say(name, ...words), sizeOf: inWords };
  }

  window.forensicsBeside = { create };
})();
