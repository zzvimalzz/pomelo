// SPDX-License-Identifier: AGPL-3.0-or-later
// The Signatures panel on the right, one of the three that slide in beside the document (the others are Search and Links, and Document):
// it lists the signatures a person keeps, each of which can be placed, renamed, made the default, edited, deleted and dragged into another
// place. A classic script that adds window.workspaceSignatures.
(() => {
  const { el, icon } = window.pomeloUi;
  const SLIDE = 350;
  const panel = document.getElementById('sigpanel');
  const inner = document.getElementById('siginner');
  const closer = document.getElementById('sigclose');
  const add = document.getElementById('sigadd');
  const says = document.getElementById('sigsays');
  const empty = document.getElementById('sigempty');
  const list = document.getElementById('siglist');
  const listeners = [];
  let open = false;
  let closing = null;
  let spoken = null;

  closer.innerHTML = icon('close');
  closer.title = 'Hide panel';
  closer.setAttribute('aria-label', 'Hide panel');
  add.innerHTML = icon('plus');
  add.append('Add signature');

  const control = (cls, name, title, run) => {
    const b = el('button', cls);
    b.type = 'button';
    b.innerHTML = icon(name);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = run;
    return b;
  };

  const api = () => window.workspaceSignature;

  function say(text) {
    clearTimeout(spoken);
    says.textContent = text;
    says.hidden = !text;
    if (text) spoken = setTimeout(() => say(''), 7000);
  }

  // The move listeners are on the window: moving the row in the list drops the pointer capture a grip would hold.
  function drag(e, row) {
    if (e.button !== 0) return;
    e.preventDefault();
    const grab = e.clientY - row.getBoundingClientRect().top;
    row.classList.add('lifted');
    const ids = () => [...list.children].map((r) => r.dataset.id);
    const was = ids().join();
    const follow = (ev) => {
      row.style.transform = '';
      const height = row.getBoundingClientRect().height;
      const centre = ev.clientY - grab + height / 2;
      const next = [...list.children].filter((r) => r !== row).find((r) => { const b = r.getBoundingClientRect(); return centre < b.top + b.height / 2; }) ?? null;
      if (next !== row.nextElementSibling) list.insertBefore(row, next);
      const box = list.getBoundingClientRect();
      if (ev.clientY < box.top + 24) list.scrollBy(0, -12);
      else if (ev.clientY > box.bottom - 24) list.scrollBy(0, 12);
      row.style.transform = `translateY(${ev.clientY - grab - row.getBoundingClientRect().top}px)`;
    };
    const drop = () => {
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
      row.style.transform = '';
      row.classList.remove('lifted');
      if (ids().join() !== was) api().reorder(ids());
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  }

  function build(kept, chosen, armed) {
    const row = el('li', 'sigrow');
    row.dataset.id = kept.id;
    row.classList.toggle('armed', armed);

    const grip = control('siggrip', 'grip', `Drag to move ${kept.name}`, () => {});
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

    const star = control('sigstar', 'star', kept.id === chosen ? 'Default signature' : 'Make this the default', () => { if (kept.id !== chosen) api().makeDefault(kept); });
    star.dataset.part = 'star';
    star.setAttribute('aria-pressed', String(kept.id === chosen));
    const edit = control('sigedit', 'pen', 'Edit', () => api().edit(kept));
    edit.dataset.part = 'edit';
    const remove = control('sigdelete', 'trash', 'Delete', () => api().remove(kept));
    remove.dataset.part = 'delete';

    row.append(grip, tile, name, ...(kept.id === chosen ? [el('span', 'sigbadge', 'Default')] : []), star, edit, remove);
    return row;
  }

  function refresh() {
    if (!open) return;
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
    if (on === open) return;
    open = on;
    clearTimeout(closing);
    if (on) {
      for (const name of ['search', 'links']) window.workspaceSide.shutTab(name);
      window.workspaceProperties.set(false);
      inner.hidden = false;
      refresh();
    } else {
      closing = setTimeout(() => { inner.hidden = true; }, SLIDE);
    }
    panel.classList.toggle('open', on);
    for (const fn of listeners) fn(on);
  }

  add.onclick = () => api().add();
  closer.onclick = () => show(false);
  for (const b of [add, closer]) b.addEventListener('mousedown', (e) => e.preventDefault());
  window.workspaceKeys.bind('escape', () => {
    if (!open || !panel.contains(document.activeElement)) return false;
    show(false);
    document.getElementById('scroller').focus();
    return true;
  });
  window.workspaceSide.onchange((sideOpen) => { if (sideOpen) show(false); });
  window.workspaceViewer.restScrollbar(list);

  window.workspaceSignatures = { show, refresh, say, isOpen: () => open, onchange: (fn) => listeners.push(fn) };
})();
