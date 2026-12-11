// SPDX-License-Identifier: AGPL-3.0-or-later
// The debug log: lines are appended, a full file is renamed instead of wiped, and only the newest five files are kept.
const fs = require('fs');
const path = require('path');
const log = require('../../../src/shared/node/log');
const tmp = require('../../support/tmp');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const dir = tmp.dir('log');
const file = path.join(dir, 'debug.log');
const names = () => fs.readdirSync(dir).sort();

console.log('appending');
log('before the file is set');
log.setFile(file);
log('first', { a: 1 });
expect('a line is time-stamped and objects are written as JSON', /^\d\d:\d\d:\d\d\.\d{3} first \{"a":1\}\n$/.test(fs.readFileSync(file, 'utf8')));
expect('the path is the one given', log.path() === file);
expect('took reads as milliseconds', /^\d+ ms$/.test(log.took(Date.now() - 5)));
const sent = { page: 1100.4, scripts: 1250, 'first page': 'soon', extra: 'C:\\private.pdf' };
expect('the times a page sends are written after the start, only for the steps asked for and only numbers', log.pageTimes(sent, ['page', 'scripts', 'pdf.js', 'first page'], 1000) === 'page 100 ms, scripts 250 ms', log.pageTimes(sent, ['page', 'scripts', 'pdf.js', 'first page'], 1000));
expect('and nothing at all is written for something that is not a list of times', log.pageTimes(null, ['page'], 0) === '' && log.pageTimes('text', ['page'], 0) === '');

console.log('a full file is kept, not wiped');
fs.writeFileSync(file, 'x'.repeat(1000001));
log('after the first rotation');
expect('the old text moved to debug.1.log', names().join() === 'debug.1.log,debug.log' && fs.statSync(path.join(dir, 'debug.1.log')).size === 1000001);
expect('and the new file holds only the new line', /^\d\d:\d\d:\d\d\.\d{3} after the first rotation\n$/.test(fs.readFileSync(file, 'utf8')));

for (let i = 0; i < 8; i++) {
  fs.writeFileSync(file, 'y'.repeat(1000001));
  log('again');
}
expect('no more than five files are kept', names().join() === 'debug.1.log,debug.2.log,debug.3.log,debug.4.log,debug.log', names().join());

finish();
