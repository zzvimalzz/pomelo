// SPDX-License-Identifier: AGPL-3.0-or-later
// A program spoken to in lines, with the Windows command prompt as the program: it answers what is written to it and ends with its stdin.
const path = require('path');
const { LineProcess } = require('../../../src/shared/node/line-process');
const { SYSTEM32 } = require('../../../src/shared/node/paths');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const until = require('../../support/until');

const watch = (proc) => {
  const seen = [];
  for (const name of ['ready', 'message', 'line', 'gone']) proc.on(name, (what) => seen.push([name, what]));
  return seen;
};
const of = (seen, name) => seen.filter(([n]) => n === name).map(([, what]) => what);

(async () => {
  console.log('reading');
  const reader = new LineProcess('C:\\nowhere\\pomelo-reader.exe');
  const seen = watch(reader);
  reader.onData('md 1');
  reader.onData('0 20\r\n\n{"id":1}\n{"id":');
  expect('a line that arrives in pieces is read once it is whole', JSON.stringify(seen) === '[["line",["md","10","20"]],["message",{"id":1}]]', JSON.stringify(seen));
  reader.onData('oops}\n{"ready":true,"keys":true}\n');
  expect('JSON that is damaged is dropped, and the ready line is told apart', !reader.proc && reader.ready && of(seen, 'message').length === 1 && of(seen, 'ready')[0].keys === true);
  reader.onData('x'.repeat(2 * 1024 * 1024 + 1));
  reader.onData('\nmu\n');
  expect('a line without an end is not collected for ever, and the next one is read', of(seen, 'line').pop().join() === 'mu' && reader.buf === '');

  console.log('a program that cannot start');
  const missing = new LineProcess('C:\\nowhere\\pomelo-missing.exe');
  const lost = watch(missing);
  missing.start();
  await until('it is reported', () => lost.length);
  missing.send('hello');
  missing.stop();
  expect('it says so once, and writing to it or stopping it does nothing', JSON.stringify(lost) === '[["gone",false]]', JSON.stringify(lost));

  console.log('a program that runs');
  const prompt = new LineProcess(path.join(SYSTEM32, 'cmd.exe'));
  const heard = watch(prompt);
  prompt.start();
  prompt.send('echo {"early":1}');
  prompt.ready = true;
  prompt.send('@echo off');
  prompt.send('echo {"id":7}');
  await until('it answers', () => of(heard, 'message').length);
  expect('what is written before it is ready is not sent, what is written after it is answered', JSON.stringify(of(heard, 'message')) === '[{"id":7}]', JSON.stringify(of(heard, 'message')));
  prompt.stop();
  await until('it ends', () => of(heard, 'gone').length);
  expect('closing its stdin ends it', of(heard, 'gone')[0] === true && prompt.proc === null && prompt.ready === false);
  finish();
})();
