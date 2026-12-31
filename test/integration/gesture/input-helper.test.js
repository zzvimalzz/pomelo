// SPDX-License-Identifier: AGPL-3.0-or-later
// Protocol check for the native input helper. Needs no desktop interaction and presses no keys.   node test/integration/gesture/input-helper.test.js
// (Run `npm run build:helper` first.)
const { inApp } = require('../../../src/shared/node/paths');
const { spawn } = require('child_process');
const { InputHelper } = require('../../../src/features/gesture/input-helper');
const until = require('../../support/until');

const { expect, failed } = require('../../support/expect');
const finish = require('../../support/finish');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const proc = spawn(inApp('native', 'bin', 'pomelo-input.exe'), [], { windowsHide: true });
  const lines = [];
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
  const waitFor = async (pred, ms = 20000) => { for (let t = 0; t < ms; t += 25) { const l = lines.find(pred); if (l) return l; await sleep(25); } return null; };
  const ask = async (id) => { proc.stdin.write(`files ${id}\n`); const l = await waitFor((x) => x.startsWith('{"id":' + id + ',')); return l && JSON.parse(l); };

  console.log('native input helper');
  expect('says ready once its hooks are installed, and that it takes trigger keys', await waitFor((l) => l === '{"ready":true,"keys":true}') !== null);

  const none = await ask(1);
  expect('no drag in progress: no files, not an Explorer drag', none && none.files.length === 0 && none.explorer === false);

  proc.stdin.write('garbage\nkey nonsense\nkey alt\ndown x y\ndown 1 1\n');
  const after = await ask(2);
  expect('ignores malformed commands and keeps answering', after && after.id === 2 && Array.isArray(after.files));

  proc.stdin.write('keys\nkeys nonsense\nkeys ctrl nonsense\nkeys  shift\nKEYS shift\nkeys shift ctrl\nkeys alt alt\nkeys ctrl shift\nkey ctrl\nkeys ctrl shift\n');
  const keys = await ask(3);
  expect('takes the keys command with one, two or repeated names, ignores a bad one, and keeps answering', keys && keys.id === 3 && Array.isArray(keys.files));

  proc.stdin.write('tap\ntap nonsense\ntap both both\ntap off\ngrab\ngrab wheel wheel\ngrab off\ngrab wheel\ngrab nonsense\n');
  const taps = await ask(4);
  expect('takes the lines for the wheel without a file, ignores bad ones, and keeps answering', taps && taps.id === 4 && !lines.some((l) => l.startsWith('held') || l.startsWith('{"wheel"')));

  proc.stdin.write('clip\nclip x\nclip 5 5\nclip 5\n');
  const clip = JSON.parse(await waitFor((l) => l.startsWith('{"id":5,')));
  expect('says how often the clipboard has changed, and that nobody is snipping', Number.isInteger(clip.clip) && clip.snipping === false && Object.keys(clip).join() === 'id,clip,snipping' && lines.filter((l) => l.includes('"clip"')).length === 1, JSON.stringify(clip));

  const closed = new Promise((r) => proc.on('exit', r));
  proc.stdin.end();
  expect('exits when Pomelo closes its stdin', await Promise.race([closed.then(() => true), sleep(10000).then(() => false)]));

  console.log('the client');
  const helper = new InputHelper();
  helper.start();
  expect('is ready when the helper is', await until('the helper', () => helper.ready));
  const events = [];
  helper.on('input', (event) => events.push(event.join(' ')));
  helper.onData('kd ct');
  helper.proc.kill();
  for (let i = 0; i < 20; i++) { helper.down(1, 1); await sleep(5); }
  expect('a helper that dies while it is written to is started again', await until('the next helper', () => helper.ready && helper.proc.exitCode === null));
  helper.onData('kd shift\n');
  expect('and half a line of the one before does not spoil the first line of the next', events.includes('kd shift'), events.join('|'));
  helper.stop();
  helper.down(1, 1);
  await sleep(200);
  expect('once stopped it takes no more commands', !helper.ready);

  console.log(failed() ? `\n${failed()} failed` : '\nall passed');
  finish();
})();
