// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Info panel asks the main process: the details of an open picture, with the name of the place and what is hidden in the file, and the
// places that match what is typed. No Electron.
const { took } = require('#shared/node/log');
const { read } = require('./metadata');
const { find } = require('./hidden');
const { near, search } = require('./places');

// Resolves what metadata.read gives, with a name on a place that has none.
async function describe(file, more) {
  const found = await read(file, more), { place } = found.fields;
  if (place && !place.name) place.name = near(place.lat, place.lon);
  return found;
}

function createDetails({ images, log }) {
  // Resolves what describe gives with { hidden } (hidden.js), or { failed: true }. A picture without a file has nothing to say.
  async function details(token) {
    const { file, ext } = images.get(token), started = Date.now();
    if (!file) return { fields: {}, rows: [], hidden: [], size: null, profile: null };
    try {
      const [found, hidden] = await Promise.all([describe(file), find(file, ext)]);
      log(`details read in ${took(started)}: ${found.rows.length} values, ${hidden.length} hidden`);
      return { ...found, hidden };
    } catch (e) {
      log('cannot read details:', e.code || e.name);
      return { failed: true };
    }
  }

  return { read: details, places: search };
}

module.exports = { createDetails, describe };
