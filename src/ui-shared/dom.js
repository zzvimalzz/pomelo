// SPDX-License-Identifier: AGPL-3.0-or-later
// Helpers the windows' pages share. A classic script: it adds window.pomeloUi.

window.pomeloUi = {
  // A new element with an optional class and text.
  el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  },
  // When the page started and each of its performance.mark()s, as { name: ms since 1970 }. The first mark of a name counts.
  times() {
    const at = { page: performance.timeOrigin };
    for (const mark of performance.getEntriesByType('mark')) at[mark.name] ??= performance.timeOrigin + mark.startTime;
    return at;
  },
};
