// SPDX-License-Identifier: AGPL-3.0-or-later
// The Signatures panel on the right, one of the three that slide in beside the document (the others are Search and Links, and Document):
// it lists the signatures a person keeps, each of which can be placed, renamed, made the default, edited, deleted and dragged into another
// place. A classic script that adds window.workspaceSignatures.
(() => {
  const { el, icon, iconButton } = window.pomeloUi;
  const panel = document.getElementById('sigpanel');
  const add = document.getElementById('sigadd');
  const says = document.getElementById('sigsays');
  const empty = document.getElementById('sigempty');
  const list = document.getElementById('siglist');
  const listeners = [];
  let spoken = null;

  const slide = window.pomeloSidePanel.create(panel, { group: 'right', shut: () => show(false) });
  add.innerHTML = icon('plus');
  add.append('Add signature');

  const api = () => window.workspaceSignature;

  function say(text) {
    clearTimeout(spoken);
    says.textContent = text;
    says.hidden = !text;
    if (text) spoken = setTimeout(() => say(''), 7000);
  }

  function drag(e, row) {
    if (e.button !== 0) return;
    e.preventDefault();
    const rows = [...list.children], from = rows.indexOf(row);
    window.pomeloReorder.start(e, row, rows, list, {
      done(at) {
        if (at === null || !row.isConnected) return;
        for (const other of rows) other.style.transform = '';
        if (at === from) return;
        rows.splice(at, 0, rows.splice(from, 1)[0]);
        list.replaceChildren(...rows);
        api().reorder(rows.map((other) => other.dataset.id));
      },
    });
  }

  function build(kept, chosen, armed) {
    const row = el('li', 'sigrow');
    row.dataset.id = kept.id;
    row.classList.toggle('armed', armed);

    const grip = iconButton('siggrip', 'grip', `Drag to move ${kept.name}`);
    grip.dataset.part = 'grip';
    grip.onpointerdown = (e) => drag(e, row);
    grip.onkeydown = (e) => {
      const ids = api().library().signatures.map((s) => s.id);
      const from = ids.indexOf(kept.id);
      const to = from + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0);
      if (to === from || to < 0 || to >= ids.length) return;
      e.preventDefault();
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      api().reorder(ids);
    };

    const tile = el('button', 'sigtile');
    tile.type = 'button';
    tile.dataset.part = 'tile';
    tile.title = `Place ${kept.name}`;
    tile.setAttribute('aria-label', tile.title);
    tile.setAttribute('aria-pressed', String(armed));
    const picture = el('canvas');
    picture.width = 264;
    picture.height = 72;
    api().thumbnail(picture, kept.png);
    tile.append(picture);
    tile.onclick = () => api().use(kept);

    const name = el('input', 'signame');
    name.type = 'text';
    name.value = kept.name;
    name.maxLength = 40;
    name.autocomplete = 'off';
    name.spellcheck = false;
    name.dataset.part = 'name';
    name.setAttribute('aria-label', 'Name');
    name.setAttribute('aria-describedby', says.id);
    name.oninput = () => name.removeAttribute('aria-invalid');
    name.onchange = async () => {
      const text = name.value.trim();
      if (text === kept.name) { name.value = kept.name; return; }
      const problem = text ? await api().rename(kept, text) : 'Give the signature a name';
      if (!problem) return;
      name.value = kept.name;
      name.setAttribute('aria-invalid', 'true');
      say(problem);
    };
    name.onkeydown = (e) => {
      if (e.key === 'Enter') name.blur();
      else if (e.key === 'Escape') { name.value = kept.name; name.blur(); }
    };

    const star = iconButton('sigstar', 'star', kept.id === chosen ? 'Default signature' : 'Make this the default', () => { if (kept.id !== chosen) api().makeDefault(kept); });
    star.dataset.part = 'star';
    star.setAttribute('aria-pressed', String(kept.id === chosen));
    const edit = iconButton('sigedit', 'pen', 'Edit', () => api().edit(kept));
    edit.dataset.part = 'edit';
    const remove = iconButton('sigdelete', 'trash', 'Delete', () => api().remove(kept));
    remove.dataset.part = 'delete';

    row.append(grip, tile, name, ...(kept.id === chosen ? [el('span', 'sigbadge', 'Default')] : []), star, edit, remove);
    return row;
  }

  function refresh() {
    if (!slide.isOpen()) return;
    const { signatures, default: chosen } = api().library();
    const armed = api().armedId();
    const was = document.activeElement;
    const row = panel.contains(was) ? was.closest('[data-id]') : null;
    const back = row ? [row.dataset.id, was.dataset.part] : null;
    list.replaceChildren(...signatures.map((kept) => build(kept, chosen, kept.id === armed)));
    empty.hidden = signatures.length > 0;
    list.hidden = !signatures.length;
    if (back) list.querySelector(`[data-id="${back[0]}"] [data-part="${back[1]}"]`)?.focus();
  }

  function show(on) {
    if (on === slide.isOpen()) return;
    slide.set(on);
    refresh();
    for (const fn of listeners) fn(on);
  }

  add.onclick = () => api().add();
  add.addEventListener('mousedown', (e) => e.preventDefault());
  window.workspaceKeys.bind('escape', () => slide.escape(document.getElementById('scroller')));
  window.workspaceViewer.restScrollbar(list);

  window.workspaceSignatures = { show, refresh, say, isOpen: slide.isOpen, onchange: (fn) => listeners.push(fn) };
})();
