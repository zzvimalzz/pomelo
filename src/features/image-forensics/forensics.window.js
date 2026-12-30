// SPDX-License-Identifier: AGPL-3.0-or-later
// The Forensic window: the shared app window with the feature's page and preload, and its Open and Save dialogs.
const path = require('path');
const { dialog } = require('electron');
const { createAppWindow } = require('#shared/electron/windows');
const { spellings } = require('#shared/core/spellings');

// asset(name): path of a file shipped in assets/. solid: draw an opaque window. saved: the stored place of the window. onBounds(bounds): called
// whenever the user moved or resized it. onGone(): called when the page has crashed, just before the window goes.
const create = ({ asset, solid, saved, onBounds, onGone }) => createAppWindow({
  asset, solid, saved, onBounds, onGone, partition: 'pomelo-forensics', name: 'forensic',
  preload: path.join(__dirname, 'ui', 'preload.js'), page: path.join(__dirname, 'ui', 'forensics.html'),
});

async function choosePictures(parent, formats) {
  const picked = await dialog.showOpenDialog(parent, {
    title: 'Examine a picture', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Pictures', extensions: formats.flatMap(spellings) }],
  });
  return picked.canceled ? [] : picked.filePaths;
}

async function chooseTarget(parent, file) {
  const picked = await dialog.showSaveDialog(parent, { title: 'Save what was found', defaultPath: file });
  return picked.canceled ? null : picked.filePath;
}

module.exports = { create, choosePictures, chooseTarget };
