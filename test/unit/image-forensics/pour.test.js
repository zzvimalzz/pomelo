// SPDX-License-Identifier: AGPL-3.0-or-later
// Files that the Forensic window hands over piece by piece: their hashes, writing them down, and what is refused.
//   node test/unit/image-forensics/pour.test.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createPours } = require('../../../src/features/image-forensics/pour');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');
const { dir } = require('../../support/tmp');

const MB = 1048576, root = dir('forensics-pour'), at = (name) => path.join(root, name);
const refused = (work) => work.then(() => false, () => true);

(async () => {
  const pours = createPours(['md5', 'sha256']), done = (got, failed) => ({ got, failed }), data = Buffer.concat([Buffer.from('%PDF-1.4'), crypto.randomBytes(3 * MB)]), sum = zlib.crc32(data);
  const pour = async (more, whole = true) => { const id = await pours.begin({ done, ...more }); for (let i = 0; i < data.length; i += MB) await pours.add(id, data.subarray(i, i + MB)); return pours.end(id, whole); };

  console.log('a file in pieces');
  const { got } = await pour({ sum });
  expect('its kind, its size and its hashes are those of the whole', got.kind === 'pdf' && got.size === data.length && got.hashes.md5 === crypto.createHash('md5').update(data).digest('hex') && got.hashes.sha256 === crypto.createHash('sha256').update(data).digest('hex'));
  expect('one that has no sum of its own is taken as it is', (await pour({ sum: null })).got.size === data.length);
  expect('one with another sum is not whole', (await pour({ sum: sum ^ 1 })).got === null);
  const nothing = await pours.begin({ sum: 0, done });
  expect('an empty one is whole', (await pours.end(nothing, true)).got.size === 0);
  await pour({ sum, file: at('whole.pdf') });
  expect('it is written as it was', fs.readFileSync(at('whole.pdf')).equals(data));

  const plain = await pour({ sum, hashed: false });
  expect('without its hashes when nobody wants them', plain.got.size === data.length && !Object.keys(plain.got.hashes).length);

  console.log('one that goes wrong');
  await pour({ sum, file: at('half.pdf') }, false);
  await pour({ sum: 1, file: at('wrong.pdf') });
  expect('leaves no file behind', fs.readdirSync(root).join() === 'whole.pdf', fs.readdirSync(root).join());
  const unwanted = await pours.begin({ file: at('unwanted.pdf'), done });
  await pours.add(unwanted, data.subarray(0, 9));
  expect('one that is stopped neither, and says so', (await pours.end(unwanted, false, true)).failed.code === 'STOPPED' && !fs.existsSync(at('unwanted.pdf')));
  expect('a file that is there is not written over', await refused(pour({ file: at('whole.pdf') })) && fs.readFileSync(at('whole.pdf')).equals(data));
  const id = await pours.begin({ most: MB + 5, file: at('large.pdf'), done });
  await pours.add(id, data.subarray(0, MB));
  expect('more than is allowed is refused, and what is no piece', await refused(pours.add(id, data.subarray(0, 6))) && await refused(pours.add(id, data.subarray(0, MB + 1))) && await refused(pours.add(id, 'text')) && await refused(pours.add('another', data.subarray(0, 1))) && await refused(pours.end({}, true)));
  for (let i = 0; i < 7; i++) await pours.begin({ done });
  expect('and too many at once', await refused(pours.begin({ done })));
  await pours.endAll();
  expect('all of them can be ended', !fs.existsSync(at('large.pdf')) && await refused(pours.end(id, true)));
  finish();
})();
