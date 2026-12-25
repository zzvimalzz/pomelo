// SPDX-License-Identifier: AGPL-3.0-or-later
// The rows of the Backdrop and the Collage tab to choose a colour and the shape of a page from. A classic script that adds window.editorChoices.
(() => {
  const { el } = window.pomeloUi;
  const { radio, group } = window.pomeloMarkupBar;
  const { COLOURS } = window.editorBackdropModel;

  // pick(colour): one of the row was chosen. live(colour): one is being tried in the picker at its end. done(): the picker is left with that.
  // Returns { el, paint }: paint(colour) shows which one it is now, null for none.
  function colours({ pick, live, done }) {
    const row = group('Colour', 'dots');
    const swatches = COLOURS.map(([name, value]) => {
      const button = radio('sw', name, false, () => pick(value));
      button.style.background = value;
      return { value, button };
    });
    const any = el('label', 'sw more'), picker = el('input');
    picker.type = 'color';
    any.title = 'Any colour';
    picker.setAttribute('aria-label', 'Any colour');
    any.append(picker);
    picker.addEventListener('input', () => live(picker.value));
    picker.addEventListener('change', done);
    row.append(...swatches.map(({ button }) => button), any);

    function paint(now) {
      const listed = swatches.some(({ value }) => value === now);
      for (const { value, button } of swatches) { button.classList.toggle('on', value === now); button.setAttribute('aria-checked', String(value === now)); }
      any.classList.toggle('on', !!now && !listed);
      any.style.background = now && !listed ? now : '';
      if (now) picker.value = now;
    }
    return { el: row, paint };
  }

  // names: the shapes, such as '3:2'. choose(name). Returns { el, paint }: paint(name) shows which one it is now.
  function pages(names, choose) {
    const row = el('div', 'pages');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Page');
    const buttons = names.map((name) => {
      const button = el('button');
      button.type = 'button';
      button.append(window.editorCrop.glyphOf([name, null, name]), name[0].toUpperCase() + name.slice(1));
      button.onclick = () => choose(name);
      row.append(button);
      return button;
    });
    return { el: row, paint: (now) => buttons.forEach((button, i) => { button.classList.toggle('on', names[i] === now); button.setAttribute('aria-pressed', String(names[i] === now)); }) };
  }

  window.editorChoices = { colours, pages };
})();
