// SPDX-License-Identifier: AGPL-3.0-or-later
// The option bar of the Pages tool, and the menu of its Add button. A classic script that adds window.workspaceOrganiseBar.
(() => {
  const { el, icon, iconButton, stepMenu } = window.pomeloUi;
  const { label } = window.workspaceKeys;

  const action = (name, title, key, run) => {
    const b = iconButton('sm', name, title, run);
    if (key) b.title = `${title} (${key})`;
    return b;
  };
  const labelled = (name, title, run) => {
    const b = el('button', 'opt');
    b.type = 'button';
    b.innerHTML = icon(name);
    b.append(title);
    b.title = title;
    b.onclick = run;
    return b;
  };

  function create({ files, blank, split, clear, rotate, extract, remove, step }) {
    const bar = el('div', 'optbar');
    bar.hidden = true;
    const addButton = labelled('plus', 'Add', (e) => toggleMenu(e.detail === 0));
    addButton.insertAdjacentHTML('beforeend', icon('down'));
    addButton.setAttribute('aria-haspopup', 'menu');
    addButton.setAttribute('aria-expanded', 'false');
    const menu = el('div', 'menu');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    for (const [title, run] of [['Files…', files], ['Blank page', blank]]) {
      const item = el('button', 'mi', title);
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.onclick = (e) => { closeMenu(); run(e.detail === 0); };
      menu.append(item);
    }
    menu.addEventListener('keydown', (e) => stepMenu(e, menu));
    const addGroup = el('div', 'addgroup');
    addGroup.append(addButton, menu);
    const splitButton = labelled('split', 'Split…', split);
    // The selection's actions are there only while pages are selected, beside a chip that names the selection and clears it.
    const hint = el('span', 'hint', 'Select pages to turn, delete or extract');
    const count = el('span', 'count');
    const chip = el('button', 'selchip');
    chip.type = 'button';
    chip.title = 'Clear the selection';
    chip.innerHTML = icon('close');
    chip.prepend(count);
    chip.onclick = clear;
    const turnLeft = action('rotl', 'Rotate left', '', () => rotate(270));
    const turnRight = action('rotr', 'Rotate right', '', () => rotate(90));
    const extractButton = action('extract', 'Extract', '', extract);
    const trash = action('trash', 'Delete', label('deletePages'), remove);
    const forSelection = el('span', 'selgroup');
    forSelection.append(chip, turnLeft, turnRight, extractButton, trash);
    const picked = el('span', 'picked');
    picked.setAttribute('role', 'status');
    picked.append(hint, forSelection);
    const undo = action('undo', 'Undo', label('undo'), () => step('undo'));
    const redo = action('redo', 'Redo', label('redo'), () => step('redo'));
    bar.append(addGroup, splitButton, el('span', 'sep'), picked, el('span', 'sep'), undo, redo);
    bar.addEventListener('mousedown', (e) => e.preventDefault());

    const menuOpen = () => !menu.hidden;
    function closeMenu() {
      menu.hidden = true;
      addButton.setAttribute('aria-expanded', 'false');
    }

    // A press on the bar leaves the focus in the grid, where the keyboard put it, and a focus moved by script would take on its ring;
    // only a menu opened from the keyboard shows where the focus went.
    function toggleMenu(keyboard) {
      if (menuOpen()) { closeMenu(); return; }
      menu.hidden = false;
      addButton.setAttribute('aria-expanded', 'true');
      menu.querySelector('.mi').focus({ focusVisible: keyboard });
    }

    document.addEventListener('pointerdown', (e) => { if (menuOpen() && !e.target.closest('.addgroup')) closeMenu(); });

    function update({ selected, adding, doc }) {
      count.replaceChildren(String(selected), el('span', 'word', selected === 1 ? ' page' : ' pages'));
      chip.setAttribute('aria-label', `Clear the selection of ${count.textContent}`);
      picked.classList.toggle('some', selected > 0);
      addButton.classList.toggle('adding', adding);
      undo.disabled = !doc?.canUndo;
      redo.disabled = !doc?.canRedo;
    }

    function escapeMenu() {
      if (!menuOpen()) return false;
      closeMenu();
      addButton.focus();
      return true;
    }

    return { bar, update, closeMenu, escapeMenu };
  }

  window.workspaceOrganiseBar = { create };
})();
