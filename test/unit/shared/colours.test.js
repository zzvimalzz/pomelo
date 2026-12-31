// SPDX-License-Identifier: AGPL-3.0-or-later
// Colours as they are typed and shown in the colour card, and the ones chosen lately.
//   node test/unit/shared/colours.test.js
const { loadPageScripts } = require('../../support/page-script');
const { recentColours, keepRecentColour } = require('../../../src/shared/core/colours');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const { pomeloColour: C } = loadPageScripts('src/ui-shared/colour.js');
const json = JSON.stringify;

console.log('numbers and text');
const some = ['#000000', '#ffffff', '#e84d6f', '#12275c', '#808080', '#00ff7f', '#010203', '#fffffe'];
expect('white is 1, black 0, and green looks lighter than blue', C.luminance([255, 255, 255]).toFixed(3) === '1.000' && C.luminance([0, 0, 0]) === 0 && C.luminance(C.channels('#00ff00')) > C.luminance(C.channels('#0000ff')));
expect('a colour survives the way to hue, saturation and value and back', some.every((hex) => C.fromHsv(C.toHsv(hex)) === hex), json(some.map((hex) => C.fromHsv(C.toHsv(hex)))));
expect('it is written as HEX, RGB and HSL', json(C.FORMATS.map((format) => C.write('#e84d6f', format))) === json(['#E84D6F', '232, 77, 111', '347, 77%, 61%']), json(C.FORMATS.map((format) => C.write('#e84d6f', format))));
expect('grey and black have no hue in HSL', C.write('#808080', 'HSL') === '0, 0%, 50%' && C.write('#000000', 'HSL') === '0, 0%, 0%');
const back = some.map((hex) => C.read(C.write(hex, 'RGB'), 'RGB'));
expect('what RGB shows reads as the same colour', json(back) === json(some), json(back));
const near = some.filter((hex) => { const got = C.read(C.write(hex, 'HSL'), 'HSL'); return [1, 3, 5].some((i) => Math.abs(parseInt(got.slice(i, i + 2), 16) - parseInt(hex.slice(i, i + 2), 16)) > 3); });
expect('what HSL shows, in whole numbers, reads as very nearly the same', near.length === 0, json(near));

console.log('what may be typed');
for (const [text, format, want] of [
  ['E84D6F', 'HEX', '#e84d6f'], [' #e84d6f ', 'RGB', '#e84d6f'], ['rgb(232, 77, 111)', 'HEX', '#e84d6f'], ['232 77 111', 'HEX', '#e84d6f'], ['120, 100, 50', 'HSL', '#00ff00'], ['hsl(120, 100%, 50%)', 'RGB', '#00ff00'],
  ['120, 100%, 50%', 'RGB', '#00ff00'], ['360, 100, 50', 'HSL', '#ff0000'], ['256, 0, 0', 'RGB', null], ['361, 10, 10', 'HSL', null], ['1, 2', 'RGB', null], ['red', 'HEX', null], ['', 'HEX', null], ['-1, 2, 3', 'RGB', null], ['#12345', 'HEX', null],
]) expect(`"${text}" in ${format} is ${want}`, C.read(text, format) === want, C.read(text, format));
expect('three digits are a colour once nothing more is coming', C.read('#f0a', 'HEX') === null && C.read('#f0a', 'HEX', true) === '#ff00aa' && C.read('120', 'RGB', true) === null);

console.log('the ones chosen lately');
const eight = Array.from({ length: 8 }, (_, i) => `#00000${i}`);
expect('at most seven are kept, the newest first and none twice', json(recentColours(eight, '#00000A')) === json(['#00000a', ...eight.slice(0, 6)]) && json(recentColours(eight, '#000003')) === json(['#000003', '#000000', '#000001', '#000002', '#000004', '#000005', '#000006']));
expect('what is no colour is left out', json(recentColours(['#fff', 'red', null, { a: 1 }, '#ABCDEF'], 'url(x)')) === '["#abcdef"]' && json(recentColours('no')) === '[]');
let stored = { recentColours: ['#111111'] }, writes = 0;
const settings = { getSettings: () => stored, setSettings: (patch) => { writes++; stored = { ...stored, ...patch }; } };
keepRecentColour(settings);
keepRecentColour(settings, '#111111');
keepRecentColour(settings, 'nothing');
expect('the settings are written only when something changed', writes === 0 && json(keepRecentColour(settings, '#222222')) === '["#222222","#111111"]' && writes === 1 && json(stored.recentColours) === '["#222222","#111111"]');

finish();
