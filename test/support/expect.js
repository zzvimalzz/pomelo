// SPDX-License-Identifier: AGPL-3.0-or-later
// The check every suite uses. test/run.js counts the "ok" and "FAIL" lines it prints, so keep the format.

let failed = 0;

function expect(name, ok, extra = '') {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`);
}

// The time budgets were measured on a PC. On CI runners the same save of a 500 MB file took 8.5 s once and 27.9 s the next time.
const slack = (unit) => (process.env.GITHUB_ACTIONS && ['s', 'ms'].includes(unit) ? 10 : 1);
const within = (name, value, limit, unit) => { const budget = limit * slack(unit); expect(`${name}: ${value.toFixed(1)} ${unit}, budget ${budget.toFixed(0)}`, value <= budget); };

module.exports = { expect, within, failed: () => failed };
