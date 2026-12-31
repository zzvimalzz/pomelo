// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds a small C# program for a test with the compiler that ships with Windows.
const path = require('path');
const { spawnSync } = require('child_process');
const tmp = require('./tmp');

function buildCSharp(name, sources, references = []) {
  const csc = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const exe = path.join(tmp.dir(name), `${name}.exe`);
  const made = spawnSync(csc, ['/nologo', '/target:exe', `/out:${exe}`, ...references.map((file) => `/r:${file}`), ...sources], { encoding: 'utf8', windowsHide: true });
  if (made.status !== 0) throw new Error(`${name} did not build: ${made.error?.message ?? made.stdout}`);
  return exe;
}

module.exports = { buildCSharp };
