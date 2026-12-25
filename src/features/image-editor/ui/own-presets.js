// SPDX-License-Identifier: AGPL-3.0-or-later
// The user's own looks in the Presets tool: a saved set of adjustments, with the backdrop, that has a name. Choosing one sets the sliders, as Paste edits does.
// A menu on its tile renames it, gives it the look on show, or deletes it. A classic script that adds window.editorOwnPresets.
(() => {
  const { el, icon } = window.pomeloUi;
  const { cleanLook, hasLook, neutral } = window.editorModel;
  const MOST = 50;
  const UNDO_MS = 6000;

  // tab(): the tab on show. commit(edit): makes a change of the edit a history step. tile(name, choose): an empty tile, as { tile, pick,
  // canvas, label }. draw(canvas, edit): draws the picture on show as `edit` shows it. settle(): ends a change that is still going on.
  // fade(): melts the picture on screen into the next one. saved: the looks in the settings file. remember(mine): called when they change.
  // changed(): the tiles have to be painted again.
  function create({ tab, commit, tile, draw, settle, fade, saved, remember, changed }) {
    const grid = el('div', 'looks'), menu = el('div', 'mmenu tilemenu'), note = el('div', 'undonote corner l');
    const said = el('span'), undo = el('button', '', 'Undo');
    let mine = saved.map(({ name, look }) => make(name, cleanLook(look))).filter(({ look }) => hasLook(look));
    let picked = null, timer = 0;

    const save = tile('Save this look', add);
    save.tile.classList.add('savelook');
    save.canvas.parentElement.innerHTML = icon('plus');

    const isOn = (own) => { const t = tab(); return !!t && JSON.stringify(own.look) === JSON.stringify(cleanLook(t.edit)); };
    // The one whose values the sliders are at, or none.
    const chosen = () => mine.find(isOn);

    function make(name, look) {
      const made = tile(name, () => choose(own)), own = { ...made, name, look };
      const dots = el('button', 'dotsbtn');
      dots.type = 'button';
      dots.innerHTML = icon('more');
      dots.setAttribute('aria-haspopup', 'menu');
      dots.setAttribute('aria-expanded', 'false');
      dots.onclick = () => { if (popup.isOpen()) popup.close(); picked = own; own.tile.append(menu); popup.toggle(dots); };
      own.tile.append(dots);
      own.dots = dots;
      rename(own, name);
      return own;
    }
    function rename(own, name) {
      own.name = own.label.textContent = own.label.title = name;
      own.dots.title = `More about ${name}`;
      own.dots.setAttribute('aria-label', `More about ${name}`);
    }

    function choose(own) {
      settle();
      const t = tab();
      if (!t || isOn(own)) return;
      fade();
      commit({ ...t.edit, ...structuredClone(own.look) });
    }
    function clear() {
      fade();
      commit({ ...tab().edit, ...cleanLook(neutral()) });
    }
    function store(next) {
      mine = next;
      remember(mine.map(({ name, look }) => ({ name, look })));
      changed();
    }
    const ask = (title, name, look) => window.editorDialogs.nameLook(title, name, (canvas) => draw(canvas, { ...tab().edit, ...look }));

    async function add() {
      settle();
      const look = cleanLook(tab().edit), name = await ask('Save this look', 'My look', look);
      if (!name) return;
      const own = make(name, look);
      store([...mine, own]);
      own.pick.focus({ preventScroll: true });
      own.tile.scrollIntoView({ block: 'nearest' });
    }

    // Says what was done in the corner of the picture for a few seconds, with a way back.
    function tell(text, back) {
      clearTimeout(timer);
      said.textContent = text;
      note.hidden = false;
      undo.onclick = () => { note.hidden = true; back(); };
      timer = setTimeout(() => { note.hidden = true; }, UNDO_MS);
    }
    const items = [
      ['Rename', async (own) => { const name = await ask('Rename', own.name, own.look); if (name) { rename(own, name); store(mine); } }],
      ['Update to current look', (own) => {
        settle();
        const was = own.look;
        own.look = cleanLook(tab().edit);
        store(mine);
        tell(`${own.name} updated`, () => { own.look = was; store(mine); });
      }],
      ['Delete', (own) => {
        const at = mine.indexOf(own);
        store(mine.filter((other) => other !== own));
        (mine[at] ?? save).pick.focus({ preventScroll: true });
        tell(`${own.name} deleted`, () => { store(mine.toSpliced(at, 0, own)); own.pick.focus({ preventScroll: true }); });
      }],
    ].map(([text, run]) => {
      const item = el('button', 'mi', text);
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.onclick = () => { popup.close(); run(picked); };
      return item;
    });
    menu.hidden = note.hidden = true;
    menu.setAttribute('role', 'menu');
    menu.append(...items);
    const popup = window.editorMenu.create(menu, () => {
      items[1].disabled = isOn(picked) || !hasLook(tab().edit);
      menu.scrollIntoView({ block: 'nearest' });
    });
    note.setAttribute('role', 'status');
    undo.type = 'button';
    note.append(said, undo);
    document.getElementById('stage').append(note);

    function paint() {
      const on = chosen(), full = mine.length >= MOST, plain = !tab() || !hasLook(tab().edit);
      const wanted = [...mine.map((own) => own.tile), save.tile];
      if (wanted.length !== grid.children.length || wanted.some((node, i) => node !== grid.children[i])) grid.replaceChildren(...wanted);
      for (const own of mine) {
        own.tile.classList.toggle('on', own === on);
        own.pick.setAttribute('aria-pressed', String(own === on));
      }
      save.pick.disabled = full || plain;
      save.pick.title = full ? `${MOST} looks are the most that can be kept` : plain ? 'Adjust the picture first' : '';
    }

    return { grid, paint, clear, chosen, tiles: () => mine.map(({ canvas, look }) => ({ canvas, look })) };
  }

  window.editorOwnPresets = { create };
})();
