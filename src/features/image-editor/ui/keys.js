// SPDX-License-Identifier: AGPL-3.0-or-later
// Every keyboard shortcut of the editor in one table. A classic script that adds window.editorKeys (see ui-shared/keys.js).
(() => {
  const TABLE = {
    redo: { keys: ['Ctrl+y', 'Ctrl+Y', 'Ctrl+Shift+Z'], label: 'Ctrl+Y' },
    undo: { keys: ['Ctrl+z', 'Ctrl+Z'], label: 'Ctrl+Z' },
    saveCopy: { keys: ['Ctrl+Shift+S'], label: 'Ctrl+Shift+S' },
    save: { keys: ['Ctrl+s', 'Ctrl+S'], label: 'Ctrl+S' },
    copyEdits: { keys: ['Ctrl+Shift+C'], label: 'Ctrl+Shift+C' },
    pasteEdits: { keys: ['Ctrl+Shift+V'], label: 'Ctrl+Shift+V' },
    compare: { keys: ['\\'], label: '\\' },
    rotateLeft: { keys: ['Shift+R'], label: 'Shift+R' },
    rotateRight: { keys: ['r', 'R'], label: 'R' },
    fit: { keys: ['Ctrl+0'], label: 'Ctrl+0' },
    actualSize: { keys: ['Ctrl+1'], label: 'Ctrl+1' },
    zoomIn: { keys: ['Ctrl+=', 'Ctrl++'], label: 'Ctrl+=' },
    zoomOut: { keys: ['Ctrl+-'], label: 'Ctrl+-' },
    adjust: { keys: ['a', 'A'], label: 'A' },
    presets: { keys: ['p', 'P'], label: 'P' },
    crop: { keys: ['c', 'C'], label: 'C' },
    markup: { keys: ['m', 'M'], label: 'M' },
    redact: { keys: ['x', 'X'], label: 'X' },
    remove: { keys: ['Delete', 'Backspace'], label: 'Delete' },
    duplicate: { keys: ['Ctrl+d', 'Ctrl+D'], label: 'Ctrl+D' },
    forward: { keys: ['Ctrl+]'], label: 'Ctrl+]' },
    backward: { keys: ['Ctrl+['], label: 'Ctrl+[' },
    layers: { keys: ['l', 'L'], label: 'L' },
    background: { keys: ['b', 'B'], label: 'B' },
    text: { keys: ['t', 'T'], label: 'T' },
    info: { keys: ['i', 'I'], label: 'I' },
    panel: { keys: ['Ctrl+b', 'Ctrl+B'], label: 'Ctrl+B' },
    fullScreen: { keys: ['F11'], label: 'F11' },
    escape: { keys: ['Escape'], label: 'Esc' },
    apply: { keys: ['Enter'], label: 'Enter' },
  };

  window.editorKeys = window.pomeloKeys.create(TABLE, (_id, e) => !window.pomeloCard.isOpen() && (e.ctrlKey || !e.target.closest?.('input, textarea, select')));
})();
