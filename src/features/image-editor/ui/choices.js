// SPDX-License-Identifier: AGPL-3.0-or-later
// The rows of the Backdrop and the Collage tab to choose a colour and the shape of a page from. A classic script that adds window.editorChoices.
(() => {
  const { el } = window.pomeloUi;
  const { radio, group, more } = window.pomeloMarkupBar;
  const { COLOURS } = window.editorBackdropModel;

  // name: tells the rows of the window apart. pick(colour): one of the row was chosen. live(colour): one is being tried in the card that opens at its end. done(): the card has
  // shut with that. Returns { el, paint }: paint(colour) shows which one it is now, null for none.
  function colours({ name, pick, live, done }) {
    const row = group('Colour', 'dots');
    const swatches = COLOURS.map(([title, value]) => {
      const button = radio('sw', title, false, () => pick(value));
      button.style.background = value;
      return { value, button };
    });
    let now = null;
    function paint(colour) {
      now = colour;
      const listed = swatches.some(({ value }) => value === now), back = () => row.lastChild;
      for (const { value, button } of swatches) { button.classList.toggle('on', value === now); button.setAttribute('aria-checked', String(value === now)); }
      const any = more({ name, checked: !!now && !listed, value: now, live, back, opened: () => paint(now), shut: (changed) => { if (changed) done(); paint(now); } });
      any.classList.toggle('on', !!now && !listed);
      row.replaceChildren(...swatches.map(({ button }) => button), any);
    }
    paint(null);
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
