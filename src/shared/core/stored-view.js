// SPDX-License-Identifier: AGPL-3.0-or-later
// Keeping how a window was left in the settings.

function rememberView({ getSettings, setSettings }, key, clean, patch) {
  const stored = clean(getSettings()[key]);
  const changed = Object.entries(clean(patch)).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(stored[field]));
  if (changed.length) setSettings({ [key]: { ...getSettings()[key], ...Object.fromEntries(changed) } });
}

module.exports = { rememberView };
