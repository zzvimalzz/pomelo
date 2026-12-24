// SPDX-License-Identifier: AGPL-3.0-or-later
// What the main process does for the Text panel: which pictures it hands to the reader, what a code may open and what is copied.
//   node test/unit/image-editor/read-text.test.js
const { createReader } = require('../../../src/features/image-editor/read-text');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const WEB = ['https://example.com/a?b=1', 'mailto:a@example.com'];
const OTHER = ['javascript:alert(1)', 'file:///C:/notes.txt', '\\\\server\\share\\a.txt', 'WIFI:T:WPA;S:Home;P:secret;;', 'BEGIN:VCARD\nURL:https://example.com\nEND:VCARD', 'tel:+60123456789', '4006381333931'];
const opened = [], copied = [], notices = [], logged = [];
let answer = async () => ({ lines: [{ text: 'Hello' }], codes: [...WEB, ...OTHER].map((text) => ({ kind: 'qr', text })) });
let openExternal = async (url) => { opened.push(url); };
const reader = createReader({
  images: { get(token) { if (token !== 'open') throw new Error('unknown image'); } },
  readPicture: (jpg) => answer(jpg), openExternal: (url) => openExternal(url), copyText: (text) => copied.push(text), notify: (message) => notices.push(message), log: (...line) => logged.push(line.join(' ')),
});
const refused = (...args) => reader.read(...args).then(() => false, () => true);

(async () => {
  console.log('what is read');
  const found = await reader.read('open', JPG), links = found.codes.map((code) => code.link);
  expect('the lines come back as they are', JSON.stringify(found.lines) === '[{"text":"Hello"}]');
  expect('only a web or mail address can be opened, whatever else a code holds', JSON.stringify(links) === JSON.stringify([...WEB, ...OTHER.map(() => null)]), JSON.stringify(links));
  const twice = 'https://example.com/shop \r\n\r\nMEBKM:TITLE:Shop;URL:https\\://example.com/shop;;';
  answer = async () => ({ lines: [], codes: [{ kind: 'qr', text: twice }] });
  const [code] = (await reader.read('open', JPG)).codes;
  expect('an address with something after it is opened without that, which is still shown', code.link === 'https://example.com/shop' && code.text === twice, JSON.stringify(code));
  expect('a picture that is not open is refused', await refused('closed', JPG) && await refused(undefined, JPG));
  const large = new Uint8Array(32 * 1048576 + 1);
  large.set(JPG);
  expect('and so is anything but a JPG, or one that is too large', (await Promise.all([undefined, 'text', [0xff, 0xd8, 0xff], new Uint8Array(4), new Uint8Array(0), large].map((data) => refused('open', data)))).every(Boolean));
  answer = async () => { throw Object.assign(new Error('not installed'), { code: 'NO_ENGINE' }); };
  expect('without the engine the page is told so, and nothing is logged', JSON.stringify(await reader.read('open', JPG)) === '{"missing":true}' && logged.length === 0);
  answer = async () => { throw new Error('The picture could not be read'); };
  expect('a failure is told and logged', JSON.stringify(await reader.read('open', JPG)) === '{"failed":true}' && logged.length === 1);

  console.log('opening and copying');
  for (const text of [...WEB, ...OTHER, null, {}]) reader.open(text);
  expect('an address is checked again before it is opened', opened.join() === WEB.join(), opened.join());
  openExternal = async () => { throw new Error('no program'); };
  reader.open(WEB[0]);
  await new Promise(setImmediate);
  expect('an address Windows cannot open gets a notice', notices.length === 1 && notices[0].title === "Can't open this link");
  for (const text of ['Hello', '', 5, null, 'x'.repeat(1048577)]) reader.copy(text);
  expect('only text of a sensible length is copied', copied.join('|') === 'Hello|');

  finish();
})();
