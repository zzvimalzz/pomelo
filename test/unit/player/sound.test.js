// SPDX-License-Identifier: AGPL-3.0-or-later
// What the player draws of the loudness: evenly loud music still moves, a steady tone and silence come to rest.
const { loadPageScripts } = require('../../support/page-script');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const EVERY_MS = 50;
const beat = (low, high) => (s) => low + (high - low) * Math.exp(-((s * 2) % 1) * 6);

function levels(loudAt, seconds = 20) {
  const { pomeloSound: sound } = loadPageScripts('src/features/player/ui/sound.js');
  const seen = [];
  sound.quiet();
  for (let k = 0; k * EVERY_MS < seconds * 1000; k++) {
    sound.hear(loudAt(k * EVERY_MS / 1000));
    sound.step(EVERY_MS, true);
    seen.push(sound.ago(0));
  }
  return { sound, late: seen.slice(-100) };
}
const reach = (list) => Math.max(...list) - Math.min(...list);

console.log('the sound');
for (const [what, low, high] of [['music with quiet and loud parts', 0.2, 1], ['music that is evenly loud', 0.88, 1], ['the same, turned down very low', 0.0088, 0.01]]) {
  const { late } = levels(beat(low, high));
  expect(`${what} moves over half of the height`, reach(late) > 0.5 && late.every((level) => level >= 0 && level <= 1), reach(late).toFixed(2));
}
expect('a steady tone comes to rest', reach(levels(() => 0.5, 60).late) < 0.05);
const { sound } = levels(beat(0.2, 1));
let steps = 0;
while (sound.step(EVERY_MS, false) && steps < 200) steps++;
expect('paused it dies down and then nothing is drawn any more', steps > 5 && steps < 60 && sound.level === 0, String(steps));

finish();
