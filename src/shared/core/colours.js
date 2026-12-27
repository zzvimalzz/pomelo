// SPDX-License-Identifier: AGPL-3.0-or-later
// The colours chosen lately in any window, newest first, kept in the settings as recentColours. The file may have been edited by hand.
const MOST = 7;
const COLOUR = /^#[0-9a-f]{6}$/;

function recentColours(kept, added) {
  const all = [added, ...(Array.isArray(kept) ? kept : [])].filter((colour) => typeof colour === 'string').map((colour) => colour.toLowerCase());
  return [...new Set(all.filter((colour) => COLOUR.test(colour)))].slice(0, MOST);
}

// Adds a colour if there is one, and gives those that are kept.
function keepRecentColour({ getSettings, setSettings }, added) {
  const before = getSettings().recentColours, now = recentColours(before, added);
  if (added !== undefined && now.join() !== recentColours(before).join()) setSettings({ recentColours: now });
  return now;
}

module.exports = { recentColours, keepRecentColour };
