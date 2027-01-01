// SPDX-License-Identifier: AGPL-3.0-or-later
// A part of Customise: what each type of file can become, in the order of its wheel.
(() => {
  const { el, reducedMotion } = window.pomeloUi;
  const { PARTS } = window.pomeloCustomise;
  const { svg, CX, CY, MOST } = window.pomeloWheelShapes;
  const KINDS = [['doc', 'Documents'], ['pdf', 'PDF'], ['sheet', 'Sheets'], ['slide', 'Slides'], ['image', 'Pictures'], ['video', 'Video'], ['audio', 'Audio'], ['subtitle', 'Subtitles'], ['archive', 'Archives']];
  const SPACING = 76, NEAR = 0.004;

  const chosen = {};      // the type last used of each kind
  let kind = 'image';
  const typesOf = ({ fileTypes }, one) => fileTypes.filter(({ group }) => (group === 'folder' ? 'archive' : group) === one);
  const typeNow = (state) => chosen[kind] ?? typesOf(state, kind)[0];

  function picture(file, viewBox, x, y) {
    const box = svg('svg', { viewBox });
    window.pomeloIcons.draw(svg, svg('g', { class: 'picon' }, box), { ...file, count: 1 }, x, y);
    return box;
  }
  const icon = (file) => picture(file, '-32 -48 64 64', 0, 9);

  let at = 0, frame = 0;
  function stand(files) {
    const n = files.length;
    files.forEach((file, i) => {
      const off = n > 3 ? ((i - at) % n + n * 1.5) % n - n / 2 : i - at, far = Math.abs(off);
      file.style.transform = `translateX(${off * SPACING}px) scale(${1 - Math.min(far, 1.6) * 0.34})`;
      file.style.opacity = Math.min(Math.max(1.5 - far, 0), 1) * (1 - Math.min(far, 1) * 0.35);
      file.style.zIndex = 9 - Math.round(far * 2);
    });
  }

  function small(state) {
    const type = typeNow(state), from = picture(type, '30 30 340 340', CX, CY + 16), into = el('span', 'into'), becomes = el('span', 'becomes');
    const groups = Object.fromEntries(state.fileTypes.map(({ ext, group }) => [ext, group]));
    from.classList.add('from');
    into.innerHTML = window.pomeloUi.icon('arrow-down');
    becomes.append(...state.wheels[type.ext].on.slice(0, MOST).map(({ id }) => icon({ ext: id, group: groups[id] ?? type.group })));
    at = 0;
    stand([...becomes.children]);
    return [from, into, becomes];
  }

  function pass(scene, pointer) {
    const files = [...scene.querySelector('.becomes').children], n = files.length;
    const over = n > 3 ? (pointer?.x - 0.5) * Math.min(n, 5) : pointer?.x * (n - 1);
    const goal = !pointer || reducedMotion() ? 0 : pointer.keys ? Math.min(1, n - 1) : over;
    cancelAnimationFrame(frame);
    (function step() {
      at = reducedMotion() || Math.abs(goal - at) < NEAR ? goal : at + (goal - at) * 0.14;
      stand(files);
      if (at !== goal && scene.contains(files[0])) frame = requestAnimationFrame(step);
    })();
  }

  function radios(cls, label, choices, pick) {
    const box = el('div', cls);
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', label);
    box.append(...choices.map(([id, words, image]) => {
      const button = el('button');
      button.type = 'button';
      button.dataset.id = id;
      button.setAttribute('role', 'radio');
      button.append(...(image ? [image] : []), el('span', '', words));
      button.onclick = () => pick(id, button);
      return button;
    }));
    return box;
  }
  const mark = (box, id) => { for (const button of box.children) button.setAttribute('aria-checked', String(button.dataset.id === id)); };

  function fill(pane, { get, save, paint }) {
    const types = el('div', 'types'), all = el('button', 'btn');
    const dial = window.pomeloRing.create((arranged) => save({ wheels: { ...get().settings.wheels, [typeNow(get()).ext]: arranged } }), types);
    const dock = radios('kinds', 'Kind of file', KINDS.map(([id, words]) => [id, words, icon(typesOf(get(), id)[0])]), (id, button) => {
      if (id === kind) return;
      kind = id;
      undo = null;
      paint();
      dial.arrive(button.firstElementChild.getBoundingClientRect());
    });
    let drawn = null, undo = null;

    all.type = 'button';
    all.onclick = () => {
      const { settings: { wheels: before }, wheels } = get(), from = typeNow(get()).ext;
      if (undoable()) { save({ wheels: undo.before }); return; }
      const given = (list, to) => list.map(({ id }) => (id === to ? from : id));
      const spread = typesOf(get(), kind).filter(({ ext }) => ext !== from).map(({ ext }) => [ext, { on: given(wheels[from].on, ext), off: given(wheels[from].off, ext) }]);
      undo = { before, after: { ...before, ...Object.fromEntries(spread) } };
      save({ wheels: undo.after });
    };
    const undoable = () => !!undo && JSON.stringify(get().settings.wheels) === JSON.stringify(undo.after);
    dial.aside.append(all);
    dial.box.append(dock);
    pane.append(dial.box);
    pane.dataset.words += ` ${get().fileTypes.map(({ label }) => label).join(' ')}`;

    return {
      hero: () => dial.wheel,
      paint() {
        const type = typeNow(get()), { on, off } = get().wheels[type.ext], choices = typesOf(get(), kind);
        const named = (items) => items.map((item) => ({ ...item, words: `to ${item.label}` }));
        if (drawn !== kind) {
          drawn = kind;
          types.replaceChildren(radios('filetypes', 'Type of file', choices.map(({ ext, label }) => [ext, label]), (ext) => {
            chosen[kind] = choices.find((one) => one.ext === ext);
            undo = null;
            paint();
          }));
        }
        types.hidden = all.hidden = choices.length < 2;
        mark(types.firstElementChild, type.ext);
        mark(dock, kind);
        all.textContent = undoable() ? 'Undo' : `Use for all ${KINDS.find(([id]) => id === kind)[1].toLowerCase()}`;
        dial.show({ on: named(on), off: named(off) }, `Formats for ${type.label}`, { ...type, count: 1 });
      },
    };
  }

  PARTS.convert = { small, react: pass, fill, now: (state) => ({ wheel: typeNow(state).ext, reset: typeNow(state).label }) };
})();
