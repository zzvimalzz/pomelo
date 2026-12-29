// SPDX-License-Identifier: AGPL-3.0-or-later
// Every keyboard shortcut of the workspace in one table. A classic script that adds window.workspaceKeys (see ui-shared/keys.js).
(() => {
  const TABLE = {
    fitWidth: { keys: ['Ctrl+0'], label: 'Ctrl+0' },
    actualSize: { keys: ['Ctrl+1'], label: 'Ctrl+1' },
    zoomIn: { keys: ['Ctrl+=', 'Ctrl++'], label: 'Ctrl+=' },
    zoomOut: { keys: ['Ctrl+-'], label: 'Ctrl+−' },
    nextPage: { keys: ['PageDown', 'ArrowRight', 'ArrowDown'], label: 'Page Down' },
    previousPage: { keys: ['PageUp', 'ArrowLeft', 'ArrowUp'], label: 'Page Up' },
    focusReading: { keys: ['F11'], label: 'F11' },
    pages: { keys: ['p', 'P'], label: 'P' },
    select: { keys: ['v', 'V'], label: 'V' },
    highlight: { keys: ['h', 'H'], label: 'H' },
    draw: { keys: ['d', 'D'], label: 'D' },
    text: { keys: ['t', 'T'], label: 'T' },
    comment: { keys: ['c', 'C'], label: 'C' },
    sign: { keys: ['s', 'S'], label: 'S' },
    eraser: { keys: ['e', 'E'], label: 'E' },
    find: { keys: ['Ctrl+f', 'Ctrl+F'], label: 'Ctrl+F' },
    documentPanel: { keys: ['Ctrl+d', 'Ctrl+D'], label: 'Ctrl+D' },
    saveCopy: { keys: ['Ctrl+Shift+S'], label: 'Ctrl+Shift+S' },
    save: { keys: ['Ctrl+s', 'Ctrl+S'], label: 'Ctrl+S' },
    redo: { keys: ['Ctrl+y', 'Ctrl+Y', 'Ctrl+Shift+Z'], label: 'Ctrl+Y' },
    undo: { keys: ['Ctrl+z', 'Ctrl+Z'], label: 'Ctrl+Z' },
    deletePages: { keys: ['Delete'], label: 'Del' },
    back: { keys: ['Alt+ArrowLeft'], label: 'Alt+Left' },
    forward: { keys: ['Alt+ArrowRight'], label: 'Alt+Right' },
    escape: { keys: ['Escape'], label: 'Esc' },
  };

  const typing = (e) => e.target.closest('input, textarea, select, [contenteditable="true"]');
  const whileTyping = (id, e) => id === 'focusReading' || (e.ctrlKey && id !== 'undo' && id !== 'redo');

  window.workspaceKeys = window.pomeloKeys.create(TABLE, (id, e) => (id === 'escape' || !window.pomeloCard.isOpen()) && (!typing(e) || whileTyping(id, e)));
})();
