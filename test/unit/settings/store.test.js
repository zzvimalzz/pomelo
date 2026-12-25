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
createStore(file).set({ compressImageLevel: 1, compressPdfLevel: 5, compressAudioLevel: 4, compressVideoLevel: 2 });
const saved = createStore(file).get();
expect('a level that was set is read back from the file, each on its own', saved.compressImageLevel === 1 && saved.compressPdfLevel === 5 && saved.compressAudioLevel === 4 && saved.compressVideoLevel === 2);
for (const bad of [0, 6, 2.5, '4', null, 'high']) {
  fs.writeFileSync(file, JSON.stringify({ compressImageLevel: bad, compressPdfLevel: 2, compressAudioLevel: bad, compressVideoLevel: bad, theme: 'dark' }));
  const read = createStore(file).get();
  expect(`a hand-edited level of ${JSON.stringify(bad)} becomes the balanced one, the other level and the rest are kept`, read.compressImageLevel === 3 && read.compressAudioLevel === 3 && read.compressVideoLevel === 3 && read.compressPdfLevel === 2 && read.theme === 'dark');
}
finish();
