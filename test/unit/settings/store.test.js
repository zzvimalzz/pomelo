// SPDX-License-Identifier: AGPL-3.0-or-later
// The settings file: its defaults, what is kept when someone edits it by hand, and the two Compress levels.
//   node test/unit/settings/store.test.js
const fs = require('fs');
const path = require('path');
const { createStore } = require('../../../src/features/settings/store');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir: tmpDir } = require('../../support/tmp');

const root = tmpDir('settings-store');
const file = path.join(root, 'settings.json');

const first = createStore(file).get();
expect('a missing file gives the balanced level for images, documents, audio and video', first.compressImageLevel === 3 && first.compressPdfLevel === 3 && first.compressAudioLevel === 3 && first.compressVideoLevel === 3);
expect('Forensic is off until it is switched on', first.forensics === false);
expect('Ctrl or Shift twice opens the wheel', first.desktopKey === 'both');
expect('the files of the stack have their names under them', first.stackLook === 'caption');
fs.writeFileSync(file, JSON.stringify({ stackLook: 'tilted' }));
expect('a hand-edited look of the stack that Pomelo does not know becomes that again', createStore(file).get().stackLook === 'caption');
expect('a setting that the file does not have yet is new until it is written', createStore(file).isNew('desktopKey') && !createStore(file).isNew('stackLook'));
createStore(file).set({});
expect('and then no longer', !createStore(file).isNew('desktopKey'));
fs.writeFileSync(file, JSON.stringify({ desktopKey: 'alt', theme: 'dark' }));
expect('a hand-edited key that Pomelo does not know becomes that again', createStore(file).get().desktopKey === 'both' && createStore(file).get().theme === 'dark');
fs.rmSync(file);
createStore(file).set({ compressImageLevel: 1, compressPdfLevel: 5, compressAudioLevel: 4, compressVideoLevel: 2 });
const saved = createStore(file).get();
expect('a level that was set is read back from the file, each on its own', saved.compressImageLevel === 1 && saved.compressPdfLevel === 5 && saved.compressAudioLevel === 4 && saved.compressVideoLevel === 2);
for (const bad of [0, 6, 2.5, '4', null, 'high']) {
  fs.writeFileSync(file, JSON.stringify({ compressImageLevel: bad, compressPdfLevel: 2, compressAudioLevel: bad, compressVideoLevel: bad, theme: 'dark' }));
  const read = createStore(file).get();
  expect(`a hand-edited level of ${JSON.stringify(bad)} becomes the balanced one, the other level and the rest are kept`, read.compressImageLevel === 3 && read.compressAudioLevel === 3 && read.compressVideoLevel === 3 && read.compressPdfLevel === 2 && read.theme === 'dark');
}
fs.writeFileSync(file, JSON.stringify({ advanced: true, theme: 'dark' }));
createStore(file).set({ enabled: false });
expect('a setting that no longer exists leaves the file with the next change', !('advanced' in JSON.parse(fs.readFileSync(file, 'utf8'))) && createStore(file).get().theme === 'dark');

// Runs fn while reading the settings fails, as it does when another program holds the file.
function whileHeld(fn) {
  const read = fs.readFileSync;
  fs.readFileSync = (from, ...rest) => { if (from === file) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return read(from, ...rest); };
  try { return fn(); } finally { fs.readFileSync = read; }
}
const stored = JSON.stringify({ theme: 'dark', outputDir: 'C:\\Out', enabled: false });
fs.writeFileSync(file, stored);
const held = createStore(file);
const during = whileHeld(() => { held.set({}); return held.set({ theme: 'light' }); });
expect('a file that cannot be read is not written over, and a change made meanwhile counts', during.theme === 'light' && during.enabled === true && fs.readFileSync(file, 'utf8') === stored, fs.readFileSync(file, 'utf8'));
expect('once it can be read again its settings are back, under that change', held.get().theme === 'light' && held.get().outputDir === 'C:\\Out' && held.get().enabled === false);
held.set({ autoUpdate: true });
const after = createStore(file).get();
expect('and the next change writes all of them', after.theme === 'light' && after.outputDir === 'C:\\Out' && after.autoUpdate === true);
fs.writeFileSync(file, stored.slice(0, 20));
createStore(file).set({});
expect('a damaged file gives way to the defaults, and a copy of it is kept', createStore(file).get().theme === 'system' && fs.readFileSync(`${file}.damaged`, 'utf8') === stored.slice(0, 20));
finish();
