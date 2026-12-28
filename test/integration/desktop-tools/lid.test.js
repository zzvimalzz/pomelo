// SPDX-License-Identifier: AGPL-3.0-or-later
// Awake with the lid closed, on the real power settings of Windows. It changes them, so it runs only on GitHub's throwaway PCs.
//   node test/integration/desktop-tools/lid.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { SYSTEM32, inApp } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const LID = ['SUB_BUTTONS', 'LIDACTION'], SLEEP = ['SUB_SLEEP', 'STANDBYIDLE'];
const powercfg = (...args) => execFileSync(path.join(SYSTEM32, 'powercfg.exe'), args, { encoding: 'utf8' });
const read = (setting) => powercfg('/qh', 'SCHEME_CURRENT', ...setting).match(/0x[0-9a-f]{8}/g).slice(-2).map(Number).join();
const write = (setting, plugged, battery) => { powercfg('/setacvalueindex', 'SCHEME_CURRENT', ...setting, String(plugged)); powercfg('/setdcvalueindex', 'SCHEME_CURRENT', ...setting, String(battery)); powercfg('/setactive', 'SCHEME_CURRENT'); };

function test() {
  const record = path.join(dir('lid'), 'Pomelo', 'lid.txt');
  const lid = (call) => execFileSync(path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', `Add-Type -Path $env:LID_SOURCE; (New-Object Lid $env:LID_RECORD).${call}()`],
    { encoding: 'utf8', env: { ...process.env, LID_SOURCE: path.join(__dirname, '..', '..', '..', 'native', 'lid.cs'), LID_RECORD: record } }).trim();
  const now = () => `${read(LID)} ${read(SLEEP)}`;

  write(LID, 1, 2);
  write(SLEEP, 1800, 600);
  expect('the lid does nothing and the PC never sleeps', lid('StayOn') === 'True' && now() === '0,0 0,0', now());
  expect("the user's own settings are written down", fs.readFileSync(record, 'utf8').trim().split(/\r?\n/).length === 4);
  execFileSync(inApp('native', 'bin', 'pomelo-desktop.exe'), [record], { input: '', timeout: 15000 });
  expect('the helper puts them back when it starts, as after a power cut, and ends without an input', now() === '1,2 1800,600' && !fs.existsSync(record), now());

  lid('StayOn');
  lid('StayOn');
  lid('Restore');
  expect('switched on twice, they are not lost', now() === '1,2 1800,600', now());

  lid('StayOn');
  write(LID, 3, 0);
  lid('Restore');
  expect('what the user changed in the meantime stays', now() === '3,2 1800,600', now());

  fs.writeFileSync(record, 'not a plan lid-plugged 1\r\n\r\n00000000-0000-0000-0000-000000000000 lid-plugged 1\r\n');
  lid('Restore');
  expect('a damaged record changes nothing', now() === '3,2 1800,600' && !fs.existsSync(record), now());
}

if (process.env.CI) {
  const before = [LID, SLEEP].map((setting) => [setting, ...read(setting).split(',')]);
  try { test(); } finally { for (const [setting, plugged, battery] of before) write(setting, plugged, battery); }
} else console.log("  skip the lid: it changes this PC's power settings");
finish();
