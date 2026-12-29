// SPDX-License-Identifier: AGPL-3.0-or-later
// Work that is done one call at a time, in the order it was asked for.

function oneAtATime(fn) {
  let last = Promise.resolve();
  return (...args) => {
    const turn = last.then(() => fn(...args));
    last = turn.catch(() => {});
    return turn;
  };
}

module.exports = { oneAtATime };
