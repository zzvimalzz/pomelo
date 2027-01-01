// SPDX-License-Identifier: AGPL-3.0-or-later
// What is on a wheel and in which order: Pomelo's own list, changed by what the user moved and hid in Customise.
const plain = ({ id, label, icon }) => ({ id, label, icon });
const idsOf = (items) => items.map(({ id }) => id).join();

function arrange(items, { on = [], off = [] } = {}) {
  const known = new Map(items.map((item) => [item.id, item])), listed = new Set([...on, ...off]);
  const kept = (ids) => ids.filter((id) => known.has(id)).map((id) => known.get(id));
  const fresh = (optional) => items.filter((item) => !listed.has(item.id) && !!item.optional === optional);
  const shown = [...kept(on), ...fresh(false)], hidden = [...kept(off), ...fresh(true)];
  if (shown.length) return { on: shown, off: hidden };
  return { on: hidden.filter(({ optional }) => !optional), off: hidden.filter(({ optional }) => optional) };
}

function wheelsForPage(lists, saved) {
  const entry = (item) => ({ ...plain(item), words: item.words });
  return Object.fromEntries(Object.entries(lists).map(([key, items]) => {
    const { on, off } = arrange(items, saved[key]);
    return [key, { on: on.map(entry), off: off.map(entry), changed: idsOf(on) !== idsOf(arrange(items).on) }];
  }));
}

module.exports = { plain, arrange, wheelsForPage };
