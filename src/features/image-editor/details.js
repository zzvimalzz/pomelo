// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Info panel asks the main process: the details of an open picture, with the name of the place and what is hidden in the file, and the
// places that match what is typed. No Electron.
const { took } = require('#shared/node/log');
const { read } = require('./metadata');
const { find } = require('./hidden');
const { near, search } = require('./places');

function createDetails({ images, log }) {
  // Resolves what metadata.read gives, with a name on a place that has none and { hidden } (hidden.js), or { failed: true }.
  async function details(token) {
    const { file, ext } = images.get(token), started = Date.now();
    try {
      const [found, hidden] = await Promise.all([read(file), find(file, ext)]);
      const { place } = found.fields;
      if (place && !place.name) place.name = near(place.lat, place.lon);
      log(`details read in ${took(started)}: ${found.rows.length} values, ${hidden.length} hidden`);
      return { ...found, hidden };
    } catch (e) {
      log('cannot read details:', e.code || e.name);
      return { failed: true };
    }
  }

  return { read: details, places: search };
}

module.exports = { createDetails };
